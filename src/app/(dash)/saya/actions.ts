'use server';

import { revalidatePath } from 'next/cache';
import { getMe } from '@/lib/access';
import { db } from '@/lib/db';
import { hostsWithAccount, notifyHost, notifyHosts, notifyLiveLeaders } from '@/lib/notify';
import { ownerOf, REQ_TYPE, requestProblems, shiftLabel, shiftWin, type ShiftReq } from '@/lib/live-swap';
import { isWeekPublished } from '@/lib/live-week';
import { clockInCandidate, isLate, jamWib, minutesEarly, minutesLate, openEntry } from '@/lib/live-time';
import { myNotices, type NoticeRow } from './_lib';

export interface SState { ok?: string; error?: string }

// Hanya akun host sendiri yang bisa absen (bukan pratinjau leader)
async function hostOnly(): Promise<{ host: string } | { error: string }> {
  const me = await getMe();
  if (!me) return { error: 'Sesi habis. Silakan masuk lagi.' };
  if (!me.hostCode) return { error: 'Absen hanya dari akun host.' };
  return { host: me.hostCode };
}

function refresh() { for (const p of ['/saya', '/saya/kehadiran', '/live/kehadiran']) revalidatePath(p); }

export async function clockInAction(_: SState | undefined, f: FormData): Promise<SState> {
  const g = await hostOnly(); if ('error' in g) return { error: g.error };
  if (await openEntry(g.host)) return { error: 'Kamu masih clock in di shift lain. Clock out dulu.' };
  const now = new Date();
  const s = await clockInCandidate(g.host, now);
  if (!s) return { error: 'Belum ada shift yang bisa diabsen. Clock in dibuka 30 menit sebelum shift mulai.' };
  const late = minutesLate(now, s.start);
  const note = String(f.get('note') ?? '').trim().slice(0, 300) || null;
  const { error } = await db().from('live_time_entries').insert({
    host_code: g.host, date: s.date, slot_no: s.slot, sched_start: s.start.toISOString(), sched_end: s.end.toISOString(),
    clock_in: now.toISOString(), late_min: late, status: 'open', note,
  });
  if (error) return { error: /duplicate/i.test(error.message) ? 'Shift ini sudah diabsen.' : 'Gagal menyimpan absen.' };
  refresh();
  return { ok: isLate(late) ? `Clock in ${jamWib(now)}, telat ${late} menit.` : `Clock in ${jamWib(now)}. Selamat live!` };
}

export async function clockOutAction(_: SState | undefined): Promise<SState> {
  const g = await hostOnly(); if ('error' in g) return { error: g.error };
  const e = await openEntry(g.host);
  if (!e) return { error: 'Tidak ada shift yang sedang berjalan.' };
  const now = new Date();
  const { error } = await db().from('live_time_entries').update({
    clock_out: now.toISOString(), out_source: 'host', early_min: minutesEarly(now, new Date(e.sched_end)), status: 'pending', updated_at: now.toISOString(),
  }).eq('id', e.id).eq('status', 'open');
  if (error) return { error: 'Gagal menyimpan clock out.' };
  refresh();
  return { ok: `Clock out ${jamWib(now)}. Terima kasih!` };
}

// ---------- Pengajuan libur / cuti / izin / sakit ----------
const KINDS = ['Libur', 'Cuti', 'Izin', 'Sakit'];
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const todayIso = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400e3);

