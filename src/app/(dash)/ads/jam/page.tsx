import { validIso } from '@/lib/filters';
import Link from 'next/link';
import { requirePage } from '@/lib/access';
import { Kpi } from '@/components/kpi';
import { TrendChart } from '@/components/charts';
import { DataTable } from '@/components/data-table';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { rpc } from '@/lib/db';
import { dateOnly, num, safeDiv } from '@/lib/format';

type Row = Record<string, unknown>;
interface Data { date: string | null; dates: string[]; hours: Row[]; ads: Row[] }

export default async function ShopeeAdsHourlyPage({ searchParams }: PageProps<'/ads/jam'>) {
  await requirePage('ads', 'jam');
  const sp = await searchParams;
  const tgl = typeof sp.tanggal === 'string' && validIso(sp.tanggal) ? sp.tanggal : null;
  let d: Data;
  try { d = await rpc<Data>('dash_shopee_ads_hourly', { p_date: tgl }); }
  catch (e) { return <><PageHead title="Iklan Shopee per Jam" /><ErrorPanel error={e} /></>; }

  const sum = (k: string) => d.hours.reduce((t, r) => t + num(r[k]), 0);
  const spend = sum('expense'); const broad = sum('broad_gmv'); const direct = sum('direct_gmv');
  const hours = d.hours.map((h) => ({ ...h, jam: `${String(h.hour).padStart(2, '0')}:00` }));
  const ads = d.ads.map((a) => ({ ...a, roas: safeDiv(a.broad_gmv, a.expense), puncak: a.peak_hour == null ? null : `${String(a.peak_hour).padStart(2, '0')}:00` }));

  return (
    <>
      <PageHead title="Iklan Shopee per Jam" updated={undefined}
        source="Shopee Ads API: get_all_cpc_ads_hourly_performance (toko) · get_product_campaign_hourly_performance (per iklan)"
        desc={`Biaya dan hasil iklan Shopee per jam untuk ${d.date ? dateOnly(d.date) : '–'} (WIB). Dipakai untuk mencari jam iklan paling efisien.`} />
      <nav className="tabs" aria-label="Pilih tanggal">
        {d.dates.slice(0, 14).map((k) => <Link key={k} href={`/ads/jam?tanggal=${k}`} aria-current={k === d.date ? 'page' : undefined}>{dateOnly(k)}</Link>)}
      </nav>
      <section className="kpis">
        <Kpi lead label="Biaya iklan" cur={spend} f="rp" note={`${d.hours.length} jam tercatat`} />
        <Kpi label="GMV broad" cur={broad} f="rp" note="termasuk produk lain di toko" />
        <Kpi label="GMV direct" cur={direct} f="rp" note="produk yang diiklankan" />
        <Kpi label="ROAS broad" cur={safeDiv(broad, spend)} f="ratio" />
        <Kpi label="Order broad" cur={sum('broad_orders')} f="int" />
        <Kpi label="Klik" cur={sum('clicks')} f="int" note={`CTR ${((safeDiv(sum('clicks'), sum('impressions')) ?? 0) * 100).toFixed(2)}%`} />
      </section>
      <section className="panel stack">
        <div className="panel-head"><h2>Biaya vs GMV per jam</h2></div>
        <TrendChart data={hours} x="jam" kind="bar" series={[
          { key: 'expense', label: 'Biaya', color: 'var(--s4)' },
          { key: 'broad_gmv', label: 'GMV broad', color: 'var(--shopee)' },
        ]} />
        <DataTable search={false} rows={hours} csv={`iklan-shopee-jam-${d.date}`} label="Per jam" cols={[
          { key: 'jam', label: 'Jam' }, { key: 'expense', label: 'Biaya', fmt: 'rp' }, { key: 'impressions', label: 'Impresi', fmt: 'int' },
          { key: 'clicks', label: 'Klik', fmt: 'int' }, { key: 'ctr', label: 'CTR', fmt: 'pct' }, { key: 'broad_gmv', label: 'GMV broad', fmt: 'rp' },
          { key: 'direct_gmv', label: 'GMV direct', fmt: 'rp' }, { key: 'broad_orders', label: 'Order', fmt: 'int' }, { key: 'broad_roas', label: 'ROAS', fmt: 'ratio' },
        ]} />
      </section>
      <section className="panel stack">
        <div className="panel-head"><h2>Per iklan</h2><p>Total hari itu per iklan produk, dengan jam biaya terbesar.</p></div>
        <DataTable rows={ads} csv={`iklan-shopee-per-iklan-${d.date}`} label="Per iklan" initialSort={{ key: 'expense' }} empty="Belum ada data per iklan untuk tanggal ini." cols={[
          { key: 'ad_name', label: 'Iklan', fmt: 'clip' }, { key: 'ad_type', label: 'Jenis' }, { key: 'expense', label: 'Biaya', fmt: 'rp' },
          { key: 'clicks', label: 'Klik', fmt: 'int' }, { key: 'broad_gmv', label: 'GMV broad', fmt: 'rp' }, { key: 'direct_gmv', label: 'GMV direct', fmt: 'rp' },
          { key: 'broad_orders', label: 'Order', fmt: 'int' }, { key: 'roas', label: 'ROAS', fmt: 'ratio' }, { key: 'puncak', label: 'Jam biaya terbesar' },
        ]} />
      </section>
    </>
  );
}
