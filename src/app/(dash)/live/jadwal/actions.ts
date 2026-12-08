'use server';

import { revalidatePath } from 'next/cache';
import { editGuard } from '@/lib/access';
import { db } from '@/lib/db';
import { notifyHost, tglPendek } from '@/lib/notify';
import { isWeekPublished } from '@/lib/live-week';

export interface JState { ok?: string; error?: string }
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const CODE = /^[A-Z0-9_]{2,20}$/;
const str = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
async function log(action: string, details: Record<string, unknown>) { await db().from('ops_action_log').insert({ action, source: 'manual', details }); }

// Ubah satu kotak jadwal (dipanggil langsung dari grid)
const cleanNote = (n: string | null | undefined) => { const t = (n ?? '').replace(/\s+/g, ' ').trim().slice(0, 200); return t || null; };

// Ubah satu kotak jadwal. note: undefined = biarkan catatan yang ada, null/'' = hapus catatan, teks = simpan catatan.
export async function setSlot(date: string, slot: number, host: string, note?: string | null): Promise<JState> {
  const g = await editGuard('live'); if ('error' in g) return { error: g.error };
  if (!DATE.test(date) || !Number.isInteger(slot) || slot < 1 || slot > 12) return { error: 'Kotak jadwal tidak valid.' };
  if (host && !CODE.test(host)) return { error: 'Host tidak valid.' };
  const [{ data: prev }, { data: sl }] = await Promise.all([
    db().from('live_schedule').select('host_code').eq('date', date).eq('slot_no', slot).maybeSingle(),
    db().from('live_schedule_slots').select('platform, start_time, end_time').eq('slot_no', slot).maybeSingle(),
  ]);
  const { error } = host
    ? await db().from('live_schedule').upsert({ date, slot_no: slot, host_code: host, ...(note !== undefined ? { note: cleanNote(note) } : {}), updated_by: g.me.username, updated_at: new Date().toISOString() })
    : await db().from('live_schedule').delete().eq('date', date).eq('slot_no', slot);
  if (error) return { error: 'Gagal menyimpan jadwal.' };
  await log('live_schedule_set', { date, slot, host: host || null, ...(note !== undefined ? { note: cleanNote(note) } : {}), by: g.me.username });
  // Beri tahu host lama dan host baru bila penugasan berubah
  const oldHost = prev?.host_code ?? null;
  // Notifikasi hanya untuk minggu yang sudah terbit dan shift yang belum lewat
  const startsAt = sl?.start_time ? Date.parse(`${date}T${String(sl.start_time).slice(0, 5)}:00+07:00`) : 0;
  if (oldHost !== (host || null) && startsAt > Date.now() && (await isWeekPublished(date))) {
    const sesi = `${tglPendek(date)} ${String(sl?.start_time ?? '').slice(0, 5)}–${String(sl?.end_time ?? '').slice(0, 5)} ${sl?.platform === 'shopee' ? 'Shopee' : 'TikTok'}`;
    const nb = note !== undefined ? cleanNote(note) : null;
    const body = [oldHost ? `Menggantikan ${oldHost}.` : '', nb ? `Catatan: ${nb}` : ''].filter(Boolean).join(' ') || null;
    if (host) await notifyHost(host, { kind: 'jadwal', title: `Shift baru: ${sesi}`, body, link: '/saya/jadwal' });
    if (oldHost) await notifyHost(oldHost, { kind: 'jadwal', title: `Shift dilepas: ${sesi}`, body: host ? `Digantikan ${host}.` : 'Slot dikosongkan leader.', link: '/saya/jadwal' });
  }
  revalidatePath('/live/kalender');
  return { ok: 'Tersimpan.' };
}

export async function addLeaveAction(_: JState | undefined, f: FormData): Promise<JState> {
  const g = await editGuard('live'); if ('error' in g) return { error: g.error };
  const date = str(f, 'date'); const host = str(f, 'host'); const kind = str(f, 'kind') || 'Libur'; const note = str(f, 'note') || null;
  if (!DATE.test(date) || !CODE.test(host)) return { error: 'Isi tanggal dan host.' };
  if (!['Libur', 'Cuti', 'Izin', 'Sakit'].includes(kind)) return { error: 'Jenis tidak valid.' };
  const { error } = await db().from('live_leaves').upsert({ date, host_code: host, kind, note, updated_by: g.me.username, updated_at: new Date().toISOString() });
  if (error) return { error: 'Gagal menyimpan libur.' };
  await log('live_leave_add', { date, host, kind, by: g.me.username });
  await notifyHost(host, { kind: 'libur', title: `${kind} dicatat: ${tglPendek(date)}`, body: note, link: '/saya/jadwal' });
  revalidatePath('/live/kalender');
  return { ok: `${kind} ${host} tanggal ${date} dicatat.` };
}

