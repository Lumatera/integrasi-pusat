'use server';

import { revalidatePath } from 'next/cache';
import { editGuard } from '@/lib/access';
import { db } from '@/lib/db';
import { notifyHost, tglPendek } from '@/lib/notify';

export interface JState { ok?: string; error?: string }
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const CODE = /^[A-Z0-9_]{2,20}$/;
const str = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
async function log(action: string, details: Record<string, unknown>) { await db().from('ops_action_log').insert({ action, source: 'manual', details }); }

// Ubah satu kotak jadwal (dipanggil langsung dari grid)
export async function setSlot(date: string, slot: number, host: string): Promise<JState> {
  const g = await editGuard('live'); if ('error' in g) return { error: g.error };
  if (!DATE.test(date) || !Number.isInteger(slot) || slot < 1 || slot > 12) return { error: 'Kotak jadwal tidak valid.' };
  if (host && !CODE.test(host)) return { error: 'Host tidak valid.' };
  const [{ data: prev }, { data: sl }] = await Promise.all([
    db().from('live_schedule').select('host_code').eq('date', date).eq('slot_no', slot).maybeSingle(),
    db().from('live_schedule_slots').select('platform, start_time, end_time').eq('slot_no', slot).maybeSingle(),
  ]);
  const { error } = host
    ? await db().from('live_schedule').upsert({ date, slot_no: slot, host_code: host, updated_by: g.me.username, updated_at: new Date().toISOString() })
    : await db().from('live_schedule').delete().eq('date', date).eq('slot_no', slot);
  if (error) return { error: 'Gagal menyimpan jadwal.' };
  await log('live_schedule_set', { date, slot, host: host || null, by: g.me.username });
  // Beri tahu host lama dan host baru bila penugasan berubah
  const oldHost = prev?.host_code ?? null;
  if (oldHost !== (host || null)) {
    const sesi = `${tglPendek(date)} ${String(sl?.start_time ?? '').slice(0, 5)}–${String(sl?.end_time ?? '').slice(0, 5)} ${sl?.platform === 'shopee' ? 'Shopee' : 'TikTok'}`;
    if (host) await notifyHost(host, { kind: 'jadwal', title: `Shift baru: ${sesi}`, body: oldHost ? `Menggantikan ${oldHost}.` : null, link: '/saya/jadwal' });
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
  const { error: e1 } = await db().from('live_hosts').update({ zoom_name: str(f, 'zoom_name') || null, employment: str(f, 'employment') || null, updated_at: new Date().toISOString() }).eq('code', host);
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
