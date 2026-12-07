import { canEditModule, requirePage } from '@/lib/access';
import { Kpi } from '@/components/kpi';
import { DataTable } from '@/components/data-table';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { db } from '@/lib/db';
import { todayWib } from '@/lib/filters';
import { int } from '@/lib/format';
import { loadParams, loadPo, loadStock, num, paramAt } from '@/lib/wild/data';
import { PRODUCTS, productName } from '@/lib/wild/rules';
import { Bar, SheetSources, Verify } from '../_ui';

const SKU: Record<string, string> = {
  DOMW50: 'SCNT-DOMW-50-BOX-U', DOMW100: 'SCNT-DOMW-100-BOX-U', SIDEFW50: 'SCNT-SIDEFW-50-BOX-U', SIDEFW100: 'SCNT-SIDEFW-100-BOX-U',
};

export default async function WildStock() {
  const me = await requirePage('wild', 'stok');
  const canEdit = canEditModule(me, 'wild');
  const today = todayWib();
  const view = async () => {
    const params = await loadParams();
    const [po, sheetStock, { data: stock }, { data: grand }] = await Promise.all([
      loadPo(params), loadStock(),
      db().from('sku_single').select('sku_code, stock').in('sku_code', Object.values(SKU)),
      db().from('ws_sheet_rows').select('cells').eq('source', 'po').limit(60),
    ]);
    // Sel GRAND TOTAL di tab PO dibandingkan dengan jumlah rincian SKU (sel total sumber pernah salah).
    const grandRow = (grand ?? []).map((r) => r.cells as unknown[]).find((c) => String(c?.[1] ?? '').trim().toUpperCase() === 'GRAND TOTAL' && c?.[3] != null && c[3] !== '');
    const grandTotal = grandRow ? Number(String(grandRow[3]).replace(/[^0-9]/g, '')) || null : null;
    const stockOf = (c: string) => (stock ?? []).find((s) => s.sku_code === SKU[c])?.stock ?? null;
    const ref = num(paramAt(params, 'po_total_ref', null, today));
    const minShip = num(paramAt(params, 'po_min_shipment', null, today));
    const lead = num(paramAt(params, 'po_lead_days', null, today));

    const byProduct = po.byProduct.map((r) => {
      const st = sheetStock.find((x) => x.product === r.product);
      return { ...r, name: productName(r.product), sku: SKU[r.product], stock: stockOf(r.product), physical: st?.physical ?? null, allocated: st?.allocated ?? null, soDiff: st?.diff ?? null };
    });
    const stockUpdated = sheetStock[0]?.sheet_updated ?? null;
    // Rekap tab PO di sheet: total PO, diterima per tanggal, sampel, kekurangan, status
    const receiptDates = [...new Set(po.lines.flatMap((l) => (l.receipts ?? []).map((x) => x.date ?? '')))].filter(Boolean).sort();
    const poSheet = po.lines.map((l) => {
      const o: Record<string, unknown> = { name: productName(l.product), po: Number(l.qty), received: l.qty_received_sheet, sample: l.sample_qty, shortage: l.shortage, status: l.status_sheet };
      for (const d of receiptDates) o[`r_${d}`] = (l.receipts ?? []).filter((x) => x.date === d).reduce((t, x) => t + Number(x.qty), 0) || null;
      return o;
    });
    const ships = po.shipments.map((s) => ({
      ...s, product: productName(s.product), status: s.qty_received == null ? 'Dalam perjalanan' : Number(s.qty_received) === Number(s.qty_sent) ? 'Diterima' : 'Diterima, selisih',
      diff: s.qty_received == null ? null : Number(s.qty_received) - Number(s.qty_sent), evidence: s.evidence_url ? 'Ada' : 'Belum',
    }));
    const lines = po.pos.map((p) => {
      const ls = po.lines.filter((l) => l.po_no === p.po_no);
      const o: Record<string, unknown> = { ...p, total: ls.reduce((t, l) => t + Number(l.qty), 0) };
      for (const l of ls) o[l.product] = Number(l.qty);
      return o;
    });

    return (
      <>
        <PageHead title="Wild Series · Sinkronisasi Stok & PO" bare
          desc="PO dari tab rekap PO, pengiriman dari Tracking Surat Jalan, stok dari Master Stock. Semua dari spreadsheet. HPP pengadaan = qty diterima × HPP." />
        <SheetSources keys={['po', 'sj', 'stock']} canEdit={canEdit} />
        <section className="kpis">
          <Kpi lead label="Total PO tercatat" cur={po.totals.po} f="int" note={ref != null ? `Acuan PKS ${int(ref)} pcs (perlu verifikasi)` : undefined} />
          <Kpi label="Dikirim vendor (SJ)" cur={po.totals.sent} f="int" />
          <Kpi label="Diterima" cur={po.totals.received} f="int" />
          <Kpi label="Dalam perjalanan" cur={po.totals.inTransit} f="int" />
          <Kpi label="Belum diterima" cur={po.totals.notReceived} f="int" />
          <Kpi label="HPP barang diterima" cur={po.totals.hppReceived} f="rp" note={po.totals.hppReceived == null && po.totals.received ? 'HPP belum lengkap' : undefined} />
        </section>

        <section className="panel stack">
          <div className="panel-head"><h2>Diterima vs PO</h2><p>Dari kolom TOTAL DITERIMA tab PO.</p></div>
          <div className="grid grid-2">
            {byProduct.map((r) => (
              <div key={r.product} className="stack" style={{ gap: 4 }}>
                <div className="row" style={{ justifyContent: 'space-between' }}><span className="small">{r.name}</span><b className="small">{int(r.received)} / {int(r.po)} pcs</b></div>
                <Bar ratio={r.po ? r.received / r.po : null} />
              </div>
            ))}
          </div>
          {grandTotal != null && grandTotal !== po.totals.po ? (
            <div className="notice" role="status">Rekonsiliasi PO: jumlah empat SKU {int(po.totals.po)} unit, tetapi sel GRAND TOTAL di tab PO {int(grandTotal)} unit. Dashboard memakai rincian SKU; sel total di sheet perlu diperbaiki.</div>
          ) : null}
        </section>

        <section className="panel">
          <div className="panel-head"><h2>Rekonsiliasi penerimaan surat jalan</h2><p>Qty SJ = rincian pembanding, bukan tambahan stok atau penerimaan PO.</p></div>
          <DataTable search={false} rows={byProduct.map((r) => ({ name: r.name, recv: r.received, sj: r.sent, diff: r.received - r.sent }))} cols={[
            { key: 'name', label: 'Produk' }, { key: 'recv', label: 'Diterima pada PO', fmt: 'int' }, { key: 'sj', label: 'Qty surat jalan', fmt: 'int' }, { key: 'diff', label: 'Selisih PO − SJ', fmt: 'int' },
          ]} />
        </section>

        <section className="panel">
          <div className="panel-head"><h2>Status per produk</h2><p>Stok fisik dari Master Stock{stockUpdated ? ` (update sheet ${stockUpdated})` : ''}. Stok dashboard dari modul SKU sebagai pembanding.</p></div>
          <DataTable search={false} rows={byProduct} cols={[
            { key: 'name', label: 'Produk' }, { key: 'sku', label: 'SKU' }, { key: 'po', label: 'PO', fmt: 'int' }, { key: 'sent', label: 'Dikirim', fmt: 'int' },
            { key: 'received', label: 'Diterima', fmt: 'int' }, { key: 'inTransit', label: 'Dalam perjalanan', fmt: 'int' },
            { key: 'notReceived', label: 'Belum diterima', fmt: 'int' }, { key: 'hppReceived', label: 'HPP diterima', fmt: 'rp' },
            { key: 'physical', label: 'Stok fisik (sheet)', fmt: 'int' }, { key: 'allocated', label: 'Dialokasikan pesanan', fmt: 'int' }, { key: 'soDiff', label: 'Selisih SO', fmt: 'int' },
            { key: 'stock', label: 'Stok dashboard', fmt: 'int' },
          ]} />
        </section>

        <section className="panel stack">
          <div className="panel-head"><h2>Ketentuan PO (historis)</h2></div>
          <p className="small"><Verify>Perlu verifikasi</Verify> Total PO {ref != null ? int(ref) : '–'} pcs, 3 pengiriman, minimal {minShip != null ? int(minShip) : '–'} pcs per pengiriman, lead time {lead ?? '–'} hari. Nilai ini dari catatan lama dan belum dicocokkan dengan dokumen PO.</p>
          {minShip != null ? (() => {
            const small = [...new Set(po.shipments.map((s) => s.ship_no))].map((n) => ({ n, q: po.shipments.filter((s) => s.ship_no === n).reduce((t, s) => t + Number(s.qty_sent), 0) })).filter((x) => x.q < minShip);
            return small.length ? <p className="small neg">Pengiriman di bawah minimum: {small.map((x) => `${x.n} (${int(x.q)})`).join(', ')}.</p> : null;
          })() : null}
        </section>

        {po.discrepancies.length ? (
          <section className="panel">
            <div className="panel-head"><h2>Selisih penerimaan</h2><p>Qty diterima berbeda dari qty dikirim.</p></div>
            <DataTable search={false} rows={po.discrepancies.map((s) => ({ ...s, product: productName(s.product), diff: Number(s.qty_received) - Number(s.qty_sent) }))} cols={[
              { key: 'po_no', label: 'PO' }, { key: 'ship_no', label: 'Pengiriman' }, { key: 'product', label: 'Produk' }, { key: 'qty_sent', label: 'Dikirim', fmt: 'int' },
              { key: 'qty_received', label: 'Diterima', fmt: 'int' }, { key: 'diff', label: 'Selisih', fmt: 'int' }, { key: 'pic', label: 'PIC' }, { key: 'note', label: 'Catatan', fmt: 'clip' },
            ]} />
          </section>
        ) : null}

        <section className="panel">
          <div className="panel-head"><h2>Pengiriman & penerimaan</h2></div>
          <DataTable rows={ships} empty="Belum ada pengiriman tercatat." cols={[
            { key: 'id', label: 'ID', fmt: 'int' }, { key: 'po_no', label: 'PO' }, { key: 'ship_no', label: 'Pengiriman' }, { key: 'product', label: 'Produk' },
            { key: 'sent_date', label: 'Tgl kirim', fmt: 'date' }, { key: 'qty_sent', label: 'Dikirim', fmt: 'int' }, { key: 'received_date', label: 'Tgl terima', fmt: 'date' },
            { key: 'qty_received', label: 'Diterima', fmt: 'int' }, { key: 'diff', label: 'Selisih', fmt: 'int' }, { key: 'status', label: 'Status', fmt: 'tag' },
            { key: 'pic', label: 'PIC' }, { key: 'evidence', label: 'Bukti', link: 'evidence_url' },
          ]} />
        </section>

        <section className="panel">
          <div className="panel-head"><h2>Rekap PO di spreadsheet</h2><p>Kolom DI TERIMA per tanggal, sampel, dan kekurangan apa adanya dari tab PO.</p></div>
          <DataTable search={false} rows={poSheet} empty="Belum ada data PO dari spreadsheet." cols={[
            { key: 'name', label: 'Produk' }, { key: 'po', label: 'Total PO', fmt: 'int' },
            ...receiptDates.map((d) => ({ key: `r_${d}`, label: `Diterima ${d.slice(8, 10)}/${d.slice(5, 7)}`, fmt: 'int' as const })),
            { key: 'sample', label: 'Sampel', fmt: 'int' }, { key: 'received', label: 'Total diterima', fmt: 'int' }, { key: 'shortage', label: 'Kekurangan', fmt: 'int' }, { key: 'status', label: 'Status', fmt: 'tag' },
          ]} />
        </section>

        <section className="panel">
          <div className="panel-head"><h2>Daftar PO</h2></div>
          <DataTable search={false} rows={lines} empty="Belum ada PO tercatat." cols={[
            { key: 'po_no', label: 'No. PO' }, { key: 'po_date', label: 'Tanggal', fmt: 'date' }, { key: 'supplier', label: 'Vendor' },
            ...PRODUCTS.map((p) => ({ key: p.code, label: p.name, fmt: 'int' as const })), { key: 'total', label: 'Total', fmt: 'int' }, { key: 'note', label: 'Catatan', fmt: 'clip' },
          ]} />
        </section>

      </>
    );
  };
  try {
    return await view();
  } catch (e) {
    return <><PageHead title="Wild Series · Sinkronisasi Stok & PO" bare /><ErrorPanel error={e} /></>;
  }
}
