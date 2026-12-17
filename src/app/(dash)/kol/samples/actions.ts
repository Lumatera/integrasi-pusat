'use server';

import { editGuard } from '@/lib/access';
import { revalidatePath } from 'next/cache';
import { db } from '@/lib/db';
import { edge } from '@/lib/edge';

export interface ReviewState { ok?: string; error?: string }

const REASONS = ['NOT_MATCH', 'OFFLINE', 'OUT_OF_STOCK', 'OTHER'];

// Tinjauan permintaan sampel dikirim ke TikTok (aksi nyata). Konfirmasi dilakukan di tampilan sebelum submit.
export async function reviewSampleAction(_: ReviewState | undefined, form: FormData): Promise<ReviewState> {
  {
    const g = await editGuard('kol'); if ('error' in g) return { error: g.error };
    // Approve/reject sample = tulis ke TikTok; seperti promo/kelola, CEO hanya melihat (audit 17 Des)
    if (g.me.ceo) return { error: 'Akun CEO hanya melihat. Review sample dilakukan leader divisi.' };
  }
  const id = String(form.get('id') ?? '');
  const result = String(form.get('result') ?? '');
  const reason = String(form.get('reason') ?? '');
  if (!/^\d{1,30}$/.test(id)) return { error: 'ID permintaan tidak valid.' };
  if (!['APPROVE', 'REJECT'].includes(result)) return { error: 'Tindakan tidak valid.' };
  if (result === 'REJECT' && !REASONS.includes(reason)) return { error: 'Pilih alasan penolakan.' };
  const { data: conn } = await db().from('marketplace_connections').select('id').eq('label', 'tiktok_shop').maybeSingle();
  if (!conn) return { error: 'Koneksi TikTok Shop tidak ditemukan.' };
  try {
    await edge('/admin/tiktok/kol/samples/review', { method: 'POST', body: { connection_id: conn.id, application_id: id, review_result: result, reject_reason: result === 'REJECT' ? reason : null } });
  } catch (e) {
    return { error: (e as Error).message };
  }
  await db().from('ops_action_log').insert({ action: 'tiktok_sample_review', source: 'manual', details: { application_id: id, result, reason: result === 'REJECT' ? reason : null } });
  revalidatePath('/kol/samples');
  return { ok: result === 'APPROVE' ? 'Disetujui. Status di daftar ikut berubah setelah sinkron berikutnya.' : 'Ditolak. Status di daftar ikut berubah setelah sinkron berikutnya.' };
}
