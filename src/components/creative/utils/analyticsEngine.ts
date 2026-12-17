import {
  ActionPriority,
  ALL_HOOK_CATEGORIES,
  ALL_PILLARS,
  AgeCohort,
  ConfidenceLevel,
  ContentPillar,
  CreativeGapItem,
  DailyAiInsight,
  EnrichedVideo,
  ExecutiveSummary,
  FunnelDiagnosisType,
  HookCategory,
  HookMetrics,
  NextContentRecommendation,
  PeriodTotals,
  PillarMetrics,
  ProductMetrics,
  RealProductRecord,
  TimeframeFilter,
  UNTAGGED,
  VideoRecord,
} from '../types/dashboard';
import {
  LAST_UPDATED_TIMESTAMP,
  MONTHLY_GMV_TARGET_NOV_2026,
  REFERENCE_DATE,
  SCENTPLUS_PRODUCTS,
} from '../data/scentplusDataset';

export function formatIdr(value: number, compact = false): string {
  if (compact) {
    if (value >= 1_000_000_000) return `Rp${(value / 1_000_000_000).toFixed(2)}M`;
    if (value >= 1_000_000) return `Rp${(value / 1_000_000).toFixed(1)}jt`;
    if (value >= 1_000) return `Rp${Math.round(value / 1_000)}rb`;
  }
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(value);
}

export function formatNumber(value: number, compact = false): string {
  if (compact) {
    if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
    if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
  }
  return new Intl.NumberFormat('id-ID').format(Math.round(value));
}

export function formatPct(value: number, digits = 2): string {
  return `${value.toFixed(digits)}%`;
}

export function daysBetween(publishDate: string, refDate = REFERENCE_DATE): number {
  const start = new Date(`${publishDate}T00:00:00Z`).getTime();
  const end = new Date(`${refDate}T00:00:00Z`).getTime();
  if (Number.isNaN(start) || Number.isNaN(end)) return 1;
  return Math.max(1, Math.floor((end - start) / (1000 * 60 * 60 * 24)) + 1);
}

export function filterVideosByTimeframe(
  videos: VideoRecord[],
  timeframe: TimeframeFilter
): VideoRecord[] {
  const official = videos.filter((v) => v.source === 'official_video');
  if (timeframe === 'monthly') return official;

  return official
    .map((v) => {
      const slice = timeframe === 'daily' ? v.dailyMetrics : v.weeklyMetrics;
      if (!slice) return null;
      return {
        ...v,
        views: slice.views,
        productClicks: slice.productClicks,
        paidOrders: slice.paidOrders,
        unitsSold: slice.unitsSold,
        gmv: slice.gmv,
      };
    })
    .filter((v): v is VideoRecord => v !== null && (v.views > 0 || v.gmv > 0));
}

export function getTargetForTimeframe(timeframe: TimeframeFilter): number {
  if (timeframe === 'daily') return Math.round(MONTHLY_GMV_TARGET_NOV_2026 / 30);
  if (timeframe === 'weekly') return Math.round((MONTHLY_GMV_TARGET_NOV_2026 / 30) * 7);
  return MONTHLY_GMV_TARGET_NOV_2026;
}

