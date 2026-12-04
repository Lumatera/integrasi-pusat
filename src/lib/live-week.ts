import { db } from './db';

// Minggu jadwal dimulai Senin. Minggu yang belum diterbitkan (draft) tidak terlihat oleh host dan tidak memicu notifikasi.
export const weekStartOf = (date: string) => {
  const d = new Date(`${date}T00:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7; // Senin = 0
  return new Date(d.getTime() - dow * 86400e3).toISOString().slice(0, 10);
};
export const addDays = (d: string, k: number) => new Date(Date.parse(`${d}T00:00:00Z`) + k * 86400e3).toISOString().slice(0, 10);

export async function publishedWeeks(fromDate: string, toDate: string): Promise<Set<string>> {
  const { data } = await db().from('live_schedule_weeks').select('week_start').gte('week_start', weekStartOf(fromDate)).lte('week_start', toDate);
  return new Set((data ?? []).map((r) => r.week_start as string));
}
export async function isWeekPublished(date: string): Promise<boolean> {
  const { data } = await db().from('live_schedule_weeks').select('week_start').eq('week_start', weekStartOf(date)).maybeSingle();
  return !!data;
}
