import { requirePage } from '@/lib/access';
import { Kpi } from '@/components/kpi';
import { TrendChart } from '@/components/charts';
import { DataTable } from '@/components/data-table';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { rpc } from '@/lib/db';
import { parseFilters } from '@/lib/filters';
import { dateOnly, dateTime, int, num, pct, rp, safeDiv } from '@/lib/format';
import { diagnose, halves, swings, type Camp, type DayRow } from '@/lib/ads-analytic';
import { rangeDays } from '@/lib/filters';
import Link from 'next/link';

type Agg = Record<string, number> | null;
interface Target { channel: string; budget: number | null; gmv: number | null; orders: number | null; roas_manual: number | null; manual_days: number; imported_days: number }
interface Extra {
  meta_cur: Record<string, number> | null; meta_prev: Record<string, number> | null; meta_daily: Record<string, unknown>[]; meta_campaigns: Record<string, unknown>[];
  meta_by_type?: Record<string, Record<string, number>>;
  targets: Target[]; daily_by_platform: { date: string; platform: string; spend: number; revenue: number; conversions: number }[];
  platform_orders: Record<string, number>; ext_synced_at: string | null; meta_synced_at: string | null;
}
const CH_LABEL: Record<string, string> = { shopee_ads: 'Shopee', tiktok_ads: 'TikTok', meta_cpas: 'Meta CPAS', meta_wa: 'Meta WhatsApp' };
// Meta dipisah per jenis iklan (0127): CPAS = katalog → marketplace, WhatsApp = CTWA (Sales/Leads).
const CH_TARGET: Record<string, string> = { shopee_ads: 'shopee', tiktok_ads: 'tiktok', meta_cpas: 'meta_cpas', meta_wa: 'meta_wa' };
interface Ads { cur: Agg; prev: Agg; daily: Record<string, unknown>[]; by_platform: Record<string, unknown>[]; campaigns: Record<string, unknown>[]; computed_at: string | null }

