'use server';

import { revalidatePath } from 'next/cache';
import { editGuard } from '@/lib/access';
import { db } from '@/lib/db';

type State = { ok?: string; error?: string } | undefined;

export async function saveCrmTarget(_: State, form: FormData): Promise<State> {
  const g = await editGuard('crm'); if ('error' in g) return { error: g.error };
  const month = String(form.get('month') ?? '');
  if (!/^\d{4}-\d{2}$/.test(month)) return { error: 'Pilih bulan.' };
  const raw = String(form.get('target') ?? '').replace(/[.,\s]/g, '');
  const target = Number(raw);
  if (!raw || !Number.isFinite(target) || target < 0) return { error: 'Isi target omzet dalam rupiah.' };
  const row = { month, target, updated_by: g.me.username, updated_at: new Date().toISOString() };
  const { error } = await db().from('crm_targets').upsert(row, { onConflict: 'month' });
  if (error) return { error: 'Gagal menyimpan target.' };
  await db().from('ops_action_log').insert({ action: 'crm_target', source: 'manual', details: row });
  revalidatePath('/crm');
  return { ok: `Target ${month} disimpan.` };
}
