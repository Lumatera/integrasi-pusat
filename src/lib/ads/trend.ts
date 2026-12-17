// Rekomendasi campaign iklan berbasis tren (Kelola Promo & Iklan → modal Performa Detail).
// Patokan disepakati 17 Des 2026: 7 hari terakhir vs 7 hari sebelumnya untuk campaign yang sama.
// Hanya saran; aksi (jeda/ubah budget) tetap keputusan tim Ads.

export type Day = { date: string; spend: number | null; revenue: number | null; orders?: number | null; impressions?: number | null; clicks?: number | null };
export type Verdict = 'naikkan' | 'pertahankan' | 'pantau' | 'turunkan' | 'kurang_data' | 'non_penjualan';
export type Trend = {
  verdict: Verdict; reason: string;
  cur: { spend: number; revenue: number; roas: number | null; cpm: number | null };
  prev: { spend: number; revenue: number; roas: number | null; cpm: number | null };
  roasChangePct: number | null; revenueChangePct: number | null;
};

// Ambang disetel di satu tempat supaya mudah diubah tim Ads.
export const TREND_RULES = { stablePct: 10, dropPct: 30, minSpend7d: 100_000, minDays: 14, zeroRevenueDays: 3 };

// Objective TikTok Ads yang dioptimasi untuk pembelian; hanya ini yang punya omzet/ROAS.
// Lainnya (BRAND_CONSIDERATION, REACH, TRAFFIC, ENGAGEMENT, VIDEO_VIEWS, …) tidak dilacak penjualannya oleh TikTok.
const SALES_OBJECTIVES = new Set(['PRODUCT_SALES', 'SHOP_PURCHASES', 'CATALOG_SALES', 'WEB_CONVERSIONS', 'CONVERSIONS', 'GMV_MAX']);
/** Objective kosong = perilaku lama (dianggap campaign penjualan), mis. Shopee yang tidak punya objective. */
export const isSalesObjective = (objective: string | null | undefined) => !objective || SALES_OBJECTIVES.has(objective.toUpperCase());

export const OBJECTIVE_LABEL: Record<string, string> = {
  PRODUCT_SALES: 'Penjualan produk', SHOP_PURCHASES: 'Penjualan toko', CATALOG_SALES: 'Penjualan katalog', WEB_CONVERSIONS: 'Konversi web',
  CONVERSIONS: 'Konversi', APP_PROMOTION: 'Promosi aplikasi', GMV_MAX: 'GMV Max', BRAND_CONSIDERATION: 'Pertimbangan merek', REACH: 'Jangkauan',
  TRAFFIC: 'Traffic', ENGAGEMENT: 'Interaksi', VIDEO_VIEWS: 'Tayangan video', LEAD_GENERATION: 'Prospek', APP_INSTALL: 'Instal aplikasi',
};
export const objectiveLabel = (o: string | null | undefined) => (o ? OBJECTIVE_LABEL[o.toUpperCase()] ?? o : '–');

const sum = (rows: Day[], k: 'spend' | 'revenue' | 'impressions') => rows.reduce((a, r) => a + (Number(r[k]) || 0), 0);
const roas = (rev: number, spend: number) => (spend > 0 ? rev / spend : null);
const pct = (c: number | null, p: number | null) => (c === null || p === null || p === 0 ? null : ((c - p) / Math.abs(p)) * 100);
const x1 = (v: number | null) => (v === null ? 'N/A' : `${v.toFixed(1).replace('.', ',')}×`);
const p0 = (v: number | null) => (v === null ? 'N/A' : `${v > 0 ? '+' : ''}${Math.round(v)}%`);

const cpmOf = (spend: number, imp: number) => (imp > 0 ? (spend / imp) * 1000 : null);
const rpN = (v: number | null) => (v === null ? 'N/A' : `Rp${Math.round(v).toLocaleString('id-ID')}`);

