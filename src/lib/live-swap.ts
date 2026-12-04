import { db } from './db';
import { windowOf, type ShiftWindow } from './live-time';

// Tukar shift / minta digantikan / open shift. Perubahan jadwal hanya diterapkan setelah disetujui leader.
export interface ShiftReq {
  id: number; type: 'cover' | 'swap' | 'open'; date: string; slot_no: number; from_host: string | null; target_host: string | null;
  swap_date: string | null; swap_slot: number | null; claimed_by: string | null; claimed_at: string | null; note: string | null;
  status: 'open' | 'claimed' | 'approved' | 'rejected' | 'declined' | 'cancelled' | 'expired'; leader_note: string | null;
  created_by: string | null; decided_by: string | null; decided_at: string | null; created_at: string;
}
type Slot = { slot_no: number; platform: string; start_time: string; end_time: string };
export const REQ_STATUS: Record<string, [string, string]> = {
  open: ['Menunggu diambil', 'warn'], claimed: ['Menunggu leader', 'warn'], approved: ['Disetujui', 'ok'], rejected: ['Ditolak leader', 'bad'],
  declined: ['Ditolak host', 'bad'], cancelled: ['Dibatalkan', ''], expired: ['Kedaluwarsa', ''],
};
export const REQ_TYPE: Record<string, string> = { cover: 'Minta digantikan', swap: 'Tukar shift', open: 'Open shift' };

let slotCache: { at: number; slots: Map<number, Slot> } | null = null;
export async function slotMap(): Promise<Map<number, Slot>> {
  if (slotCache && Date.now() - slotCache.at < 60e3) return slotCache.slots;
  const { data } = await db().from('live_schedule_slots').select('slot_no, platform, start_time, end_time');
  slotCache = { at: Date.now(), slots: new Map((data ?? []).map((s) => [s.slot_no, s])) };
  return slotCache.slots;
}
export async function shiftWin(date: string, slot: number): Promise<ShiftWindow | null> {
  const s = (await slotMap()).get(slot);
  return s ? windowOf(date, s) : null;
}
const addDays = (d: string, k: number) => new Date(Date.parse(`${d}T00:00:00Z`) + k * 86400e3).toISOString().slice(0, 10);
export const shiftLabel = (w: ShiftWindow | null) => (w ? `${w.date.slice(8)}/${w.date.slice(5, 7)} ${w.startLabel}–${w.endLabel} ${w.platform === 'shopee' ? 'Shopee' : 'TikTok'}` : '–');

// Masalah bila `host` menjalankan shift (date, slot). `release` = shift milik host yang dilepas dalam pertukaran yang sama.
export async function conflictsFor(host: string, date: string, slot: number, release?: { date: string; slot: number }): Promise<string[]> {
  const target = await shiftWin(date, slot);
  if (!target) return ['slot tidak valid'];
  const [{ data: sched }, { data: leave }] = await Promise.all([
    db().from('live_schedule').select('date, slot_no').eq('host_code', host).gte('date', addDays(date, -1)).lte('date', addDays(date, 1)),
    db().from('live_leaves').select('kind').eq('host_code', host).eq('date', date).maybeSingle(),
  ]);
  const out: string[] = [];
  if (leave) out.push(`${host} ${leave.kind.toLowerCase()} di tanggal itu`);
  const mine = (sched ?? []).filter((r) => !(r.date === date && r.slot_no === slot) && !(release && r.date === release.date && r.slot_no === release.slot));
  let sameDay = 0;
  for (const r of mine) {
    const w = await shiftWin(r.date, r.slot_no); if (!w) continue;
    if (r.date === date) sameDay += 1;
    if (w.start < target.end && target.start < w.end) out.push(`bentrok dengan shift ${shiftLabel(w)}`);
    else if (w.platform === target.platform && (w.end.getTime() === target.start.getTime() || target.end.getTime() === w.start.getTime())) out.push(`8 jam nonstop di akun yang sama (${shiftLabel(w)})`);
  }
  if (sameDay >= 2) out.push(`${host} sudah punya ${sameDay} shift di tanggal itu`);
  return out;
}

export async function ownerOf(date: string, slot: number): Promise<string | null> {
  const { data } = await db().from('live_schedule').select('host_code').eq('date', date).eq('slot_no', slot).maybeSingle();
  return data?.host_code ?? null;
}

// Daftar masalah untuk ditampilkan ke leader / host sebelum keputusan
export async function requestProblems(r: ShiftReq, taker: string | null): Promise<string[]> {
  if (!taker) return [];
  if (r.type === 'swap' && r.swap_date && r.swap_slot && r.from_host) {
    const a = await conflictsFor(taker, r.date, r.slot_no, { date: r.swap_date, slot: r.swap_slot });
    const b = await conflictsFor(r.from_host, r.swap_date, r.swap_slot, { date: r.date, slot: r.slot_no });
    return [...a, ...b];
  }
  return conflictsFor(taker, r.date, r.slot_no);
}