export function enrichVideos(videos: VideoRecord[]): EnrichedVideo[] {
  if (videos.length === 0) return [];

  const avgViews = videos.reduce((acc, v) => acc + v.views, 0) / videos.length;
  const totalViews = videos.reduce((acc, v) => acc + v.views, 0);
  const totalClicks = videos.reduce((acc, v) => acc + v.productClicks, 0);
  const totalOrders = videos.reduce((acc, v) => acc + v.paidOrders, 0);
  const totalGmv = videos.reduce((acc, v) => acc + v.gmv, 0);

  const benchCtr = totalViews > 0 ? (totalClicks / totalViews) * 100 : 2.5;
  const benchCvr = totalClicks > 0 ? (totalOrders / totalClicks) * 100 : 2.0;
  const benchGmvPer1k = totalViews > 0 ? (totalGmv / totalViews) * 1000 : 100_000;

  return videos.map((v) => {
    const ageDays = daysBetween(v.publishDate);
    const ageCohort: AgeCohort =
      ageDays <= 2 ? 'new' : ageDays <= 6 ? 'maturing' : 'mature';

    const productCtr = v.views > 0 ? (v.productClicks / v.views) * 100 : 0;
    const clickToOrderCvr = v.productClicks > 0 ? (v.paidOrders / v.productClicks) * 100 : 0;
    const engagementRate = v.views > 0 ? (v.interactions / v.views) * 100 : 0;
    const gmvPer1000Views = v.views > 0 ? (v.gmv / v.views) * 1000 : 0;
    const gmvPerDay = v.gmv / ageDays;
    const viewsPerDay = v.views / ageDays;

    const confidence: ConfidenceLevel =
      ageCohort === 'mature' && v.views >= 30_000
        ? 'Data Kuat'
        : ageCohort === 'new' || v.views < 20_000
          ? 'Indikasi Awal'
          : 'Hipotesis';

    // AI Funnel Diagnosis rules per brief page 2:
    // 1. views tinggi + CTR rendah = cek product relevance / CTA
    // 2. CTR tinggi + CVR rendah = cek benefit / offer / product page
    // 3. views rendah + GMV per 1.000 views tinggi = remake / scale
    // 4. views dan GMV tinggi = winning creative
    let funnelDiagnosis: FunnelDiagnosisType;
    let diagnosisTitle: string;
    let diagnosisReason: string;
    let actionPriority: ActionPriority;

    if (ageCohort === 'new' && v.views < 25_000) {
      funnelDiagnosis = 'early_signal';
      diagnosisTitle = 'Umur Konten Baru (Indikasi Awal)';
      diagnosisReason = `Baru rilis ${ageDays} hari dengan GMV/hari ${formatIdr(gmvPerDay, true)}. Tunggu 72 jam sebelum dibandingkan penuh dengan video lama.`;
      actionPriority = gmvPer1000Views >= benchGmvPer1k ? 'SCALE' : 'TEST';
    } else if (v.views >= avgViews && v.gmv >= totalGmv / videos.length) {
      funnelDiagnosis = 'winning_creative';
      diagnosisTitle = 'Winning Creative';
      diagnosisReason = `Views tinggi (${formatNumber(v.views, true)}) sejalan dengan GMV ${formatIdr(v.gmv, true)} dan CVR ${formatPct(clickToOrderCvr)}.`;
      actionPriority = 'SCALE';
    } else if (v.views < avgViews && gmvPer1000Views >= benchGmvPer1k * 1.15 && v.paidOrders > 0) {
      funnelDiagnosis = 'remake_scale';
      diagnosisTitle = 'Hidden Gem (Remake & Scale)';
      diagnosisReason = `Efisiensi monetisasi tinggi (${formatIdr(gmvPer1000Views, true)} / 1K views) meski distribusi views masih rendah. Perkuat 3 detik awal dan remake.`;
      actionPriority = 'SCALE';
    } else if (v.views >= avgViews * 0.85 && productCtr < benchCtr * 0.7) {
      funnelDiagnosis = 'ctr_bottleneck';
      diagnosisTitle = 'Bottleneck CTR (Relevansi / CTA)';
      diagnosisReason = `Views tinggi (${formatNumber(v.views, true)}) tetapi Product CTR hanya ${formatPct(productCtr)} (di bawah rata-rata ${formatPct(benchCtr)}). Perbaiki bridge ke produk & CTA.`;
      actionPriority = v.paidOrders === 0 ? 'STOP' : 'OPTIMIZE';
    } else if (productCtr >= benchCtr * 0.95 && clickToOrderCvr < benchCvr * 0.65) {
      funnelDiagnosis = 'cvr_bottleneck';
      diagnosisTitle = 'Bottleneck CVR (Offer / Benefit)';
      diagnosisReason = `Product CTR kuat (${formatPct(productCtr)}), tetapi Click-to-Order CVR turun ke ${formatPct(clickToOrderCvr)}. Cek klaim benefit, harga, atau halaman produk.`;
      actionPriority = 'OPTIMIZE';
    } else {
      funnelDiagnosis = 'weak_overall';
      diagnosisTitle = 'Performa Lemah Menyeluruh';
      diagnosisReason = `CTR (${formatPct(productCtr)}) dan monetisasi (${formatIdr(gmvPer1000Views, true)} / 1K views) di bawah rata-rata akun. Evaluasi ulang angle atau hentikan pola.`;
      actionPriority = ageCohort === 'mature' ? 'STOP' : 'OPTIMIZE';
    }

    // Composite weak score (higher = weaker). Penalizes mature videos with low CTR, low CVR, low GMV/1K, or 0 orders.
    // Protects brand-new videos (ageCohort === 'new') from unfairly topping Bottom 5 Weak Content.
    const ageProtectionMultiplier = ageCohort === 'new' ? 0.25 : ageCohort === 'maturing' ? 0.85 : 1.15;
    const ctrDeficit = Math.max(0, (benchCtr - productCtr) / Math.max(benchCtr, 0.1));
    const cvrDeficit = Math.max(0, (benchCvr - clickToOrderCvr) / Math.max(benchCvr, 0.1));
    const gmv1kDeficit = Math.max(0, (benchGmvPer1k - gmvPer1000Views) / Math.max(benchGmvPer1k, 1));
    const zeroSalesPenalty = v.paidOrders === 0 ? 1.5 : 0;
    const wastedReachPenalty = v.views > avgViews && v.gmv < totalGmv / videos.length * 0.25 ? 1.1 : 0;

    const weakCompositeScore =
      (ctrDeficit * 30 + cvrDeficit * 30 + gmv1kDeficit * 25 + zeroSalesPenalty * 20 + wastedReachPenalty * 15) *
      ageProtectionMultiplier;

    return {
      ...v,
      ageDays,
      ageCohort,
      productCtr,
      clickToOrderCvr,
      engagementRate,
      gmvPer1000Views,
      gmvPerDay,
      viewsPerDay,
      funnelDiagnosis,
      diagnosisTitle,
      diagnosisReason,
      actionPriority,
      confidence,
      weakCompositeScore,
    };
  });
}

