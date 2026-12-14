import type { DailyChatSummary, WacommerceOrderRecord } from './wacommerce';

export type HappinessSubChannel =
  | 'ScentplusClub'
  | 'Instagram'
  | 'TikTok'
  | 'StoryWA'
  | 'Threads'
  | 'MetaAds'
  | 'TanpaAttribution';

export interface SourcePerformanceRow {
  subChannel: HappinessSubChannel;
  label: string;
  revenue: number;
  shareRevPct: number;
  aov: number;
  ordersCreated: number;
  paid: number;
  unpaid: number;
  cvr: number;
}

export interface DailyTrafficRow {
  date: string;
  inboundLeads: number;
  ordersCreated: number;
  paid: number;
  revenue: number;
}

export interface CampaignPerformanceRow {
  campaignName: string;
  subChannel: string;
  ordersCreated: number;
  paid: number;
  unpaid: number;
  revenue: number;
  aov: number;
  cvr: number;
}

export interface HappinessOverviewData {
  from: string;
  to: string;
  totals: {
    revenue: number;
    ordersCreated: number;
    paidOrders: number;
    unpaidOpen: number;
    cancelled: number;
    aov: number;
    inboundLeads: number;
    isChatsLive: boolean;
    chatToSalesPct: number;
    orderToPaidPct: number;
    lossRatePct: number;
    lossContacts: number;
    lossRevenueEstimate: number;
  };
  sourcePerformance: SourcePerformanceRow[];
  dailyTraffic: DailyTrafficRow[];
  campaigns: CampaignPerformanceRow[];
  excludedNote: {
    metaAdsCount: number;
    metaAdsRevenue: number;
    tanpaAttrCount: number;
    tanpaAttrRevenue: number;
  };
}

const SUB_LABELS: Record<HappinessSubChannel, string> = {
  ScentplusClub: 'ScentplusClub (SC)',
  Instagram: 'Instagram',
  TikTok: 'TikTok',
  StoryWA: 'Story WA',
  Threads: 'Threads',
  MetaAds: 'Meta Ads',
  TanpaAttribution: 'Tanpa Atribusi',
};

function classifySubChannel(sourceChannel?: string, campaignName?: string): HappinessSubChannel {
  const src = (sourceChannel || '').toLowerCase().trim();
  const name = (campaignName || '').toLowerCase().trim();

  if (src === 'meta_ads' || name.startsWith('meta ctwa') || name.includes('ads first buyer')) {
    return 'MetaAds';
  }
  if (!name) return 'TanpaAttribution';
  if (src === 'instagram' || name.includes('instagram') || name.includes('(ig)')) return 'Instagram';
  if (src === 'tiktok' || name.includes('tiktok')) return 'TikTok';
  if (name.includes('thread')) return 'Threads';
  if (src === 'broadcast' || name.includes('story') || name.includes('status wa')) return 'StoryWA';
  return 'ScentplusClub';
}

function getDateWib(isoStr?: string): string {
  if (!isoStr) return '';
  const t = new Date(isoStr).getTime();
  if (Number.isNaN(t)) return '';
  return new Date(t + 7 * 3600 * 1000).toISOString().slice(0, 10);
}

function isOpenUnpaid(status?: string): boolean {
  const s = (status || '').toUpperCase();
  return s === 'UNPAID' || s === 'PENDING';
}

function isCancelled(status?: string): boolean {
  const s = (status || '').toUpperCase();
  return s === 'CANCELLED' || s === 'CANCELED' || s === 'EXPIRED' || s === 'FAILED';
}

function netRevenue(o: WacommerceOrderRecord): number {
  return Math.max(0, (o.totalPayment || 0) - (o.shipping || 0));
}

