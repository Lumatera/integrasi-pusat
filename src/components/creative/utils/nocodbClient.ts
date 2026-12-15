import { NOCODB_TABLES } from '../config/nocodbTables';
import { UNTAGGED } from '../types/dashboard';
import {
  ContentFormat,
  ContentPillar,
  CtaType,
  DailyPacingPoint,
  HookCategory,
  PeriodMetricsSlice,
  PeriodTotals,
  RealDatasetPayload,
  RealProductRecord,
  VideoRecord,
} from '../types/dashboard';

interface NocoListResponse<T> {
  list: T[];
  pageInfo?: { isLastPage?: boolean };
}

async function fetchAllRecords<T>(tableId: string, limit = 500): Promise<T[]> {
  const res = await fetch(`/api/nocodb/api/v2/tables/${tableId}/records?limit=${limit}`, {
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) {
    throw new Error(`NocoDB error ${res.status}`);
  }
  const json = (await res.json()) as NocoListResponse<T>;
  return json.list || [];
}

function safeJson<T>(raw: string | null | undefined): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function fetchDatasetFromNocoDB(): Promise<RealDatasetPayload> {
  const [rawVideos, rawProducts, rawPacing, rawSummaries] = await Promise.all([
    fetchAllRecords<Record<string, unknown>>(NOCODB_TABLES.videos, 1000),
    fetchAllRecords<Record<string, unknown>>(NOCODB_TABLES.products, 100),
    fetchAllRecords<Record<string, unknown>>(NOCODB_TABLES.pacing, 100),
    fetchAllRecords<Record<string, unknown>>(NOCODB_TABLES.summaries, 10),
  ]);

  if (rawVideos.length === 0) {
    throw new Error('NocoDB official_videos kosong');
  }

  const videos: VideoRecord[] = rawVideos
    .map((r) => ({
      id: String(r.video_id ?? ''),
      nocoRecordId: Number(r.Id ?? r.id ?? 0) || undefined,
      title: String(r.title ?? ''),
      videoUrl: String(r.video_url ?? ''),
      coverUrl: r.cover_url ? String(r.cover_url) : undefined,
      publishDate: String(r.publish_date ?? '2026-11-01'),
      productId: String(r.product_id ?? ''),
      productName: String(r.product_name ?? 'Produk Scentplus'),
      // Video yang belum ditag tampil sebagai "Belum ditag", bukan tag default.
      pillar: (r.pillar as ContentPillar) || (UNTAGGED as ContentPillar),
      hookCategory: (r.hook_category as HookCategory) || (UNTAGGED as HookCategory),
      hookOpening: String(r.hook_opening ?? ''),
      format: (r.format as ContentFormat) || (UNTAGGED as ContentFormat),
      cta: (r.cta as CtaType) || (UNTAGGED as CtaType),
      creativeAngle: String(r.creative_angle ?? ''),
      views: Number(r.views ?? 0),
      interactions: Number(r.interactions ?? 0),
      productClicks: Number(r.product_clicks ?? 0),
      paidOrders: Number(r.paid_orders ?? 0),
      unitsSold: Number(r.units_sold ?? 0),
      gmv: Number(r.gmv ?? 0),
      replicatedCount: Number(r.replicated_count ?? 0),
      funnelTag: r.funnel_tag ? String(r.funnel_tag) : undefined,
      funnelSource: r.funnel_source === 'manual' ? ('manual' as const) : r.funnel_tag ? ('ai' as const) : undefined,
      funnelReason: r.funnel_reason ? String(r.funnel_reason) : undefined,
      source: 'official_video' as const,
      weeklyMetrics: safeJson<PeriodMetricsSlice>(r.weekly_json as string),
      dailyMetrics: safeJson<PeriodMetricsSlice>(r.daily_json as string),
    }))
    .sort((a, b) => b.gmv - a.gmv || b.views - a.views);

  const products: RealProductRecord[] = rawProducts
    .map((p) => ({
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
      videoIds: safeJson<string[]>(p.video_ids_json as string) ?? [],
    }))
    .sort((a, b) => b.gmv - a.gmv);

  const dailyPacing: DailyPacingPoint[] = rawPacing
    .map((d) => ({
      date: String(d.date ?? ''),
      day: String(d.day_label ?? ''),
      dailyGmv: Number(d.daily_gmv ?? 0),
      cumulativeGmv: Number(d.cumulative_gmv ?? 0),
      targetPacing: Number(d.target_pacing ?? 0),
      views: Number(d.views ?? 0),
      orders: Number(d.orders ?? 0),
    }))
    .sort((a, b) => a.date.localeCompare(b.date));

  const mapSummary = (tf: string): PeriodTotals => {
    const row = rawSummaries.find((s) => s.timeframe === tf);
    return {
      totalGmv: Number(row?.total_gmv ?? 0),
      totalViews: Number(row?.total_views ?? 0),
      totalClicks: Number(row?.total_clicks ?? 0),
      totalOrders: Number(row?.total_orders ?? 0),
      totalUnits: Number(row?.total_units ?? 0),
      activeVideos: Number(row?.active_videos ?? 0),
      publishedInPeriod: Number(row?.published_in_period ?? 0),
      salesGeneratingCount: Number(row?.sales_generating_count ?? 0),
    };
  };

  const pulledAt = String(rawSummaries[0]?.pulled_at ?? '05 Dec 2026, 12:39 WIB');

  return {
    meta: {
      source: 'NocoDB (Scentplus Creative) • TikTok Shop Open API',
      periodStart: '2026-11-01',
      periodEnd: dailyPacing[dailyPacing.length - 1]?.date ?? '2026-11-27',
      pulledAt,
      notes: [],
    },
    totals: {
      monthly: mapSummary('monthly'),
      weekly: mapSummary('weekly'),
      daily: mapSummary('daily'),
    },
    dailyPacing,
    products,
    videos,
  };
}

export async function updateVideoTagInNocoDB(
  nocoRecordId: number,
  updates: Pick<
    VideoRecord,
    'videoUrl' | 'pillar' | 'hookCategory' | 'format' | 'cta' | 'replicatedCount'
  >
): Promise<void> {
  const res = await fetch(`/api/nocodb/api/v2/tables/${NOCODB_TABLES.videos}/records`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      Id: nocoRecordId,
      video_url: updates.videoUrl,
      pillar: updates.pillar,
      hook_category: updates.hookCategory,
      format: updates.format,
      cta: updates.cta,
      replicated_count: updates.replicatedCount,
    }),
  });
  if (!res.ok) {
    throw new Error(`Gagal menyimpan tagging ke NocoDB (${res.status})`);
  }
}

