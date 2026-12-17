import Link from 'next/link';
import { canEditModule, requirePage } from '@/lib/access';
import { Kpi } from '@/components/kpi';
import { TrendChart } from '@/components/charts';
import { DataTable } from '@/components/data-table';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { rpc } from '@/lib/db';
import { parseFilters } from '@/lib/filters';
import { pct, safeDiv } from '@/lib/format';
import { divisionTargets, monthLabel, monthOf } from './_lib/data';

type Agg = Record<string, number> | null;
interface Live { cur: Agg; prev: Agg; daily: Record<string, unknown>[]; by_hour: Record<string, unknown>[]; sessions: Record<string, unknown>[]; computed_at: string | null }

export default async function LivePage({ searchParams }: PageProps<'/live'>) {
  const me = await requirePage('live', 'dashboard');
  const f = parseFilters(await searchParams);
  let d: Live; let tg: Awaited<ReturnType<typeof divisionTargets>>;
  const tMonth = monthOf(f.to);
  try {
    // Hanya live akun toko. Sesi live kreator affiliate ada di tab KOL & Affiliate.
    // Target divisi mengikuti bulan tanggal akhir filter (sama dengan Performa Host), tidak diprorata.
    [d, tg] = await Promise.all([
      rpc<Live>('dash_live_host', { p_from: f.from, p_to: f.to, p_platform: f.platform, p_host: 'toko' }),
      divisionTargets(tMonth),
    ]);
  } catch (e) {
    return <><PageHead title="Live Commerce" f={f} /><ErrorPanel error={e} /></>;
  }
  const c = d.cur ?? {}; const p = d.prev ?? {};
  const sumDaily = (k: string) => d.daily.reduce((s, r) => s + Number(r[k] ?? 0), 0);
  const gmvTT = sumDaily('gmv_tiktok'); const gmvSP = sumDaily('gmv_shopee');
  const showTT = f.platform !== 'shopee'; const showSP = f.platform !== 'tiktok_shop';
  const tDiv = f.platform === 'all' ? tg.total : showTT ? tg.tiktok : tg.shopee;
  const capai = (v: number, t: number | null) => (t ? `capaian ${pct(v / t)}` : 'belum diisi');
  const lintas = monthOf(f.from) !== tMonth ? ' · rentang lintas bulan' : '';
  const hours = Array.from({ length: 24 }, (_, h) => {
    const r = d.by_hour.find((x) => Number(x.hour) === h);
    return {
      hour: `${String(h).padStart(2, '0')}:00`, sessions: r ? Number(r.sessions) : 0,
      gmv_ps_tiktok: r?.gmv_ps_tiktok != null ? Number(r.gmv_ps_tiktok) : 0, gmv_ps_shopee: r?.gmv_ps_shopee != null ? Number(r.gmv_ps_shopee) : 0,
    };
  });
  return (
    <>
      <PageHead title="Live Commerce" bare />
      <section className="kpis">
        <Kpi lead label="GMV live" cur={c.gmv} prev={p.gmv} f="rp" />
        <Kpi label="Sesi" cur={c.sessions} prev={p.sessions} f="int" />
        <Kpi label="Order" cur={c.orders} prev={p.orders} f="int" />
        <Kpi label="Viewers" cur={c.viewers} prev={p.viewers} f="int" />
        <Kpi label="Live CVR" cur={c.cvr} prev={p.cvr} f="pct" ratioDelta note="order / viewers" />
        <Kpi label="GMV per sesi" cur={safeDiv(c.gmv, c.sessions)} prev={safeDiv(p.gmv, p.sessions)} f="rp" />
        <Kpi label="GMV per jam live" cur={safeDiv(c.gmv, (c.duration_min ?? 0) / 60)} prev={safeDiv(p.gmv, (p.duration_min ?? 0) / 60)} f="rp" />
      </section>
      <section className="panel stack">
        <div className="panel-head"><h2>Target divisi {monthLabel(tMonth)}</h2><p>Target bulanan penuh dari bulan tanggal akhir filter{lintas}</p></div>
        {tg.total == null ? (
          <p className="small muted">Target divisi bulan ini belum diisi.{canEditModule(me, 'live') ? <> <Link href={`/live/pengaturan?bulan=${tMonth}&tab=target`}>Isi di Pengaturan Live</Link>.</> : null}</p>
        ) : (
          <div className="kpis">
            <Kpi lead label={f.platform === 'all' ? 'Target divisi' : `Target ${showTT ? 'TikTok' : 'Shopee'}`} cur={tDiv} f="rp" note={capai(Number(c.gmv ?? 0), tDiv)} />
            <Kpi label="Sisa ke target" cur={tDiv == null ? null : Math.max(0, tDiv - Number(c.gmv ?? 0))} f="rp" note={tDiv != null && Number(c.gmv ?? 0) >= tDiv ? 'target tercapai' : 'target − GMV live'} />
            {f.platform === 'all' && showTT ? <Kpi label="Target TikTok" cur={tg.tiktok} f="rp" note={capai(gmvTT, tg.tiktok)} /> : null}
            {f.platform === 'all' && showSP ? <Kpi label="Target Shopee" cur={tg.shopee} f="rp" note={capai(gmvSP, tg.shopee)} /> : null}
          </div>
        )}
      </section>
      <div className="grid grid-2">
        <section className="panel">
          <div className="panel-head"><h2>GMV live per hari</h2></div>
          <TrendChart data={d.daily} kind="bar" series={[{ key: 'gmv_tiktok', label: 'TikTok', color: 'var(--tiktok)' }, { key: 'gmv_shopee', label: 'Shopee', color: 'var(--shopee)' }]} />
        </section>
        <section className="panel">
          <div className="panel-head"><h2>Jam terbaik</h2><p>Rata-rata GMV per sesi menurut jam mulai (WIB), TikTok dan Shopee terpisah. Arahkan kursor untuk melihat jumlah sesinya.</p></div>
          <TrendChart data={hours} x="hour" kind="bar" xInterval={2}
            series={[{ key: 'gmv_ps_tiktok', label: 'TikTok, GMV per sesi', color: 'var(--tiktok)' }, { key: 'gmv_ps_shopee', label: 'Shopee, GMV per sesi', color: 'var(--shopee)' }]}
            hint={{ key: 'sessions', label: 'Jumlah sesi', format: 'int' }} />
        </section>
      </div>
      <section className="panel">
        <div className="panel-head"><h2>Daftar sesi</h2><p>Maksimal 300 sesi dengan GMV tertinggi. Klik judul untuk detail sesi: kurva per menit, produk, dan komentar.</p></div>
        <DataTable rows={d.sessions.map((r) => ({ ...r, detail: `/live/sesi?p=${r.platform}&id=${encodeURIComponent(String(r.session_id))}` }))} initialSort={{ key: 'gmv' }} cols={[
          { key: 'platform', label: 'Platform', fmt: 'platform' },
          { key: 'start_time', label: 'Mulai', fmt: 'datetime' },
          { key: 'title', label: 'Judul', fmt: 'clip', link: 'detail' },
          { key: 'host', label: 'Host' },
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
