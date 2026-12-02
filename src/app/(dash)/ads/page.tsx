import { requirePage } from '@/lib/access';
import { Kpi } from '@/components/kpi';
import { TrendChart } from '@/components/charts';
import { DataTable } from '@/components/data-table';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { rpc } from '@/lib/db';
import { parseFilters } from '@/lib/filters';
import { num, safeDiv } from '@/lib/format';

type Agg = Record<string, number> | null;
interface Ads { cur: Agg; prev: Agg; daily: Record<string, unknown>[]; by_platform: Record<string, unknown>[]; campaigns: Record<string, unknown>[]; computed_at: string | null }

export default async function AdsPage({ searchParams }: PageProps<'/ads'>) {
  await requirePage('ads', 'performa');
  const f = parseFilters(await searchParams);
  let d: Ads;
  try {
    d = await rpc<Ads>('dash_ads', { p_from: f.from, p_to: f.to, p_platform: f.platform });
  } catch (e) {
    return <><PageHead title="Ads" f={f} /><ErrorPanel error={e} /></>;
  }
  const c = d.cur ?? {}; const p = d.prev ?? {};
  const daily = d.daily.map((r): Record<string, unknown> => ({ ...r, roas: safeDiv(r.revenue, r.spend) }));
  // Anomali: hari dengan spend > 1,5x rata-rata harian rentang ini
  const avgSpend = daily.length ? daily.reduce((s, r) => s + num(r.spend), 0) / daily.length : 0;
  const anomalies = daily.filter((r) => avgSpend > 0 && num(r.spend) > 1.5 * avgSpend);
  return (
    <>
      <PageHead title="Ads" desc="Shopee Ads (level toko) dan TikTok Ads per kampanye: kampanye reguler + GMV Max. Omzet GMV Max = gross revenue sesuai definisi TikTok."
        f={f} updated={d.computed_at} source="shopee ads get_all_cpc_ads_daily_performance · tiktok report/integrated/get + gmv_max/report/get → ads_campaign_daily" />
      <section className="kpis">
        <Kpi lead label="Spend" cur={c.spend} prev={p.spend} f="rp" invert />
        <Kpi label="Omzet atribusi" cur={c.revenue} prev={p.revenue} f="rp" />
        <Kpi label="ROAS" cur={safeDiv(c.revenue, c.spend)} prev={safeDiv(p.revenue, p.spend)} f="ratio" />
        <Kpi label="Klik" cur={c.clicks} prev={p.clicks} f="int" />
        <Kpi label="CTR" cur={safeDiv(c.clicks, c.impressions)} prev={safeDiv(p.clicks, p.impressions)} f="pct" ratioDelta />
        <Kpi label="CPC" cur={safeDiv(c.spend, c.clicks)} prev={safeDiv(p.spend, p.clicks)} f="rp" invert />
        <Kpi label="Order dari iklan" cur={c.conversions} prev={p.conversions} f="int" note="Shopee broad order + GMV Max orders" />
      </section>
      {anomalies.length ? (
        <div className="notice">
          Anomali spend: {anomalies.map((a) => String(a.date)).join(', ')} (spend lebih dari 1,5x rata-rata harian rentang ini).
        </div>
      ) : null}
      <div className="grid grid-2">
        <section className="panel">
          <div className="panel-head"><h2>Spend vs omzet per hari</h2></div>
          <TrendChart data={daily} kind="bar" series={[
            { key: 'spend', label: 'Spend', color: 'var(--neg)' },
            { key: 'revenue', label: 'Omzet', color: 'var(--ink)' },
          ]} />
        </section>
        <section className="panel">
          <div className="panel-head"><h2>Per platform</h2></div>
          <DataTable search={false} rows={d.by_platform.map((r): Record<string, unknown> => ({ ...r, roas: safeDiv(r.revenue, r.spend), ctr: safeDiv(r.clicks, r.impressions) }))} cols={[
            { key: 'platform', label: 'Platform', fmt: 'platform' },
            { key: 'spend', label: 'Spend', fmt: 'rp' },
            { key: 'revenue', label: 'Omzet', fmt: 'rp' },
            { key: 'roas', label: 'ROAS', fmt: 'ratio' },
            { key: 'clicks', label: 'Klik', fmt: 'int' },
            { key: 'ctr', label: 'CTR', fmt: 'pct' },
          ]} />
        </section>
      </div>
      <section className="panel">
        <div className="panel-head"><h2>Kampanye</h2><p>Shopee Ads ditampilkan sebagai satu baris level toko</p></div>
        <DataTable rows={d.campaigns} initialSort={{ key: 'spend' }} cols={[
          { key: 'platform', label: 'Platform', fmt: 'platform' },
          { key: 'campaign_name', label: 'Kampanye', fmt: 'clip' },
          { key: 'campaign_id', label: 'ID' },
          { key: 'spend', label: 'Spend', fmt: 'rp' },
          { key: 'revenue', label: 'Omzet', fmt: 'rp' },
          { key: 'roas', label: 'ROAS', fmt: 'ratio' },
          { key: 'clicks', label: 'Klik', fmt: 'int' },
          { key: 'ctr', label: 'CTR', fmt: 'pct' },
          { key: 'cpc', label: 'CPC', fmt: 'rp' },
          { key: 'conversions', label: 'Konversi', fmt: 'int' },
          { key: 'days', label: 'Hari aktif', fmt: 'int' },
        ]} />
      </section>
    </>
  );
}
