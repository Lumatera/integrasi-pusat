import { canEditModule, requirePage } from '@/lib/access';
import { seesMoney } from '@/lib/visibility';
import Link from 'next/link';
import { DataTable } from '@/components/data-table';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { db, rpc } from '@/lib/db';
import { int, platformLabel, rp } from '@/lib/format';
import { BundleTable, ImportForm, MappingForm, SingleTable, SkuCodeList, type BundleRow, type SingleRow } from './forms';
import { CreateBundleForm, CreateSingleForm } from './create-forms';

const TABS = [
  { id: 'single', label: 'SKU tunggal' },
  { id: 'bundle', label: 'Bundling' },
  { id: 'tambah', label: 'Tambah SKU' },
  { id: 'mapping', label: 'Mapping marketplace' },
  { id: 'import', label: 'Import CSV' },
  { id: 'log', label: 'Log stok & harga' },
];

export default async function SkuPage({ searchParams }: PageProps<'/sku'>) {
  const me = await requirePage('gudang', 'sku');
  const canEdit = canEditModule(me, 'gudang');
  const money = seesMoney(me);   // staff: HPP & nilai stok disembunyikan
  const sp = await searchParams;
  const tab = TABS.some((t) => t.id === sp.tab) ? String(sp.tab) : 'single';
  const sb = db();
  // Load data + susun tampilan di luar try: try di bawah hanya menangkap error saat memuat data.
  const renderPage = async () => {
    const [{ data: singles, error: e1 }, { count: bundleCount }, { count: mapCount }] = await Promise.all([
      sb.from('sku_single').select('id, sku_code, name, brand, category, status, unit, hpp, price, stock, allocated, stock_tracked, updated_at').order('sku_code'),
      sb.from('sku_bundle').select('id', { count: 'exact', head: true }),
      sb.from('sku_platform_mapping').select('platform', { count: 'exact', head: true }),
    ]);
    if (e1) throw e1;
    const s = (singles ?? []) as SingleRow[];
    const active = s.filter((r) => r.status === 'AKTIF');
    const stockValue = s.reduce((t, r) => t + Math.max(r.stock - r.allocated, 0) * Number(r.hpp), 0);
    const low = active.filter((r) => r.stock_tracked && r.stock - r.allocated < 10).length;

    let body: React.ReactNode = null;
    if (tab === 'single') body = <SingleTable money={money} rows={money ? s : s.map((r) => ({ ...r, hpp: 0 }))} />;
    if (tab === 'bundle') {
      const { data } = await sb.from('sku_bundle_view').select('id, bundle_code, name, status, price, hpp, stock, untracked_components, hpp_estimated, components').order('bundle_code').limit(5000);
      const rows = (data ?? []) as BundleRow[];
      body = <BundleTable money={money} rows={money ? rows : rows.map((r) => ({ ...r, hpp: 0, components: r.components.map((c) => ({ ...c, hpp: 0 })) }))} />;
    }
    if (tab === 'tambah') {
      const health = await rpc<{ unmapped: { platform: string; platform_sku_id: string; seller_sku: string | null; name: string; units: number; last_order_date: string }[] }>('dash_health');
      const { data: bundles } = await sb.from('sku_bundle').select('bundle_code').limit(5000);
      const known = new Set([...s.map((r) => r.sku_code.toUpperCase()), ...(bundles ?? []).map((b) => String(b.bundle_code).toUpperCase())]);
      // SKU marketplace yang belum terpetakan DAN kodenya belum ada di master → kandidat SKU baru
      const cands = [...new Map(health.unmapped.filter((u) => u.seller_sku && !known.has(u.seller_sku.toUpperCase()))
        .map((u) => [u.seller_sku!.toUpperCase(), u])).values()].sort((a, b) => b.units - a.units);
      const jenis = sp.jenis === 'bundle' ? 'bundle' : 'single';
      const kode = typeof sp.kode === 'string' ? sp.kode.slice(0, 64) : undefined;
      const nama = typeof sp.nama === 'string' ? sp.nama.slice(0, 200) : undefined;
      const pre = (j: string, u: { seller_sku: string | null; name: string }) => `/sku?${new URLSearchParams({ tab: 'tambah', jenis: j, kode: u.seller_sku ?? '', nama: u.name ?? '' })}#form-${j}`;
      body = (
        <div className="stack">
          {canEdit ? null : <div className="notice" role="status">Mode lihat saja. Menambah SKU hanya untuk leader divisi yang memegang modul Gudang.</div>}
          <SkuCodeList codes={s.map((r) => r.sku_code)} />
          <div className="grid grid-2">
            <section className="panel stack" id="form-single">
              <div className="panel-head"><h2>SKU tunggal baru</h2><p>Satu produk fisik. Stok awal kosong = stok tidak dilacak.</p></div>
              <CreateSingleForm defaultCode={jenis === 'single' ? kode : undefined} defaultName={jenis === 'single' ? nama : undefined} />
            </section>
            <section className="panel stack" id="form-bundle">
              <div className="panel-head"><h2>Bundling baru</h2><p>Paket dari beberapa SKU tunggal. HPP = jumlah HPP komponen × qty; stok = min(stok komponen ÷ qty).</p></div>
              <CreateBundleForm defaultCode={jenis === 'bundle' ? kode : undefined} defaultName={jenis === 'bundle' ? nama : undefined} singleCodes={s.map((r) => r.sku_code)} />
            </section>
          </div>
          <section className="panel stack">
            <div className="panel-head"><h2>SKU marketplace yang belum ada di master</h2><p>{int(cands.length)} seller SKU dari order 30 hari terakhir. Pilih jenisnya untuk mengisi form; setelah disimpan, order dengan seller SKU yang sama terpetakan otomatis.</p></div>
            {cands.length ? (
              <div className="table-wrap">
                <table className="t">
                  <thead><tr><th>Platform</th><th>Seller SKU</th><th>Nama di marketplace</th><th className="num">Unit</th><th><span className="sr-only">Aksi</span></th></tr></thead>
                  <tbody>
                    {cands.map((u) => (
                      <tr key={`${u.platform}:${u.seller_sku}`}>
                        <td><span className={`tag ${u.platform}`}>{platformLabel(u.platform)}</span></td>
                        <td className="nowrap"><code>{u.seller_sku}</code></td>
                        <td><span className="clip" title={u.name}>{u.name}</span></td>
                        <td className="num">{int(u.units)}</td>
                        <td className="nowrap"><Link className="btn ghost" href={pre('single', u)}>Jadikan SKU tunggal</Link> <Link className="btn ghost" href={pre('bundle', u)}>Jadikan bundling</Link></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <div className="empty">Semua seller SKU dari order 30 hari terakhir sudah ada di master. Sisa yang belum ter-mapping bisa dipetakan di tab Mapping marketplace.</div>}
          </section>
        </div>
      );
    }
    if (tab === 'mapping') {
      const health = await rpc<{ unmapped: { platform: string; platform_sku_id: string; seller_sku: string | null; name: string; units: number; last_order_date: string }[] }>('dash_health');
      const { data: maps } = await sb.from('sku_platform_mapping').select('platform, platform_sku_id, seller_sku, target_type, target_id, source, updated_at').order('updated_at', { ascending: false }).limit(3000);
      const { data: bundles } = await sb.from('sku_bundle').select('id, bundle_code').limit(5000);
      const bmap = new Map((bundles ?? []).map((b) => [b.id, b.bundle_code]));
      const smap = new Map(s.map((r) => [r.id, r.sku_code]));
      const codes = [...s.map((r) => r.sku_code), ...(bundles ?? []).map((b) => b.bundle_code as string)];
      const mapRows = (maps ?? []).map((m): Record<string, unknown> => ({ ...m, target: m.target_type === 'single' ? smap.get(m.target_id) : bmap.get(m.target_id) }));
      body = (
        <div className="stack">
          <section className="panel stack">
            <h2>Petakan SKU marketplace</h2>
            <p className="small muted">Mapping memakai SKU ID marketplace (Shopee model_id, TikTok sku_id). WhatsApp memakai kode SKU di order. Mapping otomatis dibuat bila seller SKU sama persis dengan kode master; mapping manual tidak ditimpa.</p>
            <SkuCodeList codes={codes} />
            <MappingForm codes={codes} />
          </section>
          <section className="panel stack">
            <h2>Belum ter-mapping (order 30 hari terakhir)</h2>
            {health.unmapped.length ? (
              <div className="table-wrap">
                <table className="t">
                  <thead><tr><th>Platform</th><th>SKU ID</th><th>Seller SKU</th><th>Nama</th><th className="num">Unit</th><th>Petakan ke</th></tr></thead>
                  <tbody>
                    {health.unmapped.map((u) => (
                      <tr key={`${u.platform}:${u.platform_sku_id}`}>
                        <td><span className={`tag ${u.platform}`}>{platformLabel(u.platform)}</span></td>
                        <td className="nowrap">{u.platform_sku_id}</td>
                        <td>{u.seller_sku ?? <span className="muted">–</span>}</td>
                        <td><span className="clip" title={u.name}>{u.name}</span></td>
                        <td className="num">{int(u.units)}</td>
                        <td><MappingForm codes={codes} preset={{ platform: u.platform, platform_sku_id: u.platform_sku_id, seller_sku: u.seller_sku ?? '' }} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <div className="empty">Semua SKU marketplace di order 30 hari terakhir sudah ter-mapping.</div>}
          </section>
          <section className="panel stack">
            <h2>Mapping tersimpan</h2>
            <DataTable rows={mapRows} cols={[
              { key: 'platform', label: 'Platform', fmt: 'platform' },
              { key: 'platform_sku_id', label: 'SKU ID marketplace' },
              { key: 'seller_sku', label: 'Seller SKU' },
              { key: 'target_type', label: 'Jenis' },
              { key: 'target', label: 'SKU internal' },
              { key: 'source', label: 'Sumber' },
              { key: 'updated_at', label: 'Diubah', fmt: 'datetime' },
            ]} />
          </section>
        </div>
      );
    }
    if (tab === 'import') {
      const { data: imports } = await sb.from('raw_csv_imports').select('id, module, filename, uploaded_at, rows_total, status').order('uploaded_at', { ascending: false }).limit(50);
      body = (
        <div className="stack">
          <section className="panel stack"><h2>Import CSV master</h2><ImportForm /></section>
          <section className="panel stack">
            <h2>Riwayat import</h2>
            <DataTable rows={imports ?? []} search={false} cols={[
              { key: 'id', label: '#', fmt: 'int' }, { key: 'module', label: 'Jenis' }, { key: 'filename', label: 'File' },
              { key: 'uploaded_at', label: 'Waktu', fmt: 'datetime' }, { key: 'rows_total', label: 'Baris', fmt: 'int' }, { key: 'status', label: 'Status', fmt: 'tag' },
            ]} />
          </section>
        </div>
      );
    }
    if (tab === 'log') {
      const [{ data: stockLog }, { data: priceLog }] = await Promise.all([
        sb.from('sku_stock_log').select('id, sku_id, old_qty, new_qty, reason, ref, changed_at').order('changed_at', { ascending: false }).limit(500),
        sb.from('sku_price_log').select('id, target_type, target_id, old_price, new_price, changed_at').order('changed_at', { ascending: false }).limit(500),
      ]);
      const code = new Map(s.map((r) => [r.id, r.sku_code]));
      body = (
        <div className="grid grid-2">
          <section className="panel stack">
            <h2>Log stok</h2>
            <DataTable rows={(stockLog ?? []).map((l): Record<string, unknown> => ({ ...l, sku: code.get(l.sku_id), delta: Number(l.new_qty) - Number(l.old_qty) }))} cols={[
              { key: 'changed_at', label: 'Waktu', fmt: 'datetime' }, { key: 'sku', label: 'SKU' }, { key: 'old_qty', label: 'Lama', fmt: 'int' },
              { key: 'new_qty', label: 'Baru', fmt: 'int' }, { key: 'delta', label: 'Selisih', fmt: 'int' }, { key: 'reason', label: 'Alasan' }, { key: 'ref', label: 'Referensi' },
            ]} />
          </section>
          <section className="panel stack">
            <h2>{money ? 'Log harga & HPP' : 'Log harga'}</h2>
            <DataTable rows={(priceLog ?? []).filter((l) => money || l.target_type !== 'single_hpp').map((l): Record<string, unknown> => ({ ...l, sku: l.target_type === 'bundle' ? `bundling #${l.target_id}` : code.get(l.target_id) }))} cols={[
              { key: 'changed_at', label: 'Waktu', fmt: 'datetime' }, { key: 'target_type', label: 'Jenis' }, { key: 'sku', label: 'SKU' },
              { key: 'old_price', label: 'Lama', fmt: 'rp' }, { key: 'new_price', label: 'Baru', fmt: 'rp' },
            ]} />
          </section>
        </div>
      );
    }

    return (
      <>
        <PageHead title="SKU & Bundling" desc="Master SKU dari CSV dan input dashboard. Stok dashboard adalah sumber kebenaran. Push stok ke marketplace belum aktif."
          updated={s.reduce((m, r) => (r.updated_at > m ? r.updated_at : m), '')} source="raw_csv_imports → sku_single, sku_bundle, sku_bundle_component" />
        {canEdit ? null : <div className="notice" role="status">Mode lihat saja. Perubahan SKU, HPP, dan stok hanya bisa dilakukan leader divisi Gudang.</div>}
        <section className="kpis">
          <div className="kpi lead"><span className="label">SKU tunggal aktif</span><span className="value">{int(active.length)}</span><span className="sub">dari {int(s.length)} SKU</span></div>
          <div className="kpi"><span className="label">Bundling</span><span className="value">{int(bundleCount ?? 0)}</span></div>
          <div className="kpi"><span className="label">Mapping marketplace</span><span className="value">{int(mapCount ?? 0)}</span></div>
          {money ? <div className="kpi"><span className="label">Nilai stok (HPP)</span><span className="value">{rp(stockValue, true)}</span></div> : null}
          <div className="kpi"><span className="label">Stok &lt; 10 unit</span><span className="value">{int(low)}</span><span className="sub">SKU aktif yang dilacak</span></div>
        </section>
        <nav className="tabs" aria-label="Bagian SKU">
          {TABS.map((t) => <Link key={t.id} href={`/sku?tab=${t.id}`} aria-current={tab === t.id ? 'page' : undefined}>{t.label}</Link>)}
        </nav>
        {body}
      </>
    );
  };
  try {
    return await renderPage();
  } catch (e) {
    return <><PageHead title="SKU & Bundling" /><ErrorPanel error={e} /></>;
  }
}
