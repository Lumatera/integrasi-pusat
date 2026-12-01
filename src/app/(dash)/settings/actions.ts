'use server';

import { revalidatePath } from 'next/cache';
import { db, rpc } from '@/lib/db';
import { getSession } from '@/lib/auth';

export interface SetState { ok?: string; error?: string }

const WEIGHT_KEYS = ['shop', 'live', 'video', 'kol', 'ads'];
const TH_KEYS = ['gmv_drop_pct', 'roas_min', 'roas_days', 'spend_jump_pct', 'stale_hours', 'margin_min_pct', 'stock_min'];

export async function saveSettings(_: SetState | undefined, form: FormData): Promise<SetState> {
  if (!(await getSession())) return { error: 'Sesi habis. Silakan masuk lagi.' };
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
  const sb = db();
  const now = new Date().toISOString();
  const { error } = await sb.from('ops_settings').upsert([
    { key: 'health_weights', value: weights, updated_at: now },
    { key: 'alert_thresholds', value: th, updated_at: now },
  ]);
  if (error) return { error: error.message };
  await sb.from('ops_action_log').insert({ action: 'settings', source: 'manual', details: { weights, th } });
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
  const from = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
  await rpc('mart_refresh_health', { p_from: from, p_to: today });
  revalidatePath('/settings');
  return { ok: 'Pengaturan disimpan. Health score 30 hari terakhir dihitung ulang.' };
}