export function computeExecutiveSummary(
  videos: EnrichedVideo[],
  timeframe: TimeframeFilter,
  exactTotals?: PeriodTotals,
  targetOverride?: number
): ExecutiveSummary {
  const gmvTarget = targetOverride ?? getTargetForTimeframe(timeframe);
  const gmvActual = exactTotals ? exactTotals.totalGmv : videos.reduce((acc, v) => acc + v.gmv, 0);
  const paidOrders = exactTotals ? exactTotals.totalOrders : videos.reduce((acc, v) => acc + v.paidOrders, 0);
  const unitsSold = exactTotals ? exactTotals.totalUnits : videos.reduce((acc, v) => acc + v.unitsSold, 0);
  const contentPublished = exactTotals ? exactTotals.publishedInPeriod : videos.length;
  const activeVideosCount = exactTotals ? exactTotals.activeVideos : videos.length;
  const totalViews = exactTotals ? exactTotals.totalViews : videos.reduce((acc, v) => acc + v.views, 0);
  const totalProductClicks = exactTotals
    ? exactTotals.totalClicks
    : videos.reduce((acc, v) => acc + v.productClicks, 0);
  const totalInteractions = videos.reduce((acc, v) => acc + v.interactions, 0);
  const salesGeneratingCount = exactTotals
    ? exactTotals.salesGeneratingCount
    : videos.filter((v) => v.paidOrders > 0 && v.gmv > 0).length;

  const achievementPct = gmvTarget > 0 ? (gmvActual / gmvTarget) * 100 : 0;
  const remainingTarget = Math.max(0, gmvTarget - gmvActual);
  const salesGeneratingRate =
    activeVideosCount > 0 ? (salesGeneratingCount / activeVideosCount) * 100 : 0;
  const avgProductCtr = totalViews > 0 ? (totalProductClicks / totalViews) * 100 : 0;
  const avgClickToOrderCvr = totalProductClicks > 0 ? (paidOrders / totalProductClicks) * 100 : 0;
  const avgEngagementRate = totalViews > 0 ? (totalInteractions / totalViews) * 100 : 0;
  const gmvPer1000Views = totalViews > 0 ? (gmvActual / totalViews) * 1000 : 0;
  const gmvPerContent = activeVideosCount > 0 ? gmvActual / activeVideosCount : 0;

  const gmvDeltaPct = 0;

  return {
    gmvActual,
    gmvTarget,
    achievementPct,
    remainingTarget,
    gmvDeltaPct,
    paidOrders,
    unitsSold,
    contentPublished,
    activeVideosCount,
    totalViews,
    totalProductClicks,
    totalInteractions,
    salesGeneratingCount,
    salesGeneratingRate,
    avgProductCtr,
    avgClickToOrderCvr,
    avgEngagementRate,
    gmvPer1000Views,
    gmvPerContent,
  };
}

export function computePillarMetrics(videos: EnrichedVideo[]): PillarMetrics[] {
  const totalGmv = videos.reduce((acc, v) => acc + v.gmv, 0);
  const avgGmvPerContent = videos.length > 0 ? totalGmv / videos.length : 0;

  const hasUntaggedPillar = videos.some((v) => v.pillar === (UNTAGGED as ContentPillar));
  const pillarKeys: ContentPillar[] = hasUntaggedPillar
    ? [...ALL_PILLARS, UNTAGGED as ContentPillar]
    : ALL_PILLARS;

  return pillarKeys.map((pillar) => {
    const list = videos.filter((v) => v.pillar === pillar);
    const totalContent = list.length;
    const views = list.reduce((a, v) => a + v.views, 0);
    const gmv = list.reduce((a, v) => a + v.gmv, 0);
    const paidOrders = list.reduce((a, v) => a + v.paidOrders, 0);
    const productClicks = list.reduce((a, v) => a + v.productClicks, 0);
    const salesCount = list.filter((v) => v.paidOrders > 0).length;

    const gmvContributionPct = totalGmv > 0 ? (gmv / totalGmv) * 100 : 0;
    const productCtr = views > 0 ? (productClicks / views) * 100 : 0;
    const clickToOrderCvr = productClicks > 0 ? (paidOrders / productClicks) * 100 : 0;
    const gmvPerContent = totalContent > 0 ? gmv / totalContent : 0;
    const salesGeneratingRate = totalContent > 0 ? (salesCount / totalContent) * 100 : 0;

    let actionPriority: ActionPriority = 'OPTIMIZE';
    if (totalContent === 0) {
      actionPriority = 'TEST';
    } else if (gmvPerContent >= avgGmvPerContent * 1.15 && salesGeneratingRate >= 80) {
      actionPriority = 'SCALE';
    } else if (totalContent <= 2 && gmvPerContent >= avgGmvPerContent * 0.65) {
      actionPriority = 'TEST';
    } else if (gmvPerContent < avgGmvPerContent * 0.35 && totalContent >= 2) {
      actionPriority = 'STOP';
    }

    return {
      pillar,
      totalContent,
      views,
      gmv,
      gmvContributionPct,
      paidOrders,
      productClicks,
      productCtr,
      clickToOrderCvr,
      gmvPerContent,
      salesGeneratingRate,
      actionPriority,
    };
  }).sort((a, b) => b.gmv - a.gmv);
}

