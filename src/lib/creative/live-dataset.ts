import { db } from '@/lib/db';
import { NOCODB_TABLES } from '@/components/creative/config/nocodbTables';
import {
  UNTAGGED,
  type ContentFormat,
  type ContentPillar,
  type CtaType,
  type DailyPacingPoint,
  type HookCategory,
  type PeriodMetricsSlice,
  type RealDatasetPayload,
  type RealProductRecord,
  type VideoRecord,
} from '@/components/creative/types/dashboard';
export type VideoDailyMap = Record<string, Record<string, [number, number, number, number, number]>>;

const PERIOD_START = '2026-11-01';
const MONTHS_ID = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const SYNC_COOLDOWN_MS = 30 * 60 * 1000;

let lastAutoSyncAt = 0;
let activeSyncPromise: Promise<boolean> | null = null;

interface RawVideoMetricsRow {
  video_id: string | number;
  date: string;
  title: string | null;
  post_time: string | null;
  views: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  product_clicks: number | null;
  items_sold: number | null;
  sku_orders: number | null;
  gmv: number | null;
}

interface NocoListResp<T> {
  list?: T[];
}

function getNocoConfig() {
  const url = (
    process.env.NOCODB_URL ||
    process.env.VITE_NOCODB_URL ||
    'http://my-first-project-nocodb-084edc-103-253-245-232.sslip.io'
  ).replace(/\/$/, '');
  const token = process.env.NOCODB_TOKEN || process.env.VITE_NOCODB_TOKEN || '';
  return { url, token };
}

