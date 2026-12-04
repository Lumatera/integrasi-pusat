import Link from 'next/link';
import { requireHost } from '@/lib/access';
import { ErrorPanel } from '@/components/page-head';
import { todayWib } from '@/lib/filters';
import { hariTanggal, loadMyMonth, myNotices, platformName, relTime, shiftMonth } from './_lib';
import { PreviewBanner } from './preview';
import { ActionForm } from '@/components/action-form';
import { clockInCandidate, isLate, jamWib, openEntry, CLOCK_IN_EARLY_MIN } from '@/lib/live-time';
import { clockInAction, clockOutAction } from './actions';

export default async function SayaBeranda({ searchParams }: PageProps<'/saya'>) {
  const sp = await searchParams;
  const { me, host, preview } = await requireHost(sp);
  const month = todayWib().slice(0, 7);
  const q = preview ? `?sebagai=${host}` : '';
  let cur, next, notices, open, cand;
  try {
    [cur, next, notices, open, cand] = await Promise.all([loadMyMonth(host, month), loadMyMonth(host, shiftMonth(month, 1)), myNotices(me, host, 5), openEntry(host), clockInCandidate(host)]);
  } catch (e) { return <ErrorPanel error={e} />; }
  const now = Date.now();
  const all = [...cur.shifts, ...next.shifts];
  const ongoing = all.find((s) => s.startAt.getTime() <= now && s.endAt.getTime() > now);
  const upcoming = all.filter((s) => s.startAt.getTime() > now).slice(0, 4);
  const doneCount = cur.shifts.filter((s) => s.endAt.getTime() <= now).length;
  const today = todayWib();
  const offToday = cur.leaves.find((l) => l.date === today);
  const name = cur.info?.zoom_name || cur.info?.name || host;
  const fmtShift = (s: (typeof all)[number]) => `${s.start}–${s.end} · ${platformName(s.platform)}`;
  return (
    <>
      {preview ? <PreviewBanner host={host} /> : null}
      <div className="page-head"><div className="stack" style={{ gap: 4 }}>
        <h1>Halo, {name}</h1>
        <p className="muted">{hariTanggal(today)}{offToday ? ` · hari ini kamu ${offToday.kind.toLowerCase()}` : ''}</p>
      </div></div>

      <section className={`panel stack portal-now${open ? ' live' : ''}`}>
        {open ? (
          <>
            <span className="small portal-eyebrow">Sedang bertugas</span>
            <h2 className="portal-big">{jamWib(open.sched_start)}–{jamWib(open.sched_end)}</h2>
            <p className="small">Clock in {jamWib(open.clock_in)}{isLate(open.late_min) ? <b className="neg"> · telat {open.late_min} menit</b> : ' · tepat waktu'}. Jadwal selesai {jamWib(open.sched_end)}; bila lupa clock out, shift ditutup otomatis.</p>
            {preview ? null : <ActionForm action={clockOutAction} submit="Clock Out" />}
          </>
        ) : cand ? (
          <>
            <span className="small portal-eyebrow">{cand.start.getTime() > Date.now() ? 'Shift segera dimulai' : 'Shift sedang berjalan'}</span>
            <h2 className="portal-big">{cand.startLabel}–{cand.endLabel} · {platformName(cand.platform)}</h2>
            <p className="small muted">{hariTanggal(cand.date)}. Clock in dibuka {CLOCK_IN_EARLY_MIN} menit sebelum mulai; lewat 5 menit dari jam mulai dihitung telat.</p>
            {preview ? null : (
              <ActionForm action={clockInAction} submit="Clock In">
                <input name="note" placeholder="Catatan (opsional), mis. alasan telat" maxLength={300} />
              </ActionForm>
            )}
          </>
        ) : ongoing ? (
          <>
            <span className="small portal-eyebrow">Sedang berjalan</span>
            <h2 className="portal-big">{fmtShift(ongoing)}</h2>
            <p className="small muted">Shift ini sudah diabsen. Lihat di Kehadiran Saya.</p>
          </>
        ) : upcoming[0] ? (
          <>
            <span className="small portal-eyebrow">Shift berikutnya</span>
            <h2 className="portal-big">{hariTanggal(upcoming[0].date)}</h2>
            <p>{fmtShift(upcoming[0])}</p>
            <p className="small muted">Tombol Clock In muncul {CLOCK_IN_EARLY_MIN} menit sebelum shift mulai.</p>
          </>
        ) : <p className="muted">Belum ada shift terjadwal untuk bulan ini dan bulan depan.</p>}
      </section>

      <section className="kpis">
        <div className="kpi"><span className="label">Shift bulan ini</span><span className="value">{cur.shifts.length}</span><span className="sub">{cur.target ? `target ${cur.target} sesi` : 'target belum diatur'}</span></div>
        <div className="kpi"><span className="label">Sudah dijalani</span><span className="value">{doneCount}</span><span className="sub">sisa {cur.shifts.length - doneCount} shift</span></div>
        <div className="kpi"><span className="label">Libur / cuti bulan ini</span><span className="value">{cur.leaves.length}</span></div>
      </section>

      <div className="grid grid-2">
        <section className="panel stack">
          <div className="panel-head"><h2>Jadwal terdekat</h2><Link className="small" href={`/saya/jadwal${q}`}>Lihat semua</Link></div>
          {upcoming.length ? (
            <ul className="portal-list">
              {upcoming.map((s) => <li key={`${s.date}${s.slot}`}><b>{hariTanggal(s.date)}</b><span className={`tag ${s.platform === 'shopee' ? 'shopee' : 'tiktok_shop'}`}>{platformName(s.platform)}</span><span>{s.start}–{s.end}</span></li>)}
            </ul>
          ) : <p className="small muted">Tidak ada shift mendatang.</p>}
        </section>
        <section className="panel stack">
          <div className="panel-head"><h2>Notifikasi terbaru</h2><Link className="small" href={`/saya/notifikasi${q}`}>Lihat semua</Link></div>
          {notices.length ? (
            <ul className="portal-list">
              {notices.map((n) => <li key={n.id} className={n.read ? '' : 'unread'}><span>{n.title}</span><span className="small muted">{relTime(n.created_at)}</span></li>)}
            </ul>
          ) : <p className="small muted">Belum ada notifikasi.</p>}
        </section>
      </div>
    </>
  );
}
