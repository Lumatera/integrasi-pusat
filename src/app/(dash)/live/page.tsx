import { requireSession } from '@/lib/auth';
import { Kpi } from '@/components/kpi';
import { TrendChart } from '@/components/charts';
import { DataTable } from '@/components/data-table';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { rpc } from '@/lib/db';
import { parseFilters } from '@/lib/filters';
import { safeDiv } from '@/lib/format';
import Link from 'next/link';

type Agg = Record<string, number> | null;
interface Live { cur: Agg; prev: Agg; by_host: Record<string, unknown>[]; daily: Record<string, unknown>[]; by_hour: Record<string, unknown>[]; sessions: Record<string, unknown>[]; computed_at: string | null }

const HOSTS = [
  { id: 'toko', label: 'Akun toko' },
  { id: 'affiliate', label: 'Kreator affiliate' },
  { id: 'all', label: 'Semua' },
] as const;
type Host = (typeof HOSTS)[number]['id'];

export default async function LivePage({ searchParams }: PageProps<'/live'>) {
  await requireSession();
  const sp = await searchParams;
  const f = parseFilters(sp);
  const hostParam = Array.isArray(sp.host) ? sp.host[0] : sp.host;
  const host: Host = HOSTS.some((h) => h.id === hostParam) ? (hostParam as Host) : 'toko';
  const hostHref = (id: Host) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(sp)) { const x = Array.isArray(v) ? v[0] : v; if (x && k !== 'host') qs.set(k, x); }
    if (id !== 'toko') qs.set('host', id);
    const q = qs.toString();
    return q ? `/live?${q}` : '/live';
  };
  let d: Live;
  try {
    d = await rpc<Live>('dash_live_host', { p_from: f.from, p_to: f.to, p_platform: f.platform, p_host: host });
  } catch (e) {
    return <><PageHead title="Live Commerce" f={f} /><ErrorPanel error={e} /></>;
  }
  const c = d.cur ?? {}; const p = d.prev ?? {};
  const hours = Array.from({ length: 24 }, (_, h) => {
    const r = d.by_hour.find((x) => Number(x.hour) === h);
    return { hour: `${String(h).padStart(2, '0')}:00`, gmv_per_session: r ? Number(r.gmv_per_session) : 0, sessions: r ? Number(r.sessions) : 0 };
  });
  return (
    <>
      <PageHead title="Live Commerce" desc="Sesi live Shopee dan TikTok Shop. TikTok mencatat GMV sesi akun toko dalam USD; dashboard mengonversinya ke rupiah dengan GMV live harian TikTok (IDR), jadi total per hari sama dengan Seller Center."
        f={f} updated={d.computed_at} source="shopee livestream get_session_list/metric · tiktok analytics live sessions + live overview harian → live_sessions" />
      <nav className="seg" aria-label="Jenis host">
        {HOSTS.map((h) => <Link key={h.id} href={hostHref(h.id)} aria-current={host === h.id ? 'true' : undefined}>{h.label}</Link>)}
      </nav>
      <section className="kpis">
        <Kpi lead label="GMV live" cur={c.gmv} prev={p.gmv} f="rp" />
        <Kpi label="Sesi" cur={c.sessions} prev={p.sessions} f="int" />
        <Kpi label="Order" cur={c.orders} prev={p.orders} f="int" />
        <Kpi label="Viewers" cur={c.viewers} prev={p.viewers} f="int" />
        <Kpi label="Live CVR" cur={c.cvr} prev={p.cvr} f="pct" ratioDelta note="order / viewers" />
        <Kpi label="GMV per sesi" cur={safeDiv(c.gmv, c.sessions)} prev={safeDiv(p.gmv, p.sessions)} f="rp" />
        <Kpi label="GMV per jam live" cur={safeDiv(c.gmv, (c.duration_min ?? 0) / 60)} prev={safeDiv(p.gmv, (p.duration_min ?? 0) / 60)} f="rp" />
      </section>
      <div className="grid grid-2">
        <section className="panel">
          <div className="panel-head"><h2>GMV live per hari</h2></div>
          <TrendChart data={d.daily} kind="bar" series={[{ key: 'gmv', label: 'GMV', color: 'var(--accent)' }]} />
        </section>
        <section className="panel">
          <div className="panel-head"><h2>Jam terbaik</h2><p>Rata-rata GMV per sesi menurut jam mulai (WIB)</p></div>
          <TrendChart data={hours} x="hour" kind="bar" series={[{ key: 'gmv_per_session', label: 'GMV per sesi', color: 'var(--ink)' }]} />
        </section>
      </div>
      <section className="panel">
        <div className="panel-head"><h2>Per jenis host</h2><p>Semua sesi di periode ini. Sesi kreator affiliate tanpa penjualan memang tercatat GMV 0 oleh TikTok.</p></div>
        <DataTable rows={d.by_host} initialSort={{ key: 'gmv' }} cols={[
          { key: 'platform', label: 'Platform', fmt: 'platform' },
          { key: 'host_type', label: 'Jenis host' },
          { key: 'sessions', label: 'Sesi', fmt: 'int' },
          { key: 'sessions_with_sales', label: 'Sesi dengan penjualan', fmt: 'int' },
          { key: 'gmv', label: 'GMV', fmt: 'rp' },
          { key: 'orders', label: 'Order', fmt: 'int' },
          { key: 'viewers', label: 'Viewers', fmt: 'int' },
        ]} />
      </section>
      <section className="panel">
        <div className="panel-head"><h2>Daftar sesi</h2><p>Maksimal 300 sesi dengan GMV tertinggi</p></div>
        <DataTable rows={d.sessions} initialSort={{ key: 'gmv' }} cols={[
          { key: 'platform', label: 'Platform', fmt: 'platform' },
          { key: 'start_time', label: 'Mulai', fmt: 'datetime' },
          { key: 'title', label: 'Judul', fmt: 'clip' },
          { key: 'host', label: 'Host' },
          { key: 'host_type', label: 'Jenis' },
          { key: 'duration_min', label: 'Durasi (menit)', fmt: 'int' },
          { key: 'gmv', label: 'GMV', fmt: 'rp' },
          { key: 'orders', label: 'Order', fmt: 'int' },
          { key: 'viewers', label: 'Viewers', fmt: 'int' },
          { key: 'peak_viewers', label: 'Puncak', fmt: 'int' },
          { key: 'conversion_rate', label: 'CVR', fmt: 'pct' },
          { key: 'likes', label: 'Likes', fmt: 'int' },
        ]} />
      </section>
    </>
  );
}
