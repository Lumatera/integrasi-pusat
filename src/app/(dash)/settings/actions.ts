'use server';

import { editGuard } from '@/lib/access';
import { revalidatePath } from 'next/cache';
import { db, rpc } from '@/lib/db';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { SESSION_COOKIE, functionUrl } from '@/lib/auth';

export interface SetState { ok?: string; error?: string }

const WEIGHT_KEYS = ['shop', 'live', 'video', 'kol', 'ads'];
const TH_KEYS = ['gmv_drop_pct', 'roas_min', 'roas_days', 'spend_jump_pct', 'stale_hours', 'margin_min_pct', 'stock_min'];

export async function saveSettings(_: SetState | undefined, form: FormData): Promise<SetState> {
  { const g = await editGuard('sistem'); if ('error' in g) return { error: g.error }; }
  const weights: Record<string, number> = {};
  for (const k of WEIGHT_KEYS) {
    const v = Number(form.get(`w_${k}`));
    if (!Number.isFinite(v) || v < 0) return { error: `Bobot ${k} harus angka >= 0.` };
    weights[k] = v;
  }
  if (Object.values(weights).reduce((a, b) => a + b, 0) <= 0) return { error: 'Total bobot harus lebih dari 0.' };
  const th: Record<string, number> = {};
  for (const k of TH_KEYS) {
    const v = Number(String(form.get(`t_${k}`)).replace(',', '.'));
    if (!Number.isFinite(v) || v < 0) return { error: `Threshold ${k} harus angka >= 0.` };
    th[k] = v;
  }
  const required: Record<string, string[]> = {};
  for (const [k, v] of form.entries()) {
    if (!k.startsWith('rs_')) continue;
    const list = String(v).split(',').map((x) => x.trim()).filter((x) => /^[\w.:-]{1,120}$/.test(x));
    if (list.length) required[k.slice(3)] = list;
  }
  const sb = db();
  const now = new Date().toISOString();
  const { error } = await sb.from('ops_settings').upsert([
    { key: 'health_weights', value: weights, updated_at: now },
    { key: 'alert_thresholds', value: th, updated_at: now },
    { key: 'required_scopes', value: required, updated_at: now },
  ]);
  if (error) return { error: error.message };
  await sb.from('ops_action_log').insert({ action: 'settings', source: 'manual', details: { weights, th } });
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
  const from = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
  await rpc('mart_refresh_health', { p_from: from, p_to: today });
  revalidatePath('/settings');
  return { ok: 'Pengaturan disimpan. Health score 30 hari terakhir dihitung ulang.' };
}

export interface AuthState { error?: string }

// Mulai otorisasi (OAuth) koneksi lewat Edge Function, memakai sesi admin yang sedang login.
// Hasil callback kembali ke /settings. Koneksi yang sedang aktif tetap aktif selama proses.
export async function authorizeAction(_: AuthState | undefined, form: FormData): Promise<AuthState> {
  { const g = await editGuard('sistem'); if ('error' in g) return { error: g.error }; }
  const id = String(form.get('id') ?? '');
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { error: 'Koneksi tidak valid.' };
  const token = (await cookies()).get(SESSION_COOKIE)?.value ?? '';
  const res = await fetch(functionUrl(`/admin/connections/${id}/authorize?ui=new`), {
    method: 'POST', headers: { Authorization: `Bearer ${token}` }, cache: 'no-store',
  }).catch(() => null);
  if (!res) return { error: 'Server konektor tidak bisa dihubungi.' };
  const body = await res.json().catch(() => ({}));
  if (!res.ok || typeof body.url !== 'string') return { error: body.error ?? `Gagal memulai otorisasi (HTTP ${res.status}).` };
  // Hanya arahkan ke halaman otorisasi resmi marketplace
  const host = new URL(body.url).hostname;
  if (!/(^|\.)(shopee\.(co\.id|com|sg)|shopeemobile\.com|tiktokshop\.com|tiktok-shops\.com|tiktok\.com)$/.test(host)) return { error: `Alamat otorisasi tidak dikenal: ${host}` };
  await db().from('ops_action_log').insert({ action: 'oauth_start', source: 'manual', details: { connection_id: id } });
  redirect(body.url);
}