export async function submitLeaveAction(_: SState | undefined, f: FormData): Promise<SState> {
  const g = await hostOnly(); if ('error' in g) return { error: g.error };
  const kind = String(f.get('kind') ?? ''); const from = String(f.get('date_from') ?? ''); const to = String(f.get('date_to') ?? '') || from;
  const reason = String(f.get('reason') ?? '').trim().slice(0, 500);
  if (!KINDS.includes(kind)) return { error: 'Pilih jenis pengajuan.' };
  if (!DATE.test(from) || !DATE.test(to)) return { error: 'Isi tanggal.' };
  if (to < from) return { error: 'Tanggal selesai tidak boleh sebelum tanggal mulai.' };
  if (daysBetween(from, to) > 13) return { error: 'Maksimal 14 hari per pengajuan.' };
  const today = todayIso();
  // Libur & cuti diajukan sebelum harinya; izin & sakit boleh hari ini atau mundur sampai 7 hari
  if ((kind === 'Libur' || kind === 'Cuti') && from <= today) return { error: `${kind} diajukan paling lambat sehari sebelumnya.` };
  if ((kind === 'Izin' || kind === 'Sakit') && daysBetween(from, today) > 7) return { error: 'Izin/sakit paling lama diajukan 7 hari setelah tanggalnya.' };
  if (!reason) return { error: 'Tulis alasan singkat.' };
  const sb = db();
  const { data: overlap } = await sb.from('live_leave_requests').select('id').eq('host_code', g.host).in('status', ['pending', 'approved']).lte('date_from', to).gte('date_to', from).limit(1);
  if (overlap?.length) return { error: 'Sudah ada pengajuan lain di tanggal tersebut.' };
  const { data: req, error } = await sb.from('live_leave_requests').insert({ host_code: g.host, kind, date_from: from, date_to: to, reason }).select('id').single();
  if (error || !req) return { error: 'Gagal mengirim pengajuan.' };
  const { count } = await sb.from('live_schedule').select('slot_no', { count: 'exact', head: true }).eq('host_code', g.host).gte('date', from).lte('date', to);
  const rentang = from === to ? from : `${from} s.d. ${to}`;
  await notifyLiveLeaders({ kind: 'pengajuan', title: `${g.host} mengajukan ${kind.toLowerCase()} ${rentang}`, body: `${reason}${count ? ` · ${count} shift terdampak` : ''}`, link: '/live/pengajuan' });
  for (const p of ['/saya/cuti', '/live/pengajuan']) revalidatePath(p);
  return { ok: `Pengajuan ${kind.toLowerCase()} terkirim${count ? ` (${count} shift kamu di tanggal itu)` : ''}. Tunggu persetujuan leader.` };
}

export async function cancelLeaveAction(_: SState | undefined, f: FormData): Promise<SState> {
  const g = await hostOnly(); if ('error' in g) return { error: g.error };
  const id = Number(f.get('id'));
  const { data, error } = await db().from('live_leave_requests').update({ status: 'cancelled' }).eq('id', id).eq('host_code', g.host).eq('status', 'pending').select('id').maybeSingle();
  if (error || !data) return { error: 'Pengajuan tidak bisa dibatalkan (mungkin sudah diputuskan).' };
  for (const p of ['/saya/cuti', '/live/pengajuan']) revalidatePath(p);
  return { ok: 'Pengajuan dibatalkan.' };
}

// ---------- Tukar shift / minta digantikan / ambil open shift ----------
const CODE = /^[A-Z0-9_]{2,20}$/;
function refreshSwap() { for (const p of ['/saya', '/saya/tukar', '/live/pengajuan']) revalidatePath(p); }
async function futureOwned(host: string, date: string, slot: number): Promise<string | null> {
  if (!DATE.test(date) || !Number.isInteger(slot)) return 'Shift tidak valid.';
  const w = await shiftWin(date, slot);
  if (!w) return 'Shift tidak valid.';
  if (w.start.getTime() <= Date.now()) return 'Shift sudah dimulai atau lewat.';
  // Minggu draft belum terlihat oleh host: perlakukan seperti shift yang tidak ada
  if (!(await isWeekPublished(date)) || (await ownerOf(date, slot)) !== host) return 'Shift ini bukan milikmu di jadwal saat ini.';
  return null;
}

export async function offerCoverAction(_: SState | undefined, f: FormData): Promise<SState> {
  const g = await hostOnly(); if ('error' in g) return { error: g.error };
  const date = String(f.get('date') ?? ''); const slot = Number(f.get('slot')); const target = String(f.get('target') ?? '') || null;
  const note = String(f.get('note') ?? '').trim().slice(0, 300) || null;
  const bad = await futureOwned(g.host, date, slot); if (bad) return { error: bad };
  if (target && (!CODE.test(target) || target === g.host)) return { error: 'Host tujuan tidak valid.' };
  const { error } = await db().from('live_shift_requests').insert({ type: 'cover', date, slot_no: slot, from_host: g.host, target_host: target, note, created_by: g.host });
  if (error) return { error: /duplicate|unique/i.test(error.message) ? 'Shift ini sudah punya permintaan aktif.' : 'Gagal membuat permintaan.' };
  const label = shiftLabel(await shiftWin(date, slot));
  if (target) await notifyHost(target, { kind: 'tukar', title: `${g.host} minta kamu menggantikan ${label}`, body: note, link: '/saya/tukar' });
  else await notifyHosts((await hostsWithAccount()).filter((h) => h !== g.host), { kind: 'tukar', title: `Shift tersedia: ${label}`, body: `${g.host} minta digantikan${note ? ` · ${note}` : ''}`, link: '/saya/tukar' });
  refreshSwap();
  return { ok: target ? `Permintaan dikirim ke ${target}.` : 'Shift ditawarkan ke semua host.' };
}