export async function deleteLeaveAction(_: JState | undefined, f: FormData): Promise<JState> {
  const g = await editGuard('live'); if ('error' in g) return { error: g.error };
  const date = str(f, 'date'); const host = str(f, 'host');
  if (!DATE.test(date) || !CODE.test(host)) return { error: 'Data tidak valid.' };
  const { error } = await db().from('live_leaves').delete().eq('date', date).eq('host_code', host);
  if (error) return { error: 'Gagal menghapus.' };
  await log('live_leave_delete', { date, host, by: g.me.username });
  await notifyHost(host, { kind: 'libur', title: `Libur dihapus: ${tglPendek(date)}`, link: '/saya/jadwal' });
  revalidatePath('/live/kalender');
  return { ok: 'Dihapus.' };
}

export async function saveHostScheduleAction(_: JState | undefined, f: FormData): Promise<JState> {
  const g = await editGuard('live'); if ('error' in g) return { error: g.error };
  const month = str(f, 'month'); const host = str(f, 'host');
  if (!/^\d{4}-\d{2}$/.test(month) || !CODE.test(host)) return { error: 'Data tidak valid.' };
  const target = str(f, 'target');
  if (target && !/^\d{1,3}$/.test(target)) return { error: 'Target sesi harus angka.' };
  const { error: e1 } = await db().from('live_hosts').update({ zoom_name: str(f, 'zoom_name') || null, updated_at: new Date().toISOString() }).eq('code', host);
  const { error: e2 } = target
    ? await db().from('live_schedule_targets').upsert({ month: `${month}-01`, host_code: host, target_sessions: Number(target), updated_by: g.me.username, updated_at: new Date().toISOString() })
    : await db().from('live_schedule_targets').delete().eq('month', `${month}-01`).eq('host_code', host);
  if (e1 || e2) return { error: 'Gagal menyimpan.' };
  await log('live_host_schedule', { month, host, target: target || null, by: g.me.username });
  revalidatePath('/live/kalender');
  return { ok: `${host} disimpan.` };
}

export async function applySuggestionAction(_: JState | undefined, f: FormData): Promise<JState> {
  const date = str(f, 'date'); const slot = Number(str(f, 'slot')); const host = str(f, 'host');
  const r = await setSlot(date, slot, host);
  return r.ok ? { ok: `Diganti ke ${host}.` } : r;
}

export async function copyPrevMonthAction(_: JState | undefined, f: FormData): Promise<JState> {
  const g = await editGuard('live'); if ('error' in g) return { error: g.error };
  const month = str(f, 'month'); if (!/^\d{4}-\d{2}$/.test(month)) return { error: 'Bulan tidak valid.' };
  const [y, m] = month.split('-').map(Number);
  const prev = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
  const { data: t } = await db().from('live_schedule_targets').select('host_code, target_sessions').eq('month', `${prev}-01`);
  if (!t?.length) return { error: `Target sesi ${prev} belum ada untuk disalin.` };
  const { error } = await db().from('live_schedule_targets').upsert(t.map((r) => ({ month: `${month}-01`, host_code: r.host_code, target_sessions: r.target_sessions, updated_by: g.me.username })), { onConflict: 'month,host_code', ignoreDuplicates: true });
  if (error) return { error: 'Gagal menyalin target.' };
  revalidatePath('/live/kalender');
  return { ok: `Target sesi ${prev} disalin ke ${month} (yang sudah ada tidak ditimpa).` };
}

// ---------- Editor mingguan (gaya ZoomShift) ----------
const WEEK = /^\d{4}-\d{2}-\d{2}$/;
const plusDays = (d: string, k: number) => new Date(Date.parse(`${d}T00:00:00Z`) + k * 86400e3).toISOString().slice(0, 10);
const fmtRange = (ws: string) => `${tglPendek(ws)}–${tglPendek(plusDays(ws, 6))}`;

