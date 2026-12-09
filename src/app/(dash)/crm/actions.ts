'use server';

import { revalidatePath } from 'next/cache';
import { editGuard } from '@/lib/access';
import { db, rpc } from '@/lib/db';

type State = { ok?: string; error?: string } | undefined;
const MONTH = /^\d{4}-\d{2}$/;

async function isLocked(month: string) {
  const { data } = await db().from('crm_locks').select('month').eq('month', month).maybeSingle();
  return !!data;
}

export async function saveCrmTarget(_: State, form: FormData): Promise<State> {
  const g = await editGuard('crm'); if ('error' in g) return { error: g.error };
  const month = String(form.get('month') ?? '');
  if (!MONTH.test(month)) return { error: 'Pilih bulan.' };
  if (await isLocked(month)) return { error: `Periode ${month} terkunci. Buka kunci dulu untuk mengubah target.` };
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

export async function saveCrmCheck(_: State, form: FormData): Promise<State> {
  const g = await editGuard('crm'); if ('error' in g) return { error: g.error };
  const month = String(form.get('month') ?? '');
  const userId = Number(form.get('user_id'));
  if (!MONTH.test(month) || !Number.isInteger(userId)) return { error: 'Data pemeriksaan tidak valid.' };
  if (await isLocked(month)) return { error: `Periode ${month} terkunci.` };
  const row = {
    month, user_id: userId, pelanggaran: form.get('pelanggaran') === 'on', komplain: form.get('komplain') === 'on',
    note: String(form.get('note') ?? '').trim().slice(0, 300) || null, updated_by: g.me.username, updated_at: new Date().toISOString(),
  };
  const { error } = await db().from('crm_cs_checks').upsert(row, { onConflict: 'month,user_id' });
  if (error) return { error: 'Gagal menyimpan pemeriksaan.' };
  await db().from('ops_action_log').insert({ action: 'crm_cs_check', source: 'manual', details: row });
  revalidatePath('/crm');
  return { ok: 'Pemeriksaan disimpan.' };
}

// Kunci: simpan salinan data periode (omzet, metrik, target, pemeriksaan) supaya hasil tidak berubah lagi.
export async function lockCrmMonth(_: State, form: FormData): Promise<State> {
  const g = await editGuard('crm'); if ('error' in g) return { error: g.error };
  const month = String(form.get('month') ?? '');
  if (!MONTH.test(month)) return { error: 'Periode tidak valid.' };
  if (await isLocked(month)) return { error: `Periode ${month} sudah terkunci.` };
  const snapshot = await rpc('dash_crm_cs', { p_month: month });
  const row = { month, snapshot, locked_by: g.me.username, locked_at: new Date().toISOString() };
  const { error } = await db().from('crm_locks').insert(row);
  if (error) return { error: 'Gagal mengunci periode.' };
  await db().from('ops_action_log').insert({ action: 'crm_lock', source: 'manual', details: { month, locked_by: row.locked_by } });
  revalidatePath('/crm');
  return { ok: `Periode ${month} dikunci.` };
}

export async function unlockCrmMonth(_: State, form: FormData): Promise<State> {
  const g = await editGuard('crm'); if ('error' in g) return { error: g.error };
  const month = String(form.get('month') ?? '');
  if (!MONTH.test(month)) return { error: 'Periode tidak valid.' };
  const { data: old } = await db().from('crm_locks').select('*').eq('month', month).maybeSingle();
  if (!old) return { error: `Periode ${month} tidak terkunci.` };
  const { error } = await db().from('crm_locks').delete().eq('month', month);
  if (error) return { error: 'Gagal membuka kunci.' };
  // Salinan lama tetap tersimpan di log supaya bisa ditelusuri
  await db().from('ops_action_log').insert({ action: 'crm_unlock', source: 'manual', details: { month, by: g.me.username, previous: old } });
  revalidatePath('/crm');
  return { ok: `Kunci periode ${month} dibuka. Angka kembali mengikuti data terbaru.` };
}

// Hubungkan akun staff divisi CRM ke ID CS Wacommerce (portal Performa Saya). Kosongkan untuk melepas.
// Akun dibuat lewat Settings › Akun (divisi CRM, peran Staff); di sini hanya penautan.
export async function linkCrmAccount(_: State, form: FormData): Promise<State> {
  const g = await editGuard('crm'); if ('error' in g) return { error: g.error };
  const adminId = String(form.get('admin_id') ?? '');
  const raw = String(form.get('crm_user_id') ?? '').trim();
  if (!/^[0-9a-f-]{36}$/.test(adminId)) return { error: 'Akun tidak valid.' };
  const csId = raw === '' ? null : Number(raw);
  if (csId != null && (!Number.isInteger(csId) || csId <= 0)) return { error: 'Pilih CS.' };
  const sb = db();
  const { data: acc } = await sb.from('admin_users').select('id, username, role, division, division_role').eq('id', adminId).maybeSingle();
  if (!acc || acc.role !== 'member' || acc.division !== 'crm' || acc.division_role !== 'staff') return { error: 'Hanya akun staff divisi CRM yang bisa dihubungkan.' };
  if (csId != null) {
    const { data: taken } = await sb.from('admin_users').select('username').eq('crm_user_id', csId).neq('id', adminId).maybeSingle();
    if (taken) return { error: `CS ini sudah terhubung ke akun ${taken.username}.` };
  }
  const { error } = await sb.from('admin_users').update({ crm_user_id: csId }).eq('id', adminId);
  if (error) return { error: 'Gagal menyimpan.' };
  await sb.from('ops_action_log').insert({ action: 'crm_account_link', source: 'manual', details: { admin: acc.username, crm_user_id: csId, by: g.me.username } });
  revalidatePath('/crm');
  return { ok: csId == null ? `Akun ${acc.username} dilepas.` : `Akun ${acc.username} terhubung.` };
}
