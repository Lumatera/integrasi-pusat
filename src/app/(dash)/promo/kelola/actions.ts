'use server';

import { revalidatePath } from 'next/cache';
import { canEditModule, canViewPage, editGuard, getMe, seesAdsData } from '@/lib/access';
import { db, rpc } from '@/lib/db';
import { edge } from '@/lib/edge';
import { buildMpWrite, isOp, OPS } from './ops';

type State = { ok?: string; error?: string } | undefined;

// Satu server action untuk semua tombol di halaman Kelola. Akses dicek dua kali:
// di sini (editGuard modul aksi) dan di Edge Function (leader + allowlist), lalu dicatat di mp_write_log.
export async function mpWriteAction(_: State, fd: FormData): Promise<State> {
  const op = fd.get('op');
  if (!isOp(op)) return { error: 'Aksi tidak dikenal.' };
  const g = await editGuard(OPS[op].mod);
  if ('error' in g) return { error: g.error };
  // Ubah iklan/promo di marketplace tetap tugas leader divisi; Edge Function juga menolak akun CEO.
  if (g.me.ceo) return { error: 'Akun CEO hanya melihat. Perubahan promo/iklan dilakukan leader divisi.' };
  const rawBudget = String(fd.get('budget') ?? '').replace(/[^\d]/g, '');
  const body = buildMpWrite(op, String(fd.get('target') ?? ''), {
    account: String(fd.get('account') ?? ''),
    budget: rawBudget ? Number(rawBudget) : undefined,
  });
  if ('error' in body) return body;
  try {
    const r = await edge<{ label?: string }>('/admin/mp-write', { method: 'POST', body: { ...body, confirm: true } });
    revalidatePath('/promo/kelola');
    revalidatePath('/promo');
    return { ok: `${r.label ?? 'Aksi'} berhasil.` };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

// ---------- Modal Performa Detail ----------
export type CampaignDetail = {
  series: { date: string; spend: number | null; revenue: number | null; orders: number | null; impressions: number | null; clicks: number | null }[];
  budget: number | null; budget_mode: string | null; mp_status: string | null;
  plan: { daily_budget: number | null; note: string | null; updated_by: string | null; updated_at: string } | null;
};
const PLATFORMS = new Set(['tiktok_ads', 'shopee_ads']);
const ID_RE = /^\d{1,25}$/;

// Data dibaca saat modal dibuka (bukan untuk semua baris sekaligus). Akses sama seperti halaman: perlu modul Ads.
export async function campaignDetailAction(platform: string, campaignId: string, account?: string): Promise<CampaignDetail | { error: string }> {
  const me = await getMe();
  if (!me) return { error: 'Sesi habis. Silakan masuk lagi.' };
  // Sama dengan halaman: boleh membuka Kelola Promo & Iklan DAN boleh melihat data iklan (aturan modul Ads).
  if (!canViewPage(me, 'promo', 'kelola') || !seesAdsData(me)) return { error: 'Akunmu tidak punya akses data iklan.' };
  if (!PLATFORMS.has(platform) || !ID_RE.test(campaignId) || (account && !ID_RE.test(account))) return { error: 'Campaign tidak valid.' };
  try {
    return await rpc<CampaignDetail>('ads_campaign_detail', { p_platform: platform, p_campaign_id: campaignId, p_account: account || null });
  } catch (e) {
    return { error: (e as Error).message };
  }
}

// Budget plan harian per campaign (plan Zahara). Boleh diisi leader yang bisa mengubah modul Ads atau Promosi.
export async function savePlanAction(_: State, fd: FormData): Promise<State> {
  const me = await getMe();
  if (!me) return { error: 'Sesi habis. Silakan masuk lagi.' };
  if (me.ceo || !canViewPage(me, 'promo', 'kelola') || !(canEditModule(me, 'ads') || canEditModule(me, 'promo'))) return { error: 'Plan budget diisi leader tim Ads atau Marketplace.' };
  const platform = String(fd.get('platform') ?? ''), campaignId = String(fd.get('campaign_id') ?? '');
  if (!PLATFORMS.has(platform) || !ID_RE.test(campaignId)) return { error: 'Campaign tidak valid.' };
  const raw = String(fd.get('daily_budget') ?? '').replace(/[^\d]/g, '');
  const daily = raw ? Number(raw) : null;
  if (daily !== null && daily > 1_000_000_000) return { error: 'Budget plan terlalu besar.' };
  const note = String(fd.get('note') ?? '').trim().slice(0, 200) || null;
  const { error } = await db().from('ads_campaign_plans').upsert(
    { platform, campaign_id: campaignId, daily_budget: daily, note, updated_by: me.username, updated_at: new Date().toISOString() },
    { onConflict: 'platform,campaign_id' });
  if (error) return { error: error.message };
  return { ok: 'Plan budget tersimpan.' };
}

export type PromoDetail = {
  start_at: string | null; end_at: string | null; raw: Record<string, unknown> | null; hours: number | null;
  during: { gmv: number; orders: number } | null; before: { gmv: number; orders: number } | null;
  series: { date: string; gmv: number; orders: number; in_promo: boolean }[];
};
const PROMO_ID_RE = /^[\w-]{1,40}$/;

// Detail promo dibaca saat modal dibuka. Akses sama dengan halaman Kelola.
export async function promoDetailAction(platform: string, kind: string, promoId: string): Promise<PromoDetail | { error: string }> {
  const me = await getMe();
  if (!me) return { error: 'Sesi habis. Silakan masuk lagi.' };
  if (!canViewPage(me, 'promo', 'kelola')) return { error: 'Akunmu tidak punya akses halaman ini.' };
  if (!['shopee', 'tiktok'].includes(platform) || !/^[a-z_]{1,20}$/.test(kind) || !PROMO_ID_RE.test(promoId)) return { error: 'Promo tidak valid.' };
  try {
    return await rpc<PromoDetail>('promo_detail', { p_platform: platform, p_kind: kind, p_promo_id: promoId });
  } catch (e) {
    return { error: (e as Error).message };
  }
}
