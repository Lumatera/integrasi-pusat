// KPI Customer Happiness (Tri) — sesuai dokumen KPI_Customer_Happiness_Tri_November_2026.
// Skor = min(Actual ÷ Target, 120%) × Bobot. Total maksimal 120 poin.
// Bonus growth (≥30% MoM) terpisah dari skor; nominalnya ditentukan manajemen.

export const TRI_KPI_KEY = 'happiness_tri_kpi';
export const TRI_CAP = 1.2;
export const TRI_GROWTH_MIN = 0.3;

// Semua actual berasal dari data dashboard (order WACommerce ber-campaign).
// Target default = actual bulan sebelumnya (dokumen KPI: target dasar = baseline bulan lalu).
// Komisi pertama yang dihitung: November 2026.

/** actual null = belum diisi manual (boleh diisi otomatis dari data dashboard). */
export type EngagementItem = { plan: number; actual: number | null };

/** Isian manual per bulan (disimpan di ops_settings `happiness_tri_kpi`). */
export type TriKpiInput = {
  targetRevenue: number;
  targetChats: number;
  targetCampaigns: number;
  /** Omzet bulan lalu untuk growth. Kosong = dihitung otomatis dari order. */
  prevRevenue?: number | null;
  // Campaign
  planningPct?: number | null; // 0–120 (%), nilai evaluator rencana campaign
  trackingPct?: number | null; // 0–120 (%), nilai evaluator tracking & evaluasi
  // Paid promote
  adSpend?: number | null;
  paidRevenue?: number | null; // bagian dari total revenue attribution, tidak dihitung dua kali
  paidLeads?: number | null;
  roasTarget: number;
  roasMin: number;
  cplTarget?: number | null;
  efficiencyPct?: number | null; // 0–120 (%), kepatuhan budget & penilaian evaluator
  // Engagement
  community: EngagementItem;
  social: EngagementItem;
  cta: EngagementItem;
  /** Akun Meta Ads click-to-WhatsApp yang spend-nya dihitung sebagai Paid Promote. */
  metaAccountId?: string | null;
};

/** Akun Meta Ads click-to-WhatsApp = anggaran Paid Promote Tri (dikonfirmasi 15 Des 2026). */
export const TRI_META_ACCOUNT_DEFAULT = '1144595162769850';

/** Angka otomatis dari API yang sudah tersambung (WACommerce, Meta Ads, broadcast WAHA). */
export type TriAuto = {
  adSpend: number | null; // meta_ads_daily, akun CTWA
  paidRevenue: number; // order WACommerce sumber meta_ads yang lunas
  paidLeads: number; // order WACommerce sumber meta_ads (semua status)
  ctaActual: number | null; // blast broadcast WAHA yang terkirim
};

export type TriSource = 'manual' | 'otomatis' | 'kosong';

/**
 * Isian manual menang; kalau kosong pakai angka otomatis. Mengembalikan input efektif
 * dan sumber tiap angka supaya tabel bisa menandai mana yang otomatis.
 */
export function resolveTriAuto(inp: TriKpiInput, auto: TriAuto) {
  const pick = (manual: number | null | undefined, a: number | null): [number | null, TriSource] =>
    has(manual) ? [manual, 'manual'] : a != null ? [a, 'otomatis'] : [null, 'kosong'];
  const [adSpend, sSpend] = pick(inp.adSpend, auto.adSpend);
  const [paidRevenue, sRev] = pick(inp.paidRevenue, auto.paidRevenue);
  const [paidLeads, sLeads] = pick(inp.paidLeads, auto.paidLeads);
  const [ctaActual, sCta] = pick(inp.cta.actual, auto.ctaActual);
  return {
    input: { ...inp, adSpend, paidRevenue, paidLeads, cta: { ...inp.cta, actual: ctaActual } },
    sources: { adSpend: sSpend, paidRevenue: sRev, paidLeads: sLeads, ctaActual: sCta },
  };
}

