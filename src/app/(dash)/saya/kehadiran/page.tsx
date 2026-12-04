import Link from 'next/link';
import { requireHost } from '@/lib/access';
import { ErrorPanel } from '@/components/page-head';
import { db } from '@/lib/db';
import { ABSEN_MULAI, isLate, jamWib, liveSessionsBetween, sessionFor, STATUS_LABEL, type TimeEntry } from '@/lib/live-time';
import { bulanLabel, hariTanggal, loadMyMonth, monthParam, platformName, shiftMonth } from '../_lib';
import { PreviewBanner } from '../preview';

export default async function SayaKehadiran({ searchParams }: PageProps<'/saya/kehadiran'>) {
  const sp = await searchParams;
  const { host, preview } = await requireHost(sp);
  const month = monthParam(sp);
  const href = (m: string) => `/saya/kehadiran?${new URLSearchParams({ ...(preview ? { sebagai: host } : {}), bulan: m })}`;
  const [y, mo] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10);
  let d, entries: TimeEntry[], sessions;
  try {
    const [m, e, s] = await Promise.all([
      loadMyMonth(host, month),
      db().from('live_time_entries').select('*').eq('host_code', host).gte('date', `${month}-01`).lte('date', last),
      liveSessionsBetween(`${month}-01`, last, [host]),
    ]);
    d = m; entries = (e.data ?? []) as TimeEntry[]; sessions = s;
  } catch (e) { return <ErrorPanel error={e} />; }
  const now = Date.now();
  const byKey = new Map(entries.map((e) => [`${e.date}|${e.slot_no}`, e]));
  const rows = d.shifts.map((s) => {
    const e = byKey.get(`${s.date}|${s.slot}`);
    const off = d.leaves.find((l) => l.date === s.date);
    const live = sessionFor(sessions, host, s.platform, s.startAt, s.endAt);
    return { s, e, off, live, past: s.endAt.getTime() < now && s.date >= ABSEN_MULAI };
  });
  const done = rows.filter((r) => r.past);
  const absen = done.filter((r) => r.e && r.e.status !== 'rejected').length;
  const telat = entries.filter((e) => isLate(e.late_min)).length;
  const tidak = done.filter((r) => !r.e && !r.off).length;
  return (
    <>
      {preview ? <PreviewBanner host={host} /> : null}
      <div className="page-head"><div className="stack" style={{ gap: 4 }}>
        <h1>Kehadiran Saya</h1>
        <p className="muted">Riwayat absen per shift {bulanLabel(month)} dan status pengecekan leader.</p>
      </div></div>
      <div className="row" style={{ gap: 8 }}>
        <Link className="btn ghost" href={href(shiftMonth(month, -1))}>‹ Bulan lalu</Link>
        <b style={{ minWidth: 140, textAlign: 'center' }}>{bulanLabel(month)}</b>
        <Link className="btn ghost" href={href(shiftMonth(month, 1))}>Bulan depan ›</Link>
      </div>
      <section className="kpis">
        <div className="kpi lead"><span className="label">Shift diabsen</span><span className="value">{absen} / {done.length}</span><span className="sub">shift yang sudah lewat</span></div>
        <div className="kpi"><span className="label">Telat</span><span className="value">{telat}</span><span className="sub">lebih dari 5 menit</span></div>
        <div className="kpi"><span className="label">Tidak absen</span><span className="value">{tidak}</span><span className="sub">tanpa catatan libur</span></div>
        <div className="kpi"><span className="label">Menunggu dicek leader</span><span className="value">{entries.filter((e) => e.status === 'pending').length}</span></div>
      </section>
      <section className="panel">
        <div className="table-wrap">
          <table className="t">
            <thead><tr><th>Tanggal</th><th>Shift</th><th>Masuk</th><th>Keluar</th><th>Status</th><th>Data live</th></tr></thead>
            <tbody>
              {rows.length === 0 ? <tr><td colSpan={6} className="muted">Belum ada shift di bulan ini.</td></tr> : null}
              {rows.map(({ s, e, off, live, past }) => (
                <tr key={`${s.date}${s.slot}`}>
                  <td className="nowrap">{hariTanggal(s.date)}</td>
                  <td className="nowrap">{s.start}–{s.end} <span className="small muted">{platformName(s.platform)}</span></td>
                  <td className="nowrap">{e ? <>{jamWib(e.clock_in)}{isLate(e.late_min) ? <span className="small neg"> telat {e.late_min}m</span> : null}</> : '–'}</td>
                  <td className="nowrap">{e?.clock_out ? <>{jamWib(e.clock_out)}{e.out_source === 'auto' ? <span className="small muted"> otomatis</span> : null}</> : '–'}</td>
                  <td>{e ? <span className={`tag ${e.status === 'approved' ? 'ok' : e.status === 'rejected' ? 'bad' : 'warn'}`}>{STATUS_LABEL[e.status]}</span>
                    : off ? <span className="tag">{off.kind}</span> : past ? <span className="tag bad">Tidak absen</span> : <span className="small muted">belum mulai</span>}
                    {e?.leader_note ? <span className="small" style={{ display: 'block' }}>Leader: {e.leader_note}</span> : null}</td>
                  <td className="small">{live ? `Live ${jamWib(live.start_time)}` : past ? <span className="muted">belum tercatat</span> : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
