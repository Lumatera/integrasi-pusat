import { addDays, todayWib } from '../filters';

/** Rentang laporan + periode pembanding sepanjang sama tepat sebelum `dari`. */
export function weekRange(a: { dari?: string; sampai?: string }, today = todayWib()) {
  const to = a.sampai ?? addDays(today, -1);
  const from = a.dari ?? addDays(to, -6);
  const days = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400e3) + 1;
  return { from, to, prevFrom: addDays(from, -days), prevTo: addDays(from, -1) };
}
/** Pertumbuhan % (1 desimal); null bila pembanding 0/kosong. */
export function growthPct(cur: unknown, prev: unknown): number | null {
  const c = Number(cur), p = Number(prev);
  if (!Number.isFinite(c) || !Number.isFinite(p) || p === 0) return null;
  return Math.round(((c - p) / Math.abs(p)) * 1000) / 10;
}
