export type TimeframeFilter = 'daily' | 'weekly' | 'monthly';

// Label untuk video yang belum punya tag pilar/hook/format/CTA.
export const UNTAGGED = 'Belum ditag';

export type ContentPillar =
  | 'Product Focus AI'
  | 'POV Content'
  | 'Baca Testi'
  | 'Scentplus News'
  | 'Scentplus Experiment'
  | 'Social Proven';

export const ALL_PILLARS: ContentPillar[] = [
  'Product Focus AI',
  'POV Content',
  'Baca Testi',
  'Scentplus News',
  'Scentplus Experiment',
  'Social Proven',
];

export type HookCategory =
  | 'Problem-Solution'
  | 'Curiosity'
  | 'Urgency'
  | 'Social Proof'
  | 'POV'
  | 'Emotional Trigger'
  | 'Product Benefit';

export const ALL_HOOK_CATEGORIES: HookCategory[] = [
  'Problem-Solution',
  'Curiosity',
  'Urgency',
  'Social Proof',
  'POV',
  'Emotional Trigger',
  'Product Benefit',
];

export type ContentFormat =
  | 'Talking Head'
  | 'Storytelling'
  | 'Product Demo'
  | 'AI Visual'
  | 'Street Interview'
  | 'Testi Compilation'
  | 'Before-After';

export const ALL_FORMATS: ContentFormat[] = [
  'Talking Head',
  'Storytelling',
  'Product Demo',
  'AI Visual',
  'Street Interview',
  'Testi Compilation',
  'Before-After',
];

export type CtaType =
  | 'Product-Focused'
  | 'Urgency / Promo'
  | 'Soft Engagement'
  | 'Keranjang Kuning Direct'
  | 'Bundle Offer';

export const ALL_CTAS: CtaType[] = [
  'Product-Focused',
  'Urgency / Promo',
  'Soft Engagement',
  'Keranjang Kuning Direct',
  'Bundle Offer',
];

export type ActionPriority = 'SCALE' | 'OPTIMIZE' | 'TEST' | 'STOP';

export type ConfidenceLevel = 'Data Kuat' | 'Indikasi Awal' | 'Hipotesis';

export type FunnelDiagnosisType =
  | 'winning_creative'
  | 'remake_scale'
  | 'ctr_bottleneck'
  | 'cvr_bottleneck'
  | 'early_signal'
  | 'weak_overall';

export type AgeCohort = 'new' | 'maturing' | 'mature';

export interface ProductCatalogItem {
  id: string;
  name: string;
  variant: string;
  priceIdr: number;
  accentBg: string;
  accentText: string;
  code: string;
}

export interface PeriodMetricsSlice {
  views: number;
  productClicks: number;
  paidOrders: number;
  unitsSold: number;
  gmv: number;
}

export interface PeriodTotals {
  totalGmv: number;
  totalViews: number;
  totalClicks: number;
  totalOrders: number;
  totalUnits: number;
  activeVideos: number;
  publishedInPeriod: number;
  salesGeneratingCount: number;
}

export interface DailyPacingPoint {
  date: string;
  day: string;
  dailyGmv: number;
  cumulativeGmv: number;
  targetPacing: number;
  views: number;
  orders: number;
}

export interface RealProductRecord {
  productId: string;
  productName: string;
  variant: string;
  code: string;
  accentBg: string;
  accentText: string;
  unitsSold: number;
  gmv: number;
  salesGeneratingVideos: number;
  totalVideos: number;
  videoIds: string[];
}

export interface RealDatasetPayload {
  meta: {
    source: string;
    periodStart: string;
    periodEnd: string;
    pulledAt: string;
    notes: string[];
  };
  totals: {
    monthly: PeriodTotals;
    weekly: PeriodTotals;
    daily: PeriodTotals;
  };
  dailyPacing: DailyPacingPoint[];
  products: RealProductRecord[];
  videos: VideoRecord[];
}

