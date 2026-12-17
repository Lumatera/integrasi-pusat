'use server';

import { revalidatePath } from 'next/cache';
import { editGuard } from '@/lib/access';
import { db } from '@/lib/db';

export interface TargetState { ok?: string; error?: string }
const CH = ['shopee', 'tiktok', 'meta_cpas', 'meta_wa'];
const num = (v: FormDataEntryValue | null) => {
  const s = String(v ?? '').trim().replace(/\./g, '').replace(',', '.');
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? n : NaN;
};
// Desimal (ROAS): "3.5", "3,5", dan "10,00" sama-sama sah; titik di sini bukan pemisah ribuan
const dec = (v: FormDataEntryValue | null) => {
  const s = String(v ?? '').trim().replace(',', '.');
  if (!s) return null;
  const n = /^\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : NaN;
};

export async function saveAdsTarget(_: TargetState | undefined, form: FormData): Promise<TargetState> {
  const g = await editGuard('ads'); if ('error' in g) return { error: g.error };
  const month = String(form.get('month') ?? '');
  const channel = String(form.get('channel') ?? '');
  if (!/^\d{4}-\d{2}$/.test(month)) return { error: 'Pilih bulan.' };
  if (!CH.includes(channel)) return { error: 'Pilih kanal.' };
  const vals = { budget: num(form.get('budget')), target_gmv: num(form.get('target_gmv')), target_roas: dec(form.get('target_roas')), target_orders: num(form.get('target_orders')) };
  if (Object.values(vals).some((v) => Number.isNaN(v))) return { error: 'Isi angka yang valid (boleh pakai titik ribuan).' };
  if (Object.values(vals).every((v) => v == null)) return { error: 'Isi minimal satu target.' };
  const row = { month: `${month}-01`, channel, ...vals, note: String(form.get('note') ?? '').slice(0, 300) || null, updated_by: g.me.username, updated_at: new Date().toISOString() };
  const { error } = await db().from('ads_targets').upsert(row, { onConflict: 'month,channel' });
  if (error) return { error: 'Gagal menyimpan target.' };
  await db().from('ops_action_log').insert({ action: 'ads_target', source: 'manual', details: row });
  revalidatePath('/ads/target'); revalidatePath('/ads');
  return { ok: `Target ${channel} ${month} disimpan.` };
}