// Ganti jam shift: pindah ke slot lain di hari yang sama untuk host yang sama
export async function changeSlotAction(date: string, fromSlot: number, toSlot: number): Promise<JState> {
  const g = await editGuard('live'); if ('error' in g) return { error: g.error };
  if (!DATE.test(date) || fromSlot === toSlot) return { error: 'Data tidak valid.' };
  const { data: cur } = await db().from('live_schedule').select('slot_no, host_code, note').eq('date', date).in('slot_no', [fromSlot, toSlot]);
  const src = cur?.find((r) => r.slot_no === fromSlot);
  const host = src?.host_code;
  if (!host) return { error: 'Shift asal tidak ditemukan.' };
  if (cur?.some((r) => r.slot_no === toSlot)) return { error: 'Slot tujuan sudah terisi.' };
  const a = await setSlot(date, toSlot, host, src?.note ?? null); if (a.error) return a;
  return setSlot(date, fromSlot, '');
}

export async function publishWeekAction(weekStart: string): Promise<JState> {
  const g = await editGuard('live'); if ('error' in g) return { error: g.error };
  if (!WEEK.test(weekStart) || new Date(`${weekStart}T00:00:00Z`).getUTCDay() !== 1) return { error: 'Minggu tidak valid.' };
  const { error } = await db().from('live_schedule_weeks').upsert({ week_start: weekStart, published_by: g.me.username, published_at: new Date().toISOString() });
  if (error) return { error: 'Gagal menerbitkan.' };
  const { data: rows } = await db().from('live_schedule').select('host_code').gte('date', weekStart).lte('date', plusDays(weekStart, 6));
  const count = new Map<string, number>();
  for (const r of rows ?? []) count.set(r.host_code, (count.get(r.host_code) ?? 0) + 1);
  const { data: accts } = await db().from('admin_users').select('host_code').not('host_code', 'is', null);
  for (const a of accts ?? []) {
    const n = count.get(a.host_code as string) ?? 0;
    if (n) await notifyHost(a.host_code as string, { kind: 'jadwal', title: `Jadwal ${fmtRange(weekStart)} terbit: ${n} shift`, body: 'Cek detailnya di Jadwal Saya.', link: '/saya/jadwal' });
  }
  await log('live_week_publish', { weekStart, by: g.me.username });
  revalidatePath('/live/kalender');
  return { ok: `Jadwal ${fmtRange(weekStart)} diterbitkan; ${count.size} host diberi tahu.` };
}

export async function saveTemplateAction(name: string, weekStart: string): Promise<JState> {
  const g = await editGuard('live'); if ('error' in g) return { error: g.error };
  const nm = name.trim().slice(0, 60);
  if (!nm) return { error: 'Isi nama template.' };
  if (!WEEK.test(weekStart)) return { error: 'Minggu tidak valid.' };
  const { data: rows } = await db().from('live_schedule').select('date, slot_no, host_code').gte('date', weekStart).lte('date', plusDays(weekStart, 6));
  if (!rows?.length) return { error: 'Minggu ini masih kosong.' };
  const pattern = rows.map((r) => ({ dow: Math.round((Date.parse(`${r.date}T00:00:00Z`) - Date.parse(`${weekStart}T00:00:00Z`)) / 86400e3) + 1, slot_no: r.slot_no, host_code: r.host_code }));
  const { error } = await db().from('live_schedule_templates').upsert({ name: nm, pattern, created_by: g.me.username, created_at: new Date().toISOString() }, { onConflict: 'name' });
  if (error) return { error: 'Gagal menyimpan template.' };
  await log('live_template_save', { name: nm, weekStart, n: pattern.length, by: g.me.username });
  revalidatePath('/live/kalender');
  return { ok: `Template "${nm}" disimpan (${pattern.length} shift).` };
}

export async function deleteTemplateAction(id: number): Promise<JState> {
  const g = await editGuard('live'); if ('error' in g) return { error: g.error };
  const { error } = await db().from('live_schedule_templates').delete().eq('id', id);
  if (error) return { error: 'Gagal menghapus template.' };
  revalidatePath('/live/kalender');
  return { ok: 'Template dihapus.' };
}

