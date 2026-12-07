'use server';

import { revalidatePath } from 'next/cache';
import { editGuard } from '@/lib/access';
import { db } from '@/lib/db';
import { isMetric } from '@/lib/live-mission';
import { notifyHosts, tglPendek } from '@/lib/notify';

export interface MState { ok?: string; error?: string }
const CODE = /^[A-Z0-9_]{2,20}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const str = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
// Angka bulat: titik/koma = pemisah ribuan (format isian NumberInputs)
const whole = (v: string) => { const s = v.replace(/\D/g, ''); return s ? Number(s) : null; };

function done(msg: string): MState {
  for (const p of ['/live/misi', '/saya']) revalidatePath(p);
  return { ok: msg };
}

export async function saveMissionAction(_: MState | undefined, f: FormData): Promise<MState> {
  const g = await editGuard('live'); if ('error' in g) return { error: g.error };
  const id = Number(str(f, 'id')) || null;
  const title = str(f, 'title').slice(0, 120);
  const description = str(f, 'description').slice(0, 1000) || null;
  const platform = str(f, 'platform');
  const start = str(f, 'start_date'); const end = str(f, 'end_date');
  const reward = whole(str(f, 'reward'));
  if (!title) return { error: 'Judul misi wajib diisi.' };
  if (!['tiktok', 'shopee', 'all'].includes(platform)) return { error: 'Platform tidak valid.' };
  if (!DATE.test(start) || !DATE.test(end) || end < start) return { error: 'Periode misi tidak valid (tanggal selesai harus setelah tanggal mulai).' };
  if (reward == null) return { error: 'Isi bonus misi (rupiah).' };
  const criteria: { metric: string; target: number }[] = [];
  for (let i = 1; i <= 5; i++) {
    const metric = str(f, `metric_${i}`); const target = whole(str(f, `target_${i}`));
    if (!metric && target == null) continue;
    if (!isMetric(metric)) return { error: `Kriteria ${i}: pilih jenis capaian.` };
    if (!target) return { error: `Kriteria ${i}: isi target lebih dari 0.` };
    if (criteria.some((c) => c.metric === metric)) return { error: `Kriteria ${i}: jenis capaian sudah dipakai di kriteria lain.` };
    criteria.push({ metric, target });
  }
  if (!criteria.length) return { error: 'Tambahkan minimal satu kriteria (mis. Views ≥ 10.000).' };
  const all = f.get('all_hosts') === 'on';
  const hosts = all ? null : [...new Set(f.getAll('host').map((h) => String(h).toUpperCase()).filter((h) => CODE.test(h)))];
  if (hosts && !hosts.length) return { error: 'Pilih host sasaran atau centang "Semua host aktif".' };
  const row = { title, description, platform, start_date: start, end_date: end, reward, host_codes: hosts, criteria, updated_by: g.me.username, updated_at: new Date().toISOString() };
  if (id) {
    const { error } = await db().from('live_missions').update(row).eq('id', id);
    if (error) return { error: error.message };
    return done('Misi diperbarui.');
  }
  const { error } = await db().from('live_missions').insert({ ...row, created_by: g.me.username });
  if (error) return { error: error.message };
  // Kabari host sasaran (yang punya akun portal)
  let targets = hosts;
  if (!targets) {
    const { data } = await db().from('live_hosts').select('code').is('removed_at', null);
    targets = (data ?? []).map((r) => r.code as string);
  }
  await notifyHosts(targets, { kind: 'misi', title: `Misi baru: ${title}`, body: `Bonus Rp${reward.toLocaleString('id-ID')} · ${tglPendek(start)}–${tglPendek(end)}. Tulis #host<kode kamu> di judul video.`, link: '/saya#misi' });
  return done('Misi dibuat dan host sasaran sudah dikabari.');
}

export async function toggleMissionAction(_: MState | undefined, f: FormData): Promise<MState> {
  const g = await editGuard('live'); if ('error' in g) return { error: g.error };
  const id = Number(str(f, 'id')); const active = str(f, 'active') === '1';
  if (!id) return { error: 'Misi tidak ditemukan.' };
  const { error } = await db().from('live_missions').update({ active, updated_by: g.me.username, updated_at: new Date().toISOString() }).eq('id', id);
  if (error) return { error: error.message };
  return done(active ? 'Misi diaktifkan.' : 'Misi dinonaktifkan; host tidak lagi melihatnya.');
}

