import { rpc } from '@/lib/db';
import { todayWib } from '@/lib/filters';
import type { Attendance, MonthData, Params, TargetRow } from '@/lib/live-commission';

export interface LiveMonth {
  month: string; params: Params & { excluded?: string[] };
  hosts: { code: string; name: string | null; active: boolean; note: string | null }[];
  aliases: { alias: string; host_code: string }[];
  history: MonthData[]; targets: TargetRow[]; attendance: Attendance[];
  unmapped: { sessions: number; gmv: number | null; detected: { name: string; n: number; gmv: number }[] };
  daily: { date: string; tiktok: number | null; shopee: number | null }[];
}

export function parseMonth(v: unknown): string {
  const s = Array.isArray(v) ? v[0] : v;
  return typeof s === 'string' && /^\d{4}-\d{2}$/.test(s) ? s : todayWib().slice(0, 7);
}

export async function loadLiveMonth(month: string): Promise<LiveMonth> {
  return rpc<LiveMonth>('dash_live_hosts', { p_month: `${month}-01` });
}

export function monthLabel(m: string): string {
  return new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${m}-01T00:00:00Z`));
}