// Terapkan pola (template atau minggu lalu) ke minggu tujuan. mode 'fill' = isi slot kosong saja, 'overwrite' = ganti seluruh minggu.
// Host yang libur di tanggal itu atau sudah tidak aktif dilewati.
export async function applyPatternAction(source: string, weekStart: string, mode: 'fill' | 'overwrite'): Promise<JState> {
  const g = await editGuard('live'); if ('error' in g) return { error: g.error };
  if (!WEEK.test(weekStart) || !['fill', 'overwrite'].includes(mode)) return { error: 'Data tidak valid.' };
  const sb = db();
  let pattern: { dow: number; slot_no: number; host_code: string }[] = [];
  let label = '';
  if (source === 'prev') {
    const prev = plusDays(weekStart, -7);
    const { data } = await sb.from('live_schedule').select('date, slot_no, host_code').gte('date', prev).lte('date', plusDays(prev, 6));
    pattern = (data ?? []).map((r) => ({ dow: Math.round((Date.parse(`${r.date}T00:00:00Z`) - Date.parse(`${prev}T00:00:00Z`)) / 86400e3) + 1, slot_no: r.slot_no, host_code: r.host_code }));
    label = 'minggu lalu';
  } else {
    const { data } = await sb.from('live_schedule_templates').select('name, pattern').eq('id', Number(source)).maybeSingle();
    if (!data) return { error: 'Template tidak ditemukan.' };
    pattern = data.pattern as typeof pattern; label = `template "${data.name}"`;
  }
  if (!pattern.length) return { error: `Pola ${label} kosong.` };
  const end = plusDays(weekStart, 6);
  const [{ data: existing }, { data: leaves }, { data: hosts }] = await Promise.all([
    sb.from('live_schedule').select('date, slot_no').gte('date', weekStart).lte('date', end),
    sb.from('live_leaves').select('date, host_code').gte('date', weekStart).lte('date', end),
    sb.from('live_hosts').select('code').eq('active', true),
  ]);
  const active = new Set((hosts ?? []).map((h) => h.code));
  const off = new Set((leaves ?? []).map((l) => `${l.date}|${l.host_code}`));
  const filled = new Set((existing ?? []).map((e) => `${e.date}|${e.slot_no}`));
  let skipped = 0;
  const rows = pattern.flatMap((p) => {
    const date = plusDays(weekStart, p.dow - 1);
    if (!active.has(p.host_code) || off.has(`${date}|${p.host_code}`)) { skipped += 1; return []; }
    if (mode === 'fill' && filled.has(`${date}|${p.slot_no}`)) return [];
    return [{ date, slot_no: p.slot_no, host_code: p.host_code, updated_by: `${g.me.username} (${label})`, updated_at: new Date().toISOString() }];
  });
  if (mode === 'overwrite') { const { error } = await sb.from('live_schedule').delete().gte('date', weekStart).lte('date', end); if (error) return { error: 'Gagal mengosongkan minggu.' }; }
  if (rows.length) { const { error } = await sb.from('live_schedule').upsert(rows); if (error) return { error: 'Gagal menerapkan pola.' }; }
  await log('live_pattern_apply', { source, weekStart, mode, n: rows.length, skipped, by: g.me.username });
  revalidatePath('/live/kalender');
  return { ok: `${rows.length} shift diisi dari ${label}${skipped ? `; ${skipped} dilewati (host libur/tidak aktif)` : ''}.` };
}