// Simpan koreksi tahap funnel. Butuh kolom funnel_tag, funnel_source, funnel_reason di tabel videos.
export async function updateVideoFunnelInNocoDB(nocoRecordId: number, stage: string): Promise<void> {
  const res = await fetch(`/api/nocodb/api/v2/tables/${NOCODB_TABLES.videos}/records`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      Id: nocoRecordId,
      funnel_tag: stage,
      funnel_source: 'manual',
      funnel_reason: 'Dikoreksi tim',
    }),
  });
  if (!res.ok) {
    throw new Error(`Gagal menyimpan tahap funnel ke NocoDB (${res.status})`);
  }
}

export async function insertVideosToNocoDB(newVideos: VideoRecord[]): Promise<void> {
  const res = await fetch(`/api/nocodb/api/v2/tables/${NOCODB_TABLES.videos}/records`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(
      newVideos.map((v) => ({
        video_id: v.id,
        title: v.title,
        video_url: v.videoUrl,
        cover_url: v.coverUrl || '',
        publish_date: v.publishDate,
        product_id: v.productId,
        product_name: v.productName,
        pillar: v.pillar,
        hook_category: v.hookCategory,
        hook_opening: v.hookOpening,
        format: v.format,
        cta: v.cta,
        creative_angle: v.creativeAngle,
        views: v.views,
        interactions: v.interactions,
        product_clicks: v.productClicks,
        paid_orders: v.paidOrders,
        units_sold: v.unitsSold,
        gmv: v.gmv,
        replicated_count: v.replicatedCount,
      }))
    ),
  });
  if (!res.ok) {
    throw new Error(`Gagal menyimpan CSV ke NocoDB (${res.status})`);
  }
}

