import { WacommerceOrderRecord, DailyChatSummary } from './crmDataSource';
import { CustomerDbPhoneProfile } from './marketplaceService';
import {
  HappinessCampaignRow,
  HappinessDailyTraffic,
  HappinessSubChannel,
  AfterSalesSummary,
  AfterSalesPackageTicket,
} from '../data/customerHappinessData';

export type BreakdownBuyerType = 'new_buyer' | 'repeat_order';
export type BreakdownStage = 'closing_pending' | 'closing_cancel' | 'paid' | 'after_sales';

export interface LeadsBreakdownOrderItem {
  orderId: string;
  customerName: string;
  phone: string;
  normalizedPhone: string;
  campaignName: string;
  subChannel: HappinessSubChannel;
  handledBy: string;
  amount: number;
  createdAt: string;
  dateStr: string;
  paymentStatus: string;
  trackingNumber: string;
  buyerType: BreakdownBuyerType;
  repeatOriginLabel: string; // e.g. 'Ex-Shopee 2024', 'Repeat WA Commerce', 'Pembeli Baru'
  isCrossChannelRepeat: boolean;
  stage: BreakdownStage;
  isClosing: boolean;
  isPaid: boolean;
  isAfterSales: boolean;
  wacommerceChatUrl: string;
}

export interface LeadsBreakdownMetrics {
  totalChats: number;
  leadBaruChats: number;
  hotLeadsCount: number;
  closingChatCount: number;
  afterSalesChatCount: number;
  repeatTagChatCount: number;
  isChatsLive: boolean;

  // 6 Core Dea Indicators
  newBuyerCount: number; // unique buyers
  newBuyerOrders: number;
  newBuyerPaidOrders: number;
  newBuyerRevenue: number;

  repeatOrderCount: number; // unique buyers
  repeatOrderOrders: number;
  repeatOrderPaidOrders: number;
  repeatOrderRevenue: number;
  crossChannelRepeatCount: number; // ex-Shopee/TikTok/Tokopedia/Lazada in 348K DB

  closingCount: number; // all orders created (format order terisi, ada potensi tidak payment)
  closingPendingCount: number;
  closingCancelCount: number;
  closingPotentialRevenue: number;

  paidCount: number; // valid orders (PAID)
  paidRevenue: number;
  closingToPaidPct: number;

  afterSalesCount: number; // PAID orders whose package has arrived (>= 5 days w/ tracking)
  afterSalesRevenue: number;
  paidToAfterSalesPct: number;

  items: LeadsBreakdownOrderItem[];
}

export type UnpaidUrgencyStage =
  | 'under_3h'
  | '3h_to_12h'
  | '12h_to_24h'
  | 'over_24h_cancel';

export interface UnpaidFollowUpItem {
  orderId: string;
  customerName: string;
  phone: string;
  campaignName: string;
  handledBy: string;
  amount: number;
  createdAt: string;
  ageHours: number;
  stage: UnpaidUrgencyStage;
  stageLabel: string;
  recommendedAction: string;
  whatsappUrl: string;
  wacommerceChatUrl: string;
}

export interface UnpaidPipelineSummary {
  totalUnpaid: number;
  totalPotentialRevenue: number;
  under3hCount: number;
  between3And12hCount: number;
  between12And24hCount: number;
  over24hCancelCount: number;
  items: UnpaidFollowUpItem[];
}

export interface HappinessFunnelMetrics {
  totalInboundLeads: number;
  totalOrdersCreated: number;
  totalPaidOrders: number;
  totalUnpaidOpen: number;
  totalCancelled: number;
  lossSalesCount: number;
  lossSalesRevenueEstimate: number;
  chatToSalesPct: number;
  orderToPaidPct: number;
  lossRatePct: number;
  isChatsLive: boolean;
}

export interface ExcludedAttributionNote {
  metaAdsCount: number;
  metaAdsRevenue: number;
  tanpaAttrCount: number;
  tanpaAttrRevenue: number;
}

export interface LiveHappinessDataset {
  isLiveAttributed: boolean;
  campaigns: HappinessCampaignRow[];
  dailyTraffic: HappinessDailyTraffic[];
  aftersales: AfterSalesSummary;
  unpaidPipeline: UnpaidPipelineSummary;
  funnel: HappinessFunnelMetrics;
  excludedNote: ExcludedAttributionNote;
  availableDates: string[];
  novemberActuals: {
    revenue: number;
    chats: number;
    campaignsCount: number;
  };
  periodOrderPhones: string[];
  leadsBreakdownAll: LeadsBreakdownMetrics;
  leadsBreakdownHappiness: LeadsBreakdownMetrics;
}

/**
 * Determine whether an order belongs to Customer Happiness (Organic / Retention / Community)
 * vs Paid Meta Ads or Untagged, and classify its HappinessSubChannel.
 */