// Kosongkan satu minggu untuk disusun ulang. Hanya shift yang belum dimulai yang dihapus;
// shift yang sudah lewat tetap disimpan karena menjadi dasar kehadiran dan komisi.
// Minggu yang sudah terbit dikembalikan ke draft (agar penyusunan ulang tidak mengirim notifikasi per kotak),
// dan host yang shift-nya dihapus diberi satu notifikasi ringkas.
export type ShiftRow = { date: string; slot_no: number; host_code: string };
export interface ClearState extends JState { clearId?: number; n?: number }
export async function clearWeekAction(weekStart: string): Promise<ClearState> {
  const g = await editGuard('live'); if ('error' in g) return { error: g.error };
  if (!WEEK.test(weekStart) || new Date(`${weekStart}T00:00:00Z`).getUTCDay() !== 1) return { error: 'Minggu tidak valid.' };
  const sb = db();
  const end = plusDays(weekStart, 6);
  const [{ data: rows }, { data: slots }, { data: wk }] = await Promise.all([
    sb.from('live_schedule').select('date, slot_no, host_code').gte('date', weekStart).lte('date', end),
    sb.from('live_schedule_slots').select('slot_no, start_time'),
    sb.from('live_schedule_weeks').select('week_start').eq('week_start', weekStart).maybeSingle(),
  ]);
  const startOf = new Map((slots ?? []).map((s) => [s.slot_no, String(s.start_time).slice(0, 5)]));
  const now = Date.now();
  const all = (rows ?? []) as ShiftRow[];
  const removed = all.filter((r) => Date.parse(`${r.date}T${startOf.get(r.slot_no) ?? '00:00'}:00+07:00`) > now);
  const kept = all.length - removed.length;
  if (!removed.length) return { error: kept ? 'Semua shift minggu ini sudah berjalan; tidak ada yang bisa dikosongkan.' : 'Minggu ini sudah kosong.' };

  const byDate = new Map<string, number[]>();
  for (const r of removed) byDate.set(r.date, [...(byDate.get(r.date) ?? []), r.slot_no]);
  for (const [date, nos] of byDate) {
    const { error } = await sb.from('live_schedule').delete().eq('date', date).in('slot_no', nos);
    if (error) return { error: 'Gagal mengosongkan jadwal.' };
  }
  const wasPublished = !!wk;
  if (wasPublished) {
    await sb.from('live_schedule_weeks').delete().eq('week_start', weekStart);
    const hosts = new Map<string, number>();
    for (const r of removed) hosts.set(r.host_code, (hosts.get(r.host_code) ?? 0) + 1);
    for (const [host, n] of hosts) {
      await notifyHost(host, { kind: 'jadwal', title: `Jadwal ${fmtRange(weekStart)} disusun ulang`, body: `${n} shift yang belum berjalan dikosongkan leader. Tunggu jadwal baru diterbitkan.`, link: '/saya/jadwal' });
    }
  }
  const { data: lg } = await sb.from('ops_action_log')
    .insert({ action: 'live_week_clear', source: 'manual', details: { weekStart, removed, kept, wasPublished, by: g.me.username } })
    .select('id').single();
  revalidatePath('/live/kalender');
  return {
    ok: `${removed.length} shift dikosongkan${kept ? `; ${kept} shift yang sudah berjalan tetap disimpan` : ''}.${wasPublished ? ' Minggu ini kembali ke draft; host yang terdampak sudah diberi tahu.' : ''}`,
    clearId: lg?.id ?? undefined, n: removed.length,
  };
}

// Urungkan pengosongan. Hanya menerima id log 'live_week_clear'; daftar shift dibaca dari log di server (bukan dari browser),
// satu log hanya bisa dipakai sekali, dan baris disaring ulang: kotak masih kosong, shift belum dimulai, host masih aktif.
export async function restoreShiftsAction(clearId: number): Promise<JState> {
  const g = await editGuard('live'); if ('error' in g) return { error: g.error };
  if (!Number.isInteger(clearId) || clearId <= 0) return { error: 'Data tidak valid.' };
  const sb = db();
  const { data: lg } = await sb.from('ops_action_log').select('id, details').eq('id', clearId).eq('action', 'live_week_clear').maybeSingle();
  const d = lg?.details as { weekStart?: string; removed?: ShiftRow[]; wasPublished?: boolean; restored_at?: string } | undefined;
  if (!d?.weekStart || !Array.isArray(d.removed)) return { error: 'Catatan pengosongan tidak ditemukan.' };
  if (d.restored_at) return { error: 'Pengosongan ini sudah diurungkan.' };
  const weekStart = d.weekStart, end = plusDays(weekStart, 6);
  const [{ data: cur }, { data: slots }, { data: hosts }] = await Promise.all([
    sb.from('live_schedule').select('date, slot_no').gte('date', weekStart).lte('date', end),
    sb.from('live_schedule_slots').select('slot_no, start_time'),
    sb.from('live_hosts').select('code').eq('active', true),
  ]);
  const filled = new Set((cur ?? []).map((c) => `${c.date}|${c.slot_no}`));
  const startOf = new Map((slots ?? []).map((s) => [s.slot_no, String(s.start_time).slice(0, 5)]));
  const active = new Set((hosts ?? []).map((h) => h.code));
  const now = Date.now();
  const put = d.removed
    .filter((r) => !filled.has(`${r.date}|${r.slot_no}`) && active.has(r.host_code) && startOf.has(r.slot_no)
      && Date.parse(`${r.date}T${startOf.get(r.slot_no)}:00+07:00`) > now)
    .map((r) => ({ date: r.date, slot_no: r.slot_no, host_code: r.host_code, updated_by: `${g.me.username} (urungkan)`, updated_at: new Date().toISOString() }));
  if (put.length) { const { error } = await sb.from('live_schedule').upsert(put); if (error) return { error: 'Gagal mengembalikan jadwal.' }; }
  if (d.wasPublished) await sb.from('live_schedule_weeks').upsert({ week_start: weekStart, published_by: g.me.username, published_at: new Date().toISOString() });
  await sb.from('ops_action_log').update({ details: { ...d, restored_at: new Date().toISOString(), restored_by: g.me.username } }).eq('id', clearId);
  await log('live_week_restore', { clearId, weekStart, n: put.length, skipped: d.removed.length - put.length, by: g.me.username });
  revalidatePath('/live/kalender');
  const skipped = d.removed.length - put.length;
  return { ok: `${put.length} shift dikembalikan${skipped ? `; ${skipped} dilewati (kotak sudah terisi, shift sudah lewat, atau host tidak aktif)` : ''}.` };
}

