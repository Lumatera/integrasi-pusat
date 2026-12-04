'use server';

import { revalidatePath } from 'next/cache';
import { getMe } from '@/lib/access';
import { db } from '@/lib/db';
import { notifyLiveLeaders } from '@/lib/notify';
import { clockInCandidate, isLate, jamWib, minutesEarly, minutesLate, openEntry } from '@/lib/live-time';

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