async function nocoRequest<T>(
  endpoint: string,
  init: RequestInit = {},
  timeoutMs = 4500,
): Promise<T | null> {
  const { url, token } = getNocoConfig();
  if (!token) return null;
  const res = await fetch(`${url}${endpoint}`, {
    ...init,
    headers: {
      'xc-token': token,
      'Content-Type': 'application/json',
      ...(init.headers ?? {}),
    },
    signal: AbortSignal.timeout(timeoutMs),
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error(`NocoDB ${res.status} ${endpoint}`);
  }
  const txt = await res.text();
  return txt ? (JSON.parse(txt) as T) : null;
}

async function fetchNocoList<T>(tableId: string, limit: number): Promise<T[]> {
  const data = await nocoRequest<NocoListResp<T>>(`/api/v2/tables/${tableId}/records?limit=${limit}`);
  return data?.list ?? [];
}

function toWibDate(isoOrDate: string | null | undefined): string {
  if (!isoOrDate) return PERIOD_START;
  const d = new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return String(isoOrDate).slice(0, 10);
  const wib = new Date(d.getTime() + 7 * 3600 * 1000);
  return wib.toISOString().slice(0, 10);
}

function formatDayLabel(iso: string): string {
  const [, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS_ID[(m || 1) - 1] ?? ''}`;
}

function formatPulledAtWib(): string {
  const now = new Date(Date.now() + 7 * 3600 * 1000);
  const dd = String(now.getUTCDate()).padStart(2, '0');
  const mon = MONTHS_ID[now.getUTCMonth()] ?? 'Des';
  const yyyy = now.getUTCFullYear();
  const hh = String(now.getUTCHours()).padStart(2, '0');
  const mm = String(now.getUTCMinutes()).padStart(2, '0');
  return `${dd} ${mon} ${yyyy}, ${hh}:${mm} WIB`;
}

function addDays(iso: string, delta: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return dt.toISOString().slice(0, 10);
}

interface MasterSkuEntry {
  code: string;
  name: string;
  kind: 'single' | 'bundle';
  tokens: string[];
}

const GENERIC_SKU_TOKENS = new Set([
  'scentplus',
  'parfum',
  'perfume',
  'extrait',
  'edp',
  'eau',
  'de',
  'box',
  'free',
  'promo',
  'special',
  'bundle',
  'bundling',
  'paket',
  'catalog',
  'signature',
  'merchandise',
  'ml',
  '35ml',
  '50ml',
  '100ml',
  '5ml',
  '10ml',
  'vial',
  'tester',
  'and',
  'dan',
  'with',
  'for',
  'by',
]);

const DISTINCTIVE_TOKENS = new Set([
  '925',
  '505',
  'fiore',
  'lantis',
  'staycation',
  'dominant',
  'effect',
  'duo',
  'elite',
  'greatness',
  'crush',
  'living',
  'sight',
  'mantradhara',
  'jeremiah',
]);

function extractSkuTokens(text: string): string[] {
  return (text || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(/\s+/)
    .filter((t) => (t.length >= 2 || t === 's') && !GENERIC_SKU_TOKENS.has(t));
}

async function fetchMasterSkuCatalog(): Promise<MasterSkuEntry[]> {
  const entries: MasterSkuEntry[] = [];
  try {
    const supabase = db();
    const [{ data: singles }, { data: bundles }] = await Promise.all([
      supabase
        .from('sku_single')
        .select('sku_code,name,status')
        .limit(500)
        .abortSignal(AbortSignal.timeout(6000)),
      supabase
        .from('sku_bundle')
        .select('bundle_code,name,status')
        .limit(1000)
        .abortSignal(AbortSignal.timeout(6000)),
    ]);

    for (const r of (singles ?? []) as Array<{ sku_code?: string; name?: string; status?: string }>) {
      if (r.status && String(r.status).toUpperCase() !== 'AKTIF') continue;
      const code = String(r.sku_code ?? '').trim();
      const name = String(r.name ?? '').trim();
      if (!code || !name) continue;
      entries.push({ code, name, kind: 'single', tokens: extractSkuTokens(name) });
    }
    for (const r of (bundles ?? []) as Array<{ bundle_code?: string; name?: string; status?: string }>) {
      if (r.status && String(r.status).toUpperCase() !== 'AKTIF') continue;
      const code = String(r.bundle_code ?? '').trim();
      const name = String(r.name ?? '').trim();
      if (!code || !name) continue;
      entries.push({ code, name, kind: 'bundle', tokens: extractSkuTokens(name) });
    }
  } catch {
    // Non-fatal fallback
  }
  return entries;
}

function resolveMasterSku(
  listingName: string,
  catalog: MasterSkuEntry[],
): { code: string; name: string } | null {
  if (!listingName || catalog.length === 0) return null;
  const listingTokens = new Set(extractSkuTokens(listingName));
  if (listingTokens.size === 0) return null;

  let best: MasterSkuEntry | null = null;
  let bestScore = 0;

  for (const sku of catalog) {
    if (sku.tokens.length === 0) continue;
    let matched = 0;
    let hasDistinctive = false;
    for (const t of sku.tokens) {
      if (listingTokens.has(t)) {
        matched += 1;
        if (DISTINCTIVE_TOKENS.has(t)) hasDistinctive = true;
      }
    }
    if (matched === 0) continue;

    const coverage = matched / sku.tokens.length;
    const score =
      matched * 10 +
      coverage * 5 +
      (hasDistinctive ? 4 : 0) +
      (sku.kind === 'single' ? 2 : 0);
    if (
      matched >= 2 ||
      coverage >= 0.5 ||
      (hasDistinctive && matched >= 1) ||
      (sku.tokens.length === 1 && matched === 1)
    ) {
      if (score > bestScore) {
        bestScore = score;
        best = sku;
      }
    }
  }

  return best ? { code: best.code, name: best.name } : null;
}

function formatCleanProductName(raw: string): string {
  return raw
    .split('|')[0]
    .replace(/^scentplus\s*[-–—:]\s*/i, 'Scentplus ')
    .replace(/\bspecial\s+promo\s+/i, '')
    .replace(/\s+extrait\s+de\s+parfum.*$/i, '')
    .replace(/\s+eau\s+de\s+parfum.*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function inferProductFromTitle(
  title: string,
  existingProducts: RealProductRecord[],
): { productId: string; productName: string } | null {
  const lower = (title || '').toLowerCase();
  const rules: Array<[RegExp, RegExp]> = [
    [/925|mantradhara/i, /925/i],
    [/fiore/i, /fiore/i],
    [/duo elite/i, /duo elite/i],
    [/s effect|side effect/i, /s effect/i],
    [/black catalog|\b505\b/i, /black catalog|505/i],
    [/staycation/i, /staycation/i],
    [/dominant wild/i, /dominant wild/i],
    [/dominant|pro player/i, /pro player dominant|dominant/i],
  ];
  for (const [titleRe, prodRe] of rules) {
    if (titleRe.test(lower)) {
      const match = existingProducts.find(
        (p) => prodRe.test(p.productName) || prodRe.test(p.variant || ''),
      );
      if (match) return { productId: match.productId, productName: match.productName };
    }
  }
  return null;
}

async function fetchAllVideoMetricsDaily(): Promise<RawVideoMetricsRow[]> {
  const supabase = db();
  const rows: RawVideoMetricsRow[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await supabase
      .from('video_metrics_daily')
      .select(
        'video_id,date,title,post_time,views,likes,comments,shares,product_clicks,items_sold,sku_orders,gmv',
      )
      .eq('platform', 'tiktok_shop')
      .eq('author_type', 'brand')
      .gte('date', PERIOD_START)
      .order('date', { ascending: true })
      .order('video_id', { ascending: true })
      .range(offset, offset + 999)
      .abortSignal(AbortSignal.timeout(10000));
    if (error) {
      throw new Error(`Supabase video_metrics_daily: ${error.message}`);
    }
    const chunk = (data ?? []) as RawVideoMetricsRow[];
    rows.push(...chunk);
    if (chunk.length < 1000) break;
  }
  return rows;
}

interface RawVideoProductAttr {
  productId: string;
  productName: string;
}

async function fetchVideoProductMap(): Promise<Map<string, RawVideoProductAttr>> {
  const map = new Map<string, RawVideoProductAttr>();
  try {
    const supabase = db();
    const { data, error } = await supabase
      .from('affiliate_api_data')
      .select('item_key,payload')
      .eq('api', 'tt.video_products')
      .order('fetched_at', { ascending: false })
      .limit(1000)
      .abortSignal(AbortSignal.timeout(8000));
    if (error || !data) return map;

    for (const row of data as Array<{ item_key?: string; payload?: Record<string, unknown> }>) {
      const vid = String(row.item_key ?? '').trim();
      if (!vid || map.has(vid)) continue;
      const list = Array.isArray(row.payload?.products) ? row.payload.products : [];
      if (list.length === 0) continue;

      let best: Record<string, unknown> | null = null;
      let bestScore = -1;
      for (const p of list as Array<Record<string, unknown>>) {
        const gmvObj = (p.gmv ?? {}) as Record<string, unknown>;
        const gmvAmt = gmvObj.currency === 'IDR' ? Number(gmvObj.amount ?? 0) : 0;
        const units = Number(p.units_sold ?? 0);
        const score = gmvAmt > 0 ? gmvAmt : units;
        if (score >= bestScore) {
          bestScore = score;
          best = p;
        }
      }
      if (!best) continue;
      const pName = String(best.name ?? '').trim();
      if (!pName) continue;
      const rawId = String(best.id ?? best.product_id ?? '').trim();
      const slug = pName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 48);
      map.set(vid, {
        productId: rawId || `tt-${slug}`,
        productName: pName,
      });
    }
  } catch {
    // Non-fatal fallback: keep NocoDB / title inference
  }
  return map;
}

export interface LiveCreativeDatasetResult {
  payload: RealDatasetPayload;
  videoDailyMap: VideoDailyMap;
  synced: boolean;
}

/**
 * Membangun dataset Creative langsung dari Supabase `video_metrics_daily` + tag manual NocoDB.
 * Jika NocoDB tertinggal dibanding tanggal terbaru di Supabase, otomatis melakukan sinkronisasi ke NocoDB.
 */
export async function buildLiveCreativeDataset(options?: {
  syncIfStale?: boolean;
  forceSync?: boolean;
}): Promise<LiveCreativeDatasetResult> {
  const [rows, videoProdMap, masterCatalog, nocoResult] = await Promise.all([
    fetchAllVideoMetricsDaily(),
    fetchVideoProductMap(),
    fetchMasterSkuCatalog(),
    Promise.all([
      fetchNocoList<Record<string, unknown>>(NOCODB_TABLES.videos, 1000),
      fetchNocoList<Record<string, unknown>>(NOCODB_TABLES.products, 100),
      fetchNocoList<Record<string, unknown>>(NOCODB_TABLES.pacing, 100),
      fetchNocoList<Record<string, unknown>>(NOCODB_TABLES.summaries, 10),
    ]).catch(() => null),
  ]);

  if (rows.length === 0) {
    throw new Error('Data video_metrics_daily di Supabase kosong');
  }

  const [nocoVideos, nocoProducts, nocoPacing, nocoSummaries] = nocoResult ?? [[], [], [], []];
  const dates = [...new Set(rows.map((r) => r.date))].sort();
  const periodEnd = dates[dates.length - 1] ?? PERIOD_START;
  const weekStart = addDays(periodEnd, -6);
  const pulledAt = formatPulledAtWib();

  const dailyMap = new Map<string, { date: string; dailyGmv: number; views: number; orders: number }>();
  const videoMap = new Map<
    string,
    {
      id: string;
      title: string;
      publishDate: string;
      views: number;
      interactions: number;
      productClicks: number;
      paidOrders: number;
      unitsSold: number;
      gmv: number;
      weekly: PeriodMetricsSlice;
      daily: PeriodMetricsSlice;
    }
  >();
  const videoDailyMap: VideoDailyMap = {};
  const activeDates = { monthly: new Set<string>(), weekly: new Set<string>(), daily: new Set<string>() };
  const salesDates = { monthly: new Set<string>(), weekly: new Set<string>(), daily: new Set<string>() };

  for (const r of rows) {
    const vid = String(r.video_id);
    const views = Number(r.views ?? 0);
    const interactions = Number(r.likes ?? 0) + Number(r.comments ?? 0) + Number(r.shares ?? 0);
    const clicks = Number(r.product_clicks ?? 0);
    const orders = Number(r.sku_orders ?? r.items_sold ?? 0);
    const units = Number(r.items_sold ?? r.sku_orders ?? 0);
    const gmv = Math.round(Number(r.gmv ?? 0));

    const dp = dailyMap.get(r.date) ?? { date: r.date, dailyGmv: 0, views: 0, orders: 0 };
    dp.dailyGmv += gmv;
    dp.views += views;
    dp.orders += orders;
    dailyMap.set(r.date, dp);

    let v = videoMap.get(vid);
    if (!v) {
      v = {
        id: vid,
        title: r.title || `Video @scentplus ${vid}`,
        publishDate: toWibDate(r.post_time),
        views: 0,
        interactions: 0,
        productClicks: 0,
        paidOrders: 0,
        unitsSold: 0,
        gmv: 0,
        weekly: { views: 0, productClicks: 0, paidOrders: 0, unitsSold: 0, gmv: 0 },
        daily: { views: 0, productClicks: 0, paidOrders: 0, unitsSold: 0, gmv: 0 },
      };
      videoMap.set(vid, v);
    }
    if (r.title && v.title.startsWith('Video @scentplus')) v.title = r.title;
    v.views += views;
    v.interactions += interactions;
    v.productClicks += clicks;
    v.paidOrders += orders;
    v.unitsSold += units;
    v.gmv += gmv;

    if (views > 0 || clicks > 0 || orders > 0 || units > 0 || gmv > 0) {
      let dayRec = videoDailyMap[vid];
      if (!dayRec) {
        dayRec = {};
        videoDailyMap[vid] = dayRec;
      }
      const prev = dayRec[r.date];
      if (prev) {
        prev[0] += views;
        prev[1] += clicks;
        prev[2] += orders;
        prev[3] += units;
        prev[4] += gmv;
      } else {
        dayRec[r.date] = [views, clicks, orders, units, gmv];
      }
    }

    if (views > 0 || gmv > 0) activeDates.monthly.add(vid);
    if (gmv > 0 && orders > 0) salesDates.monthly.add(vid);

    if (r.date >= weekStart) {
      v.weekly.views += views;
      v.weekly.productClicks += clicks;
      v.weekly.paidOrders += orders;
      v.weekly.unitsSold += units;
      v.weekly.gmv += gmv;
      if (views > 0 || gmv > 0) activeDates.weekly.add(vid);
      if (gmv > 0 && orders > 0) salesDates.weekly.add(vid);
    }
    if (r.date === periodEnd) {
      v.daily.views += views;
      v.daily.productClicks += clicks;
      v.daily.paidOrders += orders;
      v.daily.unitsSold += units;
      v.daily.gmv += gmv;
      if (views > 0 || gmv > 0) activeDates.daily.add(vid);
      if (gmv > 0 && orders > 0) salesDates.daily.add(vid);
    }
  }

  let cumGmv = 0;
  const dailyPacing: DailyPacingPoint[] = dates.map((dt) => {
    const dp = dailyMap.get(dt)!;
    cumGmv += dp.dailyGmv;
    const dayNum = Number(dt.slice(8, 10));
    const isNov = dt.startsWith('2026-11');
    return {
      date: dt,
      day: formatDayLabel(dt),
      dailyGmv: dp.dailyGmv,
      cumulativeGmv: cumGmv,
      targetPacing: isNov ? Math.min(300_000_000, dayNum * 10_000_000) : 300_000_000,
      views: dp.views,
      orders: dp.orders,
    };
  });

  const allAggVideos = [...videoMap.values()];
  const sumScope = (
    filterFn: (v: (typeof allAggVideos)[number]) => boolean,
    sliceKey: 'weekly' | 'daily' | null,
  ) => {
    let totalGmv = 0;
    let totalViews = 0;
    let totalClicks = 0;
    let totalOrders = 0;
    let totalUnits = 0;
    for (const v of allAggVideos) {
      const m = sliceKey ? v[sliceKey] : v;
      totalGmv += m.gmv;
      totalViews += m.views;
      totalClicks += m.productClicks;
      totalOrders += m.paidOrders;
      totalUnits += m.unitsSold;
    }
    return {
      totalGmv,
      totalViews,
      totalClicks,
      totalOrders,
      totalUnits,
      publishedInPeriod: allAggVideos.filter(filterFn).length,
    };
  };

  const totals: RealDatasetPayload['totals'] = {
    monthly: {
      ...sumScope((v) => v.publishDate >= PERIOD_START && v.publishDate <= periodEnd, null),
      activeVideos: activeDates.monthly.size,
      salesGeneratingCount: salesDates.monthly.size,
    },
    weekly: {
      ...sumScope((v) => v.publishDate >= weekStart && v.publishDate <= periodEnd, 'weekly'),
      activeVideos: activeDates.weekly.size,
      salesGeneratingCount: salesDates.weekly.size,
    },
    daily: {
      ...sumScope((v) => v.publishDate === periodEnd, 'daily'),
      activeVideos: activeDates.daily.size,
      salesGeneratingCount: salesDates.daily.size,
    },
  };

  const baseProducts: RealProductRecord[] = nocoProducts.map((p) => ({
    productId: String(p.product_id ?? ''),
    productName: String(p.product_name ?? ''),
    variant: String(p.variant ?? ''),
    code: String(p.code ?? 'SP'),
    accentBg: String(p.accent_bg ?? 'bg-emerald-50'),
    accentText: String(p.accent_text ?? 'text-emerald-800'),
    unitsSold: Number(p.units_sold ?? 0),
    gmv: Number(p.gmv ?? 0),
    salesGeneratingVideos: Number(p.sales_generating_videos ?? 0),
    totalVideos: Number(p.total_videos ?? 0),
    videoIds: [],
  }));

  const nocoById = new Map(nocoVideos.map((r) => [String(r.video_id), r]));
  const recentCutoff = addDays(periodEnd, -30);
  const indexedSet = new Set<string>();
  for (const r of nocoVideos) indexedSet.add(String(r.video_id));
  for (const v of allAggVideos) {
    if (v.gmv > 0 || v.paidOrders > 0 || v.publishDate >= recentCutoff) {
      indexedSet.add(v.id);
    }
  }
  for (const v of [...allAggVideos].sort((a, b) => b.views - a.views)) {
    if (indexedSet.size >= 600) break;
    indexedSet.add(v.id);
  }

  const videos: VideoRecord[] = [];
  const videoPatches: Record<string, unknown>[] = [];
  const videoInserts: Record<string, unknown>[] = [];

  for (const vid of indexedSet) {
    const agg = videoMap.get(vid);
    const existingNoco = nocoById.get(vid);
    if (!agg) continue;

    const coverUrl = existingNoco?.cover_url ? String(existingNoco.cover_url) : undefined;
    const pillar = (existingNoco?.pillar as ContentPillar) || (UNTAGGED as ContentPillar);
    const hookCategory = (existingNoco?.hook_category as HookCategory) || (UNTAGGED as HookCategory);
    const format = (existingNoco?.format as ContentFormat) || (UNTAGGED as ContentFormat);
    const cta = (existingNoco?.cta as CtaType) || (UNTAGGED as CtaType);
    const replicatedCount = Number(existingNoco?.replicated_count ?? 0);
    const ttProd = videoProdMap.get(vid);
    const inferred = !existingNoco?.product_id && !ttProd ? inferProductFromTitle(agg.title, baseProducts) : null;
    const productId = String(existingNoco?.product_id || ttProd?.productId || inferred?.productId || '');
    const productName =
      existingNoco?.product_name && existingNoco.product_name !== 'Produk Scentplus'
        ? String(existingNoco.product_name)
        : ttProd?.productName || inferred?.productName || 'Produk Scentplus';
    const hookOpening = String(existingNoco?.hook_opening || agg.title.slice(0, 120));
    const creativeAngle = String(existingNoco?.creative_angle || 'Official @scentplus video');
    const funnelTag = existingNoco?.funnel_tag ? String(existingNoco.funnel_tag) : undefined;
    const funnelSource =
      existingNoco?.funnel_source === 'manual'
        ? ('manual' as const)
        : funnelTag
          ? ('ai' as const)
          : undefined;
    const funnelReason = existingNoco?.funnel_reason ? String(existingNoco.funnel_reason) : undefined;
    const interactions = Math.max(agg.interactions, Number(existingNoco?.interactions ?? 0));
    const videoUrl = String(existingNoco?.video_url || `https://www.tiktok.com/@scentplus/video/${vid}`);
    const nocoRecordId = Number(existingNoco?.Id ?? existingNoco?.id ?? 0) || undefined;

    videos.push({
      id: vid,
      nocoRecordId,
      title: agg.title,
      videoUrl,
      ...(coverUrl ? { coverUrl } : {}),
      publishDate: agg.publishDate,
      productId,
      productName,
      pillar,
      hookCategory,
      hookOpening,
      format,
      cta,
      creativeAngle,
      views: agg.views,
      interactions,
      productClicks: agg.productClicks,
      paidOrders: agg.paidOrders,
      unitsSold: agg.unitsSold,
      gmv: agg.gmv,
      replicatedCount,
      ...(funnelTag ? { funnelTag } : {}),
      ...(funnelSource ? { funnelSource } : {}),
      ...(funnelReason ? { funnelReason } : {}),
      source: 'official_video',
      weeklyMetrics: agg.weekly,
      dailyMetrics: agg.daily,
    });

    const nocoPayload = {
      product_id: productId,
      product_name: productName,
      views: agg.views,
      interactions,
      product_clicks: agg.productClicks,
      paid_orders: agg.paidOrders,
      units_sold: agg.unitsSold,
      gmv: agg.gmv,
      weekly_json: JSON.stringify(agg.weekly),
      daily_json: JSON.stringify(agg.daily),
    };

    if (existingNoco && nocoRecordId) {
      videoPatches.push({ Id: nocoRecordId, ...nocoPayload });
    } else if (nocoResult) {
      videoInserts.push({
        video_id: vid,
        title: agg.title,
        video_url: videoUrl,
        cover_url: coverUrl || '',
        publish_date: agg.publishDate,
        pillar,
        hook_category: hookCategory,
        hook_opening: hookOpening,
        format,
        cta,
        creative_angle: creativeAngle,
        replicated_count: replicatedCount,
        ...nocoPayload,
      });
    }
  }

  videos.sort((a, b) => b.gmv - a.gmv || b.views - a.views);

  const prodTemplateById = new Map(baseProducts.map((p) => [p.productId, p]));
  const prodAgg = new Map<string, RealProductRecord>();
  for (const v of videos) {
    const pid = v.productId || 'other-scentplus';
    const tmpl = prodTemplateById.get(pid);
    let rec = prodAgg.get(pid);
    if (!rec) {
      const rawName = tmpl?.productName || v.productName || 'Produk Scentplus Lainnya';
      const isGeneric =
        rawName === 'Produk Scentplus' || rawName === 'Produk Scentplus Lainnya';
      const master = !isGeneric ? resolveMasterSku(rawName, masterCatalog) : null;
      const rawVariant = tmpl?.variant || v.productName || 'Varian Scentplus lainnya (belum dipetakan ke SKU)';
      const cleanFallback = !isGeneric ? formatCleanProductName(rawName) : rawName;
      rec = {
        productId: pid,
        productName: master?.name || cleanFallback,
        variant: master ? `${master.code} • ${rawVariant}` : rawVariant,
        code: tmpl?.code || 'SP',
        accentBg: tmpl?.accentBg || 'bg-zinc-100',
        accentText: tmpl?.accentText || 'text-zinc-700',
        unitsSold: 0,
        gmv: 0,
        salesGeneratingVideos: 0,
        totalVideos: 0,
        videoIds: [],
      };
      prodAgg.set(pid, rec);
    }
    rec.unitsSold += v.unitsSold;
    rec.gmv += v.gmv;
    rec.totalVideos += 1;
    if (v.gmv > 0 || v.paidOrders > 0) rec.salesGeneratingVideos += 1;
    rec.videoIds.push(v.id);
  }
  const products = [...prodAgg.values()].sort((a, b) => b.gmv - a.gmv);

  const nocoMaxDate = nocoPacing
    .map((p) => String(p.date ?? ''))
    .filter(Boolean)
    .sort()
    .pop();

  const shouldSyncNoco =
    Boolean(nocoResult && getNocoConfig().token) &&
    (options?.forceSync ||
      (options?.syncIfStale &&
        (!nocoMaxDate || nocoMaxDate < periodEnd) &&
        Date.now() - lastAutoSyncAt > SYNC_COOLDOWN_MS));

  let synced = false;
  if (shouldSyncNoco) {
    if (!activeSyncPromise) {
      activeSyncPromise = (async () => {
        try {
          const writeTasks: Array<() => Promise<unknown>> = [];
          for (let i = 0; i < videoPatches.length; i += 100) {
            const batch = videoPatches.slice(i, i + 100);
            writeTasks.push(() =>
              nocoRequest(
                `/api/v2/tables/${NOCODB_TABLES.videos}/records`,
                { method: 'PATCH', body: JSON.stringify(batch) },
                6000,
              ),
            );
          }
          for (let i = 0; i < videoInserts.length; i += 100) {
            const batch = videoInserts.slice(i, i + 100);
            writeTasks.push(() =>
              nocoRequest(
                `/api/v2/tables/${NOCODB_TABLES.videos}/records`,
                { method: 'POST', body: JSON.stringify(batch) },
                6000,
              ),
            );
          }

          const pacingByDate = new Map(nocoPacing.map((p) => [String(p.date), p]));
          const pacingPatches: Record<string, unknown>[] = [];
          const pacingInserts: Record<string, unknown>[] = [];
          for (const p of dailyPacing) {
            const existing = pacingByDate.get(p.date);
            const row = {
              date: p.date,
              day_label: p.day,
              daily_gmv: p.dailyGmv,
              cumulative_gmv: p.cumulativeGmv,
              target_pacing: p.targetPacing,
              views: p.views,
              orders: p.orders,
            };
            if (existing?.Id) pacingPatches.push({ Id: existing.Id, ...row });
            else pacingInserts.push(row);
          }
          if (pacingPatches.length) {
            writeTasks.push(() =>
              nocoRequest(
                `/api/v2/tables/${NOCODB_TABLES.pacing}/records`,
                { method: 'PATCH', body: JSON.stringify(pacingPatches) },
                6000,
              ),
            );
          }
          if (pacingInserts.length) {
            writeTasks.push(() =>
              nocoRequest(
                `/api/v2/tables/${NOCODB_TABLES.pacing}/records`,
                { method: 'POST', body: JSON.stringify(pacingInserts) },
                6000,
              ),
            );
          }

          const sumByTf = new Map(nocoSummaries.map((s) => [String(s.timeframe), s]));
          const summaryPatches: Record<string, unknown>[] = [];
          const summaryInserts: Record<string, unknown>[] = [];
          for (const tf of ['monthly', 'weekly', 'daily'] as const) {
            const t = totals[tf];
            const existing = sumByTf.get(tf);
            const row = {
              timeframe: tf,
              period_label:
                tf === 'monthly'
                  ? `${PERIOD_START} s.d. ${periodEnd}`
                  : tf === 'weekly'
                    ? `${weekStart} s.d. ${periodEnd}`
                    : periodEnd,
              pulled_at: pulledAt,
              total_gmv: t.totalGmv,
              total_views: t.totalViews,
              total_clicks: t.totalClicks,
              total_orders: t.totalOrders,
              total_units: t.totalUnits,
              active_videos: t.activeVideos,
              published_in_period: t.publishedInPeriod,
              sales_generating_count: t.salesGeneratingCount,
            };
            if (existing?.Id) summaryPatches.push({ Id: existing.Id, ...row });
            else summaryInserts.push(row);
          }
          if (summaryPatches.length) {
            writeTasks.push(() =>
              nocoRequest(
                `/api/v2/tables/${NOCODB_TABLES.summaries}/records`,
                { method: 'PATCH', body: JSON.stringify(summaryPatches) },
                6000,
              ),
            );
          }
          if (summaryInserts.length) {
            writeTasks.push(() =>
              nocoRequest(
                `/api/v2/tables/${NOCODB_TABLES.summaries}/records`,
                { method: 'POST', body: JSON.stringify(summaryInserts) },
                6000,
              ),
            );
          }

          // Run NocoDB sync writes in parallel batches of 4 instead of 18+ sequential round-trips
          for (let i = 0; i < writeTasks.length; i += 4) {
            await Promise.all(writeTasks.slice(i, i + 4).map((run) => run()));
          }

          lastAutoSyncAt = Date.now();
          return true;
        } catch {
          return false;
        } finally {
          activeSyncPromise = null;
        }
      })();
    }
    if (options?.forceSync) {
      synced = await activeSyncPromise;
    }
  }

  return {
    payload: {
      meta: {
        source: 'Pusat Integrasi (Supabase Live) + NocoDB Creative',
        periodStart: PERIOD_START,
        periodEnd,
        pulledAt,
        notes: [],
      },
      totals,
      dailyPacing,
      products,
      videos,
    },
    videoDailyMap,
    synced,
  };
}
