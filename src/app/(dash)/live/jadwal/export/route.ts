import { getMe, canViewSub } from '@/lib/access';
import { findSub } from '@/lib/modules';
import { rpc } from '@/lib/db';
import { daysOf, type Assign, type SHost, type Slot } from '@/lib/live-schedule';

// CSV untuk input ke Zoom Shift (sama dengan tab "Export Zoom Shift" di spreadsheet)
export async function GET(req: Request) {
  const me = await getMe();
  const f = findSub('live', 'kalender')!;
  if (!me || !canViewSub(me, f.mod, f.sub)) return new Response('Tidak diizinkan', { status: 403 });
  const month = new URL(req.url).searchParams.get('bulan') ?? '';
  if (!/^\d{4}-\d{2}$/.test(month)) return new Response('Bulan tidak valid', { status: 400 });
  const d = await rpc<{ slots: Slot[]; hosts: SHost[]; schedule: Assign[] }>('dash_live_schedule', { p_month: `${month}-01` });
  const slots = [...d.slots].sort((a, b) => a.slot_no - b.slot_no);
  // Cegah formula injection di Excel/Sheets: nilai yang diawali = + - @ tab/CR diberi tanda kutip tunggal
  const esc = (raw: string) => {
    const v = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
    return /[",\n']/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
  };
  const lines = [['Tanggal', 'Mulai', 'Selesai', 'Selesai Tgl', 'Akun', 'Posisi Zoom Shift', 'Host', 'Nama di Zoom Shift', 'Catatan'].join(',')];
  for (const dt of daysOf(month)) for (const s of slots) {
    const a = d.schedule.find((x) => x.date === dt && x.slot === s.slot_no);
    const h = d.hosts.find((x) => x.code === a?.host);
    const cross = s.end_time < s.start_time;
    const endDate = cross ? new Date(Date.parse(`${dt}T00:00:00Z`) + 864e5).toISOString().slice(0, 10) : dt;
    lines.push([dt, s.start_time.slice(0, 5), s.end_time.slice(0, 5), endDate, s.platform.toUpperCase(), s.zoom_position ?? '', a?.host === 'PART_TIME' ? 'PART TIME' : a?.host ?? '', h?.zoom_name ?? '', cross ? 'Lewat tengah malam — di Zoom Shift dipecah 2 sif' : ''].map((v) => esc(String(v))).join(','));
  }
  return new Response('﻿' + lines.join('\n'), { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="jadwal-zoom-shift-${month}.csv"` } });
}