function classifyHappinessSubChannel(
  sourceChannel?: string,
  campaignName?: string
): HappinessSubChannel {
  const src = (sourceChannel || '').toLowerCase().trim();
  const name = (campaignName || '').toLowerCase().trim();

  if (
    src === 'meta_ads' ||
    name.startsWith('meta ctwa') ||
    name.includes('ads first buyer')
  ) {
    return 'MetaAds';
  }
  if (!name) {
    return 'TanpaAttribution';
  }
  if (src === 'instagram' || name.includes('instagram') || name.includes('(ig)')) {
    return 'Instagram';
  }
  if (src === 'tiktok' || name.includes('tiktok')) {
    return 'TikTok';
  }
  if (name.includes('thread')) {
    return 'Threads';
  }
  if (src === 'broadcast' || name.includes('story') || name.includes('status wa')) {
    return 'StoryWA';
  }
  return 'ScentplusClub';
}

/** Tanggal order dalam WIB (UTC+7), sama dengan tampilan WACommerce. */
function getDateOnly(isoStr?: string): string {
  if (!isoStr || typeof isoStr !== 'string') return '';
  const t = new Date(isoStr).getTime();
  if (isNaN(t)) return '';
  return new Date(t + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function isOpenUnpaid(status?: string): boolean {
  const s = String(status || '').toUpperCase();
  return s === 'UNPAID' || s === 'PENDING';
}

function isCancelledStatus(status?: string): boolean {
  const s = String(status || '').toUpperCase();
  return s === 'CANCELLED' || s === 'CANCELED' || s === 'EXPIRED' || s === 'FAILED';
}

function normalizePhoneForWa(phone?: string): string {
  if (!phone) return '';
  const digits = phone.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) return '62' + digits.slice(1);
  if (digits.startsWith('8')) return '62' + digits;
  return digits;
}

function buildUnpaidFollowUpWaUrl(
  phone: string,
  customerName: string,
  orderId: string,
  stage: UnpaidUrgencyStage
): string {
  const cleanPhone = normalizePhoneForWa(phone);
  if (!cleanPhone) return '';
  const name = customerName || 'Kak';
  let text = '';
  if (stage === 'under_3h') {
    text = `Halo Kak ${name}, terima kasih sudah order Scentplus (${orderId}). Pesanan Kakak sudah kami catat, silakan selesaikan pembayaran ya Kak agar bisa segera kami proses hari ini.`;
  } else if (stage === '3h_to_12h') {
    text = `Halo Kak ${name}, sekadar mengingatkan pesanan Scentplus (${orderId}) masih menunggu pembayaran. Stok varian pilihan Kakak masih aman, yuk selesaikan transaksi sebelum kehabisan.`;
  } else if (stage === '12h_to_24h') {
    text = `Halo Kak ${name}, pesanan Scentplus (${orderId}) akan segera melewati batas waktu 24 jam. Jika masih berkenan lanjut, mohon konfirmasi transfer sebelum otomatis dibatalkan ya Kak.`;
  } else {
    text = `Halo Kak ${name}, karena pesanan Scentplus (${orderId}) telah melewati batas 24 jam belum terbayar, pesanan akan kami cancel terlebih dahulu ya Kak. Jika masih ingin order, kabari kami kapan saja.`;
  }
  return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(text)}`;
}

function formatShortUpdated(isoStr?: string): string {
  if (!isoStr) return '-';
  const d = new Date(isoStr);
  if (isNaN(d.getTime())) return isoStr.slice(0, 10);
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function createEmptyBreakdown(): LeadsBreakdownMetrics {
  return {
    totalChats: 0,
    leadBaruChats: 0,
    hotLeadsCount: 0,
    closingChatCount: 0,
    afterSalesChatCount: 0,
    repeatTagChatCount: 0,
    isChatsLive: false,
    newBuyerCount: 0,
    newBuyerOrders: 0,
    newBuyerPaidOrders: 0,
    newBuyerRevenue: 0,
    repeatOrderCount: 0,
    repeatOrderOrders: 0,
    repeatOrderPaidOrders: 0,
    repeatOrderRevenue: 0,
    crossChannelRepeatCount: 0,
    closingCount: 0,
    closingPendingCount: 0,
    closingCancelCount: 0,
    closingPotentialRevenue: 0,
    paidCount: 0,
    paidRevenue: 0,
    closingToPaidPct: 0,
    afterSalesCount: 0,
    afterSalesRevenue: 0,
    paidToAfterSalesPct: 0,
    items: [],
  };
}

/**
 * Compute full Customer Happiness datasets (Campaigns, Daily Traffic, Aftersales, Unpaid SOP, Funnel, Leads Breakdown)
 * directly from live WACommerce API orders.
 * NOTE (Hasil Meeting Team Dea): Meta Ads & TanpaAttribution dihapus dari tabel Customer Happiness.
 */
export function computeHappinessFromOrders(
  allOrders: WacommerceOrderRecord[],
  startDate?: string,
  endDate?: string,
  chatsByDate?: Record<string, DailyChatSummary>,
  dbPhoneProfiles?: Record<string, CustomerDbPhoneProfile>
): LiveHappinessDataset {
  const emptyResult: LiveHappinessDataset = {
    isLiveAttributed: false,
    campaigns: [],
    dailyTraffic: [],
    aftersales: {
      totalTickets: 0,
      akanDikirimCount: 0,
      sedangDikirimCount: 0,
      sudahDiterimaCount: 0,
      offeredPromoCount: 0,
      upsellClosingCount: 0,
      upsellConversionPct: 0,
      totalUpsellRevenue: 0,
      upsellAov: 0,
      tickets: [],
    },
    unpaidPipeline: {
      totalUnpaid: 0,
      totalPotentialRevenue: 0,
      under3hCount: 0,
      between3And12hCount: 0,
      between12And24hCount: 0,
      over24hCancelCount: 0,
      items: [],
    },
    funnel: {
      totalInboundLeads: 0,
      totalOrdersCreated: 0,
      totalPaidOrders: 0,
      totalUnpaidOpen: 0,
      totalCancelled: 0,
      lossSalesCount: 0,
      lossSalesRevenueEstimate: 0,
      chatToSalesPct: 0,
      orderToPaidPct: 0,
      lossRatePct: 0,
      isChatsLive: false,
    },
    excludedNote: {
      metaAdsCount: 0,
      metaAdsRevenue: 0,
      tanpaAttrCount: 0,
      tanpaAttrRevenue: 0,
    },
    availableDates: [],
    novemberActuals: { revenue: 0, chats: 0, campaignsCount: 0 },
    periodOrderPhones: [],
    leadsBreakdownAll: createEmptyBreakdown(),
    leadsBreakdownHappiness: createEmptyBreakdown(),
  };

  const hasLiveAttribution = allOrders.some(
    (o) => Boolean(o.campaignName) || Boolean(o.trackingNumber)
  );

  if (!hasLiveAttribution || allOrders.length === 0) {
    return emptyResult;
  }

  // Track repeat buyers globally across all PAID orders for After-Sales & Leads Breakdown
  const paidOrderCountByPhone = new Map<string, number>();
  const paidOrderCountByNormPhone = new Map<string, number>();
  const earliestPaidDateByNormPhone = new Map<string, string>();
  const allDatesSet = new Set<string>();

  allOrders.forEach((o) => {
    const dStr = getDateOnly(o.createdAt);
    if (dStr && /^\d{4}-\d{2}-\d{2}$/.test(dStr)) {
      allDatesSet.add(dStr);
    }
    if (String(o.paymentStatus || '').toUpperCase() === 'PAID' && o.phone) {
      paidOrderCountByPhone.set(o.phone, (paidOrderCountByPhone.get(o.phone) || 0) + 1);
      const np = normalizePhoneForWa(o.phone);
      if (np) {
        paidOrderCountByNormPhone.set(np, (paidOrderCountByNormPhone.get(np) || 0) + 1);
        const prevDate = earliestPaidDateByNormPhone.get(np);
        if (dStr && (!prevDate || dStr < prevDate)) {
          earliestPaidDateByNormPhone.set(np, dStr);
        }
      }
    }
  });

  const availableDates = Array.from(allDatesSet).sort();

  // Filter orders to selected date range
  const periodOrders = allOrders.filter((o) => {
    const dStr = getDateOnly(o.createdAt);
    if (!dStr) return false;
    if (startDate && dStr < startDate) return false;
    if (endDate && dStr > endDate) return false;
    return true;
  });

  // 1. Campaign Aggregation (HANYA Campaign Resmi Happiness — Hapus Meta Ads & TanpaAttribution)
  const campMap = new Map<
    string,
    {
      name: string;
      channel: 'custom' | 'instagram';
      subChannel: HappinessSubChannel;
      phones: Set<string>;
      totalInteractions: number;
      leads: number;
      paid: number;
      revenue: number;
      minDate: string;
      maxDate: string;
    }
  >();

  // 2. Daily Traffic Aggregation
  const dailyMap = new Map<
    string,
    {
      date: string;
      chats: number;
      leads: number;
      paid: number;
      revenue: number;
      topCampaignCounts: Map<string, number>;
    }
  >();

  // 3. November Actuals (for Rubric tab)
  let novRev = 0;
  let novChats = 0;
  const novCampaignNames = new Set<string>();

  allOrders.forEach((o) => {
    const dStr = getDateOnly(o.createdAt);
    if (!dStr.startsWith('2026-11')) return;
    const sub = classifyHappinessSubChannel(o.sourceChannel, o.campaignName);
    if (sub === 'MetaAds' || sub === 'TanpaAttribution') return;
    novChats++;
    if (o.campaignName) novCampaignNames.add(o.campaignName);
    if (String(o.paymentStatus || '').toUpperCase() === 'PAID') {
      novRev += o.totalPayment || 0;
    }
  });

  const excludedNote: ExcludedAttributionNote = {
    metaAdsCount: 0,
    metaAdsRevenue: 0,
    tanpaAttrCount: 0,
    tanpaAttrRevenue: 0,
  };

  // Funnel counters across Customer Happiness period orders
  let totalOrdersCreated = 0;
  let totalPaidOrders = 0;
  let totalUnpaidOpen = 0;
  let totalCancelled = 0;
  let lossSalesRevenueEstimate = 0;

  // Unpaid Follow-Up Pipeline (SOP Tri: 3j, 12j, <24j -> CANCEL)
  const nowMs = Date.now();
  const unpaidItems: UnpaidFollowUpItem[] = [];
  let under3hCount = 0;
  let between3And12hCount = 0;
  let between12And24hCount = 0;
  let over24hCancelCount = 0;
  let unpaidPotentialRevenue = 0;

  periodOrders.forEach((o) => {
    const subChannel = classifyHappinessSubChannel(o.sourceChannel, o.campaignName);
    const isPaid = String(o.paymentStatus || '').toUpperCase() === 'PAID';
    const openUnpaid =
      isOpenUnpaid(o.paymentStatus) ||
      String(o.orderStatus || '').toUpperCase() === 'PENDING';
    const isCancelled = isCancelledStatus(o.paymentStatus) || isCancelledStatus(o.orderStatus);
    const grossRev = Math.max(0, o.totalPayment || 0);

    // Track excluded MetaAds & TanpaAttribution separately for transparency note (Poin 4 & 7)
    if (subChannel === 'MetaAds') {
      excludedNote.metaAdsCount++;
      if (isPaid) excludedNote.metaAdsRevenue += grossRev;
      return;
    }
    if (subChannel === 'TanpaAttribution') {
      excludedNote.tanpaAttrCount++;
      if (isPaid) excludedNote.tanpaAttrRevenue += grossRev;
      return;
    }

    const dStr = getDateOnly(o.createdAt);
    const campName = (o.campaignName || '').trim();
    if (!campName) return;

    totalOrdersCreated++;
    if (isPaid) {
      totalPaidOrders++;
    } else if (openUnpaid) {
      totalUnpaidOpen++;
      lossSalesRevenueEstimate += grossRev;

      // Build Unpaid SOP Tri item
      const createdMs = new Date(o.createdAt).getTime();
      const ageHours = isNaN(createdMs) ? 25 : Math.max(0, (nowMs - createdMs) / (1000 * 60 * 60));
      let stage: UnpaidUrgencyStage;
      let stageLabel: string;
      let recommendedAction: string;

      if (ageHours < 3) {
        stage = 'under_3h';
        stageLabel = '< 3 Jam (Follow-Up 1)';
        recommendedAction = 'Kirim konfirmasi pesanan & info rekening';
        under3hCount++;
      } else if (ageHours < 12) {
        stage = '3h_to_12h';
        stageLabel = '3–12 Jam (Follow-Up 2)';
        recommendedAction = 'Reminder pembayaran & jaga stok varian';
        between3And12hCount++;
      } else if (ageHours < 24) {
        stage = '12h_to_24h';
        stageLabel = '12–24 Jam (Final Call)';
        recommendedAction = 'Final reminder sebelum batas 24 jam';
        between12And24hCount++;
      } else {
        stage = 'over_24h_cancel';
        stageLabel = '> 24 Jam (Siap CANCEL)';
        recommendedAction = 'Lewat 24 jam — bisa ubah status ke CANCEL';
        over24hCancelCount++;
      }

      unpaidPotentialRevenue += grossRev;
      const cleanPhone = normalizePhoneForWa(o.phone);
      unpaidItems.push({
        orderId: o.id,
        customerName: o.customerName || 'Customer WA',
        phone: o.phone || '-',
        campaignName: campName,
        handledBy: o.handledByName || 'CS',
        amount: grossRev,
        createdAt: o.createdAt,
        ageHours,
        stage,
        stageLabel,
        recommendedAction,
        whatsappUrl: buildUnpaidFollowUpWaUrl(o.phone || '', o.customerName || 'Kak', o.id, stage),
        wacommerceChatUrl: cleanPhone
          ? `https://dashboard.wacommerce.id/chats?search=${cleanPhone}`
          : 'https://dashboard.wacommerce.id/chats',
      });
    } else if (isCancelled) {
      totalCancelled++;
      lossSalesRevenueEstimate += grossRev;
    }

    const netRev = isPaid ? grossRev : 0;

    // Campaign map
    let cEntry = campMap.get(campName);
    if (!cEntry) {
      cEntry = {
        name: campName,
        channel: subChannel === 'Instagram' ? 'instagram' : 'custom',
        subChannel,
        phones: new Set<string>(),
        totalInteractions: 0,
        leads: 0,
        paid: 0,
        revenue: 0,
        minDate: dStr,
        maxDate: dStr,
      };
      campMap.set(campName, cEntry);
    }

    cEntry.totalInteractions++;
    if (o.phone) cEntry.phones.add(o.phone);
    if (isPaid) {
      cEntry.paid++;
      cEntry.revenue += netRev;
    } else if (openUnpaid) {
      cEntry.leads++;
    }
    if (dStr < cEntry.minDate) cEntry.minDate = dStr;
    if (dStr > cEntry.maxDate) cEntry.maxDate = dStr;

    // Daily map
    let dEntry = dailyMap.get(dStr);
    if (!dEntry) {
      dEntry = {
        date: dStr,
        chats: 0,
        leads: 0,
        paid: 0,
        revenue: 0,
        topCampaignCounts: new Map<string, number>(),
      };
      dailyMap.set(dStr, dEntry);
    }
    dEntry.chats++;
    if (isPaid) {
      dEntry.paid++;
      dEntry.revenue += netRev;
    } else if (openUnpaid) {
      dEntry.leads++;
    }
    dEntry.topCampaignCounts.set(
      campName,
      (dEntry.topCampaignCounts.get(campName) || 0) + 1
    );
  });

  // Sort unpaid items: most urgent / newest actionable first (< 24h prioritized, then > 24h)
  unpaidItems.sort((a, b) => a.ageHours - b.ageHours);

  // Funnel calculations (Poin 1: Chat/Leads masuk termasuk ghosting -> Sales & Loss Sales)
  let periodChatsTotal = 0;
  let hasChatsInPeriod = false;
  if (chatsByDate) {
    Object.entries(chatsByDate).forEach(([dStr, stats]) => {
      if (startDate && dStr < startDate) return;
      if (endDate && dStr > endDate) return;
      periodChatsTotal += stats.total || 0;
      hasChatsInPeriod = true;
    });
  }

  const isChatsLive = hasChatsInPeriod && periodChatsTotal >= totalOrdersCreated;
  const totalInboundLeads = isChatsLive ? periodChatsTotal : totalOrdersCreated;
  const lossSalesCount = Math.max(0, totalInboundLeads - totalPaidOrders);
  const chatToSalesPct =
    totalInboundLeads > 0 ? (totalPaidOrders / totalInboundLeads) * 100 : 0;
  const orderToPaidPct =
    totalOrdersCreated > 0 ? (totalPaidOrders / totalOrdersCreated) * 100 : 0;
  const lossRatePct =
    totalInboundLeads > 0 ? (lossSalesCount / totalInboundLeads) * 100 : 0;

  const campaigns: HappinessCampaignRow[] = Array.from(campMap.values())
    .sort((a, b) => b.revenue - a.revenue || b.totalInteractions - a.totalInteractions)
    .map((c, idx) => ({
      id: idx + 1,
      name: c.name,
      channel: c.channel,
      subChannel: c.subChannel,
      status: 'active',
      schedule: c.minDate === c.maxDate ? c.minDate : `${c.minDate} → ${c.maxDate}`,
      chats: c.totalInteractions,
      leads: c.leads,
      paid: c.paid,
      revenue: c.revenue,
      aov: c.paid > 0 ? Math.round(c.revenue / c.paid) : 0,
    }));

  const dailyTraffic: HappinessDailyTraffic[] = Array.from(dailyMap.values())
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((d) => {
      const dayNum = parseInt(d.date.slice(8, 10), 10) || 1;
      let highlight: string | undefined;
      if (d.paid >= 10) {
        let topCamp = '';
        let topCount = 0;
        d.topCampaignCounts.forEach((cnt, name) => {
          if (cnt > topCount) {
            topCount = cnt;
            topCamp = name;
          }
        });
        if (topCamp) highlight = `Spike: ${topCamp}`;
      }
      return {
        day: dayNum,
        date: d.date,
        chats: d.chats,
        leads: d.leads,
        paid: d.paid,
        revenue: d.revenue,
        aov: d.paid > 0 ? Math.round(d.revenue / d.paid) : 0,
        highlight,
      };
    });

  // 3. After-Sales Pipeline Aggregation (PAID orders in period)
  const FIVE_DAYS_MS = 5 * 24 * 60 * 60 * 1000;

  const paidOrdersInPeriod = periodOrders
    .filter((o) => String(o.paymentStatus || '').toUpperCase() === 'PAID')
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));

  let akanDikirimCount = 0;
  let sedangDikirimCount = 0;
  let sudahDiterimaCount = 0;
  let offeredPromoCount = 0;
  let upsellClosingCount = 0;
  let totalUpsellRevenue = 0;

  const tickets: AfterSalesPackageTicket[] = [];

  paidOrdersInPeriod.forEach((o, idx) => {
    const hasTrack = Boolean(o.trackingNumber && o.trackingNumber.trim().length > 0);
    const createdMs = new Date(o.createdAt).getTime();
    const ageMs = isNaN(createdMs) ? FIVE_DAYS_MS + 1 : nowMs - createdMs;

    let pkgStatus: 'akan_dikirim' | 'sedang_dikirim' | 'sudah_diterima';
    if (!hasTrack) {
      pkgStatus = 'akan_dikirim';
      akanDikirimCount++;
    } else if (ageMs <= FIVE_DAYS_MS) {
      pkgStatus = 'sedang_dikirim';
      sedangDikirimCount++;
    } else {
      pkgStatus = 'sudah_diterima';
      sudahDiterimaCount++;
    }

    const isRepeat = o.phone ? (paidOrderCountByPhone.get(o.phone) || 0) > 1 : false;
    const netRev = Math.max(0, (o.totalPayment || 0) - (o.shipping || 0));

    if (hasTrack || isRepeat) {
      offeredPromoCount++;
    }
    if (isRepeat) {
      upsellClosingCount++;
      totalUpsellRevenue += netRev;
    }

    if (idx < 40) {
      const courierLabel = o.courier
        ? hasTrack
          ? `${o.courier} (${o.trackingNumber})`
          : `${o.courier} (Menunggu Resi)`
        : hasTrack
        ? `Resi: ${o.trackingNumber}`
        : 'Menunggu Pickup Kurir';

      tickets.push({
        id: `CS-${o.handledByName || 'WA'}`,
        orderNumber: o.id,
        customerName: o.customerName || 'Customer WA',
        channel: o.campaignName ? `WACommerce · ${o.campaignName}` : 'WACommerce',
        packageStatus: pkgStatus,
        courier: courierLabel,
        airwayBill: o.trackingNumber || undefined,
        lastUpdated: formatShortUpdated(o.updatedAt || o.createdAt),
        upsellStatus: isRepeat ? 'closing' : hasTrack ? 'followup' : 'uninterested',
        upsellCampaign: isRepeat
          ? o.campaignName || 'Repeat Order WACommerce'
          : hasTrack
          ? 'Edukasi Resi & Follow-Up'
          : undefined,
        upsellRevenue: isRepeat ? netRev : 0,
      });
    }
  });

  const totalTickets = paidOrdersInPeriod.length;
  const upsellConversionPct =
    offeredPromoCount > 0 ? (upsellClosingCount / offeredPromoCount) * 100 : 0;
  const upsellAov =
    upsellClosingCount > 0 ? Math.round(totalUpsellRevenue / upsellClosingCount) : 0;

  // 4. Chat/Leads Breakdown Aggregation (Dea's 6 Indicators: New Buyer, Repeat Order, Hot Leads, Closing, Paid, After Sales)
  let periodLeadBaruChats = 0;
  let periodHotLeadsChats = 0;
  let periodClosingChats = 0;
  let periodAfterSalesChats = 0;
  let periodRepeatTagChats = 0;

  if (chatsByDate) {
    Object.entries(chatsByDate).forEach(([dStr, stats]) => {
      if (startDate && dStr < startDate) return;
      if (endDate && dStr > endDate) return;
      periodLeadBaruChats += stats.leadBaru || 0;
      periodHotLeadsChats += stats.hotLead || 0;
      periodClosingChats += stats.waitingPayment || 0;
      periodAfterSalesChats += stats.afterSales || 0;
      periodRepeatTagChats += stats.repeatTag || 0;
    });
  }

  const periodOrderPhonesSet = new Set<string>();
  periodOrders.forEach((o) => {
    const np = normalizePhoneForWa(o.phone);
    if (np) periodOrderPhonesSet.add(np);
  });
  const periodOrderPhones = Array.from(periodOrderPhonesSet);

  const buildBreakdown = (scopedOrders: WacommerceOrderRecord[]): LeadsBreakdownMetrics => {
    const paidInScopeByPhone = new Map<string, number>();
    const earliestInScopeByPhone = new Map<string, string>();
    scopedOrders.forEach((o) => {
      const np = normalizePhoneForWa(o.phone);
      const dStr = getDateOnly(o.createdAt);
      if (!np) return;
      if (dStr) {
        const prev = earliestInScopeByPhone.get(np);
        if (!prev || dStr < prev) earliestInScopeByPhone.set(np, dStr);
      }
      if (String(o.paymentStatus || '').toUpperCase() === 'PAID') {
        paidInScopeByPhone.set(np, (paidInScopeByPhone.get(np) || 0) + 1);
      }
    });

    const newBuyerPhones = new Set<string>();
    const repeatBuyerPhones = new Set<string>();
    const crossChannelPhones = new Set<string>();

    let newBuyerOrders = 0;
    let newBuyerPaidOrders = 0;
    let newBuyerRevenue = 0;
    let repeatOrderOrders = 0;
    let repeatOrderPaidOrders = 0;
    let repeatOrderRevenue = 0;

    let closingPendingCount = 0;
    let closingCancelCount = 0;
    let closingPotentialRevenue = 0;
    let paidCount = 0;
    let paidRevenue = 0;
    let afterSalesCount = 0;
    let afterSalesRevenue = 0;

    const items: LeadsBreakdownOrderItem[] = [];

    const sortedOrders = [...scopedOrders].sort((a, b) =>
      (b.createdAt || '').localeCompare(a.createdAt || '')
    );

    sortedOrders.forEach((o) => {
      const np = normalizePhoneForWa(o.phone);
      const dStr = getDateOnly(o.createdAt);
      const subChannel = classifyHappinessSubChannel(o.sourceChannel, o.campaignName);
      const isPaid = String(o.paymentStatus || '').toUpperCase() === 'PAID';
      const isCancelled = isCancelledStatus(o.paymentStatus) || isCancelledStatus(o.orderStatus);
      const hasTrack = Boolean(o.trackingNumber && o.trackingNumber.trim().length > 0);
      const createdMs = new Date(o.createdAt).getTime();
      const ageMs = isNaN(createdMs) ? FIVE_DAYS_MS + 1 : nowMs - createdMs;
      const isAfterSales = isPaid && hasTrack && ageMs > FIVE_DAYS_MS;
      const amount = Math.max(0, o.totalPayment || 0);

      // Classify Repeat Order vs New Buyer using BOTH NocoDB 348K DB & WA Commerce history
      const dbProfile = np && dbPhoneProfiles ? dbPhoneProfiles[np] : undefined;
      const nonWaSources = dbProfile?.sumberMarketplace
        ? dbProfile.sumberMarketplace
            .split(',')
            .map((s) => s.trim())
            .filter((s) => s && !s.toLowerCase().includes('wa commerce'))
        : [];
      const hasNonWaHistory = nonWaSources.length > 0;
      const earliestInScope = np ? earliestInScopeByPhone.get(np) || dStr : dStr;
      const paidInScope = np ? paidInScopeByPhone.get(np) || 0 : 0;

      const hasEarlierDbOrder = Boolean(
        dbProfile?.orderPertama &&
          earliestInScope &&
          dbProfile.orderPertama < earliestInScope
      );
      const hasMoreDbOrders = Boolean(
        dbProfile &&
          dbProfile.totalOrder > 0 &&
          (isPaid ? dbProfile.totalOrder > paidInScope : dbProfile.totalOrder >= 1)
      );
      const earliestWaPaid = np ? earliestPaidDateByNormPhone.get(np) : undefined;
      const hasEarlierWaPaid = Boolean(earliestWaPaid && dStr && earliestWaPaid < dStr);
      const hasMultiWaPaid = np ? (paidOrderCountByNormPhone.get(np) || 0) > 1 : false;

      const isRepeat =
        hasNonWaHistory ||
        hasEarlierDbOrder ||
        hasMoreDbOrders ||
        hasEarlierWaPaid ||
        hasMultiWaPaid;

      const buyerType: BreakdownBuyerType = isRepeat ? 'repeat_order' : 'new_buyer';
      const buyerKey = np || o.id;

      let repeatOriginLabel = 'Pembeli Baru';
      if (hasNonWaHistory) {
        const yearTag = dbProfile?.orderPertama ? ` ${dbProfile.orderPertama.slice(0, 4)}` : '';
        repeatOriginLabel = `Ex-${nonWaSources[0]}${yearTag}`;
      } else if (isRepeat) {
        repeatOriginLabel = 'Repeat WA Commerce';
      }

      if (isRepeat) {
        repeatBuyerPhones.add(buyerKey);
        if (hasNonWaHistory) crossChannelPhones.add(buyerKey);
        repeatOrderOrders++;
        if (isPaid) {
          repeatOrderPaidOrders++;
          repeatOrderRevenue += amount;
        }
      } else {
        newBuyerPhones.add(buyerKey);
        newBuyerOrders++;
        if (isPaid) {
          newBuyerPaidOrders++;
          newBuyerRevenue += amount;
        }
      }

      closingPotentialRevenue += amount;
      let stage: BreakdownStage;
      if (isAfterSales) {
        stage = 'after_sales';
        paidCount++;
        paidRevenue += amount;
        afterSalesCount++;
        afterSalesRevenue += amount;
      } else if (isPaid) {
        stage = 'paid';
        paidCount++;
        paidRevenue += amount;
      } else if (isCancelled) {
        stage = 'closing_cancel';
        closingCancelCount++;
      } else {
        stage = 'closing_pending';
        closingPendingCount++;
      }

      items.push({
        orderId: o.id,
        customerName: o.customerName || 'Customer WA',
        phone: o.phone || '-',
        normalizedPhone: np,
        campaignName: (o.campaignName || '').trim() || (subChannel === 'MetaAds' ? 'Meta Ads' : 'Organik / Direct WA'),
        subChannel,
        handledBy: o.handledByName || 'CS',
        amount,
        createdAt: o.createdAt,
        dateStr: dStr,
        paymentStatus: String(o.paymentStatus || 'PENDING').toUpperCase(),
        trackingNumber: o.trackingNumber || '',
        buyerType,
        repeatOriginLabel,
        isCrossChannelRepeat: hasNonWaHistory,
        stage,
        isClosing: true,
        isPaid,
        isAfterSales,
        wacommerceChatUrl: np
          ? `https://dashboard.wacommerce.id/chats?search=${np}`
          : 'https://dashboard.wacommerce.id/chats',
      });
    });

    const closingCount = scopedOrders.length;
    const totalChats = isChatsLive ? periodChatsTotal : closingCount;
    const closingToPaidPct = closingCount > 0 ? (paidCount / closingCount) * 100 : 0;
    const paidToAfterSalesPct = paidCount > 0 ? (afterSalesCount / paidCount) * 100 : 0;

    return {
      totalChats,
      leadBaruChats: periodLeadBaruChats,
      hotLeadsCount: periodHotLeadsChats,
      closingChatCount: periodClosingChats,
      afterSalesChatCount: periodAfterSalesChats,
      repeatTagChatCount: periodRepeatTagChats,
      isChatsLive,
      newBuyerCount: newBuyerPhones.size,
      newBuyerOrders,
      newBuyerPaidOrders,
      newBuyerRevenue,
      repeatOrderCount: repeatBuyerPhones.size,
      repeatOrderOrders,
      repeatOrderPaidOrders,
      repeatOrderRevenue,
      crossChannelRepeatCount: crossChannelPhones.size,
      closingCount,
      closingPendingCount,
      closingCancelCount,
      closingPotentialRevenue,
      paidCount,
      paidRevenue,
      closingToPaidPct,
      afterSalesCount,
      afterSalesRevenue,
      paidToAfterSalesPct,
      items,
    };
  };

  const happinessPeriodOrders = periodOrders.filter((o) => {
    const sub = classifyHappinessSubChannel(o.sourceChannel, o.campaignName);
    return sub !== 'MetaAds' && sub !== 'TanpaAttribution' && Boolean((o.campaignName || '').trim());
  });

  const leadsBreakdownAll = buildBreakdown(periodOrders);
  const leadsBreakdownHappiness = buildBreakdown(happinessPeriodOrders);

  return {
    isLiveAttributed: true,
    campaigns,
    dailyTraffic,
    aftersales: {
      totalTickets,
      akanDikirimCount,
      sedangDikirimCount,
      sudahDiterimaCount,
      offeredPromoCount,
      upsellClosingCount,
      upsellConversionPct,
      totalUpsellRevenue,
      upsellAov,
      tickets,
    },
    unpaidPipeline: {
      totalUnpaid: unpaidItems.length,
      totalPotentialRevenue: unpaidPotentialRevenue,
      under3hCount,
      between3And12hCount,
      between12And24hCount,
      over24hCancelCount,
      items: unpaidItems,
    },
    funnel: {
      totalInboundLeads,
      totalOrdersCreated,
      totalPaidOrders,
      totalUnpaidOpen,
      totalCancelled,
      lossSalesCount,
      lossSalesRevenueEstimate,
      chatToSalesPct,
      orderToPaidPct,
      lossRatePct,
      isChatsLive,
    },
    excludedNote,
    availableDates,
    novemberActuals: {
      revenue: novRev,
      chats: novChats,
      campaignsCount: novCampaignNames.size,
    },
    periodOrderPhones,
    leadsBreakdownAll,
    leadsBreakdownHappiness,
  };
}