export async function offerSwapAction(_: SState | undefined, f: FormData): Promise<SState> {
  const g = await hostOnly(); if ('error' in g) return { error: g.error };
  const date = String(f.get('date') ?? ''); const slot = Number(f.get('slot'));
  const [sDate, sSlot] = String(f.get('swap') ?? '').split('|'); const swapSlot = Number(sSlot);
  const note = String(f.get('note') ?? '').trim().slice(0, 300) || null;
  const bad = await futureOwned(g.host, date, slot); if (bad) return { error: bad };
  if (!DATE.test(sDate ?? '') || !Number.isInteger(swapSlot)) return { error: 'Pilih shift yang ingin ditukar.' };
  // Pesan sama untuk slot kosong dan slot di minggu draft, supaya isi jadwal draft tidak terbaca
  if (!(await isWeekPublished(sDate))) return { error: 'Shift tujuan tidak valid.' };
  const target = await ownerOf(sDate, swapSlot);
  if (!target || target === g.host || target === 'PART_TIME') return { error: 'Shift tujuan tidak valid.' };
  const sw = await shiftWin(sDate, swapSlot); if (!sw || sw.start.getTime() <= Date.now()) return { error: 'Shift tujuan sudah dimulai atau lewat.' };
  const { error } = await db().from('live_shift_requests').insert({ type: 'swap', date, slot_no: slot, from_host: g.host, target_host: target, swap_date: sDate, swap_slot: swapSlot, note, created_by: g.host });
  if (error) return { error: /duplicate|unique/i.test(error.message) ? 'Shift ini sudah punya permintaan aktif.' : 'Gagal membuat permintaan.' };
  await notifyHost(target, { kind: 'tukar', title: `${g.host} ingin tukar shift`, body: `Shift ${g.host}: ${shiftLabel(await shiftWin(date, slot))} ⇄ shift kamu: ${shiftLabel(sw)}${note ? ` · ${note}` : ''}`, link: '/saya/tukar' });
  refreshSwap();
  return { ok: `Permintaan tukar dikirim ke ${target}.` };
}

// Ambil tawaran (minta digantikan ke semua / ke saya, atau open shift dari leader) atau terima tukar
export async function takeShiftAction(_: SState | undefined, f: FormData): Promise<SState> {
  const g = await hostOnly(); if ('error' in g) return { error: g.error };
  const id = Number(f.get('id'));
  const { data: r } = await db().from('live_shift_requests').select('*').eq('id', id).eq('status', 'open').maybeSingle();
  if (!r) return { error: 'Tawaran sudah tidak tersedia.' };
  const req = r as ShiftReq;
  if (!(await isWeekPublished(req.date)) || (req.swap_date && !(await isWeekPublished(req.swap_date)))) return { error: 'Tawaran sudah tidak tersedia.' };
  if (req.from_host === g.host) return { error: 'Ini permintaanmu sendiri.' };
  if ((req.type === 'swap' || req.target_host) && req.target_host !== g.host) return { error: 'Tawaran ini untuk host lain.' };
  const problems = await requestProblems(req, g.host);
  if (problems.length) return { error: `Tidak bisa diambil: ${problems.join('; ')}.` };
  const { data: upd, error } = await db().from('live_shift_requests').update({ status: 'claimed', claimed_by: g.host, claimed_at: new Date().toISOString() }).eq('id', id).eq('status', 'open').select('id').maybeSingle();
  if (error || !upd) return { error: 'Tawaran sudah diambil host lain.' };
  const label = shiftLabel(await shiftWin(req.date, req.slot_no));
  await notifyLiveLeaders({ kind: 'tukar', title: `${REQ_TYPE[req.type]}: ${g.host} ${req.type === 'swap' ? `menerima tukar dengan ${req.from_host}` : `mengambil ${label}`}`, body: req.from_host ? `Dari ${req.from_host}` : null, link: '/live/pengajuan' });
  if (req.from_host) await notifyHost(req.from_host, { kind: 'tukar', title: `${g.host} ${req.type === 'swap' ? 'menerima tukar shift' : 'mengambil shift'} ${label}`, body: 'Menunggu persetujuan leader.', link: '/saya/tukar' });
  refreshSwap();
  return { ok: 'Berhasil. Menunggu persetujuan leader.' };
}

