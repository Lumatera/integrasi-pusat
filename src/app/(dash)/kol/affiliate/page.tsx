import { requirePage } from '@/lib/access';
import { Kpi } from '@/components/kpi';
import { DataTable } from '@/components/data-table';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { rpc } from '@/lib/db';
import { parseFilters } from '@/lib/filters';

type Row = Record<string, unknown>;

export default async function AffiliateListPage({ searchParams }: PageProps<'/kol/affiliate'>) {
  await requirePage('kol', 'affiliate');
  const sp = await searchParams;
  const f = parseFilters(sp);
  let rows: Row[];
  try { rows = await rpc<Row[]>('dash_kol_affiliates', { p_from: f.from, p_to: f.to, p_platform: f.platform }); }
  catch (e) { return <><PageHead title="Daftar Affiliate" f={f} /><ErrorPanel error={e} /></>; }
  const keep = new URLSearchParams(Object.fromEntries(Object.entries(sp).filter(([, v]) => typeof v === 'string')) as Record<string, string>);
  const list = rows.map((r) => {
    const q = new URLSearchParams(keep); q.set('platform_kreator', String(r.platform)); q.set('kreator', String(r.creator));
    return { ...r, href: `/kol/affiliate/detail?${q}`, crm: r.in_crm ? 'Ya' : '' };
  });
  const gmv = rows.reduce((s, r) => s + Number(r.gmv ?? 0), 0);
  const fresh = rows.filter((r) => r.gmv_prev == null || Number(r.gmv_prev) === 0).length;
  return (
    <>
      <PageHead title="Daftar Affiliate" desc="Kreator affiliate yang menghasilkan penjualan di rentang terpilih (maksimal 500 teratas). Klik nama kreator untuk melihat detailnya."
        f={f} source="kol_affiliate_orders (TikTok affiliate orders + Shopee conversion report)" />
      <section className="kpis">
        <Kpi lead label="Kreator dengan penjualan" cur={rows.length} f="int" note={rows.length >= 500 ? 'ditampilkan 500 teratas' : undefined} />
        <Kpi label="GMV affiliate" cur={gmv} f="rp" />
        <Kpi label="Kreator baru di periode ini" cur={fresh} f="int" note="tanpa penjualan di periode sebelumnya" />
        <Kpi label="Terdaftar di CRM KOL" cur={rows.filter((r) => r.in_crm).length} f="int" />
      </section>
      <section className="panel">
        <DataTable rows={list} initialSort={{ key: 'gmv' }} cols={[
          { key: 'platform', label: 'Platform', fmt: 'platform' },
          { key: 'creator', label: 'Kreator', link: 'href' },
          { key: 'creator_name', label: 'Nama', fmt: 'clip' },
          { key: 'gmv', label: 'GMV', fmt: 'rp' },
          { key: 'orders', label: 'Order', fmt: 'int' },
          { key: 'units', label: 'Unit', fmt: 'int' },
          { key: 'commission', label: 'Komisi', fmt: 'rp' },
          { key: 'gmv_prev', label: 'GMV periode lalu', fmt: 'rp' },
          { key: 'growth', label: 'Growth', fmt: 'pct' },
          { key: 'main_source', label: 'Sumber utama', fmt: 'tag' },
          { key: 'last_order', label: 'Order terakhir', fmt: 'date' },
          { key: 'crm', label: 'CRM' },
        ]} />
      </section>
    </>
  );
}