/**
 * Actual KPI Tri untuk satu bulan (YYYY-MM, WIB).
 * - Chat: nomor WA unik per bulan dari order ber-campaign resmi Happiness + order Meta Ads
 *   (click-to-WhatsApp). Order tanpa nomor dihitung satu per order.
 * - Leads, paid, campaign: order ber-campaign resmi (sama dengan tabel "Performa Seluruh Campaign").
 * - Revenue: order lunas ber-campaign resmi + order lunas dari Meta Ads (dokumen KPI:
 *   paid revenue bagian dari total revenue attribution, dihitung sekali).
 * - Order tanpa atribusi tidak dihitung.
 */
export function computeTriKpiActuals(
  allOrders: WacommerceOrderRecord[],
  month: string
): { revenue: number; chats: number; leads: number; paid: number; campaigns: number } {
  let revenue = 0;
  let leads = 0;
  let paid = 0;
  const names = new Set<string>();
  const chatIds = new Set<string>();
  allOrders.forEach((o) => {
    if (!getDateOnly(o.createdAt).startsWith(month)) return;
    const sub = classifyHappinessSubChannel(o.sourceChannel, o.campaignName);
    if (sub === 'TanpaAttribution') return;
    const isPaid = String(o.paymentStatus || '').toUpperCase() === 'PAID';
    const chatId = normalizePhoneForWa(o.phone) || `order:${o.id}`;
    if (sub === 'MetaAds') {
      chatIds.add(chatId);
      if (isPaid) revenue += Math.max(0, o.totalPayment || 0);
      return;
    }
    const campName = (o.campaignName || '').trim();
    if (!campName) return;
    chatIds.add(chatId);
    names.add(campName);
    if (isPaid) {
      paid++;
      revenue += Math.max(0, o.totalPayment || 0);
    } else if (isOpenUnpaid(o.paymentStatus) || String(o.orderStatus || '').toUpperCase() === 'PENDING') {
      leads++;
    }
  });
  return { revenue, chats: chatIds.size, leads, paid, campaigns: names.size };
}

/**
 * Order WACommerce dari iklan Meta (click-to-WhatsApp) untuk satu bulan (YYYY-MM, WIB):
 * dipakai sebagai revenue dan leads Paid Promote KPI Tri.
 */
export function computeTriAdsOrders(
  allOrders: WacommerceOrderRecord[],
  month: string
): { orders: number; paid: number; revenue: number } {
  let orders = 0;
  let paid = 0;
  let revenue = 0;
  allOrders.forEach((o) => {
    if (!getDateOnly(o.createdAt).startsWith(month)) return;
    if (classifyHappinessSubChannel(o.sourceChannel, o.campaignName) !== 'MetaAds') return;
    orders++;
    if (String(o.paymentStatus || '').toUpperCase() === 'PAID') {
      paid++;
      revenue += Math.max(0, o.totalPayment || 0);
    }
  });
  return { orders, paid, revenue };
}