export async function declineShiftAction(_: SState | undefined, f: FormData): Promise<SState> {
  const g = await hostOnly(); if ('error' in g) return { error: g.error };
  const id = Number(f.get('id'));
  const { data: r } = await db().from('live_shift_requests').update({ status: 'declined' }).eq('id', id).eq('status', 'open').eq('target_host', g.host).select('*').maybeSingle();
  if (!r) return { error: 'Tidak bisa menolak tawaran ini.' };
  if (r.from_host) await notifyHost(r.from_host, { kind: 'tukar', title: `${g.host} menolak ${REQ_TYPE[r.type].toLowerCase()} ${shiftLabel(await shiftWin(r.date, r.slot_no))}`, link: '/saya/tukar' });
  refreshSwap();
  return { ok: 'Tawaran ditolak.' };
}

export async function cancelShiftRequestAction(_: SState | undefined, f: FormData): Promise<SState> {
  const g = await hostOnly(); if ('error' in g) return { error: g.error };
  const id = Number(f.get('id'));
  const { data: r } = await db().from('live_shift_requests').update({ status: 'cancelled' }).eq('id', id).eq('from_host', g.host).in('status', ['open', 'claimed']).select('*').maybeSingle();
  if (!r) return { error: 'Permintaan tidak bisa dibatalkan.' };
  if (r.claimed_by) await notifyHost(r.claimed_by, { kind: 'tukar', title: `${g.host} membatalkan ${REQ_TYPE[r.type].toLowerCase()} ${shiftLabel(await shiftWin(r.date, r.slot_no))}`, link: '/saya/tukar' });
  refreshSwap();
  return { ok: 'Permintaan dibatalkan.' };
}

// Lonceng notifikasi portal host: ambil daftar, lalu tandai dibaca saat dibuka (hanya akun host sendiri)
export async function loadNoticesAction(): Promise<{ rows: NoticeRow[]; error?: string }> {
  const me = await getMe();
  if (!me?.hostCode) return { rows: [], error: 'Notifikasi hanya untuk akun host.' };
  return { rows: await myNotices(me, me.hostCode, 30) };
}

export async function markNoticesReadAction(ids: number[]): Promise<void> {
  const me = await getMe();
  if (!me?.hostCode || !ids.length) return;
  // Hanya notifikasi milik host ini yang boleh ditandai
  const { data } = await db().from('app_notifications').select('id').eq('audience', 'host').eq('host_code', me.hostCode).in('id', ids.slice(0, 100));
  const own = (data ?? []).map((r) => r.id);
  if (own.length) await db().from('app_notification_reads').upsert(own.map((id) => ({ notification_id: id, admin_id: me.id })), { onConflict: 'notification_id,admin_id', ignoreDuplicates: true });
  revalidatePath('/saya', 'layout');
}

// Hanya endpoint layanan push resmi (Chrome/Android, Firefox, Safari/iOS, Edge) supaya server tidak bisa diarahkan ke alamat lain
function isPushEndpoint(endpoint: string): boolean {
  try {
    const u = new URL(endpoint); const host = u.hostname.toLowerCase().replace(/\.$/, '');
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return false;
    return ['fcm.googleapis.com', 'updates.push.services.mozilla.com', 'web.push.apple.com'].includes(host) || host.endsWith('.push.apple.com') || host.endsWith('.notify.windows.com');
  } catch { return false; }
}

// Web Push: simpan/hapus subscription perangkat milik akun host ini
export async function subscribePushAction(sub: { endpoint: string; keys?: { p256dh?: string; auth?: string } }, ua: string): Promise<{ ok?: true; error?: string }> {
  const me = await getMe();
  if (!me?.hostCode) return { error: 'Notifikasi ponsel hanya untuk akun host.' };
  const endpoint = String(sub?.endpoint ?? ''); const p256dh = String(sub?.keys?.p256dh ?? ''); const auth = String(sub?.keys?.auth ?? '');
  if (!isPushEndpoint(endpoint) || endpoint.length > 1000 || !p256dh || !auth || p256dh.length > 200 || auth.length > 100) return { error: 'Data perangkat tidak valid.' };
  const { error } = await db().from('push_subscriptions').upsert({ admin_id: me.id, host_code: me.hostCode, endpoint, p256dh, auth, user_agent: ua.slice(0, 300), fail_count: 0 }, { onConflict: 'endpoint' });
  return error ? { error: error.message } : { ok: true };
}

export async function unsubscribePushAction(endpoint: string): Promise<void> {
  const me = await getMe();
  if (!me?.hostCode || !endpoint) return;
  await db().from('push_subscriptions').delete().eq('endpoint', endpoint).eq('admin_id', me.id);
}
