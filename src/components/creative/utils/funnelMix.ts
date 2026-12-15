import type { VideoRecord } from '../types/dashboard';
import { FunnelStage, classifyFunnel } from './funnelClassifier';

// Analisis komposisi konten dan aliran traffic per tahap funnel.
// Semua angka dihitung dari data video (agregat per periode), bukan dari penonton individu.

export const CORE_STAGES = ['TOFU', 'MOFU', 'BOFU'] as const;
export type CoreStage = (typeof CORE_STAGES)[number];

export type MixTargets = Record<CoreStage, number>;

// Target contoh, bukan standar baku. Tim bisa mengubahnya di dashboard.
export const DEFAULT_TARGETS: MixTargets = { TOFU: 40, MOFU: 35, BOFU: 25 };

// Selisih (poin persen) yang dianggap sudah dekat dengan target.
const NEAR_TARGET_PP = 5;

const DAY_MS = 86_400_000;

function toUtc(iso: string): number {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return Date.UTC(y, (m || 1) - 1, d || 1);
}

export function ageInDays(publishDate: string, asOfDate: string): number {
  return Math.floor((toUtc(asOfDate) - toUtc(publishDate)) / DAY_MS);
}

export function videosPublishedWithin(videos: VideoRecord[], asOfDate: string, days: number): VideoRecord[] {
  return videos.filter((v) => {
    const age = ageInDays(v.publishDate, asOfDate);
    return age >= 0 && age < days;
  });
}

export interface MixRow {
  stage: CoreStage;
  count: number;
  share: number; // % dari video tahap inti
  target: number; // %
  gap: number; // share - target, poin persen
}

export interface MixResult {
  rows: MixRow[];
  coreTotal: number;
  unclear: number; // Perlu Review
  validated: number; // dikoreksi tim
  total: number;
  headline: string;
}

export function computeMix(videos: VideoRecord[], targets: MixTargets): MixResult {
  const counts: Record<CoreStage, number> = { TOFU: 0, MOFU: 0, BOFU: 0 };
  let unclear = 0;
  let validated = 0;
  for (const v of videos) {
    const result = classifyFunnel(v);
    if (result.source === 'manual') validated += 1;
    if (result.stage === 'Perlu Review') unclear += 1;
    else counts[result.stage as CoreStage] += 1;
  }
  const coreTotal = CORE_STAGES.reduce((a, s) => a + counts[s], 0);
  const rows: MixRow[] = CORE_STAGES.map((stage) => {
    const share = coreTotal > 0 ? (counts[stage] / coreTotal) * 100 : 0;
    return { stage, count: counts[stage], share, target: targets[stage], gap: share - targets[stage] };
  });

  let headline: string;
  if (coreTotal === 0) {
    headline = 'Belum ada video bertahap jelas pada periode ini.';
  } else {
    const over = [...rows].sort((a, b) => b.gap - a.gap)[0];
    const under = [...rows].sort((a, b) => a.gap - b.gap)[0];
    if (over.gap < NEAR_TARGET_PP && under.gap > -NEAR_TARGET_PP) {
      headline = 'Komposisi sudah dekat dengan target di semua tahap.';
    } else {
      const parts: string[] = [];
      if (over.gap >= NEAR_TARGET_PP) parts.push(`${over.stage} berlebih ${over.gap.toFixed(0)} poin dari target`);
      if (under.gap <= -NEAR_TARGET_PP) parts.push(`${under.stage} kurang ${Math.abs(under.gap).toFixed(0)} poin dari target`);
      headline = parts.join(', ') + '.';
    }
  }
  return { rows, coreTotal, unclear, validated, total: videos.length, headline };
}

export interface StageFlow {
  stage: CoreStage;
  count: number;
  views: number;
  clicks: number;
  orders: number;
  gmv: number;
  viewShare: number; // % dari views tahap inti
  gmvShare: number; // % dari GMV tahap inti
  clicksPer1000: number;
  orderPerClick: number; // %
  gmvPer1000: number; // Rupiah per 1.000 views
}

export interface FlowResult {
  rows: StageFlow[];
  insight: string | null;
}

