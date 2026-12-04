import { db } from './db';
import { publishedWeeks, weekStartOf } from './live-week';

// Aturan absen (disetujui Rizqy, 2026-12-04): clock in paling cepat 30 menit sebelum shift, telat bila > 5 menit
// setelah jadwal mulai, lupa clock out ditutup otomatis di jam selesai (fungsi database live_time_autoclose).
export const CLOCK_IN_EARLY_MIN = 30;
export const LATE_GRACE_MIN = 5;
// Fitur absen dirilis sore 2026-12-04; hari pertama penuh 2026-12-05 (sama dengan awal hitung alpa di live_attendance_refresh)
export const ABSEN_MULAI = '2026-12-05';

export interface ShiftWindow { date: string; slot: number; platform: string; start: Date; end: Date; startLabel: string; endLabel: string }
export interface TimeEntry {
  id: number; host_code: string; date: string; slot_no: number; sched_start: string; sched_end: string; clock_in: string; clock_out: string | null;
  out_source: string | null; late_min: number; early_min: number; status: 'open' | 'pending' | 'approved' | 'rejected'; note: string | null; leader_note: string | null;
  decided_by: string | null; decided_at: string | null;
}

const ymd = (d: Date) => new Date(d.getTime() + 7 * 3600e3).toISOString().slice(0, 10);
const addDays = (date: string, k: number) => new Date(Date.parse(`${date}T00:00:00Z`) + k * 86400e3).toISOString().slice(0, 10);

export function windowOf(date: string, slot: { slot_no: number; platform: string; start_time: string; end_time: string }): ShiftWindow {
  const start = new Date(`${date}T${slot.start_time.slice(0, 5)}:00+07:00`);
  let end = new Date(`${date}T${slot.end_time.slice(0, 5)}:00+07:00`);
  if (end <= start) end = new Date(end.getTime() + 86400e3);
  return { date, slot: slot.slot_no, platform: slot.platform, start, end, startLabel: slot.start_time.slice(0, 5), endLabel: slot.end_time.slice(0, 5) };
}

// Shift host di sekitar waktu sekarang (kemarin s.d. besok, karena slot 22–02 melewati tengah malam)
export async function hostShiftsAround(host: string, now = new Date()): Promise<ShiftWindow[]> {
  const today = ymd(now);
  const [{ data: sched }, { data: slots }] = await Promise.all([
    db().from('live_schedule').select('date, slot_no').eq('host_code', host).gte('date', addDays(today, -1)).lte('date', addDays(today, 1)),
    db().from('live_schedule_slots').select('slot_no, platform, start_time, end_time'),
  ]);
  const bySlot = new Map((slots ?? []).map((s) => [s.slot_no, s]));
  const pub = await publishedWeeks(addDays(today, -1), addDays(today, 1));
  return (sched ?? []).filter((r) => pub.has(weekStartOf(r.date))).flatMap((r) => { const s = bySlot.get(r.slot_no); return s ? [windowOf(r.date, s)] : []; })
    .sort((a, b) => a.start.getTime() - b.start.getTime());
}

export async function openEntry(host: string): Promise<TimeEntry | null> {
  const { data } = await db().from('live_time_entries').select('*').eq('host_code', host).eq('status', 'open').order('clock_in', { ascending: false }).limit(1).maybeSingle();
  return (data as TimeEntry) ?? null;
}

// Shift yang boleh di-clock-in sekarang: dari 30 menit sebelum mulai sampai jam selesai, dan belum diabsen
export async function clockInCandidate(host: string, now = new Date()): Promise<ShiftWindow | null> {
  const shifts = await hostShiftsAround(host, now);
  const t = now.getTime();
  const eligible = shifts.filter((s) => t >= s.start.getTime() - CLOCK_IN_EARLY_MIN * 60e3 && t < s.end.getTime());
  if (!eligible.length) return null;
  const { data: done } = await db().from('live_time_entries').select('date, slot_no').eq('host_code', host).in('date', [...new Set(eligible.map((s) => s.date))]);
  const taken = new Set((done ?? []).map((d) => `${d.date}|${d.slot_no}`));
  return eligible.find((s) => !taken.has(`${s.date}|${s.slot}`)) ?? null;
}

export const minutesLate = (clockIn: Date, start: Date) => Math.max(0, Math.round((clockIn.getTime() - start.getTime()) / 60e3));
export const isLate = (lateMin: number) => lateMin > LATE_GRACE_MIN;
export const minutesEarly = (clockOut: Date, end: Date) => Math.max(0, Math.round((end.getTime() - clockOut.getTime()) / 60e3));
export const jamWib = (iso: string | Date | null) => (iso ? new Date(new Date(iso).getTime() + 7 * 3600e3).toISOString().slice(11, 16) : '–');

// ---------- Cocokkan absen dengan sesi live sungguhan (Shopee & TikTok) ----------
export interface LiveSess { host_code: string; platform: string; start_time: string; end_time: string | null; gmv: number | null }
export async function liveSessionsBetween(fromDate: string, toDate: string, hosts?: string[]): Promise<LiveSess[]> {
  let q = db().from('live_sessions_host').select('host_code, platform, start_time, end_time, gmv')
    .gte('session_date', addDays(fromDate, -1)).lte('session_date', addDays(toDate, 1)).not('host_code', 'is', null).limit(5000);
  if (hosts?.length) q = q.in('host_code', hosts);
  const { data } = await q;
  return (data ?? []) as LiveSess[];
}
// Sesi dianggap milik shift bila host & platform sama dan mulainya antara 60 menit sebelum jadwal sampai jadwal selesai
export function sessionFor(sessions: LiveSess[], host: string, platform: string, start: Date, end: Date): LiveSess | null {
  const lo = start.getTime() - 60 * 60e3; const hi = end.getTime();
  return sessions.find((s) => s.host_code === host && s.platform.startsWith(platform === 'tiktok' ? 'tiktok' : 'shopee')
    && Date.parse(s.start_time) >= lo && Date.parse(s.start_time) < hi) ?? null;
}
export const STATUS_LABEL: Record<string, string> = { open: 'Sedang bertugas', pending: 'Menunggu dicek', approved: 'Disetujui', rejected: 'Ditolak' };