export interface VideoRecord {
  id: string;
  nocoRecordId?: number;
  title: string;
  videoUrl: string;
  coverUrl?: string;
  publishDate: string; // YYYY-MM-DD
  productId: string;
  productName: string;
  pillar: ContentPillar;
  hookCategory: HookCategory;
  hookOpening: string;
  format: ContentFormat;
  cta: CtaType;
  creativeAngle: string;
  views: number;
  interactions: number;
  productClicks: number;
  paidOrders: number;
  unitsSold: number;
  gmv: number;
  replicatedCount: number;
  // Tag funnel hasil AI atau koreksi manual. Kosong berarti pakai tagger keyword.
  funnelTag?: string;
  funnelSource?: 'ai' | 'manual';
  funnelReason?: string;
  source: 'official_video';
  weeklyMetrics?: PeriodMetricsSlice | null;
  dailyMetrics?: PeriodMetricsSlice | null;
}

export interface EnrichedVideo extends VideoRecord {
  ageDays: number;
  ageCohort: AgeCohort;
  productCtr: number; // %
  clickToOrderCvr: number; // %
  engagementRate: number; // %
  gmvPer1000Views: number; // IDR
  gmvPerDay: number; // IDR
  viewsPerDay: number;
  funnelDiagnosis: FunnelDiagnosisType;
  diagnosisTitle: string;
  diagnosisReason: string;
  actionPriority: ActionPriority;
  confidence: ConfidenceLevel;
  weakCompositeScore: number; // higher = weaker
}

export interface ExecutiveSummary {
  gmvActual: number;
  gmvTarget: number;
  achievementPct: number;
  remainingTarget: number;
  gmvDeltaPct: number;
  paidOrders: number;
  unitsSold: number;
  contentPublished: number;
  activeVideosCount?: number;
  totalViews: number;
  totalProductClicks: number;
  totalInteractions: number;
  salesGeneratingCount: number;
  salesGeneratingRate: number;
  avgProductCtr: number;
  avgClickToOrderCvr: number;
  avgEngagementRate: number;
  gmvPer1000Views: number;
  gmvPerContent: number;
}

export interface PillarMetrics {
  pillar: ContentPillar;
  totalContent: number;
  views: number;
  gmv: number;
  gmvContributionPct: number;
  paidOrders: number;
  productClicks: number;
  productCtr: number;
  clickToOrderCvr: number;
  gmvPerContent: number;
  salesGeneratingRate: number;
  actionPriority: ActionPriority;
}

export interface ProductMetrics {
  productId: string;
  productName: string;
  variant: string;
  code: string;
  accentBg: string;
  accentText: string;
  unitsSold: number;
  paidOrders: number;
  gmv: number;
  gmvContributionPct: number;
  salesGeneratingVideos: number;
  totalVideos: number;
  avgCtr: number;
  avgCvr: number;
  videos: EnrichedVideo[];
}

export interface HookMetrics {
  hookCategory: HookCategory;
  totalVideos: number;
  views: number;
  avgViews: number;
  productClicks: number;
  productCtr: number;
  paidOrders: number;
  clickToOrderCvr: number;
  gmv: number;
  gmvPerContent: number;
  gmvPer1000Views: number;
  role: 'Sales Driver' | 'Views Driver' | 'Balanced' | 'Needs Retest';
  actionPriority: ActionPriority;
}

export interface CreativeGapItem {
  id: string;
  category: 'Pillar' | 'Product' | 'Hook / Format' | 'High Views 0 Sales' | 'Unreplicated Winner';
  title: string;
  detail: string;
  priority: ActionPriority;
  confidence: ConfidenceLevel;
  relatedVideoId?: string;
  relatedProductId?: string;
}

export interface NextContentRecommendation {
  id: string;
  priority: ActionPriority;
  confidence: ConfidenceLevel;
  title: string;
  pillar: ContentPillar;
  productName: string;
  hookCategory: HookCategory;
  hookScript: string;
  angle: string;
  format: ContentFormat;
  cta: CtaType;
  rationale: string;
  referenceVideo?: EnrichedVideo | null;
}

export interface DailyAiInsight {
  generatedAt: string;
  periodLabel: string;
  summaryHeadline: string;
  summaryBullets: { text: string; confidence: ConfidenceLevel }[];
  bestContent: EnrichedVideo | null;
  bestContentDrivers: string[];
  weakestContent: EnrichedVideo | null;
  weakestContentDiagnosis: string[];
  winningFormula: {
    pillar: ContentPillar;
    hook: HookCategory;
    format: ContentFormat;
    product: string;
    gmvPerContent: number;
  };
  creativeGaps: CreativeGapItem[];
  recommendations: NextContentRecommendation[];
}