/** series = harian urut tanggal naik; `today` = tanggal WIB hari ini (hari berjalan tidak dihitung).
 *  `objective` = objective campaign TikTok; campaign non-penjualan dinilai dari CPM, bukan omzet/ROAS. */
export function campaignTrend(series: Day[], today: string, objective?: string | null): Trend {
  const done = series.filter((r) => r.date < today);
  const last = done.slice(-7), before = done.slice(-14, -7);
  const cur = { spend: sum(last, 'spend'), revenue: sum(last, 'revenue'), roas: null as number | null, cpm: cpmOf(sum(last, 'spend'), sum(last, 'impressions')) };
  const prev = { spend: sum(before, 'spend'), revenue: sum(before, 'revenue'), roas: null as number | null, cpm: cpmOf(sum(before, 'spend'), sum(before, 'impressions')) };
  cur.roas = roas(cur.revenue, cur.spend); prev.roas = roas(prev.revenue, prev.spend);
  const roasChangePct = pct(cur.roas, prev.roas), revenueChangePct = pct(cur.revenue, prev.revenue);
  const base = { cur, prev, roasChangePct, revenueChangePct };
  const R = TREND_RULES;

  if (!isSalesObjective(objective)) {
    const what = `Tujuan campaign "${objectiveLabel(objective)}": TikTok tidak melacak omzet, jadi omzet 0 bukan tanda boros.`;
    if (cur.spend < R.minSpend7d || done.length < R.minDays || cur.cpm === null || prev.cpm === null)
      return { ...base, verdict: 'non_penjualan', reason: `${what} Tren CPM belum bisa dibaca.` };
    const cpmCh = pct(cur.cpm, prev.cpm) ?? 0;
    const cpmWhy = `CPM ${rpN(cur.cpm)} vs ${rpN(prev.cpm)} minggu sebelumnya (${p0(cpmCh)}).`;
    // CPM naik = tayangan makin mahal; patokan sama dengan penurunan ROAS.
    if (cpmCh > R.dropPct) return { ...base, verdict: 'pantau', reason: `${what} Biaya tayangan naik tajam. ${cpmWhy}` };
    return { ...base, verdict: 'non_penjualan', reason: `${what} ${cpmWhy}` };
  }

  const tail = done.slice(-R.zeroRevenueDays);
  const burning = tail.length === R.zeroRevenueDays && tail.every((r) => (Number(r.spend) || 0) > 0 && !(Number(r.revenue) > 0));
  if (burning) return { ...base, verdict: 'turunkan', reason: `Spend jalan tapi omzet 0 selama ${R.zeroRevenueDays} hari terakhir.` };

  if (cur.spend < R.minSpend7d || done.length < R.minDays || prev.spend <= 0)
    return { ...base, verdict: 'kurang_data', reason: `Belum cukup data untuk membaca tren (butuh ${R.minDays} hari dan spend 7 hari ≥ Rp${R.minSpend7d.toLocaleString('id-ID')}).` };

  const why = `ROAS ${x1(cur.roas)} vs ${x1(prev.roas)} minggu sebelumnya (${p0(roasChangePct)}), omzet ${p0(revenueChangePct)}.`;
  const ch = roasChangePct ?? 0;
  if (ch >= R.stablePct && (revenueChangePct ?? 0) > 0) return { ...base, verdict: 'naikkan', reason: `Campaign menguat. ${why}` };
  if (ch > -R.stablePct) return { ...base, verdict: 'pertahankan', reason: `Performa stabil. ${why}` };
  if (ch >= -R.dropPct) return { ...base, verdict: 'pantau', reason: `Mulai melemah. ${why}` };
  return { ...base, verdict: 'turunkan', reason: `Turun tajam. ${why}` };
}

export const VERDICT_LABEL: Record<Verdict, string> = {
  naikkan: 'Naikkan budget', pertahankan: 'Pertahankan', pantau: 'Pantau', turunkan: 'Turunkan budget / jeda', kurang_data: 'Belum cukup data', non_penjualan: 'Campaign non-penjualan',
};