export default async function AdsPage({ searchParams }: PageProps<'/ads'>) {
  await requirePage('ads', 'performa');
  const f = parseFilters(await searchParams);
  let d: Ads; let x: Extra;
  try {
    [d, x] = await Promise.all([
      rpc<Ads>('dash_ads', { p_from: f.from, p_to: f.to, p_platform: f.platform }),
      rpc<Extra>('dash_ads_extra', { p_from: f.from, p_to: f.to, p_platform: f.platform }),
    ]);
  } catch (e) {
    return <><PageHead title="Ads" f={f} /><ErrorPanel error={e} /></>;
  }
  const c = d.cur ?? {}; const p = d.prev ?? {};
  const daily = d.daily.map((r): Record<string, unknown> => ({ ...r, roas: safeDiv(r.revenue, r.spend) }));
  // Anomali: hari dengan spend > 1,5x rata-rata harian rentang ini
  const avgSpend = daily.length ? daily.reduce((s, r) => s + num(r.spend), 0) / daily.length : 0;
  const anomalies = daily.filter((r) => avgSpend > 0 && num(r.spend) > 1.5 * avgSpend);
  const nDays = rangeDays(f);

  // Per kanal (Shopee & TikTok dari API Integrasi, Meta dari API Meta langsung)
  const mt = x.meta_by_type ?? {};
  const chRows = [
    ...d.by_platform.map((r) => ({ key: String(r.platform), spend: num(r.spend), revenue: num(r.revenue), orders: num(x.platform_orders[String(r.platform)]) })),
    ...(['cpas', 'wa'] as const).filter((t) => mt[t]).map((t) => ({ key: `meta_${t}`, spend: num(mt[t].spend), revenue: num(mt[t].gmv), orders: num(mt[t].orders) })),
  ];
  const totSpend = chRows.reduce((t, r) => t + r.spend, 0);
  const channels = chRows.map((r) => {
    const t = x.targets.find((y) => y.channel === CH_TARGET[r.key]);
    const covered = t ? t.manual_days + t.imported_days : 0;
    const full = !!t && covered >= nDays;
    const tRoas = t ? (t.roas_manual ?? safeDiv(t.gmv, t.budget)) : null;
    return {
      platform: r.key, kanal: CH_LABEL[r.key] ?? r.key, spend: r.spend, share: safeDiv(r.spend, totSpend), revenue: r.revenue,
      roas: safeDiv(r.revenue, r.spend), orders: r.orders || null, cpo: r.orders ? r.spend / r.orders : null,
      t_spend: t?.budget ?? null, t_gmv: t?.gmv ?? null, t_roas: tRoas, t_orders: t?.orders ?? null,
      ach_gmv: full ? safeDiv(r.revenue, t?.gmv) : null, ach_spend: full ? safeDiv(r.spend, t?.budget) : null,
      cakupan: t ? `${covered} dari ${nDays} hari` : 'Belum ada target',
    };
  });
  const total = { spend: totSpend, revenue: channels.reduce((t, r) => t + r.revenue, 0), orders: channels.reduce((t, r) => t + num(r.orders), 0) };

  // Analisa harian gabungan semua kanal
  const dayMap = new Map<string, DayRow>();
  for (const r of x.daily_by_platform) {
    const k = String(r.date).slice(0, 10);
    const cur = dayMap.get(k) ?? { date: k, spend: 0, revenue: 0, byChannel: {} };
    cur.spend += num(r.spend); cur.revenue += num(r.revenue); cur.byChannel[CH_LABEL[r.platform] ?? r.platform] = num(r.revenue);
    dayMap.set(k, cur);
  }
  const days = [...dayMap.values()].sort((a, b) => a.date.localeCompare(b.date));
  const half = halves(days);
  const sw = swings(days);
  const best = days.filter((r) => r.spend > 0).map((r) => ({ ...r, roas: r.revenue / r.spend })).sort((a, b) => b.roas - a.roas)[0];
  const peak = [...days].sort((a, b) => b.revenue - a.revenue)[0];
  const camps: Camp[] = [...d.campaigns, ...x.meta_campaigns].map((c) => ({
    platform: String(c.platform), campaign_id: String(c.campaign_id), campaign_name: (c.campaign_name as string) ?? null,
    spend: num(c.spend), revenue: num(c.revenue), clicks: num(c.clicks), impressions: num(c.impressions), conversions: num(c.conversions),
  }));
  const roasRef: Record<string, number | null> = {};
  for (const ch of channels) roasRef[ch.platform] = ch.t_roas ?? ch.roas;
  const diag = diagnose(camps, roasRef);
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
          Anomali spend: {anomalies.map((a) => dateOnly(a.date)).join(', ')} (spend lebih dari 1,5x rata-rata harian rentang ini).
        </div>
      ) : null}
      <section className="panel stack">
        <div className="panel-head">
          <h2>Per kanal dan target</h2>
          <p>KPI di atas = iklan marketplace (Shopee + TikTok). Tabel ini menambahkan Meta Ads (Facebook & Instagram) dari API Meta langsung. Pencapaian hanya dihitung bila target tersedia untuk seluruh rentang. <Link href="/ads/target">Atur target</Link></p>
        </div>
        <div className="kpis">
          <Kpi lead label="Spend semua kanal" cur={total.spend} f="rp" />
          <Kpi label="GMV iklan semua kanal" cur={total.revenue} f="rp" />
          <Kpi label="Blended ROAS" cur={safeDiv(total.revenue, total.spend)} f="ratio" />
          <Kpi label="Spend per order" cur={safeDiv(total.spend, total.orders)} f="rp" note={`${int(total.orders)} order`} />
        </div>
        <DataTable search={false} rows={channels} initialSort={{ key: 'spend' }} cols={[
          { key: 'kanal', label: 'Kanal' },
          { key: 'spend', label: 'Spend', fmt: 'rp' },
          { key: 'share', label: 'Porsi spend', fmt: 'pct' },
          { key: 'revenue', label: 'GMV iklan', fmt: 'rp' },
          { key: 'roas', label: 'ROAS', fmt: 'ratio' },
          { key: 'orders', label: 'Order', fmt: 'int' },
          { key: 'cpo', label: 'Spend/order', fmt: 'rp' },
          { key: 't_spend', label: 'Target spend', fmt: 'rp' },
          { key: 't_gmv', label: 'Target GMV', fmt: 'rp' },
          { key: 't_roas', label: 'Target ROAS', fmt: 'ratio' },
          { key: 'ach_gmv', label: 'Capaian GMV', fmt: 'pct' },
          { key: 'cakupan', label: 'Cakupan target' },
        ]} />
        <p className="small muted">
          {x.meta_synced_at ? <>Meta ditarik dari API Meta tiap jam, terakhir {dateTime(x.meta_synced_at)}. </> : null}
          Target dari menu Target Ads (isian leader per bulan).
        </p>
      </section>
      <section className="panel stack">
        <div className="panel-head"><h2>Analisa</h2><p>Gabungan semua kanal (termasuk Meta bila filter Semua platform)</p></div>
        {half && half.change != null ? (
          <div className={`notice${half.change < -0.1 ? '' : ''}`} role="status">
            Rata-rata GMV iklan harian {half.change >= 0 ? 'naik' : 'turun'} <b>{pct(Math.abs(half.change))}</b> di paruh akhir
            ({dateOnly(half.secondFrom)} dst., {rp(half.secondAvg, true)}/hari) dibanding paruh awal (s.d. {dateOnly(half.firstTo)}, {rp(half.firstAvg, true)}/hari).
          </div>
        ) : null}
        <div className="kpis">
          {best ? <Kpi label="ROAS harian tertinggi" cur={best.roas} f="ratio" note={`${dateOnly(best.date)} · GMV ${rp(best.revenue, true)}`} /> : null}
          {peak ? <Kpi label="GMV iklan tertinggi" cur={peak.revenue} f="rp" note={dateOnly(peak.date)} /> : null}
          <Kpi label="Rata-rata spend / hari" cur={days.length ? total.spend / days.length : null} f="rp" />
          <Kpi label="Rata-rata GMV / hari" cur={days.length ? total.revenue / days.length : null} f="rp" />
        </div>
        <div className="grid grid-2">
          <div className="stack">
            <h3>Lonjakan harian terbesar</h3>
            <DataTable search={false} rows={sw.spikes} cols={[
              { key: 'date', label: 'Tanggal', fmt: 'date' },
              { key: 'revenue', label: 'GMV', fmt: 'rp' },
              { key: 'delta', label: 'Naik', fmt: 'rp' },
              { key: 'pct', label: '%', fmt: 'pct' },
              { key: 'channel', label: 'Kanal penyumbang' },
            ]} />
          </div>
          <div className="stack">
            <h3>Penurunan harian terdalam</h3>
            <DataTable search={false} rows={sw.drops} cols={[
              { key: 'date', label: 'Tanggal', fmt: 'date' },
              { key: 'revenue', label: 'GMV', fmt: 'rp' },
              { key: 'delta', label: 'Turun', fmt: 'rp' },
              { key: 'pct', label: '%', fmt: 'pct' },
              { key: 'channel', label: 'Kanal penyumbang' },
            ]} />
          </div>
        </div>
        <h3>Diagnosa per kampanye</h3>
        <p className="small muted">Acuan ROAS: target ROAS kanal bila ada, selain itu ROAS rata-rata kanal di rentang ini.</p>
        <DataTable rows={diag} initialSort={{ key: 'spend' }} cols={[
          { key: 'platform', label: 'Kanal', fmt: 'platform' },
          { key: 'campaign_name', label: 'Kampanye', fmt: 'clip' },
          { key: 'spend', label: 'Spend', fmt: 'rp' },
          { key: 'revenue', label: 'GMV', fmt: 'rp' },
          { key: 'roas', label: 'ROAS', fmt: 'ratio' },
          { key: 'ctr', label: 'CTR', fmt: 'pct' },
          { key: 'clicks', label: 'Klik', fmt: 'int' },
          { key: 'cpc', label: 'CPC', fmt: 'rp' },
          { key: 'status', label: 'Diagnosa', fmt: 'tag' },
          { key: 'action', label: 'Saran aksi' },
        ]} />
      </section>
      <div className="grid grid-2">
        <section className="panel">
          <div className="panel-head"><h2>Spend vs omzet per hari</h2></div>
          <TrendChart data={daily} kind="bar" series={[
            { key: 'revenue', label: 'Omzet', color: 'var(--s1)' },
            { key: 'spend', label: 'Spend', color: 'var(--s4)' },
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
