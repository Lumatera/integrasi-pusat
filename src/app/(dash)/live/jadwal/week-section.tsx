import { db } from '@/lib/db';
import { todayWib } from '@/lib/filters';
import { dateTime } from '@/lib/format';
import { addDays, weekStartOf } from '@/lib/live-week';
import { WeekEditor, type WHost } from './week-editor';

const COLORS = ['#e07a5f', '#3d9a8b', '#7b6cd9', '#d4a017', '#c75b9b', '#4f8fd6', '#6aa84f', '#b5651d', '#8e7cc3', '#e06666', '#45818e', '#a64d79', '#93a74a', '#cc7a00'];

// Editor jadwal mingguan gaya ZoomShift: baris per host, kolom per hari, pilihan jam di dalam kotak
export async function WeekSection({ sp, canEdit, hrefWith }: { sp: Record<string, string | string[] | undefined>; canEdit: boolean; hrefWith: (extra: Record<string, string>) => string }) {
  const today = todayWib();
  const ws = weekStartOf(typeof sp.minggu === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(sp.minggu) ? sp.minggu : today);
  const days = Array.from({ length: 7 }, (_, i) => addDays(ws, i));
  const month = ws.slice(0, 7);
  const sb = db();
  const [{ data: slots }, { data: sched }, { data: leaves }, { data: hosts }, { data: targets }, { data: monthRows }, { data: pub }, { data: tpls }] = await Promise.all([
    sb.from('live_schedule_slots').select('slot_no, platform, start_time, end_time'),
    sb.from('live_schedule').select('date, slot_no, host_code, note').gte('date', addDays(ws, -1)).lte('date', addDays(ws, 7)),
    sb.from('live_leaves').select('date, host_code, kind').gte('date', ws).lte('date', addDays(ws, 6)),
    sb.from('live_hosts').select('code, name, zoom_name, active, work_type').eq('active', true).is('removed_at', null).order('code'),
    sb.from('live_schedule_targets').select('host_code, target_sessions').eq('month', `${month}-01`),
    sb.from('live_schedule').select('host_code').gte('date', `${month}-01`).lte('date', `${month}-31`),
    sb.from('live_schedule_weeks').select('published_at, published_by').eq('week_start', ws).maybeSingle(),
    sb.from('live_schedule_templates').select('id, name, pattern').order('name'),
  ]);
  const { data: accts } = await sb.from('admin_users').select('host_code').not('host_code', 'is', null);
  const withAcct = new Set((accts ?? []).map((a) => a.host_code as string));
  const monthCount = new Map<string, number>();
  for (const r of monthRows ?? []) monthCount.set(r.host_code, (monthCount.get(r.host_code) ?? 0) + 1);
  const tgt = new Map((targets ?? []).map((t) => [t.host_code, t.target_sessions as number]));
  // Urutan baris: Full-Time, Freelance, Part-Time, tipe belum diatur, lalu PART TIME (slot terbuka)
  const rank = (h: { code: string; work_type: string | null }) => (h.code === 'PART_TIME' ? 4 : h.work_type === 'full_time' ? 0 : h.work_type === 'freelance' ? 1 : h.work_type === 'part_time' ? 2 : 3);
  // Baris: host jadwal reguler (punya akun portal, target sesi, atau shift bulan ini/minggu ini) + PART TIME
  const inWeek = new Set((sched ?? []).map((r) => r.host_code));
  const list = (hosts ?? []).filter((h) => h.code === 'PART_TIME' || withAcct.has(h.code) || tgt.has(h.code) || monthCount.has(h.code) || inWeek.has(h.code)).sort((a, b) => rank(a) - rank(b) || a.code.localeCompare(b.code));
  const whosts: WHost[] = list.map((h, i) => ({
    group: h.code === 'PART_TIME' ? 'Slot terbuka' : h.work_type === 'full_time' ? 'Full-Time' : h.work_type === 'freelance' ? 'Freelance' : h.work_type === 'part_time' ? 'Part-Time' : 'Tipe belum diatur',
    code: h.code, label: h.code === 'PART_TIME' ? 'PART TIME' : h.code, target: tgt.get(h.code) ?? null, monthCount: monthCount.get(h.code) ?? 0, color: COLORS[i % COLORS.length],
  }));
  const assign: Record<string, string> = {};
  const notes: Record<string, string> = {};
  for (const r of sched ?? []) { assign[`${r.date}|${r.slot_no}`] = r.host_code; if (r.note) notes[`${r.date}|${r.slot_no}`] = r.note; }
  const lv: Record<string, string> = {};
  for (const l of leaves ?? []) lv[`${l.date}|${l.host_code}`] = l.kind;
  return (
    <section className="panel stack">
      <WeekEditor
        weekStart={ws} days={days} today={today} canEdit={canEdit}
        prevHref={hrefWith({ minggu: addDays(ws, -7) })} nextHref={hrefWith({ minggu: addDays(ws, 7) })} todayHref={hrefWith({ minggu: today })}
        slots={(slots ?? []).map((s) => ({ slot_no: s.slot_no, platform: s.platform, start: String(s.start_time).slice(0, 5), end: String(s.end_time).slice(0, 5) }))}
        hosts={whosts} assign={assign} notes={notes} leaves={lv}
        published={!!pub} publishedInfo={pub ? `Diterbitkan ${dateTime(pub.published_at)} oleh ${pub.published_by ?? '–'}` : null}
        templates={(tpls ?? []).map((t) => ({ id: t.id, name: t.name, n: Array.isArray(t.pattern) ? t.pattern.length : 0 }))}
      />
    </section>
  );
}
