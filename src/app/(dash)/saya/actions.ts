'use server';

import { revalidatePath } from 'next/cache';
import { getMe } from '@/lib/access';
import { db } from '@/lib/db';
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
