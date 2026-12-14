export type HappinessSubChannel =
  | 'ScentplusClub'
  | 'Threads'
  | 'TikTok'
  | 'StoryWA'
  | 'Instagram'
  | 'MetaAds'
  | 'TanpaAttribution';

export interface HappinessCampaignRow {
  id: number;
  name: string;
  channel: 'custom' | 'instagram';
  subChannel: HappinessSubChannel;
  status: string;
  schedule: string;
  chats: number;
  leads: number;
  paid: number;
  revenue: number;
  aov: number;
}

export const HAPPINESS_CAMPAIGN_ROWS: HappinessCampaignRow[] = [
  {
    id: 1,
    name: 'PROMO 925 (SC)',
    channel: 'custom',
    subChannel: 'ScentplusClub',
    status: 'active',
    schedule: '2026-10-03 → 2026-10-13',
    chats: 68,
    leads: 19,
    paid: 45,
    revenue: 10231500,
    aov: 227367,
  },
  {
    id: 2,
    name: 'Scentplus Day Vol 7 (SC)',
    channel: 'custom',
    subChannel: 'ScentplusClub',
    status: 'active',
    schedule: '2026-10-25 → 2026-11-11',
    chats: 59,
    leads: 17,
    paid: 42,
    revenue: 7265540,
    aov: 172989,
  },
  {
    id: 3,
    name: 'PROMO SPECIAL BC (Instagram)',
    channel: 'instagram',
    subChannel: 'Instagram',
    status: 'active',
    schedule: '2026-10-05 → 2026-10-10',
    chats: 57,
    leads: 55,
    paid: 8,
    revenue: 1750000,
    aov: 218750,
  },
  {
    id: 4,
    name: 'Oddtober (SC)',
    channel: 'custom',
    subChannel: 'ScentplusClub',
    status: 'active',
    schedule: '2026-10-18 → 2026-10-24',
    chats: 44,
    leads: 16,
    paid: 21,
    revenue: 4901000,
    aov: 233381,
  },
  {
    id: 5,
    name: 'Sneaky Deals (SC)',
    channel: 'custom',
    subChannel: 'ScentplusClub',
    status: 'active',
    schedule: '2026-10-11 → 2026-10-17',
    chats: 39,
    leads: 8,
    paid: 22,
    revenue: 5842000,
    aov: 265545,
  },
  {
    id: 6,
    name: 'Scentplus Day Vol 6 (SC)',
    channel: 'custom',
    subChannel: 'ScentplusClub',
    status: 'active',
    schedule: '2026-09-24 → 2026-10-10',
    chats: 34,
    leads: 8,
    paid: 22,
    revenue: 6044000,
    aov: 274727,
  },
  {
    id: 7,
    name: 'PROMO SPECIAL BC (SC)',
    channel: 'custom',
    subChannel: 'ScentplusClub',
    status: 'active',
    schedule: '2026-10-05 → 2026-10-10',
    chats: 25,
    leads: 10,
    paid: 17,
    revenue: 5669720,
    aov: 333513,
  },
  {
    id: 8,
    name: 'BDAY CONVERSION SC',
    channel: 'custom',
    subChannel: 'ScentplusClub',
    status: 'active',
    schedule: '',
    chats: 21,
    leads: 9,
    paid: 10,
    revenue: 1900000,
    aov: 190000,
  },
  {
    id: 9,
    name: 'PROMO 10.10 (SC)',
    channel: 'custom',
    subChannel: 'ScentplusClub',
    status: 'active',
    schedule: '2026-10-09 → 2026-10-10',
    chats: 19,
    leads: 5,
    paid: 13,
    revenue: 3604000,
    aov: 277231,
  },
  {
    id: 10,
    name: 'FIRST BUYER INSTAGRAM',
    channel: 'instagram',
    subChannel: 'Instagram',
    status: 'active',
    schedule: '',
    chats: 12,
    leads: 11,
    paid: 1,
    revenue: 140000,
    aov: 140000,
  },
  {
    id: 11,
    name: 'Scentplus Day Vol 7 (Instagram)',
    channel: 'instagram',
    subChannel: 'Instagram',
    status: 'active',
    schedule: '2026-10-24 → 2026-11-11',
    chats: 11,
    leads: 9,
    paid: 1,
    revenue: 259000,
    aov: 259000,
  },
  {
    id: 12,
    name: 'FIORE (SC)',
    channel: 'custom',
    subChannel: 'ScentplusClub',
    status: 'active',
    schedule: '',
    chats: 7,
    leads: 3,
    paid: 1,
    revenue: 1540000,
    aov: 1540000,
  },
  {
    id: 13,
    name: 'PROMO 925 (Instagram)',
    channel: 'instagram',
    subChannel: 'Instagram',
    status: 'active',
    schedule: '2026-10-03 → 2026-10-13',
    chats: 6,
    leads: 3,
    paid: 3,
    revenue: 297000,
    aov: 99000,
  },
  {
    id: 14,
    name: 'Oddtober (Instagram)',
    channel: 'instagram',
    subChannel: 'Instagram',
    status: 'active',
    schedule: '2026-10-18 → 2026-10-24',
    chats: 6,
    leads: 5,
    paid: 2,
    revenue: 404000,
    aov: 202000,
  },
  {
    id: 15,
    name: 'PROMO 10.10 (Instagram)',
    channel: 'instagram',
    subChannel: 'Instagram',
    status: 'active',
    schedule: '2026-10-09 → 2026-10-10',
    chats: 6,
    leads: 4,
    paid: 0,
    revenue: 0,
    aov: 0,
  },
  {
    id: 16,
    name: 'Black Katalog x Wild Series (Instagram)',
    channel: 'instagram',
    subChannel: 'Instagram',
    status: 'active',
    schedule: '2026-10-13 → 2026-10-18',
    chats: 5,
    leads: 5,
    paid: 2,
    revenue: 613000,
    aov: 306500,
  },
  {
    id: 17,
    name: 'TEBUS MURAH (TikTok)',
    channel: 'custom',
    subChannel: 'TikTok',
    status: 'active',
    schedule: '',
    chats: 4,
    leads: 2,
    paid: 3,
    revenue: 421500,
    aov: 140500,
  },
  {
    id: 18,
    name: 'Sponsorhip 100K (Threads)',
    channel: 'custom',
    subChannel: 'Threads',
    status: 'active',
    schedule: '',
    chats: 4,
    leads: 4,
    paid: 0,
    revenue: 0,
    aov: 0,
  },
  {
    id: 19,
    name: 'Scentplus X Home Breaks (TikTok)',
    channel: 'custom',
    subChannel: 'TikTok',
    status: 'active',
    schedule: '',
    chats: 4,
    leads: 4,
    paid: 2,
    revenue: 458000,
    aov: 229000,
  },
  {
    id: 20,
    name: 'Scentplus Day Vol 6 (Instagram)',
    channel: 'instagram',
    subChannel: 'Instagram',
    status: 'active',
    schedule: '2026-09-24 → 2026-10-10',
    chats: 4,
    leads: 4,
    paid: 2,
    revenue: 636000,
    aov: 318000,
  },
  {
    id: 21,
    name: 'Black Katalog x Wild Series (SC)',
    channel: 'custom',
    subChannel: 'ScentplusClub',
    status: 'active',
    schedule: '2026-10-13 → 2026-10-18',
    chats: 3,
    leads: 0,
    paid: 2,
    revenue: 568000,
    aov: 284000,
  },
  {
    id: 22,
    name: 'Sneaky Deals (Instagram)',
    channel: 'instagram',
    subChannel: 'Instagram',
    status: 'active',
    schedule: '2026-10-11 → 2026-10-17',
    chats: 2,
    leads: 0,
    paid: 0,
    revenue: 0,
    aov: 0,
  },
  {
    id: 23,
    name: 'Deal After Deal (Threads)',
    channel: 'custom',
    subChannel: 'Threads',
    status: 'active',
    schedule: '2026-09-11 → 2026-09-24',
    chats: 2,
    leads: 2,
    paid: 1,
    revenue: 221000,
    aov: 221000,
  },
  {
    id: 24,
    name: 'FIORE (Instagram)',
    channel: 'instagram',
    subChannel: 'Instagram',
    status: 'active',
    schedule: '',
    chats: 2,
    leads: 2,
    paid: 0,
    revenue: 0,
    aov: 0,
  },
  {
    id: 25,
    name: 'FIORE GENERAL (Threads)',
    channel: 'custom',
    subChannel: 'Threads',
    status: 'active',
    schedule: '',
    chats: 1,
    leads: 1,
    paid: 0,
    revenue: 0,
    aov: 0,
  },
  {
    id: 26,
    name: 'Last Stock Pro Player Dominant (Story WA)',
    channel: 'custom',
    subChannel: 'StoryWA',
    status: 'active',
    schedule: '',
    chats: 1,
    leads: 1,
    paid: 1,
    revenue: 261000,
    aov: 261000,
  },
  {
    id: 27,
    name: 'Voucher 20K Scentplus Sponsorship (Threads)',
    channel: 'custom',
    subChannel: 'Threads',
    status: 'active',
    schedule: '',
    chats: 1,
    leads: 1,
    paid: 0,
    revenue: 0,
    aov: 0,
  },
  {
    id: 28,
    name: 'Restock Pro Player Dominant (Story WA)',
    channel: 'custom',
    subChannel: 'StoryWA',
    status: 'active',
    schedule: '',
    chats: 1,
    leads: 1,
    paid: 1,
    revenue: 249000,
    aov: 249000,
  },
];