export async function fetchMonthlyTargetsFromNocoDB(): Promise<Record<string, number>> {
  const rows = await fetchAllRecords<Record<string, unknown>>(NOCODB_TABLES.summaries, 20);
  const targetRow = rows.find((r) => r.timeframe === 'monthly_targets');
  if (!targetRow || !targetRow.period_label) return {};
  const parsed = safeJson<Record<string, number>>(String(targetRow.period_label));
  return parsed && typeof parsed === 'object' ? parsed : {};
}

export async function saveMonthlyTargetsToNocoDB(
  targets: Record<string, number>
): Promise<void> {
  const rows = await fetchAllRecords<Record<string, unknown>>(NOCODB_TABLES.summaries, 20);
  const existing = rows.find((r) => r.timeframe === 'monthly_targets');
  const payload = {
    timeframe: 'monthly_targets',
    period_label: JSON.stringify(targets),
    pulled_at: new Date().toISOString(),
  };

  if (existing && existing.Id) {
    const res = await fetch(`/api/nocodb/api/v2/tables/${NOCODB_TABLES.summaries}/records`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ Id: existing.Id, ...payload }),
    });
    if (!res.ok) {
      throw new Error(`Gagal update target bulanan ke NocoDB (${res.status})`);
    }
    return;
  }

  const res = await fetch(`/api/nocodb/api/v2/tables/${NOCODB_TABLES.summaries}/records`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...payload,
      total_gmv: 0,
      total_views: 0,
      total_clicks: 0,
      total_orders: 0,
      total_units: 0,
      active_videos: 0,
      published_in_period: 0,
      sales_generating_count: 0,
    }),
  });
  if (!res.ok) {
    throw new Error(`Gagal menyimpan target bulanan ke NocoDB (${res.status})`);
  }
}

export async function fetchMarketReferencesFromNocoDB<T>(): Promise<T[]> {
  const rows = await fetchAllRecords<Record<string, unknown>>(NOCODB_TABLES.marketReferences, 200);
  const items: T[] = [];
  for (const r of rows) {
    const parsed = safeJson<T>(String(r.payload_json ?? ''));
    if (parsed) items.push(parsed);
  }
  return items;
}

export async function upsertMarketReferencesToNocoDB<T extends { id: string }>(
  items: T[]
): Promise<void> {
  if (items.length === 0) return;
  const rows = await fetchAllRecords<Record<string, unknown>>(NOCODB_TABLES.marketReferences, 200);
  const existingByRefId = new Map<string, number>();
  for (const r of rows) {
    if (r.ref_id && r.Id) existingByRefId.set(String(r.ref_id), Number(r.Id));
  }

  const toPatch: Record<string, unknown>[] = [];
  const toInsert: Record<string, unknown>[] = [];
  for (const item of items) {
    const nocoId = existingByRefId.get(item.id);
    if (nocoId) {
      toPatch.push({ Id: nocoId, ref_id: item.id, payload_json: JSON.stringify(item) });
    } else {
      toInsert.push({ ref_id: item.id, payload_json: JSON.stringify(item) });
    }
  }

  if (toPatch.length > 0) {
    const res = await fetch(`/api/nocodb/api/v2/tables/${NOCODB_TABLES.marketReferences}/records`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(toPatch),
    });
    if (!res.ok) throw new Error(`Gagal update Referensi Market ke NocoDB (${res.status})`);
  }

  if (toInsert.length > 0) {
    const res = await fetch(`/api/nocodb/api/v2/tables/${NOCODB_TABLES.marketReferences}/records`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(toInsert),
    });
    if (!res.ok) throw new Error(`Gagal simpan Referensi Market ke NocoDB (${res.status})`);
  }
}

export async function deleteMarketReferenceFromNocoDB(refId: string): Promise<void> {
  const rows = await fetchAllRecords<Record<string, unknown>>(NOCODB_TABLES.marketReferences, 200);
  const target = rows.find((r) => String(r.ref_id) === refId);
  if (!target?.Id) return;
  await fetch(`/api/nocodb/api/v2/tables/${NOCODB_TABLES.marketReferences}/records`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify([{ Id: target.Id }]),
  });
}