export function computeHappinessOverview(
  orders: WacommerceOrderRecord[],
  chatsByDate: Record<string, DailyChatSummary>,
  from: string,
  to: string,
): HappinessOverviewData {
  let metaAdsCount = 0;
  let metaAdsRevenue = 0;
  let tanpaAttrCount = 0;
  let tanpaAttrRevenue = 0;

  let revenue = 0;
  let ordersCreated = 0;
  let paidOrders = 0;
  let unpaidOpen = 0;
  let cancelled = 0;

  const bySub = new Map<
    HappinessSubChannel,
    { revenue: number; ordersCreated: number; paid: number; unpaid: number }
  >();
  const byDay = new Map<string, { ordersCreated: number; paid: number; revenue: number }>();
  const byCampaign = new Map<
    string,
    { subChannel: HappinessSubChannel; ordersCreated: number; paid: number; unpaid: number; revenue: number }
  >();

  for (const o of orders) {
    const d = getDateWib(o.createdAt);
    if (!d || d < from || d > to) continue;

    const sub = classifySubChannel(o.sourceChannel, o.campaignName);
    const rev = netRevenue(o);
    const isPaid = o.paymentStatus === 'PAID';

    if (sub === 'MetaAds') {
      metaAdsCount += 1;
      if (isPaid) metaAdsRevenue += rev;
      continue;
    }
    if (sub === 'TanpaAttribution') {
      tanpaAttrCount += 1;
      if (isPaid) tanpaAttrRevenue += rev;
      continue;
    }

    ordersCreated += 1;
    if (isPaid) {
      paidOrders += 1;
      revenue += rev;
    } else if (isOpenUnpaid(o.paymentStatus)) {
      unpaidOpen += 1;
    } else if (isCancelled(o.paymentStatus)) {
      cancelled += 1;
    }

    const subBucket = bySub.get(sub) ?? { revenue: 0, ordersCreated: 0, paid: 0, unpaid: 0 };
    subBucket.ordersCreated += 1;
    if (isPaid) {
      subBucket.paid += 1;
      subBucket.revenue += rev;
    } else if (isOpenUnpaid(o.paymentStatus)) {
      subBucket.unpaid += 1;
    }
    bySub.set(sub, subBucket);

    const dayBucket = byDay.get(d) ?? { ordersCreated: 0, paid: 0, revenue: 0 };
    dayBucket.ordersCreated += 1;
    if (isPaid) {
      dayBucket.paid += 1;
      dayBucket.revenue += rev;
    }
    byDay.set(d, dayBucket);

    const campKey = (o.campaignName || 'Lainnya').trim();
    const campBucket = byCampaign.get(campKey) ?? {
      subChannel: sub,
      ordersCreated: 0,
      paid: 0,
      unpaid: 0,
      revenue: 0,
    };
    campBucket.ordersCreated += 1;
    if (isPaid) {
      campBucket.paid += 1;
      campBucket.revenue += rev;
    } else if (isOpenUnpaid(o.paymentStatus)) {
      campBucket.unpaid += 1;
    }
    byCampaign.set(campKey, campBucket);
  }

  let inboundLeads = 0;
  let isChatsLive = false;
  for (const [date, summary] of Object.entries(chatsByDate)) {
    if (date >= from && date <= to) {
      inboundLeads += summary.total || 0;
      isChatsLive = true;
    }
  }

  const aov = paidOrders > 0 ? Math.round(revenue / paidOrders) : 0;
  const orderToPaidPct = ordersCreated > 0 ? (paidOrders / ordersCreated) * 100 : 0;
  const chatToSalesPct = inboundLeads > 0 ? (paidOrders / inboundLeads) * 100 : 0;
  const lossContacts = Math.max(0, inboundLeads - paidOrders);
  const lossRatePct = inboundLeads > 0 ? (lossContacts / inboundLeads) * 100 : 0;
  const lossRevenueEstimate = (unpaidOpen + cancelled) * aov;

  const sourcePerformance: SourcePerformanceRow[] = Array.from(bySub.entries())
    .map(([subChannel, s]) => ({
      subChannel,
      label: SUB_LABELS[subChannel] ?? subChannel,
      revenue: s.revenue,
      shareRevPct: revenue > 0 ? (s.revenue / revenue) * 100 : 0,
      aov: s.paid > 0 ? Math.round(s.revenue / s.paid) : 0,
      ordersCreated: s.ordersCreated,
      paid: s.paid,
      unpaid: s.unpaid,
      cvr: s.ordersCreated > 0 ? (s.paid / s.ordersCreated) * 100 : 0,
    }))
    .sort((a, b) => b.revenue - a.revenue);

  const allDates = new Set<string>([...byDay.keys()]);
  for (const d of Object.keys(chatsByDate)) {
    if (d >= from && d <= to) allDates.add(d);
  }

  const dailyTraffic: DailyTrafficRow[] = Array.from(allDates)
    .sort()
    .map((date) => {
      const b = byDay.get(date) ?? { ordersCreated: 0, paid: 0, revenue: 0 };
      const c = chatsByDate[date]?.total ?? 0;
      return {
        date,
        inboundLeads: c,
        ordersCreated: b.ordersCreated,
        paid: b.paid,
        revenue: b.revenue,
      };
    });

  const campaigns: CampaignPerformanceRow[] = Array.from(byCampaign.entries())
    .map(([campaignName, c]) => ({
      campaignName,
      subChannel: SUB_LABELS[c.subChannel] ?? c.subChannel,
      ordersCreated: c.ordersCreated,
      paid: c.paid,
      unpaid: c.unpaid,
      revenue: c.revenue,
      aov: c.paid > 0 ? Math.round(c.revenue / c.paid) : 0,
      cvr: c.ordersCreated > 0 ? (c.paid / c.ordersCreated) * 100 : 0,
    }))
    .sort((a, b) => b.revenue - a.revenue || b.paid - a.paid);

  return {
    from,
    to,
    totals: {
      revenue,
      ordersCreated,
      paidOrders,
      unpaidOpen,
      cancelled,
      aov,
      inboundLeads,
      isChatsLive,
      chatToSalesPct,
      orderToPaidPct,
      lossRatePct,
      lossContacts,
      lossRevenueEstimate,
    },
    sourcePerformance,
    dailyTraffic,
    campaigns,
    excludedNote: {
      metaAdsCount,
      metaAdsRevenue,
      tanpaAttrCount,
      tanpaAttrRevenue,
    },
  };
}
