'use server';

import { revalidatePath } from 'next/cache';
import { editGuard } from '@/lib/access';
import { db } from '@/lib/db';
import { hostsWithAccount, notifyHost, notifyHosts, tglPendek } from '@/lib/notify';
import { ownerOf, REQ_TYPE, shiftLabel, shiftWin, type ShiftReq } from '@/lib/live-swap';
import { isWeekPublished } from '@/lib/live-week';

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

// ---------- Tukar shift / minta digantikan / open shift ----------
function refreshSwap() { for (const p of ['/live/pengajuan', '/live/kalender', '/live/kehadiran', '/saya', '/saya/tukar', '/saya/jadwal']) revalidatePath(p); }

export async function decideShiftAction(_: PState | undefined, f: FormData): Promise<PState> {
  const g = await editGuard('live'); if ('error' in g) return { error: g.error };
  const id = Number(str(f, 'id')); const decision = str(f, 'decision'); const note = str(f, 'note').slice(0, 300) || null;
  if (!Number.isInteger(id) || !['approve', 'reject'].includes(decision)) return { error: 'Data tidak valid.' };
  const sb = db();
  const { data } = await sb.from('live_shift_requests').select('*').eq('id', id).eq('status', 'claimed').maybeSingle();
  if (!data) return { error: 'Permintaan tidak menunggu persetujuan.' };
  const r = data as ShiftReq; const taker = r.claimed_by!;
  const label = shiftLabel(await shiftWin(r.date, r.slot_no));
  const involved = [r.from_host, taker].filter(Boolean) as string[];
  if (decision === 'reject') {
    if (!note) return { error: 'Isi alasan penolakan.' };
    await sb.from('live_shift_requests').update({ status: 'rejected', leader_note: note, decided_by: g.me.username, decided_at: new Date().toISOString() }).eq('id', id);
    for (const h of involved) await notifyHost(h, { kind: 'tukar', title: `${REQ_TYPE[r.type]} ${label} ditolak leader`, body: note, link: '/saya/tukar' });
    refreshSwap();
    return { ok: 'Ditolak; host diberi tahu.' };
  }
  // Pastikan jadwal belum berubah sejak permintaan dibuat
  const w = await shiftWin(r.date, r.slot_no);
  if (!w || w.start.getTime() <= Date.now()) return { error: 'Shift sudah dimulai; permintaan tidak bisa diterapkan.' };
  if ((await ownerOf(r.date, r.slot_no)) !== (r.type === 'open' ? null : r.from_host)) return { error: 'Jadwal shift ini sudah berubah sejak permintaan dibuat. Tolak permintaan ini.' };
  if (r.type === 'swap' && (await ownerOf(r.swap_date!, r.swap_slot!)) !== taker) return { error: 'Shift yang ditukar sudah berubah pemilik. Tolak permintaan ini.' };
  const now = new Date().toISOString(); const by = `${g.me.username} (tukar #${id})`;
  const { error: e1 } = await sb.from('live_schedule').upsert({ date: r.date, slot_no: r.slot_no, host_code: taker, updated_by: by, updated_at: now });
  if (e1) return { error: 'Gagal mengubah jadwal.' };
  if (r.type === 'swap') {
    const { error: e2 } = await sb.from('live_schedule').upsert({ date: r.swap_date!, slot_no: r.swap_slot!, host_code: r.from_host!, updated_by: by, updated_at: now });
    if (e2) { await sb.from('live_schedule').upsert({ date: r.date, slot_no: r.slot_no, host_code: r.from_host!, updated_by: by, updated_at: now }); return { error: 'Gagal mengubah jadwal (dibatalkan).' }; }
  }
  await sb.from('live_shift_requests').update({ status: 'approved', leader_note: note, decided_by: g.me.username, decided_at: now }).eq('id', id);
  await sb.from('ops_action_log').insert({ action: 'live_shift_request_approve', source: 'manual', details: { id, type: r.type, from: r.from_host, to: taker, by: g.me.username } });
  const swapLabel = r.type === 'swap' ? shiftLabel(await shiftWin(r.swap_date!, r.swap_slot!)) : '';
  await notifyHost(taker, { kind: 'jadwal', title: `Disetujui: shift baru ${label}`, body: r.type === 'swap' ? `Ditukar dengan shift kamu ${swapLabel}.` : r.from_host ? `Menggantikan ${r.from_host}.` : 'Open shift.', link: '/saya/jadwal' });
  if (r.from_host) await notifyHost(r.from_host, { kind: 'jadwal', title: `Disetujui: shift ${label} pindah ke ${taker}`, body: r.type === 'swap' ? `Kamu mendapat shift ${swapLabel}.` : null, link: '/saya/jadwal' });
  refreshSwap();
  return { ok: `Disetujui; jadwal ${label} sekarang ${taker}${r.type === 'swap' ? `, dan ${swapLabel} sekarang ${r.from_host}` : ''}.` };
}

export async function publishOpenShiftAction(_: PState | undefined, f: FormData): Promise<PState> {
  const g = await editGuard('live'); if ('error' in g) return { error: g.error };
  const [date, slotS] = str(f, 'shift').split('|'); const slot = Number(slotS); const note = str(f, 'note').slice(0, 300) || null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? '') || !Number.isInteger(slot)) return { error: 'Pilih slot kosong.' };
  const w = await shiftWin(date, slot);
  if (!w || w.start.getTime() <= Date.now()) return { error: 'Slot sudah dimulai atau lewat.' };
  if (await ownerOf(date, slot)) return { error: 'Slot ini sudah terisi.' };
  if (!(await isWeekPublished(date))) return { error: 'Minggu ini masih draft. Terbitkan jadwalnya dulu sebelum menawarkan open shift.' };
  const { error } = await db().from('live_shift_requests').insert({ type: 'open', date, slot_no: slot, note, created_by: g.me.username });
  if (error) return { error: /duplicate|unique/i.test(error.message) ? 'Slot ini sudah ditawarkan.' : 'Gagal menawarkan slot.' };
  await notifyHosts(await hostsWithAccount(), { kind: 'tukar', title: `Open shift: ${shiftLabel(w)}`, body: note ?? 'Ambil di menu Tukar Shift.', link: '/saya/tukar' });
  refreshSwap();
  return { ok: `Open shift ${shiftLabel(w)} ditawarkan ke semua host.` };
}

export async function cancelShiftRequestByLeaderAction(_: PState | undefined, f: FormData): Promise<PState> {
  const g = await editGuard('live'); if ('error' in g) return { error: g.error };
  const id = Number(str(f, 'id'));
  const { data: r } = await db().from('live_shift_requests').update({ status: 'cancelled', leader_note: 'Dibatalkan leader', decided_by: g.me.username, decided_at: new Date().toISOString() })
    .eq('id', id).in('status', ['open', 'claimed']).select('*').maybeSingle();
  if (!r) return { error: 'Permintaan tidak aktif.' };
  const label = shiftLabel(await shiftWin(r.date, r.slot_no));
  for (const h of [r.from_host, r.claimed_by].filter(Boolean) as string[]) await notifyHost(h, { kind: 'tukar', title: `${REQ_TYPE[r.type]} ${label} dibatalkan leader`, link: '/saya/tukar' });
  refreshSwap();
  return { ok: 'Permintaan dibatalkan.' };
}
