import Link from 'next/link';
import { requireHost } from '@/lib/access';
import { Kpi } from '@/components/kpi';
import { DataTable } from '@/components/data-table';
import { ErrorPanel } from '@/components/page-head';
import { db } from '@/lib/db';
import { commission, hostTargets, organic } from '@/lib/live-commission';
import { loadLiveMonth } from '../../live/_lib/data';
import { bulanLabel, monthParam, shiftMonth } from '../_lib';
import { PreviewBanner } from '../preview';

export default async function SayaPerforma({ searchParams }: PageProps<'/saya/performa'>) {
  const sp = await searchParams;
  const { host, preview } = await requireHost(sp);
  const month = monthParam(sp);
  const href = (m: string) => `/saya/performa?${new URLSearchParams({ ...(preview ? { sebagai: host } : {}), bulan: m })}`;
  const [y, mo] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10);
  let d, sessions;
  try {
    const [lm, ss] = await Promise.all([
      loadLiveMonth(month),
      db().from('live_sessions_host').select('platform, session_id, title, start_time, duration_min, gmv, orders, viewers, peak_viewers, likes')
        .eq('host_code', host).gte('session_date', `${month}-01`).lte('session_date', last).order('start_time', { ascending: false }).limit(300),
    ]);
    d = lm; sessions = ss.data ?? [];
  } catch (e) { return <ErrorPanel error={e} />; }
  // Komisi dihitung dengan rumus yang sama seperti halaman Komisi Host (brief v5); host hanya melihat barisnya sendiri
  const cur = organic(d.history[0]);
  const tg = hostTargets(cur.map((r) => r.host), d.targets, d.history.slice(1));
  const c = commission(cur, tg, d.attendance, d.params);
  const me = c.rows.find((r) => r.host === host);
  const prevRow = d.history[1] ? organic(d.history[1]).find((r) => r.host === host) : undefined;
  const hours = sessions.reduce((s, x) => s + Number(x.duration_min ?? 0), 0) / 60;
  const gmv = sessions.reduce((s, x) => s + Number(x.gmv ?? 0), 0);
  const rows = sessions.map((x) => ({ ...x, platform: x.platform === 'shopee' ? 'shopee' : 'tiktok_shop', durasi: x.duration_min }));
  return (
    <>
      {preview ? <PreviewBanner host={host} /> : null}
      <div className="page-head"><div className="stack" style={{ gap: 4 }}>
        <h1>Performa Saya</h1>
        <p className="muted">Sesi live, omzet, capaian target, dan perkiraan komisi {bulanLabel(month)}.</p>
      </div></div>
      <div className="row" style={{ gap: 8 }}>
        <Link className="btn ghost" href={href(shiftMonth(month, -1))}>‹ Bulan lalu</Link>
        <b style={{ minWidth: 140, textAlign: 'center' }}>{bulanLabel(month)}</b>
        <Link className="btn ghost" href={href(shiftMonth(month, 1))}>Bulan depan ›</Link>
      </div>
      <section className="kpis">
        <Kpi lead label="Omzet live" cur={me?.totalOmzet ?? gmv} prev={prevRow?.totalOmzet} f="rp" />
        <Kpi label="Sesi" cur={sessions.length} f="int" note={`${Math.round(hours)} jam live`} />
        <Kpi label="Omzet TikTok" cur={me?.ttOmzet ?? null} f="rp" />
        <Kpi label="Omzet Shopee" cur={me?.spOmzet ?? null} f="rp" />
        <Kpi label="Omzet per sesi" cur={sessions.length ? (me?.totalOmzet ?? gmv) / sessions.length : null} f="rp" />
      </section>
      <section className="panel stack">
        <div className="panel-head"><h2>Target & perkiraan komisi</h2><p>Perkiraan berjalan; angka final ditetapkan leader di akhir bulan.</p></div>
        {me ? (
          <div className="kpis">
            <Kpi lead label="Perkiraan komisi" cur={me.total} f="rp" note={me.total == null ? 'menunggu data target/biaya iklan/kehadiran' : undefined} />
            <Kpi label="Dasar organik" cur={me.dasar} f="rp" note="omzet dikurangi biaya iklan" />
            <Kpi label="Target" cur={me.target} f="rp" />
            <Kpi label="Capaian" cur={me.capaian} f="pct" note={me.pengali != null ? `pengali ${me.pengali}` : undefined} />
            <Kpi label="Komisi utama" cur={me.komisiUtama} f="rp" />
            <Kpi label="Bonus kehadiran" cur={me.bonus} f="rp" note={me.hadir != null ? `hadir ${me.hadir} / ${d.params.shift_wajib}` : 'kehadiran belum diisi'} />
          </div>
        ) : <p className="small muted">Belum ada omzet live atas nama kamu di bulan ini.</p>}
      </section>
      <section className="panel">
        <div className="panel-head"><h2>Sesi live saya</h2><p>{sessions.length} sesi</p></div>
        <DataTable rows={rows} initialSort={{ key: 'start_time' }} cols={[
          { key: 'start_time', label: 'Mulai', fmt: 'datetime' },
          { key: 'platform', label: 'Platform', fmt: 'platform' },
          { key: 'title', label: 'Judul', fmt: 'clip' },
          { key: 'durasi', label: 'Durasi (menit)', fmt: 'int' },
          { key: 'gmv', label: 'GMV', fmt: 'rp' },
          { key: 'orders', label: 'Order', fmt: 'int' },
          { key: 'viewers', label: 'Penonton', fmt: 'int' },
          { key: 'peak_viewers', label: 'Puncak', fmt: 'int' },
        ]} />
      </section>
    </>
  );
}
