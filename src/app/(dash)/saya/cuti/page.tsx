import { requireHost } from '@/lib/access';
import { ActionForm } from '@/components/action-form';
import { ErrorPanel } from '@/components/page-head';
import { db } from '@/lib/db';
import { dateTime } from '@/lib/format';
import { todayWib } from '@/lib/filters';
import { hariTanggal } from '../_lib';
import { PreviewBanner } from '../preview';
import { cancelLeaveAction, submitLeaveAction } from '../actions';

const STATUS: Record<string, [string, string]> = { pending: ['Menunggu leader', 'warn'], approved: ['Disetujui', 'ok'], rejected: ['Ditolak', 'bad'], cancelled: ['Dibatalkan', ''] };
const addDays = (d: string, k: number) => new Date(Date.parse(`${d}T00:00:00Z`) + k * 86400e3).toISOString().slice(0, 10);

export default async function SayaCuti({ searchParams }: PageProps<'/saya/cuti'>) {
  const sp = await searchParams;
  const { host, preview } = await requireHost(sp);
  const today = todayWib();
  let reqs, shifts;
  try {
    const [r, s] = await Promise.all([
      db().from('live_leave_requests').select('*').eq('host_code', host).order('created_at', { ascending: false }).limit(50),
      db().from('live_schedule').select('date').eq('host_code', host).gte('date', addDays(today, -7)).lte('date', addDays(today, 60)),
    ]);
    reqs = r.data ?? []; shifts = s.data ?? [];
  } catch (e) { return <ErrorPanel error={e} />; }
  const shiftCount = (from: string, to: string) => shifts.filter((x) => x.date >= from && x.date <= to).length;
  const rentang = (a: string, b: string) => (a === b ? hariTanggal(a) : `${hariTanggal(a)} – ${hariTanggal(b)}`);
  return (
    <>
      {preview ? <PreviewBanner host={host} /> : null}
      <div className="page-head"><div className="stack" style={{ gap: 4 }}>
        <h1>Cuti & Izin</h1>
        <p className="muted">Ajukan libur, cuti, izin, atau sakit. Setelah disetujui leader, tanggalnya masuk ke jadwal sebagai libur dan shift kamu dicarikan pengganti.</p>
      </div></div>
      {preview ? null : (
        <section className="panel stack">
          <h2>Ajukan baru</h2>
          <ActionForm action={submitLeaveAction} submit="Kirim pengajuan">
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <select name="kind" aria-label="Jenis" defaultValue="Libur">
                <option>Libur</option><option>Cuti</option><option>Izin</option><option>Sakit</option>
              </select>
              <label className="field">Dari <input type="date" name="date_from" min={addDays(today, -7)} required /></label>
              <label className="field">Sampai <input type="date" name="date_to" min={addDays(today, -7)} /></label>
            </div>
            <input aria-label="Alasan singkat" name="reason" placeholder="Alasan singkat" maxLength={500} required />
            <p className="small muted">Libur dan cuti diajukan paling lambat sehari sebelumnya. Izin dan sakit boleh untuk hari ini atau sampai 7 hari ke belakang. Maksimal 14 hari per pengajuan; kosongkan &quot;Sampai&quot; untuk satu hari.</p>
          </ActionForm>
        </section>
      )}
      <section className="panel stack">
        <h2>Riwayat pengajuan</h2>
        {reqs.length ? (
          <ul className="portal-list notif">
            {reqs.map((r) => (
              <li key={r.id}>
                <div className="stack" style={{ gap: 2 }}>
                  <b>{r.kind} · {rentang(r.date_from, r.date_to)}</b>
                  <span className="small">{r.reason}</span>
                  <span className="small muted">Diajukan {dateTime(r.created_at)}{r.status === 'pending' && shiftCount(r.date_from, r.date_to) ? ` · ${shiftCount(r.date_from, r.date_to)} shift terdampak` : ''}</span>
                  {r.leader_note ? <span className="small">Leader: {r.leader_note}</span> : null}
                </div>
                <div className="row" style={{ gap: 8 }}>
                  <span className={`tag ${STATUS[r.status]?.[1] ?? ''}`}>{STATUS[r.status]?.[0] ?? r.status}</span>
                  {r.status === 'pending' && !preview ? (
                    <ActionForm action={cancelLeaveAction} submit="Batalkan" inline danger confirmText="Batalkan pengajuan ini?"><input type="hidden" name="id" value={r.id} /></ActionForm>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        ) : <p className="small muted">Belum ada pengajuan.</p>}
      </section>
    </>
  );
}
