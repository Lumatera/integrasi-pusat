'use server';

import { revalidatePath } from 'next/cache';
import { editGuard } from '@/lib/access';
import { db } from '@/lib/db';
import { edge } from '@/lib/edge';
import { buildDelete, buildEditInfo, buildPost } from './payload';

type State = { ok?: string; error?: string } | undefined;
const PATH = '/video/kelola';

// Akses dicek dua kali: di sini (leader modul Marketplace, CEO hanya melihat) dan di Edge Function
// (MEMBER_ROUTES + mpWriteAllowed). Setiap aksi tulis tercatat di mp_write_log atas nama akun yang login.
async function guard(): Promise<{ error: string } | null> {
  const g = await editGuard('marketplace');
  if ('error' in g) return g;
  if (g.me.ceo) return { error: 'Akun CEO hanya melihat. Posting video dilakukan leader divisi Marketplace.' };
  return null;
}

async function loadRow(id: string) {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const { data } = await db().from('video_uploads').select('id, video_upload_id, post_id, status, covers').eq('id', id).maybeSingle();
  return data as { id: string; video_upload_id: string; post_id: string | null; status: string; covers: string[] | null } | null;
}

// ---- Upload (dipanggil langsung dari komponen klien, bukan lewat form) ----

export async function initUpload(f: { file_name: string; file_size: number; duration: number; mime: string }):
  Promise<{ id: string; upload_url: string; parts_total: number } | { error: string }> {
  const g = await guard();
  if (g) return g;
  try {
    return await edge('/admin/video/upload/init', { method: 'POST', body: f });
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function stepUpload(id: string): Promise<{ status: string; parts_done: number; parts_total: number } | { error: string }> {
  const g = await guard();
  if (g) return g;
  try {
    return await edge('/admin/video/upload/step', { method: 'POST', body: { id } });
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function checkUpload(id: string): Promise<{ status: string } | { error: string }> {
  const g = await guard();
  if (g) return g;
  try {
    const r = await edge<{ status: string }>('/admin/video/upload/status', { method: 'POST', body: { id } });
    if (r.status !== 'processing') revalidatePath(PATH);
    return r;
  } catch (e) {
    return { error: (e as Error).message };
  }
}

// ---- Aksi tulis (form dengan konfirmasi) ----

async function send(body: { action: string; params: Record<string, unknown> } | { error: string }): Promise<State> {
  if ('error' in body) return body;
  try {
    const r = await edge<{ label?: string }>('/admin/mp-write', { method: 'POST', body: { ...body, confirm: true } });
    revalidatePath(PATH);
    return { ok: `${r.label ?? 'Aksi'} berhasil.` };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function saveDraftAction(_: State, fd: FormData): Promise<State> {
  const g = await guard();
  if (g) return g;
  const row = await loadRow(String(fd.get('id') ?? ''));
  if (!row) return { error: 'Video tidak ditemukan.' };
  if (row.status !== 'ready' && row.status !== 'draft') return { error: 'Info video hanya bisa diubah sebelum diposting.' };
  return send(buildEditInfo({
    videoUploadId: row.video_upload_id,
    caption: String(fd.get('caption') ?? ''),
    cover: String(fd.get('cover') ?? ''),
    covers: row.covers ?? [],
    itemIds: fd.getAll('items').map(String),
    duet: fd.get('duet') === 'on',
    stitch: fd.get('stitch') === 'on',
    aigc: fd.get('aigc') === 'on',
    scheduleAt: String(fd.get('schedule') ?? ''),
    now: Date.now(),
  }));
}

export async function postAction(_: State, fd: FormData): Promise<State> {
  const g = await guard();
  if (g) return g;
  const row = await loadRow(String(fd.get('id') ?? ''));
  if (!row) return { error: 'Video tidak ditemukan.' };
  if (row.status !== 'draft') return { error: 'Simpan info video (draf) dulu sebelum posting.' };
  return send(buildPost(row.video_upload_id));
}

export async function deleteAction(_: State, fd: FormData): Promise<State> {
  const g = await guard();
  if (g) return g;
  const row = await loadRow(String(fd.get('id') ?? ''));
  if (!row) return { error: 'Video tidak ditemukan.' };
  if (!['ready', 'draft', 'posted', 'scheduled'].includes(row.status)) return { error: 'Video ini tidak bisa dihapus dari sini.' };
  return send(buildDelete(row));
}
