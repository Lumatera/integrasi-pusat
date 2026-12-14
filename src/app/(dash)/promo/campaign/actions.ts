'use server';

import { revalidatePath } from 'next/cache';
import { editGuard } from '@/lib/access';
import { db } from '@/lib/db';
import { DIVISI } from '../_lib';

type State = { ok?: string; error?: string } | undefined;

const ISO = /^\d{4}-\d{2}-\d{2}$/;
// Kata kunci dipisah koma; % dan _ dibuang karena dipakai sebagai pola ILIKE di database
const keywords = (v: FormDataEntryValue | null) =>
  [...new Set(String(v ?? '').split(',').map((k) => k.replace(/[%_\\]/g, '').trim().toLowerCase()).filter((k) => k.length >= 2))].slice(0, 10);
const money = (v: FormDataEntryValue | null) => {
  const s = String(v ?? '').trim().replace(/\./g, '').replace(',', '.');
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : NaN;
};

export async function savePlanAction(_: State, form: FormData): Promise<State> {
  const g = await editGuard('promo'); if ('error' in g) return { error: g.error };
  const id = Number(form.get('id') ?? 0) || null;
  const name = String(form.get('name') ?? '').trim().slice(0, 120);
  const start = String(form.get('start_date') ?? ''); const end = String(form.get('end_date') ?? '');
  const target = money(form.get('target_gmv'));
  const divisions = form.getAll('divisions').map(String).filter((d) => d in DIVISI);
  if (name.length < 2) return { error: 'Isi nama campaign.' };
  if (!ISO.test(start) || !ISO.test(end)) return { error: 'Isi tanggal mulai dan selesai.' };
  if (end < start) return { error: 'Tanggal selesai harus sama atau setelah tanggal mulai.' };
  if (Number.isNaN(target)) return { error: 'Isi target penjualan dengan angka (boleh pakai titik ribuan).' };
  const row = {
    name, start_date: start, end_date: end, target_gmv: target, divisions,
    promo_keywords: keywords(form.get('promo_keywords')), product_keywords: keywords(form.get('product_keywords')),
    note: String(form.get('note') ?? '').trim().slice(0, 300) || null,
    updated_by: g.me.username, updated_at: new Date().toISOString(),
  };
  const sb = db();
  const { error } = id
    ? await sb.from('promo_plans').update(row).eq('id', id)
    : await sb.from('promo_plans').insert({ ...row, created_by: g.me.username });
  if (error) return { error: 'Gagal menyimpan campaign.' };
  await sb.from('ops_action_log').insert({ action: id ? 'promo_plan_update' : 'promo_plan_create', source: 'manual', details: { id, ...row } });
  revalidatePath('/promo/campaign');
  return { ok: id ? `Campaign "${name}" diperbarui.` : `Campaign "${name}" ditambahkan.` };
}

export async function togglePlanAction(_: State, form: FormData): Promise<State> {
  const g = await editGuard('promo'); if ('error' in g) return { error: g.error };
  const id = Number(form.get('id') ?? 0);
  const active = form.get('active') === '1';
  if (!id) return { error: 'Campaign tidak ditemukan.' };
  const { error } = await db().from('promo_plans').update({ active, updated_by: g.me.username, updated_at: new Date().toISOString() }).eq('id', id);
  if (error) return { error: 'Gagal mengubah status campaign.' };
  await db().from('ops_action_log').insert({ action: 'promo_plan_toggle', source: 'manual', details: { id, active } });
  revalidatePath('/promo/campaign');
  return { ok: active ? 'Campaign diaktifkan lagi.' : 'Campaign diarsipkan.' };
}