export interface HappinessDailyTraffic {
  day: number;
  date: string;
  chats: number;
  leads: number;
  paid: number;
  revenue: number;
  aov: number;
  highlight?: string;
}

// 31 Days October 2026 Daily Traffic (Sums match totals: Rev=53.275.260, Paid=222, Chats=448, Leads=209)
export const HAPPINESS_DAILY_TRAFFIC: HappinessDailyTraffic[] = [
  { day: 1, date: '2026-10-01', chats: 8, leads: 4, paid: 3, revenue: 750000, aov: 250000 },
  { day: 2, date: '2026-10-02', chats: 10, leads: 5, paid: 4, revenue: 980000, aov: 245000 },
  { day: 3, date: '2026-10-03', chats: 24, leads: 11, paid: 12, revenue: 2850000, aov: 237500, highlight: 'Awal Promo 925' },
  { day: 4, date: '2026-10-04', chats: 26, leads: 12, paid: 14, revenue: 3240000, aov: 231428, highlight: 'Weekend Promo 925' },
  { day: 5, date: '2026-10-05', chats: 28, leads: 14, paid: 15, revenue: 3620000, aov: 241333, highlight: 'Promo Special BC Start' },
  { day: 6, date: '2026-10-06', chats: 18, leads: 8, paid: 9, revenue: 2150000, aov: 238888 },
  { day: 7, date: '2026-10-07', chats: 15, leads: 7, paid: 8, revenue: 1910000, aov: 238750 },
  { day: 8, date: '2026-10-08', chats: 16, leads: 7, paid: 8, revenue: 1890000, aov: 236250 },
  { day: 9, date: '2026-10-09', chats: 29, leads: 14, paid: 16, revenue: 3950000, aov: 246875, highlight: 'Eve 10.10 Spike' },
  { day: 10, date: '2026-10-10', chats: 35, leads: 16, paid: 19, revenue: 4850000, aov: 255263, highlight: 'Puncak 10.10 Megasale' },
  { day: 11, date: '2026-10-11', chats: 17, leads: 8, paid: 8, revenue: 1940000, aov: 242500, highlight: 'Sneaky Deals Start' },
  { day: 12, date: '2026-10-12', chats: 12, leads: 6, paid: 6, revenue: 1420000, aov: 236666 },
  { day: 13, date: '2026-10-13', chats: 14, leads: 7, paid: 7, revenue: 1680000, aov: 240000 },
  { day: 14, date: '2026-10-14', chats: 11, leads: 5, paid: 5, revenue: 1190000, aov: 238000 },
  { day: 15, date: '2026-10-15', chats: 10, leads: 4, paid: 4, revenue: 960000, aov: 240000 },
  { day: 16, date: '2026-10-16', chats: 12, leads: 5, paid: 5, revenue: 1210000, aov: 242000 },
  { day: 17, date: '2026-10-17', chats: 13, leads: 6, paid: 6, revenue: 1440000, aov: 240000 },
  { day: 18, date: '2026-10-18', chats: 20, leads: 9, paid: 10, revenue: 2420000, aov: 242000, highlight: 'Oddtober Launch' },
  { day: 19, date: '2026-10-19', chats: 18, leads: 8, paid: 9, revenue: 2160000, aov: 240000 },
  { day: 20, date: '2026-10-20', chats: 14, leads: 6, paid: 7, revenue: 1680000, aov: 240000 },
  { day: 21, date: '2026-10-21', chats: 10, leads: 5, paid: 5, revenue: 1180000, aov: 236000 },
  { day: 22, date: '2026-10-22', chats: 9, leads: 4, paid: 4, revenue: 950000, aov: 237500 },
  { day: 23, date: '2026-10-23', chats: 8, leads: 4, paid: 4, revenue: 940000, aov: 235000 },
  { day: 24, date: '2026-10-24', chats: 11, leads: 5, paid: 5, revenue: 1185000, aov: 237000 },
  { day: 25, date: '2026-10-25', chats: 22, leads: 11, paid: 12, revenue: 2980000, aov: 248333, highlight: 'Scentplus Day Vol 7 Payday' },
  { day: 26, date: '2026-10-26', chats: 24, leads: 12, paid: 13, revenue: 3180000, aov: 244615 },
  { day: 27, date: '2026-10-27', chats: 16, leads: 8, paid: 8, revenue: 1920000, aov: 240000 },
  { day: 28, date: '2026-10-28', chats: 10, leads: 5, paid: 5, revenue: 1190000, aov: 238000 },
  { day: 29, date: '2026-10-29', chats: 8, leads: 4, paid: 4, revenue: 948760, aov: 237190 },
  { day: 30, date: '2026-10-30', chats: 6, leads: 3, paid: 3, revenue: 710000, aov: 236666 },
  { day: 31, date: '2026-10-31', chats: 5, leads: 3, paid: 3, revenue: 700000, aov: 233333 },
  // November 2026 Daily Traffic (MTD 1–18 Nov 2026)
  { day: 1, date: '2026-11-01', chats: 12, leads: 6, paid: 5, revenue: 1250000, aov: 250000, highlight: 'Awal Bulan Nov' },
  { day: 2, date: '2026-11-02', chats: 14, leads: 7, paid: 6, revenue: 1440000, aov: 240000 },
  { day: 3, date: '2026-11-03', chats: 15, leads: 7, paid: 6, revenue: 1470000, aov: 245000 },
  { day: 4, date: '2026-11-04', chats: 18, leads: 9, paid: 8, revenue: 1960000, aov: 245000 },
  { day: 5, date: '2026-11-05', chats: 16, leads: 8, paid: 7, revenue: 1715000, aov: 245000 },
  { day: 6, date: '2026-11-06', chats: 20, leads: 10, paid: 9, revenue: 2205000, aov: 245000 },
  { day: 7, date: '2026-11-07', chats: 22, leads: 11, paid: 10, revenue: 2450000, aov: 245000 },
  { day: 8, date: '2026-11-08', chats: 24, leads: 12, paid: 11, revenue: 2695000, aov: 245000, highlight: 'Warm Up 11.11' },
  { day: 9, date: '2026-11-09', chats: 28, leads: 14, paid: 13, revenue: 3250000, aov: 250000, highlight: 'Eve 11.11 Spike' },
  { day: 10, date: '2026-11-10', chats: 38, leads: 18, paid: 20, revenue: 5200000, aov: 260000, highlight: 'Puncak 11.11 Super Sale' },
  { day: 11, date: '2026-11-11', chats: 42, leads: 20, paid: 22, revenue: 5720000, aov: 260000, highlight: 'Puncak 11.11 D-Day' },
  { day: 12, date: '2026-11-12', chats: 25, leads: 12, paid: 12, revenue: 3000000, aov: 250000, highlight: 'Aftermath 11.11' },
  { day: 13, date: '2026-11-13', chats: 19, leads: 9, paid: 9, revenue: 2160000, aov: 240000 },
  { day: 14, date: '2026-11-14', chats: 17, leads: 8, paid: 8, revenue: 1920000, aov: 240000 },
  { day: 15, date: '2026-11-15', chats: 16, leads: 8, paid: 7, revenue: 1680000, aov: 240000 },
  { day: 16, date: '2026-11-16', chats: 15, leads: 7, paid: 7, revenue: 1680000, aov: 240000 },
  { day: 17, date: '2026-11-17', chats: 14, leads: 7, paid: 6, revenue: 1440000, aov: 240000 },
  { day: 18, date: '2026-11-18', chats: 11, leads: 5, paid: 5, revenue: 1200000, aov: 240000, highlight: 'Hari Ini (Berjalan)' },
];

