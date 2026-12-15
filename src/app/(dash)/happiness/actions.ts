'use server';

import { revalidatePath } from 'next/cache';
import { editGuard } from '@/lib/access';
import { db } from '@/lib/db';
import { TRI_KPI_KEY, withTriDefaults, type TriKpiInput } from '@/lib/happiness/tri-kpi';

type State = { ok?: string; error?: string } | undefined;
const MONTH = /^\d{4}-\d{2}$/;
const DECIMAL = new Set(['roasTarget', 'roasMin']);

/** Angka dari isian berformat Indonesia ("53.275.260", "1,5"). Kosong → null. */
function num(f: FormData, k: string): number | null {
  const raw = String(f.get(k) ?? '').trim();
  if (!raw) return null;
  // ROAS boleh pakai titik atau koma desimal ("1.5" / "1,5"); angka lain pakai titik ribuan.
  const n = DECIMAL.has(k) ? Number(raw.replace(',', '.')) : Number(raw.replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) && n >= 0 ? n : NaN;
}

export async function saveTriKpiAction(_: State, f: FormData): Promise<State> {
  const g = await editGuard('crm'); if ('error' in g) return { error: g.error };
  const month = String(f.get('month') ?? '');
  if (!MONTH.test(month)) return { error: 'Pilih bulan.' };

  const fields = ['targetRevenue', 'targetChats', 'targetCampaigns', 'prevRevenue', 'planningPct', 'trackingPct', 'adSpend', 'paidRevenue', 'paidLeads', 'roasTarget', 'roasMin', 'cplTarget', 'efficiencyPct',
    'community_plan', 'community_actual', 'social_plan', 'social_actual', 'cta_plan', 'cta_actual'] as const;
  const metaAccountId = String(f.get('metaAccountId') ?? '').replace(/\D/g, '').slice(0, 20) || null;
  const v = Object.fromEntries(fields.map((k) => [k, num(f, k)])) as Record<(typeof fields)[number], number | null>;
  const bad = fields.filter((k) => Number.isNaN(v[k]));
  if (bad.length) return { error: `Angka tidak valid: ${bad.join(', ')}.` };
  if (!v.targetRevenue || !v.targetChats || !v.targetCampaigns) return { error: 'Target revenue, chat, dan campaign wajib diisi.' };
  if (!v.roasTarget || v.roasMin == null || v.roasMin > v.roasTarget) return { error: 'ROAS minimum harus ≤ target ROAS.' };
  for (const k of ['planningPct', 'trackingPct', 'efficiencyPct'] as const) {
    if (v[k] != null && v[k]! > 120) return { error: 'Nilai evaluator maksimal 120%.' };
  }

  const input: TriKpiInput = withTriDefaults({
    targetRevenue: v.targetRevenue, targetChats: v.targetChats, targetCampaigns: v.targetCampaigns, prevRevenue: v.prevRevenue,
    planningPct: v.planningPct, trackingPct: v.trackingPct, adSpend: v.adSpend, paidRevenue: v.paidRevenue, paidLeads: v.paidLeads,
    roasTarget: v.roasTarget, roasMin: v.roasMin, cplTarget: v.cplTarget, efficiencyPct: v.efficiencyPct,
    // Realisasi kosong = belum diisi (CTA memakai blast broadcast otomatis).
    community: { plan: v.community_plan ?? 0, actual: v.community_actual },
    social: { plan: v.social_plan ?? 0, actual: v.social_actual },
    cta: { plan: v.cta_plan ?? 0, actual: v.cta_actual },
    metaAccountId,
  });

  // Hanya bulan ini yang diganti; bulan lain di kunci yang sama tetap utuh.
  const { data: cur } = await db().from('ops_settings').select('value').eq('key', TRI_KPI_KEY).maybeSingle();
  const months = { ...((cur?.value as { months?: Record<string, TriKpiInput> } | null)?.months ?? {}), [month]: input };
  const { error } = await db().from('ops_settings').upsert({ key: TRI_KPI_KEY, value: { months }, updated_at: new Date().toISOString() });
  if (error) return { error: 'Gagal menyimpan isian KPI.' };
  await db().from('ops_action_log').insert({ action: 'happiness_tri_kpi', source: 'manual', details: { month, ...input, by: g.me.username } });
  revalidatePath('/happiness');
  return { ok: `Isian KPI ${month} disimpan.` };
}
