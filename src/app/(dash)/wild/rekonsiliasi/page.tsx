import { canEditModule, requirePage } from '@/lib/access';
import { ActionForm } from '@/components/action-form';
import { DataTable } from '@/components/data-table';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { db, rpc } from '@/lib/db';
import { addDays, parseFilters, todayWib } from '@/lib/filters';
import { int } from '@/lib/format';
import { lastRefresh, loadAgg } from '@/lib/wild/data';
import { CHANNEL_LABEL, DATE_BASIS_LABEL, PRODUCTS, productName, sumByProduct, total, weeklyVsDaily, type ReportPayload } from '@/lib/wild/rules';
import { addAdjustment, uploadManualOrders, voidAdjustment } from '../actions';
import { ChannelSelect, ProductSelect, SyncBar, Tabs } from '../_ui';

const TABS = [
  { id: 'sumber', label: 'Sumber & rekap' }, { id: 'pengecualian', label: 'Pengecualian' }, { id: 'cod', label: 'Status COD' },
  { id: 'laporan', label: 'Daily vs Weekly' }, { id: 'input', label: 'Upload & Retur/Comp' }, { id: 'audit', label: 'Audit log' },
];

export default async function WildRecon({ searchParams }: PageProps<'/wild/rekonsiliasi'>) {
  const me = await requirePage('wild', 'rekonsiliasi');
  const canEdit = canEditModule(me, 'wild');
  const sp = await searchParams;
  const f = parseFilters(sp);
  const tab = TABS.some((t) => t.id === sp.tab) ? String(sp.tab) : 'sumber';
  const keep = `&preset=${f.preset}${f.preset === 'custom' ? `&from=${f.from}&to=${f.to}` : ''}`;
  const sb = db();
  const view = async () => {
    const run = await lastRefresh();
    const head = (
      <>
        <PageHead title="Wild Series · Rekonsiliasi & Sumber" f={f} updated={run?.finished_at}
          desc="Telusuri angka ke sumbernya: kanal, dasar tanggal, SKU yang tidak ter-mapping, status COD, konsistensi Daily vs Weekly, dan semua perubahan data." />
        <SyncBar run={run} canEdit={canEdit} />
        <Tabs base="/wild/rekonsiliasi" tabs={TABS} active={tab} keep={keep} />
      </>
    );

    if (tab === 'pengecualian') {
      const ex = await rpc<{ channel: string; seller_sku: string; name: string; lines: number; units: number; last_date: string; reason: string }[]>('ws_exceptions', { p_from: f.from, p_to: f.to });
      const rows = ex.map((r) => ({ ...r, channel: CHANNEL_LABEL[r.channel] ?? r.channel, sku_shown: JSON.stringify(r.seller_sku ?? '').slice(1, -1) }));
      return (
        <>
          {head}
          <section className="panel">
            <div className="panel-head">
              <h2>SKU mirip Wild yang tidak masuk total</h2>
              <p>Pencocokan SKU harus persis (DOM ≠ DOMW, SIDE ≠ SIDEFW). Baris di sini <b>tidak</b> dihitung. Perbaiki mapping di modul SKU & Bundling, lalu Muat Ulang Modul. Tanda \n berarti SKU di marketplace berakhiran baris baru.</p>
            </div>
            <DataTable rows={rows} empty="Tidak ada pengecualian pada rentang ini." initialSort={{ key: 'units' }} cols={[
              { key: 'channel', label: 'Kanal' }, { key: 'sku_shown', label: 'SKU', fmt: 'clip' }, { key: 'name', label: 'Nama produk', fmt: 'clip' },
              { key: 'lines', label: 'Baris', fmt: 'int' }, { key: 'units', label: 'Qty', fmt: 'int' }, { key: 'last_date', label: 'Terakhir', fmt: 'date' }, { key: 'reason', label: 'Alasan', fmt: 'tag' },
            ]} />
          </section>
        </>
      );
    }

    if (tab === 'cod') {
      const { data, error } = await sb.from('ws_wa_state').select('order_id, cod, status, shipped_at, shipped_estimated, updated_at').eq('cod', true).order('updated_at', { ascending: false }).limit(2000);
      if (error) throw error;
      const { data: ev } = await sb.from('ws_order_events').select('order_id, at, status, note').eq('channel', 'whatsapp').order('at', { ascending: false }).limit(500);
      const old = addDays(todayWib(), -14);
      const rows = (data ?? []).map((r) => ({
        ...r, counted: ['SHIPPED', 'PAID'].includes(r.status) && r.shipped_at ? 'Ya' : 'Tidak',
        check: r.status === 'CREATED' && r.updated_at.slice(0, 10) < old ? 'Belum dikirim > 14 hari' : r.shipped_estimated ? 'Tanggal kirim perkiraan' : '',
      }));
      const count = (s: string) => rows.filter((r) => r.status === s).length;
      return (
        <>
          {head}
          <section className="panel stack">
            <div className="panel-head"><h2>Pesanan COD WhatsApp</h2>
              <p>Dihitung sejak dikirim (resi pertama terlihat), walau belum dibayar. COD → PAID tidak menambah hitungan. Dibuat/batal/gagal kirim tidak dihitung.</p></div>
            <p className="small">CREATED {int(count('CREATED'))} · SHIPPED {int(count('SHIPPED'))} · PAID {int(count('PAID'))} · CANCELLED {int(count('CANCELLED'))} · FAILED {int(count('FAILED'))}</p>
            <DataTable rows={rows} empty="Belum ada pesanan COD." cols={[
              { key: 'order_id', label: 'Order ID' }, { key: 'status', label: 'Status', fmt: 'tag' }, { key: 'shipped_at', label: 'Dikirim', fmt: 'datetime' },
              { key: 'counted', label: 'Dihitung' }, { key: 'check', label: 'Perlu dicek' }, { key: 'updated_at', label: 'Status terakhir', fmt: 'datetime' },
            ]} />
          </section>
          <section className="panel">
            <div className="panel-head"><h2>Riwayat perubahan status (500 terbaru)</h2></div>
            <DataTable rows={ev ?? []} cols={[{ key: 'at', label: 'Waktu', fmt: 'datetime' }, { key: 'order_id', label: 'Order ID' }, { key: 'status', label: 'Status', fmt: 'tag' }, { key: 'note', label: 'Catatan', fmt: 'clip' }]} />
          </section>
        </>
      );
    }

    if (tab === 'laporan') {
      const { data, error } = await sb.from('ws_reports').select('id, kind, period_from, period_to, version, payload').eq('status', 'final').in('kind', ['daily', 'weekly']).order('period_from', { ascending: false }).limit(1000);
      if (error) throw error;
      const reps = (data ?? []).map((r) => ({ ...r, p: r.payload as ReportPayload }));
      const dailies = reps.filter((r) => r.kind === 'daily').map((r) => r.p);
      const rows = reps.filter((r) => r.kind === 'weekly').map((w) => {
        const cmp = weeklyVsDaily(w.p, dailies);
        const days = dailies.filter((d) => d.from >= w.period_from && d.to <= w.period_to).length;
        const span = w.p.daily.length;
        const diff = cmp.reduce((t, c) => t + Math.abs(c.diff), 0);
        return {
          period: `${w.period_from} – ${w.period_to}`, version: w.version, weekly: cmp.reduce((t, c) => t + c.weekly, 0), daily: cmp.reduce((t, c) => t + c.daily, 0),
          dailyCount: `${days}/${span}`, state: days < span ? 'Daily belum lengkap' : diff ? 'Selisih' : 'Konsisten',
          detail: cmp.filter((c) => c.diff).map((c) => `${productName(c.product)} ${c.diff > 0 ? '+' : ''}${c.diff}`).join(', '), href: `/wild/report?id=${w.id}`,
        };
      });
      return (
        <>
          {head}
          <section className="panel">
            <div className="panel-head"><h2>Weekly Final vs akumulasi Daily Final</h2><p>Weekly = jumlah Daily pada tanggal yang sama. Selisih biasanya karena data terlambat masuk antara penerbitan Daily dan Weekly; terbitkan revisi bila perlu.</p></div>
            <DataTable rows={rows} empty="Belum ada laporan Weekly Final." cols={[
              { key: 'period', label: 'Periode', link: 'href' }, { key: 'version', label: 'Versi', fmt: 'int' }, { key: 'weekly', label: 'Weekly', fmt: 'int' },
              { key: 'daily', label: 'Σ Daily', fmt: 'int' }, { key: 'dailyCount', label: 'Daily terbit' }, { key: 'state', label: 'Status', fmt: 'tag' }, { key: 'detail', label: 'Selisih per produk' },
            ]} />
          </section>
        </>
      );
    }

    if (tab === 'input') {
      const [{ data: adj }, { data: ups }] = await Promise.all([
        sb.from('ws_adjustments').select('*').order('adj_date', { ascending: false }).limit(1000),
        sb.from('raw_csv_imports').select('id, module, filename, rows_total, status, created_at').like('module', 'wild:%').order('id', { ascending: false }).limit(50),
      ]);
      const adjRows = (adj ?? []).map((a) => ({ ...a, kind: a.kind === 'retur' ? 'Retur' : 'Complimentary', product: productName(a.product), channel: a.channel ? CHANNEL_LABEL[a.channel] ?? a.channel : null, state: a.voided_at ? `Dibatalkan: ${a.void_reason ?? ''}` : 'Aktif' }));
      return (
        <>
          {head}
          {canEdit ? (
            <div className="grid grid-2">
              <section className="panel stack">
                <div className="panel-head"><h2>Upload pesanan Lazada / Blibli</h2>
                  <p>CSV dengan judul kolom: order_id, tanggal (YYYY-MM-DD), sku, qty; opsional nilai, status. Satu baris error = seluruh file ditolak. Upload ulang order yang sama memperbarui, tidak menggandakan.</p></div>
                <ActionForm action={uploadManualOrders} submit="Upload">
                  <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                    <select className="input" name="channel" required defaultValue="" aria-label="Kanal">
                      <option value="" disabled>Pilih kanal</option><option value="lazada">Lazada</option><option value="blibli">Blibli</option>
                    </select>
                    <input className="input" type="file" name="file" accept=".csv,text/csv" required />
                  </div>
                </ActionForm>
              </section>
              <section className="panel stack">
                <div className="panel-head"><h2>Catat retur / complimentary</h2><p>Sumber: spreadsheet Barang In/Out. Wajib nomor referensi baris sumber.</p></div>
                <ActionForm action={addAdjustment} submit="Simpan">
                  <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                    <select className="input" name="kind" required defaultValue="" aria-label="Jenis">
                      <option value="" disabled>Jenis</option><option value="retur">Retur</option><option value="complimentary">Complimentary</option>
                    </select>
                    <ProductSelect />
                    <input className="input" type="date" name="adj_date" aria-label="Tanggal" required />
                    <input className="input" name="qty" inputMode="numeric" placeholder="Qty" required />
                    <input className="input" name="ref" placeholder="Ref. Barang In/Out" required />
                    <ChannelSelect />
                    <input className="input" name="order_id" placeholder="Order ID (opsional)" />
                    <input className="input" name="note" placeholder="Catatan" />
                  </div>
                </ActionForm>
                <ActionForm action={voidAdjustment} submit="Batalkan entri" danger confirmText="Batalkan entri ini?">
                  <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                    <select className="input" name="id" required defaultValue="" aria-label="Entri">
                      <option value="" disabled>Pilih entri</option>
                      {(adj ?? []).filter((a) => !a.voided_at).map((a) => <option key={a.id} value={a.id}>#{a.id} {a.adj_date} {a.kind} {productName(a.product)} {a.qty} pcs</option>)}
                    </select>
                    <input className="input" name="reason" placeholder="Alasan" required />
                  </div>
                </ActionForm>
              </section>
            </div>
          ) : null}
          <section className="panel">
            <div className="panel-head"><h2>Retur & complimentary</h2></div>
            <DataTable rows={adjRows} empty="Belum ada entri." cols={[
              { key: 'id', label: 'ID', fmt: 'int' }, { key: 'adj_date', label: 'Tanggal', fmt: 'date' }, { key: 'kind', label: 'Jenis', fmt: 'tag' }, { key: 'product', label: 'Produk' },
              { key: 'qty', label: 'Qty', fmt: 'int' }, { key: 'channel', label: 'Kanal' }, { key: 'order_id', label: 'Order ID' }, { key: 'ref', label: 'Ref' },
              { key: 'source', label: 'Sumber' }, { key: 'state', label: 'Status', fmt: 'clip' }, { key: 'created_by', label: 'Oleh' },
            ]} />
          </section>
          <section className="panel">
            <div className="panel-head"><h2>Riwayat upload</h2></div>
            <DataTable search={false} rows={ups ?? []} empty="Belum ada upload." cols={[
              { key: 'created_at', label: 'Waktu', fmt: 'datetime' }, { key: 'module', label: 'Kanal' }, { key: 'filename', label: 'File', fmt: 'clip' },
              { key: 'rows_total', label: 'Baris', fmt: 'int' }, { key: 'status', label: 'Status', fmt: 'tag' },
            ]} />
          </section>
        </>
      );
    }

    if (tab === 'audit') {
      const [{ data: log }, { data: runs }] = await Promise.all([
        sb.from('ws_audit').select('*').order('at', { ascending: false }).limit(1000),
        sb.from('ops_sync_runs').select('started_at, finished_at, status, error, details').eq('module', 'wild').order('id', { ascending: false }).limit(50),
      ]);
      return (
        <>
          {head}
          <section className="panel">
            <div className="panel-head"><h2>Audit log</h2><p>Semua perubahan parameter, PO, finance, laporan, upload, dan input manual.</p></div>
            <DataTable rows={(log ?? []).map((l) => ({ ...l, after: l.after ? JSON.stringify(l.after) : null, before: l.before ? JSON.stringify(l.before) : null }))} cols={[
              { key: 'at', label: 'Waktu', fmt: 'datetime' }, { key: 'actor', label: 'Oleh' }, { key: 'action', label: 'Aksi', fmt: 'tag' }, { key: 'entity', label: 'Data' },
              { key: 'entity_id', label: 'ID' }, { key: 'before', label: 'Sebelum', fmt: 'clip' }, { key: 'after', label: 'Sesudah', fmt: 'clip' }, { key: 'reason', label: 'Alasan', fmt: 'clip' },
            ]} />
          </section>
          <section className="panel">
            <div className="panel-head"><h2>Riwayat sinkronisasi (50 terakhir)</h2><p>Bila sinkronisasi gagal, data terakhir yang valid tetap dipakai.</p></div>
            <DataTable search={false} rows={(runs ?? []).map((r) => ({ ...r, details: r.details ? JSON.stringify(r.details) : null }))} cols={[
              { key: 'started_at', label: 'Mulai', fmt: 'datetime' }, { key: 'finished_at', label: 'Selesai', fmt: 'datetime' }, { key: 'status', label: 'Status', fmt: 'tag' },
              { key: 'details', label: 'Hasil', fmt: 'clip' }, { key: 'error', label: 'Error', fmt: 'clip' },
            ]} />
          </section>
        </>
      );
    }

    // Sumber & rekap
    const agg = await loadAgg(f.from, f.to);
    const { data: basis, error: be } = await sb.rpc('ws_basis_agg', { p_from: f.from, p_to: f.to });
    const channels = [...new Set(agg.map((r) => r.channel))];
    const recap = channels.map((c) => {
      const rows = agg.filter((r) => r.channel === c);
      const b = sumByProduct(rows);
      return { channel: CHANNEL_LABEL[c] ?? c, ...b, total: total(b), orders: rows.reduce((t, r) => t + r.orders, 0) };
    });
    const all = sumByProduct(agg);
    recap.push({ channel: 'Total', ...all, total: total(all), orders: agg.reduce((t, r) => t + r.orders, 0) });
    const basisRows = be ? [] : ((basis ?? []) as { channel: string; date_basis: string; orders: number; qty: number }[]).map((r) => ({ ...r, channel: CHANNEL_LABEL[r.channel] ?? r.channel, basis: DATE_BASIS_LABEL[r.date_basis] ?? r.date_basis }));
    return (
      <>
        {head}
        <section className="panel">
          <div className="panel-head"><h2>Rekap per sumber (pcs)</h2><p>Angka ini yang dipakai Report NAI untuk rentang yang sama.</p></div>
          <DataTable search={false} rows={recap} cols={[
            { key: 'channel', label: 'Sumber' }, ...PRODUCTS.map((p) => ({ key: p.code, label: p.name, fmt: 'int' as const })),
            { key: 'total', label: 'Total', fmt: 'int' }, { key: 'orders', label: 'Pesanan', fmt: 'int' },
          ]} />
        </section>
        <section className="panel">
          <div className="panel-head"><h2>Dasar tanggal pengakuan</h2><p>Shopee/TikTok: tanggal order (dibayar). WhatsApp non-COD: tanggal bayar. COD: tanggal kirim; &quot;perkiraan&quot; = pesanan lama yang tanggal kirimnya tidak tercatat.</p></div>
          {be ? <p className="small neg">Gagal memuat: {be.message}</p> : (
            <DataTable search={false} rows={basisRows} cols={[
              { key: 'channel', label: 'Sumber' }, { key: 'basis', label: 'Dasar tanggal' }, { key: 'orders', label: 'Pesanan', fmt: 'int' }, { key: 'qty', label: 'Pcs', fmt: 'int' },
            ]} />
          )}
        </section>
      </>
    );
  };
  try {
    return await view();
  } catch (e) {
    return <><PageHead title="Wild Series · Rekonsiliasi & Sumber" f={f} /><ErrorPanel error={e} /></>;
  }
}