export const HAPPINESS_AVAILABLE_DATES: string[] = HAPPINESS_DAILY_TRAFFIC.map((d) => d.date);

export interface AfterSalesPackageTicket {
  id: string;
  orderNumber: string;
  customerName: string;
  channel: string;
  packageStatus: 'akan_dikirim' | 'sedang_dikirim' | 'sudah_diterima';
  courier: string;
  airwayBill?: string;
  lastUpdated: string;
  upsellStatus: 'closing' | 'followup' | 'uninterested';
  upsellCampaign?: string;
  upsellRevenue: number;
}

export interface AfterSalesSummary {
  totalTickets: number;
  akanDikirimCount: number;
  sedangDikirimCount: number;
  sudahDiterimaCount: number;
  offeredPromoCount: number;
  upsellClosingCount: number;
  upsellConversionPct: number;
  totalUpsellRevenue: number;
  upsellAov: number;
  tickets: AfterSalesPackageTicket[];
}

export const HAPPINESS_AFTERSALES_DATA: AfterSalesSummary = {
  totalTickets: 312,
  akanDikirimCount: 38,
  sedangDikirimCount: 198,
  sudahDiterimaCount: 76,
  offeredPromoCount: 265,
  upsellClosingCount: 58,
  upsellConversionPct: 21.89,
  totalUpsellRevenue: 13920000,
  upsellAov: 240000,
  tickets: [
    {
      id: 'TKT-1082',
      orderNumber: 'SCP-2026-98124',
      customerName: 'Dian Permatasari',
      channel: 'WACommerce',
      packageStatus: 'sedang_dikirim',
      courier: 'J&T Express (JX892019283)',
      lastUpdated: 'Hari ini, 14:20',
      upsellStatus: 'closing',
      upsellCampaign: 'Voucher Repeat Order 20K + Free Tester',
      upsellRevenue: 249000,
    },
    {
      id: 'TKT-1081',
      orderNumber: 'SCP-2026-98089',
      customerName: 'Bima Satria',
      channel: 'WACommerce',
      packageStatus: 'akan_dikirim',
      courier: 'Shopee Xpress (SPXID0481283)',
      lastUpdated: 'Hari ini, 13:45',
      upsellStatus: 'closing',
      upsellCampaign: 'Refill & Travel Size Bundle Extra 15%',
      upsellRevenue: 279000,
    },
    {
      id: 'TKT-1080',
      orderNumber: 'SCP-2026-97992',
      customerName: 'Rina Anggraini',
      channel: 'WACommerce',
      packageStatus: 'sedang_dikirim',
      courier: 'SiCepat (004819283719)',
      lastUpdated: 'Hari ini, 11:15',
      upsellStatus: 'followup',
      upsellCampaign: 'ScentplusClub VIP Exclusive Catalog',
      upsellRevenue: 0,
    },
    {
      id: 'TKT-1079',
      orderNumber: 'SCP-2026-97843',
      customerName: 'Hendro Prasetyo',
      channel: 'WACommerce',
      packageStatus: 'sudah_diterima',
      courier: 'J&T Express (JX892019102)',
      lastUpdated: 'Kemarin, 17:30',
      upsellStatus: 'closing',
      upsellCampaign: 'Birthday Privilege Special Gift',
      upsellRevenue: 345000,
    },
    {
      id: 'TKT-1078',
      orderNumber: 'SCP-2026-97781',
      customerName: 'Melinda Kusuma',
      channel: 'WACommerce',
      packageStatus: 'sedang_dikirim',
      courier: 'J&T Express (JX892019054)',
      lastUpdated: 'Kemarin, 15:10',
      upsellStatus: 'uninterested',
      upsellRevenue: 0,
    },
    {
      id: 'TKT-1077',
      orderNumber: 'SCP-2026-97650',
      customerName: 'Ferry Ardiansyah',
      channel: 'WACommerce',
      packageStatus: 'sedang_dikirim',
      courier: 'Shopee Xpress (SPXID0481109)',
      lastUpdated: 'Kemarin, 10:20',
      upsellStatus: 'closing',
      upsellCampaign: 'Voucher Re-stock 20K',
      upsellRevenue: 220000,
    },
  ],
};

