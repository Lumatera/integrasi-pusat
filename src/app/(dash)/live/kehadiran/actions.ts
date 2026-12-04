'use server';

import { revalidatePath } from 'next/cache';
import { editGuard } from '@/lib/access';
import { db } from '@/lib/db';
import { notifyHost, tglPendek } from '@/lib/notify';
import { jamWib, minutesEarly, minutesLate, type TimeEntry } from '@/lib/live-time';

export interface KState { ok?: string; error?: string }
const str = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
const HM = /^([01]\d|2[0-3]):[0-5]\d$/;

async function after(entries: Pick<TimeEntry, 'date'>[]) {
  // Rekap kehadiran bulanan untuk komisi diperbarui setelah keputusan leader
  for (const m of [...new Set(entries.map((e) => `${e.date.slice(0, 7)}-01`))]) await db().rpc('live_attendance_refresh', { p_month: m });
  for (const p of ['/live/kehadiran', '/saya', '/saya/kehadiran', '/live/komisi', '/live/pengaturan']) revalidatePath(p);
}

export async function approveEntriesAction(_: KState | undefined, f: FormData): Promise<KState> {
  const g = await editGuard('live'); if ('error' in g) return { error: g.error };
  const ids = str(f, 'ids').split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0);
  if (!ids.length) return { error: 'Tidak ada absen yang dipilih.' };
  const { data, error } = await db().from('live_time_entries')
    .update({ status: 'approved', decided_by: g.me.username, decided_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .in('id', ids).eq('status', 'pending').select('date');
  if (error) return { error: 'Gagal menyetujui.' };
  await after(data ?? []);
  return { ok: `${data?.length ?? 0} absen disetujui.` };
}

export async function rejectEntryAction(_: KState | undefined, f: FormData): Promise<KState> {
  const g = await editGuard('live'); if ('error' in g) return { error: g.error };
  const id = Number(str(f, 'id')); const note = str(f, 'note').slice(0, 300);
  if (!Number.isInteger(id) || !note) return { error: 'Isi alasan penolakan.' };
  const { data, error } = await db().from('live_time_entries')
    .update({ status: 'rejected', leader_note: note, decided_by: g.me.username, decided_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq('id', id).in('status', ['pending', 'approved']).select('host_code, date, sched_start').maybeSingle();
  if (error || !data) return { error: 'Gagal menolak (hanya absen yang sudah clock out).' };
  await notifyHost(data.host_code, { kind: 'absen', title: `Absen ditolak: ${tglPendek(data.date)} ${jamWib(data.sched_start)}`, body: `Alasan: ${note}`, link: '/saya/kehadiran' });
  await after([data]);
  return { ok: 'Absen ditolak; host diberi tahu.' };
}

// Jam HH:MM (WIB) relatif ke tanggal jadwal; jam yang lebih awal dari 6 jam sebelum jadwal mulai berarti hari berikutnya
function atDate(e: Pick<TimeEntry, 'date' | 'sched_start'>, hm: string): Date {
  let d = new Date(`${e.date}T${hm}:00+07:00`);
  if (d.getTime() < Date.parse(e.sched_start) - 6 * 3600e3) d = new Date(d.getTime() + 86400e3);
  return d;
}

export async function editEntryAction(_: KState | undefined, f: FormData): Promise<KState> {
  const g = await editGuard('live'); if ('error' in g) return { error: g.error };
  const id = Number(str(f, 'id')); const inHm = str(f, 'clock_in'); const outHm = str(f, 'clock_out'); const note = str(f, 'note').slice(0, 300) || null;
  if (!Number.isInteger(id) || !HM.test(inHm) || !HM.test(outHm)) return { error: 'Isi jam masuk dan keluar (JJ:MM).' };
  const { data: e } = await db().from('live_time_entries').select('*').eq('id', id).maybeSingle();
  if (!e) return { error: 'Absen tidak ditemukan.' };
  const cin = atDate(e, inHm); const cout = atDate(e, outHm);
  if (cout <= cin) return { error: 'Jam keluar harus setelah jam masuk.' };
  const { error } = await db().from('live_time_entries').update({
    clock_in: cin.toISOString(), clock_out: cout.toISOString(), out_source: 'leader', late_min: minutesLate(cin, new Date(e.sched_start)),
    early_min: minutesEarly(cout, new Date(e.sched_end)), status: 'approved', leader_note: note, decided_by: g.me.username,
    decided_at: new Date().toISOString(), updated_at: new Date().toISOString(),
  }).eq('id', id);
  if (error) return { error: 'Gagal menyimpan koreksi.' };
  await notifyHost(e.host_code, { kind: 'absen', title: `Absen dikoreksi leader: ${tglPendek(e.date)}`, body: `Masuk ${inHm}, keluar ${outHm}${note ? `. ${note}` : ''}`, link: '/saya/kehadiran' });
  await after([e]);
  return { ok: 'Koreksi disimpan dan disetujui.' };
}

// Leader mencatat absen untuk host yang lupa clock in (mis. HP mati), langsung disetujui
export async function addEntryAction(_: KState | undefined, f: FormData): Promise<KState> {
  const g = await editGuard('live'); if ('error' in g) return { error: g.error };
  const host = str(f, 'host'); const date = str(f, 'date'); const slot = Number(str(f, 'slot'));
  const inHm = str(f, 'clock_in'); const outHm = str(f, 'clock_out'); const note = str(f, 'note').slice(0, 300) || null;
  if (!/^[A-Z0-9_]{2,20}$/.test(host) || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isInteger(slot) || !HM.test(inHm) || !HM.test(outHm)) return { error: 'Data absen tidak lengkap.' };
  const { data: sl } = await db().from('live_schedule_slots').select('start_time, end_time').eq('slot_no', slot).maybeSingle();
  if (!sl) return { error: 'Slot tidak valid.' };
  const start = new Date(`${date}T${String(sl.start_time).slice(0, 5)}:00+07:00`);
  let end = new Date(`${date}T${String(sl.end_time).slice(0, 5)}:00+07:00`); if (end <= start) end = new Date(end.getTime() + 86400e3);
  const base = { date, sched_start: start.toISOString() };
  const cin = atDate(base, inHm); const cout = atDate(base, outHm);
  if (cout <= cin) return { error: 'Jam keluar harus setelah jam masuk.' };
  const { error } = await db().from('live_time_entries').insert({
    host_code: host, date, slot_no: slot, sched_start: start.toISOString(), sched_end: end.toISOString(), clock_in: cin.toISOString(), clock_out: cout.toISOString(),
    out_source: 'leader', late_min: minutesLate(cin, start), early_min: minutesEarly(cout, end), status: 'approved', leader_note: note ?? 'Dicatat leader',
    decided_by: g.me.username, decided_at: new Date().toISOString(),
  });
  if (error) return { error: /duplicate/i.test(error.message) ? 'Shift ini sudah punya absen.' : 'Gagal mencatat absen.' };
  await notifyHost(host, { kind: 'absen', title: `Absen dicatat leader: ${tglPendek(date)}`, body: `Masuk ${inHm}, keluar ${outHm}`, link: '/saya/kehadiran' });
  await after([{ date }]);
  return { ok: `Absen ${host} dicatat.` };
}