// Atur libur langsung dari editor mingguan: kind = Libur/Cuti/Izin/Sakit untuk mencatat/mengganti, null untuk menghapus (host masuk kerja).
const LEAVE_KINDS = ['Libur', 'Cuti', 'Izin', 'Sakit'];
export async function setLeaveAction(date: string, host: string, kind: string | null): Promise<JState> {
  const g = await editGuard('live'); if ('error' in g) return { error: g.error };
  if (!DATE.test(date) || !CODE.test(host) || host === 'PART_TIME') return { error: 'Data tidak valid.' };
  if (kind !== null && !LEAVE_KINDS.includes(kind)) return { error: 'Jenis tidak valid.' };
  const sb = db();
  const { data: prev } = await sb.from('live_leaves').select('kind').eq('date', date).eq('host_code', host).maybeSingle();
  if ((prev?.kind ?? null) === kind) return { ok: 'Tidak ada perubahan.' };
  const { error } = kind
    ? await sb.from('live_leaves').upsert({ date, host_code: host, kind, updated_by: g.me.username, updated_at: new Date().toISOString() })
    : await sb.from('live_leaves').delete().eq('date', date).eq('host_code', host);
  if (error) return { error: 'Gagal menyimpan libur.' };
  await log(kind ? 'live_leave_add' : 'live_leave_delete', { date, host, kind, prev: prev?.kind ?? null, by: g.me.username, via: 'editor' });
  await notifyHost(host, kind
    ? { kind: 'libur', title: `${kind} dicatat: ${tglPendek(date)}`, body: prev ? `Sebelumnya ${prev.kind}.` : null, link: '/saya/jadwal' }
    : { kind: 'libur', title: `${prev?.kind ?? 'Libur'} dibatalkan: ${tglPendek(date)}`, body: 'Kamu dijadwalkan masuk seperti biasa.', link: '/saya/jadwal' });
  revalidatePath('/live/kalender');
  return { ok: kind ? `${kind} ${host} ${tglPendek(date)} dicatat.` : `${prev?.kind ?? 'Libur'} ${host} ${tglPendek(date)} dihapus.` };
}

// Ubah catatan satu shift tanpa mengubah host-nya.
export async function setShiftNoteAction(date: string, slot: number, note: string): Promise<JState> {
  const g = await editGuard('live'); if ('error' in g) return { error: g.error };
  if (!DATE.test(date) || !Number.isInteger(slot) || slot < 1 || slot > 12) return { error: 'Data tidak valid.' };
  const n = cleanNote(note);
  const { data, error } = await db().from('live_schedule').update({ note: n, updated_by: g.me.username, updated_at: new Date().toISOString() })
    .eq('date', date).eq('slot_no', slot).not('host_code', 'is', null).select('host_code');
  if (error) return { error: 'Gagal menyimpan catatan.' };
  if (!data?.length) return { error: 'Shift tidak ditemukan.' };
  await log('live_schedule_note', { date, slot, note: n, by: g.me.username });
  revalidatePath('/live/kalender');
  return { ok: n ? 'Catatan disimpan.' : 'Catatan dihapus.' };
}