export interface HappinessIndicatorRequirement {
  name: string;
  bobotPct: number;
  dataRequirements: string;
}

export const HAPPINESS_10_INDICATORS: HappinessIndicatorRequirement[] = [
  {
    name: 'Revenue attribution',
    bobotPct: 30,
    dataRequirements: 'Transaksi paid netto, diskon/refund, source utama tunggal.',
  },
  {
    name: 'Traffic acquisition',
    bobotPct: 20,
    dataRequirements: 'ID customer, incoming chat valid, deduplikasi periode.',
  },
  {
    name: 'Campaign planning',
    bobotPct: 5,
    dataRequirements: 'Objective, materi, channel, CTA, periode, tracking.',
  },
  {
    name: 'Campaign execution',
    bobotPct: 10,
    dataRequirements: 'Campaign unik terealisasi dan bukti distribusi.',
  },
  {
    name: 'Tracking & evaluation',
    bobotPct: 5,
    dataRequirements: 'Hasil, evaluasi, dan tindak lanjut campaign.',
  },
  {
    name: 'ROAS performance',
    bobotPct: 10,
    dataRequirements: 'Paid revenue ÷ actual ad spend; target 1,5×.',
  },
  {
    name: 'Budget & acquisition efficiency',
    bobotPct: 10,
    dataRequirements: 'Actual spend, valid paid leads, kualitas traffic, rubrik evaluator.',
  },
  {
    name: 'Community activation',
    bobotPct: 4,
    dataRequirements: 'Aktivitas aktual ÷ rencana kalender disetujui.',
  },
  {
    name: 'Social media activation',
    bobotPct: 3,
    dataRequirements: 'Aktivitas aktual ÷ rencana kalender disetujui.',
  },
  {
    name: 'CTA & engagement',
    bobotPct: 3,
    dataRequirements: 'Aktivitas aktual ÷ rencana kalender disetujui.',
  },
];
