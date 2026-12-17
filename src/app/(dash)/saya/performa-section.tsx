import Link from 'next/link';
import { Kpi } from '@/components/kpi';
import { DataTable } from '@/components/data-table';
import { db } from '@/lib/db';
import { todayWib } from '@/lib/filters';
import { rp } from '@/lib/format';
import { commission, earnsCommission, hostTargets, organic } from '@/lib/live-commission';
import { loadLiveMonthFinal } from '../live/_lib/data';
import { bulanLabel, shiftMonth } from './_lib';

// Performa host di Beranda portal: omzet (bukan dasar organik), target, gap ke target, perkiraan komisi (Full-Time/Freelance saja), dan sesi live.
// Komisi tetap memakai rumus Komisi Live (brief v5); host hanya melihat barisnya sendiri. Bulan yang sudah dikunci memakai salinan finalnya.
export async function PerformaSection({ host, month, href }: { host: string; month: string; href: (m: string) => string }) {
  const [y, mo] = month.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  const last = `${month}-${String(daysInMonth).padStart(2, '0')}`;
  const [{ d }, ss] = await Promise.all([
    loadLiveMonthFinal(month, false),
    db().from('live_sessions_host').select('platform, session_id, title, start_time, duration_min, gmv, orders, viewers, peak_viewers')
      .eq('host_code', host).gte('session_date', `${month}-01`).lte('session_date', last).order('start_time', { ascending: false }).limit(300),
  ]);
  const sessions = ss.data ?? [];
  const cur = organic(d.history[0]);
  const tg = hostTargets(cur.map((r) => r.host).concat(cur.some((r) => r.host === host) ? [] : [host]), d.targets, d.history.slice(1));
  const myType = (d.hosts.find((h) => h.code === host) as { work_type?: string | null } | undefined)?.work_type ?? null;
  const c = commission(cur, tg, d.attendance, d.params, new Set(earnsCommission(myType) ? [] : [host]), new Map([[host, myType]]));
  const me = c.rows.find((r) => r.host === host);
  const prevRow = d.history[1] ? organic(d.history[1]).find((r) => r.host === host) : undefined;
  const gmvSessions = sessions.reduce((s, x) => s + Number(x.gmv ?? 0), 0);
  const omzet = me?.totalOmzet ?? gmvSessions;
  const tt = me?.ttOmzet ?? 0; const sp = me?.spOmzet ?? 0;
  const paid = earnsCommission(myType);
  // Part-Time tidak ikut komisi: kartu komisi & bonus kehadiran disembunyikan. Targetnya (diisi manual leader) tetap
  // ditampilkan sebagai kontribusi ke target divisi; target otomatis tidak, karena itu pembagian untuk perhitungan komisi.
  const tAll = tg.perHost[host];
  const t = paid || tAll?.srcTT === 'manual' || tAll?.srcSP === 'manual' ? tAll : undefined;
  const target = t?.total ?? null;
  const gap = target == null ? null : target - omzet;
  // Sisa hari termasuk hari ini, hanya untuk bulan berjalan
  const today = todayWib();
  const sisaHari = today.slice(0, 7) === month ? daysInMonth - Number(today.slice(8, 10)) + 1 : today.slice(0, 7) < month ? daysInMonth : 0;
  const gapPf = (tgt: number | null | undefined, v: number) => (tgt == null ? null : Math.max(0, tgt - v));
  const gTT = gapPf(t?.tiktok, tt); const gSP = gapPf(t?.shopee, sp);
  const gapNote = gap == null ? 'target belum diatur'
    : gap <= 0 ? `target tercapai, lebih ${rp(-gap, true)}`
    : [gTT != null ? `TikTok ${rp(gTT, true)}` : null, gSP != null ? `Shopee ${rp(gSP, true)}` : null, sisaHari ? `butuh ${rp(gap / sisaHari, true)}/hari` : null].filter(Boolean).join(' · ');
  const hours = sessions.reduce((s, x) => s + Number(x.duration_min ?? 0), 0) / 60;
  const rows = sessions.map((x) => ({ ...x, platform: x.platform === 'shopee' ? 'shopee' : 'tiktok_shop', durasi: x.duration_min }));

  return (
    <>
      <section className="panel stack">
        <div className="panel-head">
          <h2>Performa {bulanLabel(month)}</h2>
          <div className="row" style={{ gap: 6 }}>
            <Link className="btn ghost" href={href(shiftMonth(month, -1))} aria-label="Bulan sebelumnya">‹</Link>
            <Link className="btn ghost" href={href(shiftMonth(month, 1))} aria-label="Bulan berikutnya">›</Link>
          </div>
        </div>
        <div className="kpis">
          <Kpi lead label="Omzet live" cur={omzet} prev={prevRow?.totalOmzet} f="rp" note={`${sessions.length} sesi · ${Math.round(hours)} jam live`} />
          <Kpi label="Omzet TikTok" cur={tt} f="rp" note={t?.tiktok != null ? `target ${rp(t.tiktok, true)}` : undefined} />
          <Kpi label="Omzet Shopee" cur={sp} f="rp" note={t?.shopee != null ? `target ${rp(t.shopee, true)}` : undefined} />
          {paid || target != null ? <>
            <Kpi label="Target" cur={target} f="rp" note={paid ? undefined : 'kontribusi ke target divisi'} />
            <Kpi label="Gap ke target" cur={gap == null ? null : Math.max(0, gap)} f="rp" note={gapNote} />
            <Kpi label="Capaian" cur={target ? omzet / target : null} f="pct" note={paid && me?.pengali != null ? `pengali komisi ${me.pengali}` : undefined} />
          </> : null}
          {paid ? <>
            <Kpi label="Perkiraan komisi" cur={me?.total ?? null} f="rp" note={me?.total == null ? 'menunggu data target/biaya iklan/kehadiran' : 'angka final ditetapkan leader'} />
            <Kpi label="Bonus kehadiran" cur={me?.bonus ?? null} f="rp" note={me?.hadir != null ? `hadir ${me.hadir} / ${me.wajib} shift wajib` : 'kehadiran belum diisi'} />
          </> : null}
          {!paid && me ? <Kpi label="Shift bulan ini" cur={me.hadir} f="int"
            note={me.hadir == null ? `minimal ${me.wajib} shift · kehadiran belum diisi` : me.lembur ? `minimal ${me.wajib} shift · lembur ${me.lembur} shift` : `minimal ${me.wajib} shift`} /> : null}
        </div>
      </section>
      <details className="panel">
        <summary><b>Sesi live saya</b> <span className="small muted">{sessions.length} sesi di {bulanLabel(month)}</span></summary>
        <div style={{ marginTop: 12 }}>
          <DataTable rows={rows} initialSort={{ key: 'start_time' }} cols={[
            { key: 'start_time', label: 'Mulai', fmt: 'datetime' },
            { key: 'platform', label: 'Platform', fmt: 'platform' },
            { key: 'title', label: 'Judul', fmt: 'clip' },
            { key: 'durasi', label: 'Durasi (menit)', fmt: 'int' },
            { key: 'gmv', label: 'Omzet', fmt: 'rp' },
            { key: 'orders', label: 'Order', fmt: 'int' },
            { key: 'viewers', label: 'Penonton', fmt: 'int' },
            { key: 'peak_viewers', label: 'Puncak', fmt: 'int' },
          ]} />
        </div>
      </details>
    </>
  );
}
