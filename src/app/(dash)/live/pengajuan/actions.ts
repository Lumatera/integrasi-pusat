'use server';

import { revalidatePath } from 'next/cache';
import { editGuard } from '@/lib/access';
import { db } from '@/lib/db';
import { notifyHost, tglPendek } from '@/lib/notify';

export interface PState { ok?: string; error?: string }
const str = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
const datesOf = (a: string, b: string) => { const out: string[] = []; for (let t = Date.parse(`${a}T00:00:00Z`); t <= Date.parse(`${b}T00:00:00Z`); t += 86400e3) out.push(new Date(t).toISOString().slice(0, 10)); return out; };
const rentang = (a: string, b: string) => (a === b ? tglPendek(a) : `${tglPendek(a)}–${tglPendek(b)}`);

async function after(from: string, to: string) {
  for (const m of [...new Set([from.slice(0, 7), to.slice(0, 7)])]) await db().rpc('live_attendance_refresh', { p_month: `${m}-01` });
  for (const p of ['/live/pengajuan', '/live/kalender', '/live/kehadiran', '/saya', '/saya/cuti', '/saya/jadwal']) revalidatePath(p);
}

export async function decideLeaveAction(_: PState | undefined, f: FormData): Promise<PState> {
  const g = await editGuard('live'); if ('error' in g) return { error: g.error };
  const id = Number(str(f, 'id')); const decision = str(f, 'decision'); const note = str(f, 'note').slice(0, 300) || null;
  if (!Number.isInteger(id) || !['approve', 'reject'].includes(decision)) return { error: 'Data tidak valid.' };
  if (decision === 'reject' && !note) return { error: 'Isi alasan penolakan.' };
  const sb = db();
  const { data: r } = await sb.from('live_leave_requests').select('*').eq('id', id).eq('status', 'pending').maybeSingle();
  if (!r) return { error: 'Pengajuan sudah diputuskan atau dibatalkan.' };
  const now = new Date().toISOString();
  if (decision === 'approve') {
    const rows = datesOf(r.date_from, r.date_to).map((date) => ({ date, host_code: r.host_code, kind: r.kind, note: `Pengajuan: ${r.reason ?? ''}`.slice(0, 300), updated_by: g.me.username, updated_at: now, request_id: r.id }));
    const { error } = await sb.from('live_leaves').upsert(rows, { onConflict: 'date,host_code' });
    if (error) return { error: 'Gagal mencatat libur.' };
  }
  const { error: e2 } = await sb.from('live_leave_requests').update({ status: decision === 'approve' ? 'approved' : 'rejected', leader_note: note, decided_by: g.me.username, decided_at: now }).eq('id', id);
  if (e2) return { error: 'Gagal menyimpan keputusan.' };
  await notifyHost(r.host_code, {
    kind: 'cuti', title: `${r.kind} ${rentang(r.date_from, r.date_to)} ${decision === 'approve' ? 'disetujui' : 'ditolak'}`,
    body: note ?? (decision === 'approve' ? 'Shift kamu di tanggal itu akan dicarikan pengganti.' : null), link: '/saya/cuti',
  });
  await db().from('ops_action_log').insert({ action: `live_leave_request_${decision}`, source: 'manual', details: { id, host: r.host_code, by: g.me.username } });
  await after(r.date_from, r.date_to);
  return { ok: decision === 'approve' ? `Disetujui. ${r.kind} ${r.host_code} masuk ke jadwal; cek pengganti shift di Kalender.` : 'Ditolak; host diberi tahu.' };
}

// Batalkan pengajuan yang sudah disetujui: libur yang dibuat dari pengajuan ini dihapus
export async function revokeLeaveAction(_: PState | undefined, f: FormData): Promise<PState> {
  const g = await editGuard('live'); if ('error' in g) return { error: g.error };
  const id = Number(str(f, 'id')); const note = str(f, 'note').slice(0, 300) || null;
  const sb = db();
  const { data: r } = await sb.from('live_leave_requests').select('*').eq('id', id).eq('status', 'approved').maybeSingle();
  if (!r) return { error: 'Hanya pengajuan yang sudah disetujui yang bisa dibatalkan.' };
  const { error } = await sb.from('live_leaves').delete().eq('request_id', id);
  if (error) return { error: 'Gagal menghapus libur.' };
  await sb.from('live_leave_requests').update({ status: 'cancelled', leader_note: note ?? 'Dibatalkan leader', decided_by: g.me.username, decided_at: new Date().toISOString() }).eq('id', id);
  await notifyHost(r.host_code, { kind: 'cuti', title: `${r.kind} ${rentang(r.date_from, r.date_to)} dibatalkan leader`, body: note, link: '/saya/cuti' });
  await after(r.date_from, r.date_to);
  return { ok: 'Pengajuan dibatalkan dan libur dihapus dari jadwal.' };
}
