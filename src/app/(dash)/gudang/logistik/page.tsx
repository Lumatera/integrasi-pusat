import Link from 'next/link';
import { requirePage } from '@/lib/access';
import { Kpi } from '@/components/kpi';
import { DataTable } from '@/components/data-table';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { rpc } from '@/lib/db';
import { dateTime, int, monthName, num } from '@/lib/format';

type Row = Record<string, unknown>;
interface Data {
  packages: { bulan: string; status: string; n: number; orders: number }[]; packages_last: string | null;
  warehouses: Row[]; shopee_products: Row[]; tiktok_products: Row[]; catalog_synced: string | null;
}

const TABS = [
  { id: 'paket', label: 'Paket TikTok' },
  { id: 'katalog-tiktok', label: 'Katalog TikTok' },
  { id: 'katalog-shopee', label: 'Katalog Shopee' },
  { id: 'gudang', label: 'Gudang TikTok' },
];

export default async function LogistikPage({ searchParams }: PageProps<'/gudang/logistik'>) {
  await requirePage('gudang', 'logistik');
  const sp = await searchParams;
  const tab = TABS.some((t) => t.id === sp.tab) ? String(sp.tab) : 'paket';
  let d: Data;
  try { d = await rpc<Data>('dash_logistik_katalog'); }
  catch (e) { return <><PageHead title="Logistik & Katalog" /><ErrorPanel error={e} /></>; }

  // Paket per bulan: satu baris per bulan, kolom per status
  const statuses = [...new Set(d.packages.map((p) => p.status))].sort();
  const months = [...new Set(d.packages.map((p) => p.bulan))].sort().reverse();
  const pkg = months.map((m) => {
    const rows = d.packages.filter((p) => p.bulan === m);
    const total = rows.reduce((t, r) => t + num(r.n), 0);
    return { bulan: monthName(m), total, ...Object.fromEntries(statuses.map((s) => [s, rows.find((r) => r.status === s)?.n ?? 0])) };
  });
  const latest = pkg[0];
  const active = (rows: Row[]) => rows.filter((r) => /active|normal|live|activate/i.test(String(r.status ?? ''))).length;

  let body: React.ReactNode = null;
  if (tab === 'paket') body = (
    <section className="panel stack">
      <div className="panel-head"><h2>Paket TikTok per bulan</h2>
        <p>Jumlah paket pengiriman per status, 6 bulan terakhir (menurut waktu paket dibuat, WIB). Data paket terakhir ditarik {dateTime(d.packages_last)}.</p></div>
      <DataTable search={false} rows={pkg} csv="paket-tiktok-bulanan" label="Paket per bulan" cols={[
        { key: 'bulan', label: 'Bulan' }, { key: 'total', label: 'Total paket', fmt: 'int' },
        ...statuses.map((s) => ({ key: s, label: s.replace(/_/g, ' ').toLowerCase(), fmt: 'int' as const })),
      ]} />
    </section>
  );
  if (tab === 'katalog-tiktok') body = (
    <section className="panel stack">
      <div className="panel-head"><h2>Katalog produk TikTok Shop</h2><p>Daftar produk dari API TikTok (stok marketplace, bukan stok dashboard). Stok dashboard tetap sumber kebenaran.</p></div>
      <DataTable rows={d.tiktok_products} csv="katalog-tiktok" label="Katalog TikTok" cols={[
        { key: 'name', label: 'Produk', fmt: 'clip' }, { key: 'sku', label: 'SKU' }, { key: 'status', label: 'Status', fmt: 'tag' },
        { key: 'stock', label: 'Stok marketplace', fmt: 'int' }, { key: 'price', label: 'Harga', fmt: 'rp' },
      ]} />
    </section>
  );
  if (tab === 'katalog-shopee') body = (
    <section className="panel stack">
      <div className="panel-head"><h2>Katalog produk Shopee</h2><p>Daftar produk dari API Shopee (stok marketplace, bukan stok dashboard).</p></div>
      <DataTable rows={d.shopee_products} csv="katalog-shopee" label="Katalog Shopee" cols={[
        { key: 'name', label: 'Produk', fmt: 'clip' }, { key: 'sku', label: 'SKU' }, { key: 'status', label: 'Status', fmt: 'tag' },
        { key: 'stock', label: 'Stok marketplace', fmt: 'int' },
      ]} />
    </section>
  );
  if (tab === 'gudang') body = (
    <section className="panel stack">
      <div className="panel-head"><h2>Gudang terdaftar di TikTok Shop</h2><p>Gudang pengiriman & retur yang terdaftar di Seller Center.</p></div>
      <DataTable search={false} rows={d.warehouses.map((w) => ({ ...w, utama: w.is_default ? 'Ya' : '' }))} cols={[
        { key: 'name', label: 'Nama' }, { key: 'type', label: 'Jenis', fmt: 'tag' }, { key: 'sub_type', label: 'Sub jenis' },
        { key: 'utama', label: 'Utama' }, { key: 'effect_status', label: 'Status', fmt: 'tag' }, { key: 'city', label: 'Kota' }, { key: 'state', label: 'Provinsi' },
      ]} />
    </section>
  );

  return (
    <>
      <PageHead title="Logistik & Katalog" updated={d.catalog_synced ?? undefined}
        source="API TikTok packages & warehouses · shopee_products · tiktok_products"
        desc="Paket pengiriman TikTok per status, gudang yang terdaftar, dan katalog produk di marketplace. Tidak mengikuti filter tanggal." />
      <section className="kpis">
        <Kpi lead label={`Paket ${latest?.bulan ?? ''}`} cur={latest?.total ?? 0} f="int" note="TikTok Shop" />
        <Kpi label="Produk TikTok" cur={d.tiktok_products.length} f="int" note={`${int(active(d.tiktok_products))} aktif`} />
        <Kpi label="Produk Shopee" cur={d.shopee_products.length} f="int" note={`${int(active(d.shopee_products))} aktif`} />
        <Kpi label="Gudang TikTok" cur={d.warehouses.length} f="int" />
      </section>
      <nav className="tabs" aria-label="Bagian logistik">
        {TABS.map((t) => <Link key={t.id} href={`/gudang/logistik?tab=${t.id}`} aria-current={tab === t.id ? 'page' : undefined}>{t.label}</Link>)}
      </nav>
      {body}
    </>
  );
}