export function computeFlow(videos: VideoRecord[]): FlowResult {
  const acc: Record<CoreStage, { count: number; views: number; clicks: number; orders: number; gmv: number }> = {
    TOFU: { count: 0, views: 0, clicks: 0, orders: 0, gmv: 0 },
    MOFU: { count: 0, views: 0, clicks: 0, orders: 0, gmv: 0 },
    BOFU: { count: 0, views: 0, clicks: 0, orders: 0, gmv: 0 },
  };
  for (const v of videos) {
    const stage = classifyFunnel(v).stage;
    if (stage === 'Perlu Review') continue;
    const a = acc[stage as CoreStage];
    a.count += 1;
    a.views += v.views;
    a.clicks += v.productClicks;
    a.orders += v.paidOrders;
    a.gmv += v.gmv;
  }
  const totalViews = CORE_STAGES.reduce((s, k) => s + acc[k].views, 0);
  const totalGmv = CORE_STAGES.reduce((s, k) => s + acc[k].gmv, 0);
  const rows: StageFlow[] = CORE_STAGES.map((stage) => {
    const a = acc[stage];
    return {
      stage,
      ...a,
      viewShare: totalViews > 0 ? (a.views / totalViews) * 100 : 0,
      gmvShare: totalGmv > 0 ? (a.gmv / totalGmv) * 100 : 0,
      clicksPer1000: a.views > 0 ? (a.clicks / a.views) * 1000 : 0,
      orderPerClick: a.clicks > 0 ? (a.orders / a.clicks) * 100 : 0,
      gmvPer1000: a.views > 0 ? (a.gmv / a.views) * 1000 : 0,
    };
  });

  const tofu = rows[0];
  const later = rows.slice(1);
  const laterClicks = later.reduce((s, r) => s + r.clicks, 0);
  const laterOrders = later.reduce((s, r) => s + r.orders, 0);
  const laterCvr = laterClicks > 0 ? (laterOrders / laterClicks) * 100 : 0;

  let insight: string | null = null;
  if (tofu.views > 0 && tofu.viewShare - tofu.gmvShare >= NEAR_TARGET_PP) {
    insight =
      `TOFU membawa ${tofu.viewShare.toFixed(0)}% views tapi ${tofu.gmvShare.toFixed(0)}% GMV. ` +
      `Dari 100 klik produk, TOFU menghasilkan ${tofu.orderPerClick.toFixed(2)} pesanan ` +
      `(MOFU dan BOFU gabungan ${laterCvr.toFixed(2)}). Traffic TOFU belum banyak tergiring ke pembelian.`;
  } else if (tofu.views > 0) {
    insight = `TOFU membawa ${tofu.viewShare.toFixed(0)}% views dan ${tofu.gmvShare.toFixed(0)}% GMV, selisihnya kecil.`;
  }
  return { rows, insight };
}

export type FollowUpAdvice = 'Buat MOFU' | 'Buat BOFU' | 'Seimbang';

export interface FollowUpRow {
  productName: string;
  tofuViews: number;
  tofuVideos: number;
  recentMofu: number;
  recentBofu: number;
  advice: FollowUpAdvice;
  topTofuVideoId: string;
  topTofuTitle: string;
}

// Produk yang traffic TOFU-nya besar, dicocokkan dengan konten MOFU dan BOFU yang terbit dalam jendela terakhir.
export function buildFollowUps(
  videos: VideoRecord[],
  asOfDate: string,
  windowDays = 30,
  limit = 8
): FollowUpRow[] {
  const recent = new Set(videosPublishedWithin(videos, asOfDate, windowDays).map((v) => v.id));
  const byProduct = new Map<string, FollowUpRow>();

  for (const v of videos) {
    const stage: FunnelStage = classifyFunnel(v).stage;
    const key = v.productId || v.productName || 'Produk tidak diketahui';
    let row = byProduct.get(key);
    if (!row) {
      row = {
        productName: v.productName || 'Produk tidak diketahui',
        tofuViews: 0,
        tofuVideos: 0,
        recentMofu: 0,
        recentBofu: 0,
        advice: 'Seimbang',
        topTofuVideoId: '',
        topTofuTitle: '',
      };
      byProduct.set(key, row);
    } else if (
      v.productName &&
      row.productName.endsWith('...') &&
      !v.productName.endsWith('...')
    ) {
      row.productName = v.productName;
    }
    if (stage === 'TOFU') {
      row.tofuViews += v.views;
      row.tofuVideos += 1;
      const best = row.topTofuVideoId ? videos.find((x) => x.id === row!.topTofuVideoId) : undefined;
      if (!best || v.views > best.views) {
        row.topTofuVideoId = v.id;
        row.topTofuTitle = v.title;
      }
    }
    if (recent.has(v.id)) {
      if (stage === 'MOFU') row.recentMofu += 1;
      if (stage === 'BOFU') row.recentBofu += 1;
    }
  }

  const rows = [...byProduct.values()].filter((r) => r.tofuViews > 0);
  for (const r of rows) {
    r.advice = r.recentMofu === 0 ? 'Buat MOFU' : r.recentBofu === 0 ? 'Buat BOFU' : 'Seimbang';
  }
  return rows.sort((a, b) => b.tofuViews - a.tofuViews).slice(0, limit);
}