export const TRI_DEFAULT_INPUT: TriKpiInput = {
  targetRevenue: 0,
  targetChats: 0,
  targetCampaigns: 0,
  prevRevenue: null,
  planningPct: null,
  trackingPct: null,
  adSpend: null,
  paidRevenue: null,
  paidLeads: null,
  roasTarget: 1.5,
  roasMin: 1.2,
  cplTarget: null,
  efficiencyPct: null,
  community: { plan: 0, actual: null },
  social: { plan: 0, actual: null },
  cta: { plan: 0, actual: null },
  metaAccountId: TRI_META_ACCOUNT_DEFAULT,
};

export type TriKpiActuals = { revenue: number; chats: number; leads: number; paid: number; campaigns: number };

export type TriRow = {
  key: string;
  name: string;
  group: 'Revenue Attribution' | 'Traffic Acquisition' | 'Total Campaign' | 'Paid Promote' | 'Engagement & Activation';
  bobot: number;
  target: string;
  actual: string;
  /** Rasio capaian setelah batas 120%; null = data belum diisi. */
  ratio: number | null;
  skor: number | null;
  note?: string;
};

export type TriKpiResult = {
  rows: TriRow[];
  total: number;
  /** Bobot yang sudah punya data (untuk memberi tahu skor belum lengkap). */
  bobotTerisi: number;
  roas: number | null;
  cpl: number | null;
  growth: number | null;
  growthEligible: boolean | null;
};

const r1 = (x: number) => Math.round(x * 10) / 10;
const cap = (x: number) => Math.max(0, Math.min(x, TRI_CAP));
const has = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v);

/** Skor rasio biasa: min(actual ÷ target, 120%) × bobot. */
export function ratioScore(actual: number, target: number, bobot: number) {
  if (!(target > 0)) return { ratio: null, skor: null };
  const ratio = cap(actual / target);
  return { ratio, skor: r1(ratio * bobot) };
}

/** Skor dari nilai evaluator dalam persen (0–120). */
function pctScore(pct: number | null | undefined, bobot: number) {
  if (!has(pct)) return { ratio: null, skor: null };
  const ratio = cap(pct / 100);
  return { ratio, skor: r1(ratio * bobot) };
}

/**
 * Rasio ROAS terhadap target. Di bawah ROAS minimum → 0 (tidak memenuhi syarat dokumen).
 * Di antara minimum dan target → proporsional terhadap target, dibatasi 120%.
 */
export function roasRatio(roas: number, target: number, min: number) {
  if (!(target > 0)) return null;
  if (roas < min) return 0;
  return cap(roas / target);
}

/**
 * CPL adalah indikator terbalik: makin rendah makin baik → min(target ÷ actual, 120%).
 */
export function cplRatio(cpl: number, target: number) {
  if (!(target > 0) || !(cpl > 0)) return null;
  return cap(target / cpl);
}

