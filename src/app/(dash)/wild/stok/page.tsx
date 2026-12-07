import { canEditModule, requirePage } from '@/lib/access';
import { ActionForm } from '@/components/action-form';
import { Kpi } from '@/components/kpi';
import { DataTable } from '@/components/data-table';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { db } from '@/lib/db';
import { todayWib } from '@/lib/filters';
import { int } from '@/lib/format';
import { loadParams, loadPo, num, paramAt } from '@/lib/wild/data';
import { PRODUCTS, productName } from '@/lib/wild/rules';
import { addPo, addShipment, receiveShipment } from '../actions';
import { ProductSelect, Verify } from '../_ui';

const SKU: Record<string, string> = {
  DOMW50: 'SCNT-DOMW-50-BOX-U', DOMW100: 'SCNT-DOMW-100-BOX-U', SIDEFW50: 'SCNT-SIDEFW-50-BOX-U', SIDEFW100: 'SCNT-SIDEFW-100-BOX-U',
};

export default async function WildStock() {
  const me = await requirePage('wild', 'stok');
  const canEdit = canEditModule(me, 'wild');
  const today = todayWib();
  const view = async () => {
    const params = await loadParams();
    const [po, { data: stock }] = await Promise.all([
      loadPo(params),
      db().from('sku_single').select('sku_code, stock').in('sku_code', Object.values(SKU)),
    ]);
    const stockOf = (c: string) => (stock ?? []).find((s) => s.sku_code === SKU[c])?.stock ?? null;
    const ref = num(paramAt(params, 'po_total_ref', null, today));
    const minShip = num(paramAt(params, 'po_min_shipment', null, today));
    const lead = num(paramAt(params, 'po_lead_days', null, today));

    const byProduct = po.byProduct.map((r) => ({ ...r, name: productName(r.product), sku: SKU[r.product], stock: stockOf(r.product) }));
    const pending = po.shipments.filter((s) => s.qty_received == null);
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
          desc="Barang dalam perjalanan tidak dihitung sebagai diterima. Setiap penerimaan mencatat no. PO, no. pengiriman, tanggal, qty dikirim/diterima, selisih, bukti, dan PIC. HPP pengadaan = qty diterima × HPP." />
        <section className="kpis">
          <Kpi lead label="Total PO tercatat" cur={po.totals.po} f="int" note={ref != null ? `Acuan PKS ${int(ref)} pcs (perlu verifikasi)` : undefined} />
          <Kpi label="Dikirim vendor" cur={po.totals.sent} f="int" />
          <Kpi label="Diterima" cur={po.totals.received} f="int" />
          <Kpi label="Dalam perjalanan" cur={po.totals.inTransit} f="int" />
          <Kpi label="Belum diterima" cur={po.totals.notReceived} f="int" />
          <Kpi label="HPP barang diterima" cur={po.totals.hppReceived} f="rp" note={po.totals.hppReceived == null && po.totals.received ? 'HPP belum lengkap' : undefined} />
        </section>

        <section className="panel">
          <div className="panel-head"><h2>Status per produk</h2><p>Stok gudang dari modul SKU (dashboard = sumber kebenaran stok).</p></div>
          <DataTable search={false} rows={byProduct} cols={[
            { key: 'name', label: 'Produk' }, { key: 'sku', label: 'SKU' }, { key: 'po', label: 'PO', fmt: 'int' }, { key: 'sent', label: 'Dikirim', fmt: 'int' },
            { key: 'received', label: 'Diterima', fmt: 'int' }, { key: 'inTransit', label: 'Dalam perjalanan', fmt: 'int' },
            { key: 'notReceived', label: 'Belum diterima', fmt: 'int' }, { key: 'hppReceived', label: 'HPP diterima', fmt: 'rp' }, { key: 'stock', label: 'Stok gudang', fmt: 'int' },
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
          <div className="panel-head"><h2>Daftar PO</h2></div>
          <DataTable search={false} rows={lines} empty="Belum ada PO tercatat." cols={[
            { key: 'po_no', label: 'No. PO' }, { key: 'po_date', label: 'Tanggal', fmt: 'date' }, { key: 'supplier', label: 'Vendor' },
            ...PRODUCTS.map((p) => ({ key: p.code, label: p.name, fmt: 'int' as const })), { key: 'total', label: 'Total', fmt: 'int' }, { key: 'note', label: 'Catatan', fmt: 'clip' },
          ]} />
        </section>

        {canEdit ? (
          <div className="grid grid-2">
            <section className="panel stack">
              <div className="panel-head"><h2>Catat PO</h2></div>
              <ActionForm action={addPo} submit="Simpan PO">
                <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                  <input className="input" name="po_no" placeholder="No. PO" required />
                  <input className="input" type="date" name="po_date" aria-label="Tanggal PO" required />
                  <input className="input" name="supplier" placeholder="Vendor" defaultValue="CV NAI" />
                </div>
                {PRODUCTS.map((p) => (
                  <div key={p.code} className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                    <span className="small" style={{ minWidth: 160 }}>{p.name}</span>
                    <input className="input" name={`qty_${p.code}`} inputMode="numeric" placeholder="Qty" />
                    <input className="input" name={`hpp_${p.code}`} inputMode="numeric" placeholder="HPP/pcs (kosong = parameter)" />
                  </div>
                ))}
                <input className="input" name="note" placeholder="Catatan" />
              </ActionForm>
            </section>
            <section className="panel stack">
              <div className="panel-head"><h2>Catat pengiriman vendor</h2><p>Tercatat sebagai dalam perjalanan sampai diterima.</p></div>
              <ActionForm action={addShipment} submit="Simpan pengiriman">
                <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                  <select className="input" name="po_no" required defaultValue="" aria-label="PO">
                    <option value="" disabled>Pilih PO</option>
                    {po.pos.map((p) => <option key={p.po_no} value={p.po_no}>{p.po_no}</option>)}
                  </select>
                  <input className="input" name="ship_no" placeholder="No. pengiriman / surat jalan" required />
                  <ProductSelect />
                  <input className="input" name="qty_sent" inputMode="numeric" placeholder="Qty dikirim" required />
                  <input className="input" type="date" name="sent_date" aria-label="Tanggal kirim" />
                  <input className="input" name="evidence_url" placeholder="Link bukti (https://…)" />
                  <input className="input" name="note" placeholder="Catatan" />
                </div>
              </ActionForm>
              <div className="panel-head"><h2>Catat / koreksi penerimaan</h2></div>
              <ActionForm action={receiveShipment} submit="Simpan penerimaan">
                <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                  <select className="input" name="id" required defaultValue="" aria-label="Pengiriman">
                    <option value="" disabled>Pilih pengiriman</option>
                    {pending.map((s) => <option key={s.id} value={s.id}>#{s.id} {s.ship_no} · {productName(s.product)} · {int(s.qty_sent)} pcs</option>)}
                    {po.shipments.filter((s) => s.qty_received != null).map((s) => <option key={s.id} value={s.id}>Koreksi #{s.id} {s.ship_no} · {productName(s.product)}</option>)}
                  </select>
                  <input className="input" name="qty_received" inputMode="numeric" placeholder="Qty diterima" required />
                  <input className="input" type="date" name="received_date" aria-label="Tanggal terima" required />
                  <input className="input" name="pic" placeholder="PIC penerima" required />
                  <input className="input" name="evidence_url" placeholder="Link bukti terima (https://…)" />
                  <input className="input" name="note" placeholder="Catatan selisih" />
                  <input className="input" name="reason" placeholder="Alasan koreksi (wajib bila mengubah)" />
                </div>
              </ActionForm>
            </section>
          </div>
        ) : null}
      </>
    );
  };
  try {
    return await view();
  } catch (e) {
    return <><PageHead title="Wild Series · Sinkronisasi Stok & PO" bare /><ErrorPanel error={e} /></>;
  }
}
