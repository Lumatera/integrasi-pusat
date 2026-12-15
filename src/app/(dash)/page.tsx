import { redirect } from 'next/navigation';
import { canViewSub, firstHref, getMe } from '@/lib/access';
import { findSub } from '@/lib/modules';
import Link from 'next/link';
import { Kpi } from '@/components/kpi';
import { TrendChart } from '@/components/charts';
import { DataTable } from '@/components/data-table';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { rpc } from '@/lib/db';
import { parseFilters } from '@/lib/filters';
import { dateOnly, dateTime, int, num, pct, rp, safeDiv } from '@/lib/format';

type Agg = Record<string, number> | null;
interface Overview {
  cur: Agg; prev: Agg; daily: Record<string, unknown>[]; by_platform: Record<string, unknown>[];
  health: Record<string, { score: number; date: string; components: Record<string, unknown> }>;
  alerts: { id: number; module: string; severity: string; title: string; created_at: string; link: string | null }[];
  computed_at: string | null;
}

// Ringkasan modul yang tidak masuk mart_overview_daily (CRM/WA, Promosi, Gudang); masing-masing hanya dimuat bila boleh dibuka.
type CrmSum = { cur: { gmv: number; orders: number }; prev: { gmv: number; orders: number } };
type GudangSum = { summary: { stock_value: number; stock_units: number; low_alerts: number; out_of_stock: number }; cur: { unmapped_items: number } };
type Plan = { id: number; name: string; active: boolean; start_date: string; end_date: string; gmv: number; target_gmv: number | null; days_total: number; days_elapsed: number };

const MODULES: { key: string; label: string; href: string }[] = [
  { key: 'total', label: 'Total', href: '/' },
  { key: 'shop', label: 'Shop', href: '/shop' },
  { key: 'live', label: 'Live', href: '/live' },
  { key: 'video', label: 'Video', href: '/video' },
  { key: 'kol', label: 'KOL & Affiliate', href: '/kol' },
  { key: 'ads', label: 'Ads', href: '/ads' },
];