export async function deleteMissionAction(_: MState | undefined, f: FormData): Promise<MState> {
  const g = await editGuard('live'); if ('error' in g) return { error: g.error };
  const id = Number(str(f, 'id'));
  if (!id) return { error: 'Misi tidak ditemukan.' };
  const { count } = await db().from('live_mission_awards').select('mission_id', { count: 'exact', head: true }).eq('mission_id', id).not('paid_at', 'is', null);
  if (count) return { error: 'Misi ini sudah ada bonus yang dibayar. Nonaktifkan saja supaya catatannya tetap ada.' };
  const { error } = await db().from('live_missions').delete().eq('id', id);
  if (error) return { error: error.message };
  return done('Misi dihapus.');
}

export async function markPaidAction(_: MState | undefined, f: FormData): Promise<MState> {
  const g = await editGuard('live'); if ('error' in g) return { error: g.error };
  const id = Number(str(f, 'mission_id')); const host = str(f, 'host').toUpperCase(); const paid = str(f, 'paid') === '1';
  if (!id || !CODE.test(host)) return { error: 'Data tidak valid.' };
  const { data } = await db().from('live_mission_awards').select('mission_id').eq('mission_id', id).eq('host_code', host).maybeSingle();
  if (!data) return { error: 'Misi belum tercapai untuk host ini. Status selesai diperbarui otomatis tiap 5 menit.' };
  const { error } = await db().from('live_mission_awards').update(paid ? { paid_at: new Date().toISOString(), paid_by: g.me.username } : { paid_at: null, paid_by: null }).eq('mission_id', id).eq('host_code', host);
  if (error) return { error: error.message };
  return done(paid ? `Bonus ${host} ditandai dibayar.` : `Tanda dibayar ${host} dibatalkan.`);
}

export async function adjustAction(_: MState | undefined, f: FormData): Promise<MState> {
  const g = await editGuard('live'); if ('error' in g) return { error: g.error };
  const id = Number(str(f, 'mission_id')); const host = str(f, 'host').toUpperCase(); const metric = str(f, 'metric');
  const value = whole(str(f, 'value')); const note = str(f, 'note').slice(0, 300) || null;
  if (!id || !CODE.test(host) || !isMetric(metric)) return { error: 'Pilih host dan jenis capaian.' };
  if (value == null || value === 0) {
    await db().from('live_mission_adjust').delete().eq('mission_id', id).eq('host_code', host).eq('metric', metric);
    return done('Angka manual dihapus.');
  }
  const { error } = await db().from('live_mission_adjust').upsert({ mission_id: id, host_code: host, metric, value, note, updated_by: g.me.username, updated_at: new Date().toISOString() });
  if (error) return { error: error.message };
  return done(`Angka manual ${host} disimpan.`);
}

// Koreksi video → host. host kosong = ikuti penanda judul; "-" = bukan video host.
export async function setVideoHostAction(_: MState | undefined, f: FormData): Promise<MState> {
  const g = await editGuard('live'); if ('error' in g) return { error: g.error };
  const platform = str(f, 'platform') || 'tiktok_shop'; const video = str(f, 'video_id').replace(/\D/g, ''); const host = str(f, 'host').toUpperCase();
  if (!['tiktok_shop', 'shopee'].includes(platform) || !video) return { error: 'Isi ID video (angka).' };
  if (!host) {
    await db().from('live_video_host').delete().eq('platform', platform).eq('video_id', video);
    return done('Koreksi dihapus; host kembali mengikuti penanda di judul.');
  }
  if (host !== '-' && !CODE.test(host)) return { error: 'Host tidak valid.' };
  const { error } = await db().from('live_video_host').upsert({ platform, video_id: video, host_code: host === '-' ? null : host, updated_by: g.me.username, updated_at: new Date().toISOString() });
  if (error) return { error: error.message };
  return done(host === '-' ? 'Video ditandai bukan video host.' : `Video dipasangkan ke ${host}.`);
}
