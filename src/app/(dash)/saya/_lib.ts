import { db, rpc } from '@/lib/db';
import { todayWib } from '@/lib/filters';
import type { Me } from '@/lib/access';
import type { Assign, Leave, SHost, Slot } from '@/lib/live-schedule';
import { publishedWeeks, weekStartOf } from '@/lib/live-week';

export interface MyShift { date: string; slot: number; platform: string; start: string; end: string; startAt: Date; endAt: Date; note: string | null }
export interface MyMonth { month: string; shifts: MyShift[]; leaves: Leave[]; target: number | null; info: SHost | null }

const MONTH = /^\d{4}-\d{2}$/;
export const monthParam = (sp: Record<string, string | string[] | undefined>) => (typeof sp.bulan === 'string' && MONTH.test(sp.bulan) ? sp.bulan : todayWib().slice(0, 7));
export const shiftMonth = (m: string, k: number) => { const [y, mo] = m.split('-').map(Number); const d = new Date(Date.UTC(y, mo - 1 + k, 1)); return d.toISOString().slice(0, 7); };

// Jam slot dalam WIB; slot yang lewat tengah malam (mis. 22–02) selesai di hari berikutnya
function wibDate(date: string, time: string, addDay = 0): Date {
  const d = new Date(`${date}T${time.slice(0, 5)}:00+07:00`);
  return new Date(d.getTime() + addDay * 86400e3);
}

export async function loadMyMonth(host: string, month: string): Promise<MyMonth> {
  const [d, pub] = await Promise.all([
    rpc<{ slots: Slot[]; hosts: (SHost & { target: number | null })[]; schedule: Assign[]; leaves: Leave[] }>('dash_live_schedule', { p_month: `${month}-01` }),
    publishedWeeks(`${month}-01`, `${month}-31`),
  ]);
  const slots = new Map(d.slots.map((s) => [s.slot_no, s]));
  // Minggu draft belum terlihat oleh host
  const shifts = d.schedule.filter((a) => a.host === host && a.date.startsWith(month) && pub.has(weekStartOf(a.date))).map((a) => {
    const s = slots.get(a.slot)!;
    const cross = s.end_time <= s.start_time;
    return { date: a.date, slot: a.slot, platform: s.platform, start: s.start_time.slice(0, 5), end: s.end_time.slice(0, 5), startAt: wibDate(a.date, s.start_time), endAt: wibDate(a.date, s.end_time, cross ? 1 : 0), note: a.note ?? null };
  }).sort((a, b) => a.startAt.getTime() - b.startAt.getTime());
  const info = d.hosts.find((h) => h.code === host) ?? null;
  return { month, shifts, leaves: d.leaves.filter((l) => l.host_code === host && l.date.startsWith(month)), target: info?.target ?? null, info };
}

export interface NoticeRow { id: number; kind: string; title: string; body: string | null; link: string | null; created_at: string; read: boolean }

export async function myNotices(me: Me, host: string, limit = 50): Promise<NoticeRow[]> {
  const since = new Date(Date.now() - 60 * 86400e3).toISOString();
  const { data } = await db().from('app_notifications').select('id, kind, title, body, link, created_at')
    .eq('audience', 'host').eq('host_code', host).gte('created_at', since).order('created_at', { ascending: false }).limit(limit);
  const rows = data ?? [];
  if (!rows.length) return [];
  const { data: reads } = await db().from('app_notification_reads').select('notification_id').eq('admin_id', me.id).in('notification_id', rows.map((r) => r.id));
  const seen = new Set((reads ?? []).map((r) => r.notification_id));
  return rows.map((r) => ({ ...r, read: seen.has(r.id) }));
}

export const platformName = (p: string) => (p === 'shopee' ? 'Shopee' : 'TikTok');
const HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const BLN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
export const hariTanggal = (d: string) => { const x = new Date(`${d}T00:00:00Z`); return `${HARI[x.getUTCDay()]}, ${x.getUTCDate()} ${BLN[x.getUTCMonth()]}`; };
export const bulanLabel = (m: string) => `${BLN[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
export const relTime = (iso: string) => {
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'baru saja';
  if (s < 3600) return `${Math.floor(s / 60)} menit lalu`;
  if (s < 86400) return `${Math.floor(s / 3600)} jam lalu`;
  return `${Math.floor(s / 86400)} hari lalu`;
};