export default async function OverviewPage({ searchParams }: PageProps<'/'>) {
  const me = await getMe();
  if (!me) redirect('/login');
  const ov = findSub('ringkasan', 'overview')!;
  if (!canViewSub(me, ov.mod, ov.sub)) redirect(firstHref(me) ?? '/akses');
  const f = parseFilters(await searchParams);
  let d: Overview;
  try {
    d = await rpc<Overview>('dash_overview', { p_from: f.from, p_to: f.to, p_platform: f.platform });
  } catch (e) {
    return <><PageHead title="Overview" f={f} /><ErrorPanel error={e} /></>;
  }
  const can = (m: string, sub: string) => { const h = findSub(m, sub); return !!h && canViewSub(me, h.mod, h.sub); };
  const args = { p_from: f.from, p_to: f.to, p_platform: f.platform };
  const [crmR, gudangR, plansR] = await Promise.allSettled([
    can('crm', 'ringkasan') ? rpc<CrmSum>('dash_crm', args) : Promise.resolve(null),
    can('gudang', 'ringkasan') ? rpc<GudangSum>('dash_gudang', args) : Promise.resolve(null),
    can('promo', 'campaign') ? rpc<Plan[]>('promo_plan_progress', {}) : Promise.resolve(null),
  ]);
  const crm = crmR.status === 'fulfilled' ? crmR.value : null;
  const gudang = gudangR.status === 'fulfilled' ? gudangR.value : null;
  const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
  const plans = plansR.status === 'fulfilled' && plansR.value
    ? plansR.value.filter((x) => x.active && x.start_date <= today && x.end_date >= today) : null;
  const c = d.cur ?? {}; const p = d.prev ?? {};
  const roas = safeDiv(c.ads_revenue, c.ads_spend); const roasPrev = safeDiv(p.ads_revenue, p.ads_spend);
  const share = safeDiv(c.affiliate_gmv, c.gmv); const sharePrev = safeDiv(p.affiliate_gmv, p.gmv);
  const aov = safeDiv(c.gmv, c.orders); const aovPrev = safeDiv(p.gmv, p.orders);
  return (
    <>
      <PageHead title="Overview" desc="Ringkasan lintas modul. Pembanding = periode sebelumnya dengan panjang yang sama."
        f={f} updated={d.computed_at} source="mart_overview_daily (Shop, Ads, Live, KOL, Video) · WA Commerce · campaign · stok" />

      <section className="kpis" aria-label="KPI utama">
        <Kpi lead label="GMV (gross)" cur={c.gmv} prev={p.gmv} f="rp" />
        <Kpi label="Cancel" cur={c.cancel_amount} prev={p.cancel_amount} f="rp" invert />
        <Kpi label="Refund" cur={c.refund_amount} prev={p.refund_amount} f="rp" invert />
        <Kpi label="Net revenue" cur={c.net_revenue} prev={p.net_revenue} f="rp" />
        <Kpi label="Order" cur={c.orders} prev={p.orders} f="int" />
        <Kpi label="AOV" cur={aov} prev={aovPrev} f="rp" />
        <Kpi label="Spend ads" cur={c.ads_spend} prev={p.ads_spend} f="rp" invert />
        <Kpi label="ROAS" cur={roas} prev={roasPrev} f="ratio" />
        <Kpi label="GMV live" cur={c.live_gmv} prev={p.live_gmv} f="rp" note="host toko saja; halaman Live juga menghitung host affiliate" />
        <Kpi label="GMV affiliate" cur={c.affiliate_gmv} prev={p.affiliate_gmv} f="rp" />
        <Kpi label="Affiliate share" cur={share} prev={sharePrev} f="pct" ratioDelta />
        <Kpi label="Views video" cur={c.video_views} prev={p.video_views} f="int" />
      </section>

      <div className="grid grid-main">
        <section className="panel">
          <div className="panel-head">
            <h2>GMV lintas modul per hari</h2>
            <p>GMV toko vs GMV yang datang dari live, affiliate, dan omzet atribusi iklan</p>
          </div>
          <TrendChart data={d.daily} series={[
            { key: 'gmv', label: 'GMV toko', color: 'var(--s1)' },
            { key: 'live_gmv', label: 'GMV live', color: 'var(--s2)' },
            { key: 'affiliate_gmv', label: 'GMV affiliate', color: 'var(--s3)' },
            { key: 'ads_revenue', label: 'Omzet iklan', color: 'var(--s4)' },
          ]} />
        </section>
        <section className="panel">
          <div className="panel-head">
            <h2>Health score</h2>
            <p>{d.health.total ? `per ${dateOnly(d.health.total.date)}` : 'belum dihitung; terisi otomatis setiap 10 menit'}</p>
          </div>
          <div className="health">
            {MODULES.map((m) => {
              const h = d.health[m.key];
              const s = h ? num(h.score) : null;
              return (
                <Link key={m.key} href={m.href} className="score" style={{ textDecoration: 'none' }}>
                  <span className="small muted">{m.label}</span>
                  <b>{s == null ? '–' : s.toFixed(0)}</b>
                  <span className="bar"><i style={{ width: `${Math.max(0, Math.min(100, s ?? 0))}%` }} /></span>
                </Link>
              );
            })}
          </div>
          <p className="small muted" style={{ marginTop: 10 }}>
            Skor = 60% tren vs rata-rata 7 hari + 40% kualitas (cancel, ROAS, CVR live, porsi affiliate). Bobot total diatur di Settings.
          </p>
        </section>
      </div>

      {crm || gudang || plans ? (
        <section className="panel">
          <div className="panel-head">
            <h2>CRM, Promosi &amp; Gudang</h2>
            <p>Modul di luar GMV marketplace di atas. Penjualan WA mengikuti filter tanggal; stok dan campaign selalu kondisi hari ini.</p>
          </div>
          <div className="health">
            {crm ? (
              <Link href="/crm/ringkasan" className="score" style={{ textDecoration: 'none' }}>
                <span className="small muted">Penjualan WhatsApp</span>
                <b>{rp(crm.cur.gmv, true)}</b>
                <span className="small muted">{int(crm.cur.orders)} pesanan lunas{crm.prev.gmv ? ` · ${num(crm.cur.gmv) >= num(crm.prev.gmv) ? '+' : ''}${pct(safeDiv(num(crm.cur.gmv) - num(crm.prev.gmv), crm.prev.gmv))} vs periode lalu` : ''}</span>
              </Link>
            ) : null}
            {plans ? (plans.length ? plans.map((pl) => {
              const prog = pl.target_gmv ? safeDiv(pl.gmv, pl.target_gmv) : safeDiv(pl.days_elapsed, pl.days_total);
              return (
                <Link key={pl.id} href="/promo/campaign" className="score" style={{ textDecoration: 'none' }}>
                  <span className="small muted">Campaign · {pl.name}</span>
                  <b>{rp(pl.gmv, true)}</b>
                  <span className="bar"><i style={{ width: `${Math.max(0, Math.min(100, (prog ?? 0) * 100))}%` }} /></span>
                  <span className="small muted">{pl.target_gmv ? `${pct(prog)} dari target ${rp(pl.target_gmv, true)}` : `hari ${int(pl.days_elapsed)} dari ${int(pl.days_total)} · target belum diisi`}</span>
                </Link>
              );
            }) : (
              <Link href="/promo/campaign" className="score" style={{ textDecoration: 'none' }}>
                <span className="small muted">Campaign aktif</span>
                <b>0</b>
                <span className="small muted">tidak ada campaign yang berjalan hari ini</span>
              </Link>
            )) : null}
            {gudang ? (
              <>
                <Link href="/gudang" className="score" style={{ textDecoration: 'none' }}>
                  <span className="small muted">Nilai stok (HPP)</span>
                  <b>{rp(gudang.summary.stock_value, true)}</b>
                  <span className="small muted">{int(gudang.summary.stock_units, true)} unit tersedia</span>
                </Link>
                <Link href="/gudang" className="score" style={{ textDecoration: 'none' }}>
                  <span className="small muted">Stok menipis / habis</span>
                  <b>{int(gudang.summary.low_alerts)} / {int(gudang.summary.out_of_stock)}</b>
                  <span className="small muted">{gudang.cur.unmapped_items ? `${int(gudang.cur.unmapped_items)} item pesanan belum terpetakan` : 'semua item pesanan terpetakan'}</span>
                </Link>
              </>
            ) : null}
          </div>
        </section>
      ) : null}

      <div className="grid grid-2">
        <section className="panel">
          <div className="panel-head"><h2>Per platform</h2></div>
          <DataTable search={false} rows={d.by_platform} cols={[
            { key: 'platform', label: 'Platform', fmt: 'platform' },
            { key: 'gmv', label: 'GMV', fmt: 'rp' },
            { key: 'net_revenue', label: 'Net revenue', fmt: 'rp' },
            { key: 'orders', label: 'Order', fmt: 'int' },
            { key: 'ads_spend', label: 'Spend ads', fmt: 'rp' },
            { key: 'ads_revenue', label: 'Omzet iklan', fmt: 'rp' },
          ]} />
        </section>
        <section className="panel">
          <div className="panel-head">
            <h2>Alert aktif</h2>
            <Link href="/decisions" className="small">Buka Decision Center</Link>
          </div>
          {d.alerts.length ? (
            <ul className="stack" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
              {d.alerts.map((a) => (
                <li key={a.id} className="row" style={{ justifyContent: 'space-between', borderBottom: '1px solid var(--line)', paddingBottom: 8 }}>
                  <span><b className={`sev-${a.severity}`}>{a.severity}</b> · {a.title}</span>
                  <span className="small muted">{dateTime(a.created_at)}</span>
                </li>
              ))}
            </ul>
          ) : <div className="empty">Tidak ada alert aktif.</div>}
        </section>
      </div>
    </>
  );
}
