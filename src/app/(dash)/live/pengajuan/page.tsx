import Link from 'next/link';
import { canEditModule, requirePage } from '@/lib/access';
import { ActionForm } from '@/components/action-form';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { db } from '@/lib/db';
import { dateTime } from '@/lib/format';
import { todayWib } from '@/lib/filters';
import { decideLeaveAction, revokeLeaveAction } from './actions';

const HARI = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
const tgl = (d: string) => `${HARI[new Date(`${d}T00:00:00Z`).getUTCDay()]} ${d.slice(8)}/${d.slice(5, 7)}`;
const rentang = (a: string, b: string) => (a === b ? tgl(a) : `${tgl(a)} – ${tgl(b)}`);
const STATUS: Record<string, [string, string]> = { approved: ['Disetujui', 'ok'], rejected: ['Ditolak', 'bad'], cancelled: ['Dibatalkan', ''], pending: ['Menunggu', 'warn'] };

export default async function PengajuanHostPage() {
  const me = await requirePage('live', 'pengajuan');
  const canEdit = canEditModule(me, 'live');
  try {
    const sb = db();
    const [{ data: pending }, { data: recent }, { data: slots }] = await Promise.all([
      sb.from('live_leave_requests').select('*').eq('status', 'pending').order('date_from'),
      sb.from('live_leave_requests').select('*').neq('status', 'pending').order('decided_at', { ascending: false, nullsFirst: false }).limit(40),
      sb.from('live_schedule_slots').select('slot_no, platform, start_time, end_time'),
    ]);
    const pend = pending ?? [];
    const lo = pend.reduce((m, r) => (r.date_from < m ? r.date_from : m), '9999-12-31');
    const hi = pend.reduce((m, r) => (r.date_to > m ? r.date_to : m), '0000-01-01');
    const { data: sched } = pend.length ? await sb.from('live_schedule').select('date, slot_no, host_code').gte('date', lo).lte('date', hi) : { data: [] };
    const slotMap = new Map((slots ?? []).map((s) => [s.slot_no, s]));
    const affected = (r: { host_code: string; date_from: string; date_to: string }) => (sched ?? [])
      .filter((s) => s.host_code === r.host_code && s.date >= r.date_from && s.date <= r.date_to)
      .map((s) => { const sl = slotMap.get(s.slot_no); return `${tgl(s.date)} ${String(sl?.start_time ?? '').slice(0, 5)} ${sl?.platform === 'shopee' ? 'Shopee' : 'TikTok'}`; });
    // Membuka halaman ini menandai notifikasi pengajuan untuk leader sebagai dibaca
    const { data: notes } = await sb.from('app_notifications').select('id').eq('audience', 'live_leader').gte('created_at', new Date(Date.now() - 60 * 86400e3).toISOString());
    if (notes?.length) await sb.from('app_notification_reads').upsert(notes.map((n) => ({ notification_id: n.id, admin_id: me.id })), { onConflict: 'notification_id,admin_id', ignoreDuplicates: true });
    const today = todayWib();
    return (
      <>
        <PageHead title="Pengajuan Host" desc="Pengajuan libur, cuti, izin, dan sakit dari portal host. Setelah disetujui, tanggalnya masuk ke daftar libur: pengecekan jadwal di Kalender menandai shift yang bentrok, dan rekap kehadiran ikut menghitungnya." bare />
        <section className="panel stack">
          <h2>Menunggu keputusan ({pend.length})</h2>
          {pend.length === 0 ? <p className="small muted">Tidak ada pengajuan yang menunggu.</p> : null}
          {pend.map((r) => {
            const aff = affected(r);
            return (
              <div key={r.id} className="cal-item" style={{ gap: 6 }}>
                <div className="row" style={{ justifyContent: 'space-between', gap: 8 }}>
                  <b>{r.host_code} · {r.kind} · {rentang(r.date_from, r.date_to)}</b>
                  <span className="small muted">diajukan {dateTime(r.created_at)}</span>
                </div>
                <span className="small">Alasan: {r.reason}</span>
                <span className="small">{aff.length ? <><b className="neg">{aff.length} shift terdampak:</b> {aff.join(' · ')}</> : 'Tidak ada shift terjadwal di tanggal tersebut.'}</span>
                {canEdit ? (
                  <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                    <ActionForm action={decideLeaveAction} submit="Setujui" inline>
                      <input type="hidden" name="id" value={r.id} /><input type="hidden" name="decision" value="approve" />
                      <input name="note" placeholder="Catatan (opsional)" />
                    </ActionForm>
                    <ActionForm action={decideLeaveAction} submit="Tolak" inline danger>
                      <input type="hidden" name="id" value={r.id} /><input type="hidden" name="decision" value="reject" />
                      <input name="note" placeholder="Alasan penolakan" required />
                    </ActionForm>
                  </div>
                ) : null}
              </div>
            );
          })}
          {pend.some((r) => affected(r).length) ? <p className="small"><Link href="/live/kalender?bagian=jadwal&tab=usulan#kelola">Setelah menyetujui, cari pengganti di Kalender → Jadwal host → Usulan Perbaikan</Link></p> : null}
        </section>
        <section className="panel stack">
          <h2>Riwayat keputusan</h2>
          <div className="table-wrap">
            <table className="t">
              <thead><tr><th>Host</th><th>Jenis</th><th>Tanggal</th><th>Alasan</th><th>Status</th><th>Oleh</th>{canEdit ? <th /> : null}</tr></thead>
              <tbody>
                {(recent ?? []).length === 0 ? <tr><td colSpan={7} className="muted">Belum ada.</td></tr> : null}
                {(recent ?? []).map((r) => (
                  <tr key={r.id}>
                    <td><b>{r.host_code}</b></td><td>{r.kind}</td><td className="nowrap">{rentang(r.date_from, r.date_to)}</td>
                    <td className="small">{r.reason}{r.leader_note ? <span style={{ display: 'block' }} className="muted">Leader: {r.leader_note}</span> : null}</td>
                    <td><span className={`tag ${STATUS[r.status]?.[1] ?? ''}`}>{STATUS[r.status]?.[0] ?? r.status}</span></td>
                    <td className="small nowrap">{r.decided_by ?? (r.status === 'cancelled' ? 'host' : '–')}</td>
                    {canEdit ? <td>{r.status === 'approved' && r.date_to >= today ? (
                      <ActionForm action={revokeLeaveAction} submit="Batalkan" inline danger confirmText={`Batalkan ${r.kind.toLowerCase()} ${r.host_code}? Libur dihapus dari jadwal.`}>
                        <input type="hidden" name="id" value={r.id} />
                      </ActionForm>
                    ) : null}</td> : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </>
    );
  } catch (e) {
    return <><PageHead title="Pengajuan Host" /><ErrorPanel error={e} /></>;
  }
}