export function scoreTriKpi(inp: TriKpiInput, act: TriKpiActuals, prevRevenueAuto: number | null): TriKpiResult {
  const rows: TriRow[] = [];
  const idr = (n: number) => `Rp${Math.round(n).toLocaleString('id-ID')}`;
  const pct = (n: number | null | undefined) => (has(n) ? `${n}%` : '—');

  const rev = ratioScore(act.revenue, inp.targetRevenue, 30);
  rows.push({ key: 'revenue', name: 'Revenue Attribution', group: 'Revenue Attribution', bobot: 30, target: idr(inp.targetRevenue), actual: idr(act.revenue), ...rev });

  const chats = ratioScore(act.chats, inp.targetChats, 20);
  rows.push({ key: 'chats', name: 'Traffic Acquisition (nomor WA unik)', group: 'Traffic Acquisition', bobot: 20, target: `${inp.targetChats} chat`, actual: `${act.chats} chat`, ...chats });

  rows.push({ key: 'planning', name: 'Campaign Planning', group: 'Total Campaign', bobot: 5, target: '100% rencana', actual: pct(inp.planningPct), ...pctScore(inp.planningPct, 5) });
  const exec = ratioScore(act.campaigns, inp.targetCampaigns, 10);
  rows.push({ key: 'execution', name: 'Campaign Execution', group: 'Total Campaign', bobot: 10, target: `${inp.targetCampaigns} campaign`, actual: `${act.campaigns} campaign`, ...exec });
  rows.push({ key: 'tracking', name: 'Tracking & Evaluation', group: 'Total Campaign', bobot: 5, target: '100% laporan', actual: pct(inp.trackingPct), ...pctScore(inp.trackingPct, 5) });

  const roas = has(inp.adSpend) && inp.adSpend > 0 && has(inp.paidRevenue) ? inp.paidRevenue / inp.adSpend : null;
  const rr = roas == null ? null : roasRatio(roas, inp.roasTarget, inp.roasMin);
  rows.push({
    key: 'roas', name: 'ROAS Performance', group: 'Paid Promote', bobot: 10,
    target: `${String(inp.roasTarget).replace('.', ',')}× (min ${String(inp.roasMin).replace('.', ',')}×)`,
    actual: roas == null ? '—' : `${roas.toFixed(2).replace('.', ',')}×`,
    ratio: rr, skor: rr == null ? null : r1(rr * 10),
    note: roas != null && roas < inp.roasMin ? 'Di bawah ROAS minimum' : undefined,
  });

  const cpl = has(inp.adSpend) && has(inp.paidLeads) && inp.paidLeads > 0 ? inp.adSpend / inp.paidLeads : null;
  const cr = cpl != null && has(inp.cplTarget) ? cplRatio(cpl, inp.cplTarget) : null;
  const er = has(inp.efficiencyPct) ? cap(inp.efficiencyPct / 100) : null;
  const parts = [cr, er].filter((x): x is number => x != null);
  const effRatio = parts.length ? parts.reduce((a, b) => a + b, 0) / parts.length : null;
  rows.push({
    key: 'efficiency', name: 'Budget & Acquisition Efficiency', group: 'Paid Promote', bobot: 10,
    target: has(inp.cplTarget) ? `CPL ≤ ${idr(inp.cplTarget)}` : 'CPL belum ditetapkan',
    actual: [cpl != null ? `CPL ${idr(cpl)}` : null, has(inp.efficiencyPct) ? `evaluator ${inp.efficiencyPct}%` : null].filter(Boolean).join(' · ') || '—',
    ratio: effRatio, skor: effRatio == null ? null : r1(effRatio * 10),
    note: parts.length === 2 ? 'Rata-rata CPL (terbalik) & evaluator' : undefined,
  });

  const eng = (key: string, name: string, it: EngagementItem, bobot: number) => {
    const s = ratioScore(it.actual ?? 0, it.plan, bobot);
    rows.push({ key, name, group: 'Engagement & Activation', bobot, target: `${it.plan} aktivitas`, actual: it.actual == null ? '—' : `${it.actual} aktivitas`, ...s });
  };
  eng('community', 'Community Activation (Scentplus Club)', inp.community, 4);
  eng('social', 'Social Media Activation', inp.social, 3);
  eng('cta', 'Campaign CTA & Engagement', inp.cta, 3);

  const total = r1(rows.reduce((a, r) => a + (r.skor ?? 0), 0));
  const bobotTerisi = rows.reduce((a, r) => a + (r.skor == null ? 0 : r.bobot), 0);

  const prev = has(inp.prevRevenue) && inp.prevRevenue > 0 ? inp.prevRevenue : prevRevenueAuto;
  const growth = prev && prev > 0 ? (act.revenue - prev) / prev : null;

  return { rows, total, bobotTerisi, roas, cpl, growth, growthEligible: growth == null ? null : growth >= TRI_GROWTH_MIN };
}

/**
 * Gabungkan isian tersimpan dengan default (isian lama/parsial tetap aman).
 * Target yang belum diisi memakai actual bulan sebelumnya (`prev`).
 */
export function withTriDefaults(v: Partial<TriKpiInput> | null | undefined, prev?: TriKpiActuals | null): TriKpiInput {
  const d = TRI_DEFAULT_INPUT;
  return {
    ...d,
    ...(v ?? {}),
    targetRevenue: v?.targetRevenue || prev?.revenue || 0,
    targetChats: v?.targetChats || prev?.chats || 0,
    targetCampaigns: v?.targetCampaigns || prev?.campaigns || 0,
    community: { ...d.community, ...(v?.community ?? {}) },
    social: { ...d.social, ...(v?.social ?? {}) },
    cta: { ...d.cta, ...(v?.cta ?? {}) },
  };
}