export function formatProductDisplayName(raw: string): string {
  const s = (raw || '').trim();
  if (!s || s === 'Produk Scentplus' || s === 'Produk Scentplus Lainnya') {
    return s || 'Produk Scentplus';
  }
  const cleaned = s
    .split('|')[0]
    .replace(/^scentplus\s*[-–—:]\s*/i, 'Scentplus ')
    .replace(/\bspecial\s+promo\s+/i, '')
    .replace(/\s+extrait\s+de\s+parfum.*$/i, '')
    .replace(/\s+eau\s+de\s+parfum.*$/i, '')
    .replace(/\s+parfum\s+premium.*$/i, '')
    .replace(/\s+scent\s+of\s+spirit.*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (/black\s+catalog\s+505/i.test(cleaned)) {
    return 'Scentplus 505 Black Catalog';
  }
  if (/dominant\s+wild\s*&\s*pro\s+player\s+dominant/i.test(cleaned)) {
    return 'Scentplus Dominant Wild & Pro Player';
  }
  return cleaned;
}

export function computeProductMetrics(
  videos: EnrichedVideo[],
  realProducts?: RealProductRecord[],
  totalGmvOverride?: number,
  usePeriodVideosOnly = false
): ProductMetrics[] {
  const totalGmv = totalGmvOverride ?? videos.reduce((acc, v) => acc + v.gmv, 0);

  if (realProducts && realProducts.length > 0) {
    return realProducts.map((prod) => {
      const idSet = new Set(prod.videoIds);
      const linkedVideos = videos
        .filter((v) => v.productId === prod.productId || idSet.has(v.id))
        .sort((a, b) => b.gmv - a.gmv);

      const views = linkedVideos.reduce((a, v) => a + v.views, 0);
      const clicks = linkedVideos.reduce((a, v) => a + v.productClicks, 0);
      const aggUnits = linkedVideos.reduce((a, v) => a + v.unitsSold, 0);
      const aggOrders = linkedVideos.reduce((a, v) => a + v.paidOrders, 0);
      const aggGmv = linkedVideos.reduce((a, v) => a + v.gmv, 0);
      const aggSalesVideos = linkedVideos.filter((v) => v.gmv > 0 || v.paidOrders > 0).length;

      const unitsSold = usePeriodVideosOnly ? aggUnits : aggUnits || prod.unitsSold;
      const paidOrders = usePeriodVideosOnly ? aggOrders : aggOrders || prod.unitsSold;
      const gmv = usePeriodVideosOnly ? aggGmv : aggGmv || prod.gmv;
      const salesGeneratingVideos = usePeriodVideosOnly
        ? aggSalesVideos
        : aggSalesVideos || prod.salesGeneratingVideos;
      const totalVideos = usePeriodVideosOnly ? linkedVideos.length : linkedVideos.length || prod.totalVideos;

      return {
        productId: prod.productId,
        productName: formatProductDisplayName(prod.productName),
        variant: prod.variant,
        code: prod.code,
        accentBg: prod.accentBg,
        accentText: prod.accentText,
        unitsSold,
        paidOrders,
        gmv,
        gmvContributionPct: totalGmv > 0 ? (gmv / totalGmv) * 100 : 0,
        salesGeneratingVideos,
        totalVideos,
        avgCtr: views > 0 ? (clicks / views) * 100 : 0,
        avgCvr: clicks > 0 ? (paidOrders / clicks) * 100 : 0,
        videos: linkedVideos,
      };
    });
  }

  return SCENTPLUS_PRODUCTS.map((prod) => {
    const prodVideos = videos.filter((v) => v.productId === prod.id);
    const unitsSold = prodVideos.reduce((a, v) => a + v.unitsSold, 0);
    const paidOrders = prodVideos.reduce((a, v) => a + v.paidOrders, 0);
    const gmv = prodVideos.reduce((a, v) => a + v.gmv, 0);
    const views = prodVideos.reduce((a, v) => a + v.views, 0);
    const clicks = prodVideos.reduce((a, v) => a + v.productClicks, 0);
    const salesGeneratingVideos = prodVideos.filter((v) => v.paidOrders > 0).length;

    return {
      productId: prod.id,
      productName: prod.name,
      variant: prod.variant,
      code: prod.code,
      accentBg: prod.accentBg,
      accentText: prod.accentText,
      unitsSold,
      paidOrders,
      gmv,
      gmvContributionPct: totalGmv > 0 ? (gmv / totalGmv) * 100 : 0,
      salesGeneratingVideos,
      totalVideos: prodVideos.length,
      avgCtr: views > 0 ? (clicks / views) * 100 : 0,
      avgCvr: clicks > 0 ? (paidOrders / clicks) * 100 : 0,
      videos: [...prodVideos].sort((a, b) => b.gmv - a.gmv),
    };
  });
}

export function computeHookMetrics(videos: EnrichedVideo[]): HookMetrics[] {
  const totalViews = videos.reduce((a, v) => a + v.views, 0);
  const totalGmv = videos.reduce((a, v) => a + v.gmv, 0);
  const avgViewsAll = videos.length > 0 ? totalViews / videos.length : 0;
  const avgGmvPerContentAll = videos.length > 0 ? totalGmv / videos.length : 0;

  const hasUntaggedHook = videos.some((v) => v.hookCategory === (UNTAGGED as HookCategory));
  const hookKeys: HookCategory[] = hasUntaggedHook
    ? [...ALL_HOOK_CATEGORIES, UNTAGGED as HookCategory]
    : ALL_HOOK_CATEGORIES;

  return hookKeys.map((hookCategory) => {
    const list = videos.filter((v) => v.hookCategory === hookCategory);
    const totalVideos = list.length;
    const views = list.reduce((a, v) => a + v.views, 0);
    const productClicks = list.reduce((a, v) => a + v.productClicks, 0);
    const paidOrders = list.reduce((a, v) => a + v.paidOrders, 0);
    const gmv = list.reduce((a, v) => a + v.gmv, 0);

    const avgViews = totalVideos > 0 ? views / totalVideos : 0;
    const productCtr = views > 0 ? (productClicks / views) * 100 : 0;
    const clickToOrderCvr = productClicks > 0 ? (paidOrders / productClicks) * 100 : 0;
    const gmvPerContent = totalVideos > 0 ? gmv / totalVideos : 0;
    const gmvPer1000Views = views > 0 ? (gmv / views) * 1000 : 0;

    let role: HookMetrics['role'] = 'Needs Retest';
    let actionPriority: ActionPriority = 'TEST';

    if (totalVideos === 0) {
      role = 'Needs Retest';
      actionPriority = 'TEST';
    } else if (gmvPerContent >= avgGmvPerContentAll * 1.15 && avgViews >= avgViewsAll * 0.9) {
      role = 'Balanced';
      actionPriority = 'SCALE';
    } else if (gmvPerContent >= avgGmvPerContentAll) {
      role = 'Sales Driver';
      actionPriority = 'SCALE';
    } else if (avgViews >= avgViewsAll) {
      role = 'Views Driver';
      actionPriority = 'OPTIMIZE';
    } else {
      role = 'Needs Retest';
      actionPriority = totalVideos >= 2 ? 'OPTIMIZE' : 'TEST';
    }

    return {
      hookCategory,
      totalVideos,
      views,
      avgViews,
      productClicks,
      productCtr,
      paidOrders,
      clickToOrderCvr,
      gmv,
      gmvPerContent,
      gmvPer1000Views,
      role,
      actionPriority,
    };
  }).sort((a, b) => b.gmv - a.gmv);
}

export function computeCreativeGaps(
  videos: EnrichedVideo[],
  pillars: PillarMetrics[],
  products: ProductMetrics[],
  hooks: HookMetrics[]
): CreativeGapItem[] {
  const gaps: CreativeGapItem[] = [];

  // 1. Underproduced pillars
  pillars
    .filter((p) => p.totalContent <= 2)
    .forEach((p) => {
      gaps.push({
        id: `gap-pillar-${p.pillar}`,
        category: 'Pillar',
        title: `Pillar ${p.pillar} masih minim produksi (${p.totalContent} video)`,
        detail:
          p.gmvPerContent > 0
            ? `Efisiensi GMV/konten mencapai ${formatIdr(p.gmvPerContent, true)}. Tambah 2-3 variasi untuk validasi skala.`
            : 'Belum cukup sampel konten pada periode ini. Jadwalkan uji coba 2 video baru.',
        priority: p.gmvPerContent > 8_000_000 ? 'SCALE' : 'TEST',
        confidence: p.totalContent >= 2 ? 'Indikasi Awal' : 'Hipotesis',
      });
    });

  // 2. Underexposed products
  products
    .filter((p) => p.totalVideos <= 2)
    .slice(0, 2)
    .forEach((p) => {
      gaps.push({
        id: `gap-prod-${p.productId}`,
        category: 'Product',
        title: `Produk ${p.productName} kurang exposure (${p.totalVideos} video)`,
        detail: `Baru berkontribusi ${formatPct(p.gmvContributionPct, 1)} terhadap GMV. Uji dengan pillar Baca Testi atau Product Focus AI.`,
        priority: 'TEST',
        confidence: 'Indikasi Awal',
        relatedProductId: p.productId,
      });
    });

  // 3. Undertested hooks
  hooks
    .filter((h) => h.totalVideos <= 1)
    .slice(0, 2)
    .forEach((h) => {
      gaps.push({
        id: `gap-hook-${h.hookCategory}`,
        category: 'Hook / Format',
        title: `Hook ${h.hookCategory} baru diuji ${h.totalVideos} kali`,
        detail:
          h.totalVideos === 1
            ? `Menghasilkan CTR ${formatPct(h.productCtr)}. Perlu minimal 3 konten pembanding sebelum disimpulkan.`
            : 'Belum ada video yang memakai kategori hook ini pada periode aktif.',
        priority: 'TEST',
        confidence: 'Hipotesis',
      });
    });

  // 4. High views without sales
  videos
    .filter((v) => v.views >= 100_000 && (v.paidOrders === 0 || v.productCtr < 1.2))
    .slice(0, 2)
    .forEach((v) => {
      gaps.push({
        id: `gap-views-${v.id}`,
        category: 'High Views 0 Sales',
        title: `${v.id} (${formatNumber(v.views, true)} views) gagal konversi`,
        detail: `Product CTR hanya ${formatPct(v.productCtr)} dengan ${v.paidOrders} order. Ubah CTA Soft Engagement menjadi Product-Focused + pin keranjang kuning.`,
        priority: v.paidOrders === 0 ? 'STOP' : 'OPTIMIZE',
        confidence: v.confidence,
        relatedVideoId: v.id,
      });
    });

  // 5. Unreplicated winning creatives
  videos
    .filter(
      (v) =>
        (v.funnelDiagnosis === 'winning_creative' || v.funnelDiagnosis === 'remake_scale') &&
        v.replicatedCount === 0
    )
    .slice(0, 2)
    .forEach((v) => {
      gaps.push({
        id: `gap-win-${v.id}`,
        category: 'Unreplicated Winner',
        title: `Winning creative ${v.id} (${v.productName}) belum direplikasi`,
        detail: `Mencetak ${formatIdr(v.gmv, true)} (GMV/1K views ${formatIdr(v.gmvPer1000Views, true)}) namun belum punya variasi remake.`,
        priority: 'SCALE',
        confidence: v.confidence,
        relatedVideoId: v.id,
      });
    });

  return gaps;
}

export function generateDailyAiInsight(
  videos: EnrichedVideo[],
  summary: ExecutiveSummary,
  pillars: PillarMetrics[],
  products: ProductMetrics[],
  hooks: HookMetrics[],
  timeframe: TimeframeFilter,
  periodLabelOverride?: string
): DailyAiInsight {
  const periodLabel =
    periodLabelOverride ??
    (timeframe === 'daily'
      ? 'Harian (7 Des 2026)'
      : timeframe === 'weekly'
        ? 'Mingguan (1–7 Des 2026)'
        : 'Bulanan MTD (1 Nov–7 Des 2026)');

  const sortedByGmv = [...videos].sort((a, b) => b.gmv - a.gmv);
  const bestContent = sortedByGmv[0] ?? null;

  const matureOrMaturing = videos.filter((v) => v.ageCohort !== 'new');
  const weakPool = matureOrMaturing.length > 0 ? matureOrMaturing : videos;
  const weakestContent =
    [...weakPool].sort((a, b) => b.weakCompositeScore - a.weakCompositeScore)[0] ?? null;

  const taggedPillars = pillars.filter((p) => p.pillar !== (UNTAGGED as EnrichedVideo['pillar']));
  const taggedHooks = hooks.filter((h) => h.hookCategory !== (UNTAGGED as EnrichedVideo['hookCategory']));
  const topPillar = [...taggedPillars].sort((a, b) => b.gmvPerContent - a.gmvPerContent)[0];
  const lowestPillar = taggedPillars[taggedPillars.length - 1];
  const topHook = [...taggedHooks].sort((a, b) => b.gmvPerContent - a.gmvPerContent)[0];
  const lowestHook = taggedHooks[taggedHooks.length - 1];
  const topProduct = [...products].sort((a, b) => b.gmv - a.gmv)[0];

  const formatGmvMap = new Map<string, number>();
  videos
    .filter((v) => v.format !== (UNTAGGED as EnrichedVideo['format']))
    .forEach((v) => formatGmvMap.set(v.format, (formatGmvMap.get(v.format) ?? 0) + v.gmv));
  const topFormat = ([...formatGmvMap.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ??
    'Testi Compilation') as EnrichedVideo['format'];

  const creativeGaps = computeCreativeGaps(videos, pillars, products, hooks);

  const summaryHeadline =
    summary.achievementPct >= 80
      ? `Pacing GMV kuat di ${formatPct(summary.achievementPct, 1)} (${formatIdr(summary.gmvActual, true)} dari target ${formatIdr(summary.gmvTarget, true)}).`
      : `GMV mencapai ${formatPct(summary.achievementPct, 1)} (${formatIdr(summary.gmvActual, true)}), masih butuh ${formatIdr(summary.remainingTarget, true)} untuk tutup target.`;

  const summaryBullets: { text: string; confidence: ConfidenceLevel }[] = [
    {
      text: `${topPillar?.pillar ?? 'Baca Testi'} menjadi pillar paling efisien dengan rata-rata ${formatIdr(topPillar?.gmvPerContent ?? 0, true)} per konten (Sales-Generating Rate ${formatPct(topPillar?.salesGeneratingRate ?? 0, 0)}).`,
      confidence: (topPillar?.totalContent ?? 0) >= 3 ? 'Data Kuat' : 'Indikasi Awal',
    },
    {
      text: `Produk ${topProduct?.productName ?? 'Warm Greatness'} memimpin revenue video di ${formatIdr(topProduct?.gmv ?? 0, true)} (${formatPct(topProduct?.gmvContributionPct ?? 0, 1)} kontribusi GMV).`,
      confidence: (topProduct?.totalVideos ?? 0) >= 3 ? 'Data Kuat' : 'Indikasi Awal',
    },
    {
      text: `Terdapat ${videos.filter((v) => v.funnelDiagnosis === 'ctr_bottleneck').length} video dengan bottleneck CTR (views tinggi, klik rendah) dan ${videos.filter((v) => v.funnelDiagnosis === 'cvr_bottleneck').length} video dengan bottleneck CVR.`,
      confidence: 'Data Kuat',
    },
    {
      text: `Video berumur <= 2 hari (${videos.filter((v) => v.ageCohort === 'new').length} konten) dipisahkan ke kelompok Indikasi Awal agar tidak merusak skor Bottom 5 Weak Content.`,
      confidence: 'Indikasi Awal',
    },
  ];

  const bestContentDrivers = bestContent
    ? [
        `Kombinasi pillar ${bestContent.pillar} + hook ${bestContent.hookCategory} mendorong Product CTR ${formatPct(bestContent.productCtr)} (di atas rata-rata akun ${formatPct(summary.avgProductCtr)}).`,
        `Click-to-Order CVR solid di ${formatPct(bestContent.clickToOrderCvr)} dengan CTA ${bestContent.cta}.`,
        `Efisiensi monetisasi mencapai ${formatIdr(bestContent.gmvPer1000Views, true)} per 1.000 views.`,
      ]
    : ['Belum ada data video pada periode ini.'];

  const weakestContentDiagnosis = weakestContent
    ? [
        `Diagnosis utama: ${weakestContent.diagnosisTitle}.`,
        weakestContent.diagnosisReason,
        `Gunakan aksi ${weakestContent.actionPriority} dan hindari mengulang kombinasi CTA ${weakestContent.cta} tanpa demonstrasi manfaat produk.`,
      ]
    : ['Belum ada konten lemah terdeteksi.'];

  const hiddenGem = videos.find((v) => v.funnelDiagnosis === 'remake_scale') ?? bestContent;
  const ctrIssue = videos.find((v) => v.funnelDiagnosis === 'ctr_bottleneck') ?? weakestContent;
  const secondProduct = products[1] ?? topProduct;

  const stripTags = (s: string) =>
    s.replace(/#[^\s#]+/g, '').replace(/\s{2,}/g, ' ').trim();
  const shortHook = (s: string, max = 80) => {
    const clean = stripTags(s);
    return clean.length > max ? `${clean.slice(0, max).trimEnd()}…` : clean;
  };

  const recommendations: NextContentRecommendation[] = [
    {
      id: 'rec-1',
      priority: 'SCALE',
      confidence: 'Data Kuat',
      title: `Buat 3 variasi dari pola winning ${topPillar?.pillar ?? 'Baca Testi'}`,
      pillar: topPillar?.pillar ?? 'Baca Testi',
      productName: topProduct?.productName ?? 'Scentplus Dominant',
      hookCategory: topHook?.hookCategory ?? 'Social Proof',
      hookScript: bestContent
        ? `"${shortHook(bestContent.hookOpening)}"`
        : '"Baca 3 DM pembeli yang repeat order Scentplus Dominant."',
      angle: `Pakai struktur video referensi, ganti talent/setting, CTA langsung ke keranjang kuning`,
      format: topFormat,
      cta: 'Product-Focused',
      rationale: `${topPillar?.pillar ?? 'Baca Testi'} rata-rata ${formatIdr(topPillar?.gmvPerContent ?? 0, true)}/video. Produk ini menyumbang ${formatPct(topProduct?.gmvContributionPct ?? 0, 1)} GMV.`,
      referenceVideo: bestContent,
    },
    {
      id: 'rec-2',
      priority: 'SCALE',
      confidence: hiddenGem?.confidence ?? 'Data Kuat',
      title: 'Remake hidden gem dengan 3 detik pembuka lebih tajam',
      pillar: hiddenGem?.pillar ?? 'Scentplus Experiment',
      productName: hiddenGem?.productName ?? 'Scentplus Pro Player',
      hookCategory: hiddenGem?.hookCategory ?? 'Problem-Solution',
      hookScript: hiddenGem
        ? `"${shortHook(hiddenGem.hookOpening)}" → buka dengan visual produk di detik 0-3`
        : 'Uji ketahanan aroma seharian dengan pembuka visual lebih cepat.',
      angle: 'Pertahankan offer & produk, cukup ubah hook visual awal supaya jangkauan naik',
      format: hiddenGem?.format ?? 'Before-After',
      cta: 'Keranjang Kuning Direct',
      rationale: hiddenGem
        ? `Cetak ${formatIdr(hiddenGem.gmv, true)} hanya dari ${formatNumber(hiddenGem.views, true)} views (${formatIdr(hiddenGem.gmvPer1000Views, true)} / 1K views). Konversi sudah terbukti, tinggal perluas reach.`
        : 'Kandidat remake dengan monetisasi tinggi.',
      referenceVideo: hiddenGem,
    },
    {
      id: 'rec-3',
      priority: 'OPTIMIZE',
      confidence: ctrIssue?.confidence ?? 'Data Kuat',
      title: 'Perbaiki jembatan ke produk di video ber-views tinggi',
      pillar: ctrIssue?.pillar ?? 'POV Content',
      productName: ctrIssue?.productName ?? secondProduct?.productName ?? 'Scentplus',
      hookCategory: ctrIssue?.hookCategory ?? 'Curiosity',
      hookScript: ctrIssue
        ? `Pertahankan hook "${shortHook(ctrIssue.hookOpening, 60)}", munculkan botol di detik ke-5`
        : 'Sisipkan demonstrasi botol di detik ke-6 + pin keranjang kuning.',
      angle: 'Hook sudah menarik views. Percepat product reveal dan ganti CTA ke Keranjang Kuning Direct',
      format: ctrIssue?.format ?? 'Storytelling',
      cta: 'Keranjang Kuning Direct',
      rationale: ctrIssue
        ? `Tembus ${formatNumber(ctrIssue.views, true)} views tapi CTR produk baru ${formatPct(ctrIssue.productCtr)}. Penonton belum diarahkan ke produk.`
        : 'Optimasi CTR pada video ber-views tinggi.',
      referenceVideo: ctrIssue,
    },
    {
      id: 'rec-4',
      priority: 'TEST',
      confidence: 'Hipotesis',
      title: `Uji angle baru di pillar ${lowestPillar?.pillar ?? 'terendah'}`,
      pillar: lowestPillar?.pillar ?? 'Product Focus AI',
      productName: secondProduct?.productName ?? 'Scentplus Pro Player',
      hookCategory: lowestHook?.hookCategory ?? 'Product Benefit',
      hookScript: '"Bandingkan langsung dengan parfum lain, tunjukkan bukti tahan seharian"',
      angle: 'Eksplorasi pillar/hook yang volumenya masih rendah untuk menemukan winning angle baru',
      format: 'Product Demo',
      cta: 'Bundle Offer',
      rationale: `Sampel produksi di pillar ini masih sedikit. Uji 2 variasi terkontrol sebelum diputuskan SCALE atau STOP.`,
      referenceVideo: null,
    },
  ];

  return {
    generatedAt: LAST_UPDATED_TIMESTAMP,
    periodLabel,
    summaryHeadline,
    summaryBullets,
    bestContent,
    bestContentDrivers,
    weakestContent,
    weakestContentDiagnosis,
    winningFormula: {
      pillar: topPillar?.pillar ?? 'Baca Testi',
      hook: topHook?.hookCategory ?? 'Social Proof',
      format: topFormat,
      product: topProduct?.productName ?? 'Warm Greatness',
      gmvPerContent: topPillar?.gmvPerContent ?? 0,
    },
    creativeGaps,
    recommendations,
  };
}

export function buildDailyPacingSeries(videos: EnrichedVideo[]) {
  const dates = [...new Set(videos.map((v) => v.publishDate).filter(Boolean))].sort();
  if (dates.length === 0) return [];
  const dailyTarget = MONTHLY_GMV_TARGET_NOV_2026 / 30;
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

  let cumulativeActual = 0;
  return dates.map((dayStr, idx) => {
    const [, m, d] = dayStr.split('-').map(Number);
    const dayGmv = videos
      .filter((v) => v.publishDate === dayStr)
      .reduce((acc, v) => acc + v.gmv, 0);
    cumulativeActual += dayGmv;

    return {
      day: `${d || idx + 1} ${MONTHS[(m || 1) - 1] ?? ''}`.trim(),
      dailyGmv: dayGmv,
      cumulativeGmv: cumulativeActual,
      targetPacing: Math.round(dailyTarget * (idx + 1)),
    };
  });
}
