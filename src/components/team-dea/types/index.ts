/**
 * Type definitions for SCENTPLUS Team Dea Dashboard (Customer Happiness & CRM CS)
 */

export type TeamDeaTab =
  | 'live-chats'
  | 'broadcast-center'
  | 'master-database'
  | 'crm-cs'
  | 'customer-happiness';

export interface LiveChatQueueItem {
  waId: string;
  name: string;
  draftMessage: string;
}

export interface LiveChatIntent {
  waId: string;
  name: string;
  draftMessage: string;
  queue?: LiveChatQueueItem[];
  queueIndex?: number;
}

export type ChannelFilter = 'all' | 'wacommerce' | 'ecommerce';

export type DatePreset = 'all' | '30d' | '7d' | 'mtd' | 'prev_month' | 'custom';

// --- CUSTOMER PROFILING (TIKTOK NOCODB) TYPES ---
export interface CustomerProfileRecord {
  id: number;
  nama: string;
  kontak: string;
  varianFavorit: string;
  terakhirBelanja: string;
  totalBelanjaQty: number;
  tierSpender: string;
  kota: string;
  provinsi: string;
  statusFollowUp: string;
  templateChatWa: string;
  // Deduplication & Omnichannel fields
  isOmnichannel?: boolean;
  waCommerceOrders?: number;
  waCommerceSpend?: number;
  waHandledBy?: string[];
}



// --- CUSTOMER HAPPINESS (TRI) TYPES ---
export interface HappinessIndicator {
  id: number;
  name: string;
  category: string;
  bobotPct: number;
  targetLabel: string;
  targetValue: number;
  realisasiValue: number;
  unit: string;
  capaianPct: number;
  skorBobot: number;
  evaluatorNote?: string;
}

export interface CustomerHappinessSummary {
  period: string;
  picName: string;
  baselineRevenue: number;
  targetRevenueGrowthPct: number;
  actualRevenueAttributed: number;
  adSpend: number;
  uniqueChats: number;
  totalCampaigns: number;
  paidPromoteRoas: number;
  costPerLead: number;
  growthPct: number;
  growthBonusEligible: boolean;
  totalScore: number;
  indicators: HappinessIndicator[];
}

// --- CRM CS & LEADER TYPES ---
export interface CsRecord {
  id: string;
  name: string;
  poin: number;
  leadsBaru: number;
  outbound: number;
  omzetValid: number;
  syaratLolos: boolean;
  tarifOmzetPct: number;
  komisiOmzet: number;
  bonusConversion: number;
  omzetSebelumnya: number;
  growthPct: number;
  bonusGrowth: number;
  bruto: number;
  potonganSistem: number;
  bersih: number;
}

export interface CrmSummary {
  period: string;
  timTargetOmzet: number;
  timActualOmzet: number;
  timCapaianPct: number;
  totalLeadsTim: number;
  closingWonUnik: number;
  conversionRateTim: number;
  pengaliConversionTim: number;
  leaderName: string;
  leaderTarifPct: number;
  leaderKomisiOmzet: number;
  leaderBonusConversion: number;
  leaderBonusGrowth: number;
  leaderBruto: number;
  leaderPotongan: number;
  leaderBersih: number;
  totalPayoutTim: number;
  csList: CsRecord[];
}

// --- LEGACY COMPATIBILITY (used by mockData/calculations) ---
export interface HostRecord {
  id: string;
  name: string;
  tiktokOmzet: number;
  tiktokAds: number;
  tiktokOrganik: number;
  shopeeOmzet: number;
  shopeeAds: number;
  shopeeOrganik: number;
  totalDasarOrganik: number;
  targetPribadi: number;
  pencapaianHostPct: number;
  pengaliHostPct: number;
  shiftWajib: number;
  hadirReguler: number;
  backup: number;
  izin: number;
  sakit: number;
  cuti: number;
  alpa: number;
  kehadiranPct: number;
  tarifKehadiranPct: number;
  komisiUtama: number;
  bonusKehadiran: number;
  totalKomisi: number;
}

export interface LiveHostSummary {
  period: string;
  divisionTargetTikTok: number;
  divisionTargetShopee: number;
  totalDivisionTarget: number;
  totalOmzetTikTok: number;
  totalAdsTikTok: number;
  totalOrganikTikTok: number;
  totalOmzetShopee: number;
  totalAdsShopee: number;
  totalOrganikShopee: number;
  totalDasarOrganik: number;
  pencapaianDivisiPct: number;
  faktorDivisiPct: number;
  anggaranMaksimal: number;
  totalKomisiPenjualan: number;
  totalBonusKehadiran: number;
  totalKomisiDibayar: number;
  sisaAnggaran: number;
  hosts: HostRecord[];
}

export interface ScorecardMetric {
  id: string;
  karyawanName: string;
  role: string;
  indicator: string;
  direction: 'higher' | 'lower';
  target: number;
  realisasi: number;
  bobotPct: number;
  skor: number;
  skorBobot: number;
}
