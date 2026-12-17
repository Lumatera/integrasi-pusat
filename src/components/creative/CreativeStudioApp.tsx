'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Activity,
  AlertCircle,
  BarChart3,
  Film,
  Globe,
  Layers,
  Radar,
  RefreshCw,
  Sparkles,
  Target,
  Upload,
} from 'lucide-react';
import {
  ContentPillar,
  DailyPacingPoint,
  EnrichedVideo,
  PeriodTotals,
  ProductMetrics,
  RealDatasetPayload,
  TimeframeFilter,
  VideoRecord,
} from './types/dashboard';
import {
  computeExecutiveSummary,
  computeHookMetrics,
  computePillarMetrics,
  computeProductMetrics,
  enrichVideos,
  filterVideosByTimeframe,
  generateDailyAiInsight,
} from './utils/analyticsEngine';
import {
  fetchDatasetFromNocoDB,
  fetchMonthlyTargetsFromNocoDB,
  insertVideosToNocoDB,
  saveMonthlyTargetsToNocoDB,
  updateVideoFunnelInNocoDB,
  updateVideoTagInNocoDB,
} from './utils/nocodbClient';
import { ExecutiveSection } from './components/ExecutiveSection';
import { FunnelSection } from './components/FunnelSection';
import { PillarSection } from './components/PillarSection';
import { ContentRankingSection } from './components/ContentRankingSection';
import { TopProductsSection } from './components/TopProductsSection';
import { AiInsightSection } from './components/AiInsightSection';
import { WinningLibrarySection } from './components/WinningLibrarySection';
import { HookIntelligenceSection } from './components/HookIntelligenceSection';
import { CreativeGapSection } from './components/CreativeGapSection';
import { VideoDetailDrawer } from './components/VideoDetailDrawer';
import { ProductDrilldownDrawer } from './components/ProductDrilldownDrawer';
import { CsvImportModal } from './components/CsvImportModal';
import { FunnelPerformanceSection } from './components/FunnelPerformanceSection';
import { StatusDataSection } from './components/StatusDataSection';
import { DateRangePicker, DateRangeValue, DatePresetId, buildPresetRange } from './components/DateRangePicker';
import { MarketReferenceSection } from './components/MarketReferenceSection';
import { CompetitorRadarSection } from './components/CompetitorRadarSection';

type StudioSection =
  | 'overview'
  | 'reels'
  | 'funnel'
  | 'pillars'
  | 'market'
  | 'radar'
  | 'intelligence'
  | 'status';

type TagOverride = Pick<
  VideoRecord,
  'videoUrl' | 'pillar' | 'hookCategory' | 'format' | 'cta' | 'replicatedCount'
>;

const STORAGE_KEY = 'scentplus_video_tags_v1';
const FUNNEL_STORAGE_KEY = 'scentplus_funnel_tags_v1';
const MONTHLY_TARGETS_KEY = 'scentplus_monthly_targets_v1';
const DATE_RANGE_STORAGE_KEY = 'scentplus_date_range_v1';
const DEFAULT_MONTHLY_TARGET = 300_000_000;

type VideoDailyMap = Record<string, Record<string, [number, number, number, number, number]>>;

function loadSavedDateRange(): DateRangeValue {
  try {
    const raw = localStorage.getItem(DATE_RANGE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as DateRangeValue;
      if (parsed?.preset && parsed?.from && parsed?.to) return parsed;
    }
  } catch {
    // ignore
  }
  return buildPresetRange('all', '2026-11-01', '2026-12-08');
}

function resolveDateRangeWithBounds(
  current: DateRangeValue,
  minD: string,
  maxD: string
): DateRangeValue {
  if (current.preset !== 'custom') {
    return buildPresetRange(current.preset, minD, maxD);
  }
  const from = current.from < minD ? minD : current.from > maxD ? maxD : current.from;
  const to = current.to > maxD ? maxD : current.to < from ? from : current.to;
  return { ...current, from, to };
}

function loadMonthlyTargets(): Record<string, number> {
  try {
    const raw = localStorage.getItem(MONTHLY_TARGETS_KEY);
    return raw ? (JSON.parse(raw) as Record<string, number>) : {};
  } catch {
    return {};
  }
}

// Koreksi tahap funnel disimpan lokal supaya tetap ada walau kolom NocoDB belum dibuat.
function loadFunnelOverrides(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(FUNNEL_STORAGE_KEY) || '{}') as Record<string, string>;
  } catch {
    return {};
  }
}

function loadSavedTags(): Record<string, TagOverride> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

const NAV_ITEMS: {
  id: StudioSection;
  label: string;
  group: 'Core Studio' | 'Intelligence' | 'Sistem';
  subtitle: string;
  icon: React.FC<{ className?: string }>;
}[] = [
  {
    id: 'overview',
    label: 'Studio Overview',
    group: 'Core Studio',
    subtitle: 'Executive GMV, AI Brief & Funnel',
    icon: BarChart3,
  },
  {
    id: 'reels',
    label: 'Katalog Video Resmi',
    group: 'Core Studio',
    subtitle: 'Visual 9:16 Wall & Bottom 5',
    icon: Film,
  },
  {
    id: 'funnel',
    label: 'Performa Funnel',
    group: 'Core Studio',
    subtitle: 'TOFU, MOFU, BOFU & daftar video per tahap',
    icon: Target,
  },
  {
    id: 'pillars',
    label: 'Pillars & Products',
    group: 'Core Studio',
    subtitle: '6 Content Pillars & Top SKUs',
    icon: Layers,
  },
  {
    id: 'intelligence',
    label: 'Creative Library',
    group: 'Intelligence',
    subtitle: 'Hooks, Gaps & Winning Assets',
    icon: Sparkles,
  },
  {
    id: 'market',
    label: 'Referensi Market',
    group: 'Intelligence',
    subtitle: 'Kompetitor, influencer & referensi brief',
    icon: Globe,
  },
  {
    id: 'radar',
    label: 'Radar Kompetitor',
    group: 'Intelligence',
    subtitle: 'Deteksi video viral & anomali 30 hari (treg.to)',
    icon: Radar,
  },
  {
    id: 'status',
    label: 'Status Data',
    group: 'Sistem',
    subtitle: 'Sumber, cakupan metrik & kualitas data',
    icon: Activity,
  },
];

function formatShortDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
}

export function App() {
  const [payload, setPayload] = useState<RealDatasetPayload | null>(null);
  const [videos, setVideos] = useState<VideoRecord[]>([]);
  const [videoDailyMap, setVideoDailyMap] = useState<VideoDailyMap | null>(null);
  const [funnelOverrides, setFunnelOverrides] = useState<Record<string, string>>(loadFunnelOverrides);
  const [monthlyTargets, setMonthlyTargets] = useState<Record<string, number>>(loadMonthlyTargets);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [dbMode, setDbMode] = useState<'nocodb' | 'local'>('nocodb');
  const [syncNotice, setSyncNotice] = useState<string | null>(null);

  const router = useRouter();
  const searchParams = useSearchParams();
  const [dateRange, setDateRange] = useState<DateRangeValue>(() => {
    const p = searchParams.get('preset') as DatePresetId | null;
    const f = searchParams.get('from');
    const t = searchParams.get('to');
    const validPresets: DatePresetId[] = ['last_30', 'last_7', 'this_month', 'last_month', 'all', 'custom'];
    if (p && validPresets.includes(p) && f && t && /^\d{4}-\d{2}-\d{2}$/.test(f) && /^\d{4}-\d{2}-\d{2}$/.test(t)) {
      return p === 'custom' ? { preset: 'custom', from: f, to: t, label: `${f} – ${t}` } : buildPresetRange(p, f, t);
    }
    return loadSavedDateRange();
  });

  const handleDateRangeChange = (next: DateRangeValue) => {
    setDateRange(next);
    try {
      localStorage.setItem(DATE_RANGE_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
    const qs = new URLSearchParams(searchParams.toString());
    qs.set('preset', next.preset);
    qs.set('from', next.from);
    qs.set('to', next.to);
    router.replace(`/creative?${qs.toString()}`, { scroll: false });
  };

  const rawTab = searchParams.get('tab') as StudioSection | null;
  const activeSection: StudioSection =
    rawTab && NAV_ITEMS.some((n) => n.id === rawTab) ? rawTab : 'overview';
  const setActiveSection = (next: StudioSection) => {
    const qs = new URLSearchParams(searchParams.toString());
    if (next === 'overview') qs.delete('tab');
    else qs.set('tab', next);
    const q = qs.toString();
    router.push(q ? `/creative?${q}` : '/creative', { scroll: false });
  };
  const [selectedPillar, setSelectedPillar] = useState<ContentPillar | 'ALL'>('ALL');
  const [lastUpdated, setLastUpdated] = useState<string>('05 Dec 2026, 12:39 WIB');
  const [syncing, setSyncing] = useState(false);

  const [selectedVideoId, setSelectedVideoId] = useState<string | null>(null);
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);
  const [isCsvModalOpen, setIsCsvModalOpen] = useState(false);

  const applyDataset = useCallback((data: RealDatasetPayload, mode: 'nocodb' | 'local', dailyMap?: VideoDailyMap | null) => {
    const savedTags = mode === 'local' ? loadSavedTags() : {};
    const hydratedVideos =
      mode === 'local'
        ? data.videos.map((v) => (savedTags[v.id] ? { ...v, ...savedTags[v.id] } : v))
        : data.videos;
    setPayload(data);
    setVideos(hydratedVideos);
    if (dailyMap) setVideoDailyMap(dailyMap);
    setLastUpdated(data.meta.pulledAt);
    if (data.dailyPacing.length > 0) {
      const minD = data.dailyPacing[0].date;
      const maxD = data.dailyPacing[data.dailyPacing.length - 1].date;
      setDateRange((prev) => resolveDateRangeWithBounds(prev, minD, maxD));
    }
    setDbMode(mode);
    setLoadError(null);
  }, []);

  const fetchTargets = useCallback(() => {
    fetchMonthlyTargetsFromNocoDB()
      .then((remoteTargets) => {
        if (Object.keys(remoteTargets).length === 0) return;
        setMonthlyTargets((prev) => {
          const merged = { ...prev, ...remoteTargets };
          try {
            localStorage.setItem(MONTHLY_TARGETS_KEY, JSON.stringify(merged));
          } catch {
            // ignore
          }
          return merged;
        });
      })
      .catch(() => {});
  }, []);

  const fetchLiveDataset = useCallback(
    async (forceSync = false) => {
      const res = await fetch(`/api/creative/dataset${forceSync ? '?sync=1' : ''}`, {
        cache: 'no-store',
        signal: AbortSignal.timeout(forceSync ? 25000 : 12000),
      });
      if (!res.ok) throw new Error(`Live dataset ${res.status}`);
      const json = (await res.json()) as {
        payload: RealDatasetPayload;
        videoDailyMap?: VideoDailyMap;
        synced?: boolean;
      };
      applyDataset(json.payload, 'nocodb', json.videoDailyMap ?? null);
      fetchTargets();
      if (forceSync) {
        setSyncNotice(
          json.synced
            ? `Data & NocoDB disinkronkan s.d. ${json.payload.meta.periodEnd}`
            : `Data live dimuat s.d. ${json.payload.meta.periodEnd}`,
        );
      }
    },
    [applyDataset, fetchTargets],
  );

  const handleManualSync = useCallback(async () => {
    if (syncing) return;
    setSyncing(true);
    try {
      await fetchLiveDataset(true);
    } catch {
      setSyncNotice('Gagal sinkronisasi live; mencoba memuat ulang NocoDB...');
      try {
        const data = await fetchDatasetFromNocoDB();
        applyDataset(data, 'nocodb');
      } catch {
        setSyncNotice('Gagal menyinkronkan data terbaru');
      }
    } finally {
      setSyncing(false);
    }
  }, [syncing, fetchLiveDataset, applyDataset]);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve()
      .then(() => {
        if (!cancelled) setLoading(true);
        return fetchLiveDataset(false);
      })
      .catch(() => {
        fetch('/data/video-daily.json', { signal: AbortSignal.timeout(5000) })
          .then((res) => (res.ok ? (res.json() as Promise<VideoDailyMap>) : null))
          .then((m) => {
            if (!cancelled && m) setVideoDailyMap(m);
          })
          .catch(() => {});
        return fetchDatasetFromNocoDB()
          .then((data) => {
            if (cancelled) return;
            applyDataset(data, 'nocodb');
            fetchTargets();
          })
          .catch(() =>
            fetch('/data/scentplus-real-nov2026.json', { signal: AbortSignal.timeout(5000) })
              .then((res) => {
                if (!res.ok) throw new Error(`Gagal memuat dataset (${res.status})`);
                return res.json() as Promise<RealDatasetPayload>;
              })
              .then((data) => {
                if (cancelled) return;
                applyDataset(data, 'local');
              }),
          );
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : 'Gagal memuat data resmi @scentplus.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [fetchLiveDataset, applyDataset, fetchTargets]);

  const videosWithFunnel = useMemo(
    () =>
      videos.map((v) => {
        if (v.funnelSource === 'manual') return v;
        return funnelOverrides[v.id]
          ? { ...v, funnelTag: funnelOverrides[v.id], funnelSource: 'manual' as const, funnelReason: 'Dikoreksi tim' }
          : v;
      }),
    [videos, funnelOverrides]
  );

  const minDate = payload?.dailyPacing?.[0]?.date ?? payload?.meta.periodStart ?? '2026-11-01';
  const maxDate =
    payload?.dailyPacing?.[payload.dailyPacing.length - 1]?.date ??
    payload?.meta.periodEnd ??
    '2026-12-07';

  const availableDates = useMemo(
    () => new Set((payload?.dailyPacing ?? []).map((p) => p.date)),
    [payload?.dailyPacing]
  );

  const timeframe: TimeframeFilter = useMemo(() => {
    if (dateRange.from === dateRange.to && dateRange.to === maxDate) return 'daily';
    if (dateRange.preset === 'last_7') return 'weekly';
    if (dateRange.preset === 'this_month' && dateRange.from.slice(0, 7) === maxDate.slice(0, 7) && Number(maxDate.slice(8, 10)) <= 7) {
      return 'weekly';
    }
    return 'monthly';
  }, [dateRange, maxDate]);

  const filteredPacing: DailyPacingPoint[] = useMemo(() => {
    const pts = (payload?.dailyPacing ?? []).filter(
      (p) => p.date >= dateRange.from && p.date <= dateRange.to
    );
    if (pts.length === 0) return [];
    let cum = 0;
    let cumTarget = 0;
    return pts.map((p) => {
      const ym = p.date.slice(0, 7);
      const [year, month] = ym.split('-').map(Number);
      const daysInMonth = year && month ? new Date(year, month, 0).getDate() : 30;
      const monthTarget = monthlyTargets[ym] ?? DEFAULT_MONTHLY_TARGET;
      cum += p.dailyGmv;
      cumTarget += monthTarget / daysInMonth;
      return {
        ...p,
        cumulativeGmv: cum,
        targetPacing: Math.round(cumTarget),
      };
    });
  }, [payload?.dailyPacing, dateRange.from, dateRange.to, monthlyTargets]);

  const isPublishedFiltered =
    !videoDailyMap && dateRange.preset !== 'all' && timeframe === 'monthly';

  const timeframeVideos = useMemo(() => {
    if (dateRange.preset === 'all') {
      return filterVideosByTimeframe(videosWithFunnel, 'monthly');
    }
    if (videoDailyMap) {
      return videosWithFunnel
        .filter((v) => v.source === 'official_video')
        .map((v) => {
          const days = videoDailyMap[v.id];
          let views = 0;
          let productClicks = 0;
          let paidOrders = 0;
          let unitsSold = 0;
          let gmv = 0;
          if (days) {
            for (const [d, arr] of Object.entries(days)) {
              if (d >= dateRange.from && d <= dateRange.to) {
                views += arr[0] || 0;
                productClicks += arr[1] || 0;
                paidOrders += arr[2] || 0;
                unitsSold += arr[3] || 0;
                gmv += arr[4] || 0;
              }
            }
          }
          const publishedInRange =
            v.publishDate >= dateRange.from && v.publishDate <= dateRange.to;
          if (views === 0 && gmv === 0 && !publishedInRange) return null;
          return {
            ...v,
            views,
            productClicks,
            paidOrders,
            unitsSold,
            gmv,
          };
        })
        .filter((v): v is VideoRecord => v !== null);
    }
    const base = filterVideosByTimeframe(videosWithFunnel, timeframe);
    if (!isPublishedFiltered) return base;
    return base.filter(
      (v) => v.publishDate >= dateRange.from && v.publishDate <= dateRange.to
    );
  }, [
    videosWithFunnel,
    videoDailyMap,
    timeframe,
    isPublishedFiltered,
    dateRange.preset,
    dateRange.from,
    dateRange.to,
  ]);

  const enrichedAll = useMemo(() => enrichVideos(timeframeVideos), [timeframeVideos]);
  const enrichedFull = useMemo(
    () => (timeframe === 'monthly' ? enrichedAll : enrichVideos(videosWithFunnel)),
    [timeframe, enrichedAll, videosWithFunnel]
  );

  const filteredByPillar = useMemo(
    () =>
      selectedPillar === 'ALL'
        ? enrichedAll
        : enrichedAll.filter((v) => v.pillar === selectedPillar),
    [enrichedAll, selectedPillar]
  );

  const exactTotals: PeriodTotals | undefined = useMemo(() => {
    if (!payload) return undefined;
    if (dateRange.preset === 'all') return payload.totals.monthly;
    if (dateRange.preset === 'last_7') return payload.totals.weekly;
    if (dateRange.from === dateRange.to && dateRange.to === maxDate) return payload.totals.daily;
    if (filteredPacing.length === 0) return payload.totals[timeframe];

    const totalGmv = filteredPacing.reduce((a, p) => a + p.dailyGmv, 0);
    const totalViews = filteredPacing.reduce((a, p) => a + p.views, 0);
    const totalOrders = filteredPacing.reduce((a, p) => a + p.orders, 0);
    const base = payload.totals[timeframe];
    const ratio = base.totalViews > 0 ? totalViews / base.totalViews : 1;
    const publishedInPeriod = videosWithFunnel.filter(
      (v) => v.publishDate >= dateRange.from && v.publishDate <= dateRange.to
    ).length;

    return {
      totalGmv,
      totalViews,
      totalClicks: Math.round(base.totalClicks * ratio),
      totalOrders,
      totalUnits: Math.max(totalOrders, Math.round(base.totalUnits * ratio)),
      activeVideos: base.activeVideos,
      publishedInPeriod,
      salesGeneratingCount: Math.min(base.activeVideos, Math.round(base.salesGeneratingCount * Math.min(1.2, ratio))),
    };
  }, [payload, dateRange, maxDate, filteredPacing, timeframe, videosWithFunnel]);

  const rangeDaysCount = Math.max(1, filteredPacing.length);
  const activeMonthKey = dateRange.to.slice(0, 7);
  const rangeTarget = useMemo(() => {
    if (dateRange.preset === 'this_month' || dateRange.preset === 'last_month') {
      return monthlyTargets[dateRange.from.slice(0, 7)] ?? DEFAULT_MONTHLY_TARGET;
    }
    if (dateRange.preset === 'all') {
      const months = [...new Set(filteredPacing.map((p) => p.date.slice(0, 7)))];
      if (months.length > 0) {
        return months.reduce(
          (sum, ym) => sum + (monthlyTargets[ym] ?? DEFAULT_MONTHLY_TARGET),
          0
        );
      }
      return monthlyTargets[activeMonthKey] ?? DEFAULT_MONTHLY_TARGET;
    }
    if (dateRange.preset === 'last_30') {
      return monthlyTargets[activeMonthKey] ?? DEFAULT_MONTHLY_TARGET;
    }
    if (dateRange.preset === 'custom') {
      if (dateRange.from !== dateRange.to) {
        if (dateRange.from.slice(0, 7) === dateRange.to.slice(0, 7)) {
          return monthlyTargets[activeMonthKey] ?? DEFAULT_MONTHLY_TARGET;
        }
        const months = [...new Set(filteredPacing.map((p) => p.date.slice(0, 7)))];
        if (months.length > 0) {
          return months.reduce(
            (sum, ym) => sum + (monthlyTargets[ym] ?? DEFAULT_MONTHLY_TARGET),
            0
          );
        }
      }
    }
    const [year, month] = activeMonthKey.split('-').map(Number);
    const daysInMonth = year && month ? new Date(year, month, 0).getDate() : 30;
    const monthTarget = monthlyTargets[activeMonthKey] ?? DEFAULT_MONTHLY_TARGET;
    return Math.round((monthTarget / daysInMonth) * rangeDaysCount);
  }, [
    dateRange.preset,
    dateRange.from,
    dateRange.to,
    activeMonthKey,
    rangeDaysCount,
    filteredPacing,
    monthlyTargets,
  ]);

  const handleSaveMonthlyTarget = (ym: string, amount: number) => {
    const safeAmount = Math.max(1_000_000, Math.round(amount));
    const next = { ...monthlyTargets, [ym]: safeAmount };
    setMonthlyTargets(next);
    try {
      localStorage.setItem(MONTHLY_TARGETS_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
    if (dbMode === 'nocodb') {
      saveMonthlyTargetsToNocoDB(next)
        .then(() => {
          setSyncNotice(`Target ${ym} tersimpan & sinkron ke NocoDB`);
          setTimeout(() => setSyncNotice(null), 2600);
        })
        .catch(() => {
          setSyncNotice(`Target ${ym} tersimpan lokal (sinkron NocoDB tertunda)`);
          setTimeout(() => setSyncNotice(null), 3200);
        });
    } else {
      setSyncNotice(`Target ${ym} diperbarui ke Rp${safeAmount.toLocaleString('id-ID')}`);
      setTimeout(() => setSyncNotice(null), 2600);
    }
  };

  const summary = useMemo(
    () => computeExecutiveSummary(enrichedAll, timeframe, exactTotals, rangeTarget),
    [enrichedAll, timeframe, exactTotals, rangeTarget]
  );
  const pillars = useMemo(() => computePillarMetrics(enrichedAll), [enrichedAll]);
  const products = useMemo(
    () =>
      computeProductMetrics(
        enrichedAll,
        dateRange.preset === 'all' ? payload?.products : undefined,
        summary.gmvActual
      ),
    [enrichedAll, payload?.products, dateRange.preset, summary.gmvActual]
  );
  const hooks = useMemo(() => computeHookMetrics(enrichedAll), [enrichedAll]);
  const rangeYear = dateRange.to.slice(0, 4) || '2026';
  const rangeLabelText = `${dateRange.label} (${formatShortDate(dateRange.from)} – ${formatShortDate(dateRange.to)} ${rangeYear})`;
  const dailyInsight = useMemo(
    () => generateDailyAiInsight(enrichedAll, summary, pillars, products, hooks, timeframe, rangeLabelText),
    [enrichedAll, summary, pillars, products, hooks, timeframe, rangeLabelText]
  );

  const selectedVideo: EnrichedVideo | null = useMemo(
    () =>
      enrichedAll.find((v) => v.id === selectedVideoId) ??
      enrichedFull.find((v) => v.id === selectedVideoId) ??
      null,
    [enrichedAll, enrichedFull, selectedVideoId]
  );

  const selectedProduct: ProductMetrics | null = useMemo(
    () => products.find((p) => p.productId === selectedProductId) ?? null,
    [products, selectedProductId]
  );

  const handleSaveTagging = (videoId: string, updates: TagOverride) => {
    const target = videos.find((v) => v.id === videoId);
    setVideos((prev) => prev.map((v) => (v.id === videoId ? { ...v, ...updates } : v)));
    try {
      const saved = loadSavedTags();
      saved[videoId] = updates;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
    } catch {
      // ignore storage quota errors
    }
    if (dbMode === 'nocodb' && target?.nocoRecordId) {
      updateVideoTagInNocoDB(target.nocoRecordId, updates)
        .then(() => {
          setSyncNotice(`Tagging ${videoId.slice(-6)} tersimpan ke NocoDB`);
          setTimeout(() => setSyncNotice(null), 2600);
        })
        .catch(() => {
          setSyncNotice('Tersimpan lokal (sinkron NocoDB tertunda)');
          setTimeout(() => setSyncNotice(null), 3200);
        });
    }
    setLastUpdated(
      new Intl.DateTimeFormat('id-ID', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date()) + ' WIB'
    );
  };

  const handleChangeFunnelStage = (videoId: string, stage: string) => {
    const target = videos.find((v) => v.id === videoId);
    setVideos((prev) =>
      prev.map((v) =>
        v.id === videoId
          ? { ...v, funnelTag: stage, funnelSource: 'manual' as const, funnelReason: 'Dikoreksi tim' }
          : v
      )
    );
    const next = { ...funnelOverrides, [videoId]: stage };
    setFunnelOverrides(next);
    try {
      localStorage.setItem(FUNNEL_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
    if (dbMode === 'nocodb' && target?.nocoRecordId) {
      updateVideoFunnelInNocoDB(target.nocoRecordId, stage)
        .then(() => {
          setSyncNotice(`Tahap funnel ${videoId.slice(-6)} tersimpan ke NocoDB`);
          setTimeout(() => setSyncNotice(null), 2600);
        })
        .catch(() => {
          setSyncNotice('Tahap funnel tersimpan lokal (kolom NocoDB belum ada)');
          setTimeout(() => setSyncNotice(null), 3200);
        });
    }
  };

  const handleImportVideos = (newVideos: VideoRecord[]) => {
    setVideos((prev) => [...newVideos, ...prev]);
    if (dbMode === 'nocodb') {
      insertVideosToNocoDB(newVideos)
        .then(() => {
          setSyncNotice(`${newVideos.length} video tersimpan ke NocoDB`);
          setTimeout(() => setSyncNotice(null), 3000);
        })
        .catch(() => {});
    }
    setLastUpdated(
      new Intl.DateTimeFormat('id-ID', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date()) + ' WIB'
    );
  };

  const handleRefreshInsight = () => {
    setLastUpdated(
      new Intl.DateTimeFormat('id-ID', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date()) + ' WIB'
    );
  };

  const currentNav = NAV_ITEMS.find((n) => n.id === activeSection) ?? NAV_ITEMS[0];

  const periodScopeHint = videoDailyMap && dateRange.preset !== 'all'
    ? ' (metrik seluruh video aktif sesuai rentang tanggal)'
    : isPublishedFiltered
      ? ' (hanya video baru berdasarkan tanggal upload di rentang ini)'
      : timeframe === 'daily'
        ? ' (seluruh video aktif ditonton/terjual hari ini, termasuk video lama)'
        : timeframe === 'weekly'
          ? ' (seluruh video aktif 7 hari terakhir, termasuk video lama)'
          : '';

  const periodLabel = payload
    ? `${formatShortDate(dateRange.from)} – ${formatShortDate(dateRange.to)} ${rangeYear}${periodScopeHint}`
    : 'Memuat periode';

  return (
    <div className="bg-zinc-50 text-zinc-900 flex">
      {/* Main Content Shell (navigation integrated into Pusat Integrasi sidebar) */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Modern Sticky Top Bar */}
        <header className="sticky top-0 z-10 bg-white/95 backdrop-blur-xs border-b border-zinc-200">
          <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="min-w-0">
                <h1 className="text-xl font-bold tracking-tight text-zinc-900 truncate">
                  {currentNav.label}
                </h1>
                <p className="text-xs text-zinc-500 mt-0.5 truncate">
                  {syncNotice ?? `${currentNav.subtitle} • ${periodLabel}`}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <DateRangePicker
                value={dateRange}
                onChange={handleDateRangeChange}
                minDate={minDate}
                maxDate={maxDate}
                availableDates={availableDates}
              />

              <button
                type="button"
                onClick={handleManualSync}
                disabled={syncing || loading}
                title={`Terakhir diperbarui: ${lastUpdated}`}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-700 bg-white border border-zinc-200 hover:bg-zinc-50 rounded-lg transition-colors disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} aria-hidden="true" />
                {syncing ? 'Menyinkronkan...' : 'Sync Data'}
              </button>

              <button
                type="button"
                onClick={() => setIsCsvModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-lg transition-colors active:scale-[0.99]"
              >
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                Impor CSV
              </button>
            </div>
          </div>
        </header>

        {/* Main Scrollable Workspace */}
        <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
          {loading ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-5 h-52 bg-zinc-100 animate-pulse rounded-xl" />
              <div className="lg:col-span-7 grid grid-cols-2 gap-3.5">
                <div className="h-24 bg-zinc-100 animate-pulse rounded-xl" />
                <div className="h-24 bg-zinc-100 animate-pulse rounded-xl" />
                <div className="h-24 bg-zinc-100 animate-pulse rounded-xl" />
                <div className="h-24 bg-zinc-100 animate-pulse rounded-xl" />
              </div>
            </div>
          ) : loadError ? (
            <div className="bg-rose-50 border border-rose-200 rounded-xl p-5 flex items-start gap-3 text-rose-800">
              <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <h2 className="text-sm font-semibold">Gagal memuat dataset resmi @scentplus</h2>
                <p className="text-xs mt-1">{loadError}</p>
              </div>
            </div>
          ) : activeSection === 'overview' ? (
            <>
              <ExecutiveSection
                summary={summary}
                videos={enrichedAll}
                timeframe={timeframe}
                dailyPacing={filteredPacing}
                periodLabel={dateRange.label}
                monthlyTargets={monthlyTargets}
                activeMonthKey={activeMonthKey}
                onSaveMonthlyTarget={handleSaveMonthlyTarget}
              />

              <AiInsightSection
                insight={dailyInsight}
                onSelectVideo={(v) => setSelectedVideoId(v.id)}
                onRefreshInsight={handleRefreshInsight}
              />

              <FunnelSection
                summary={summary}
                videos={enrichedAll}
                onSelectVideo={(v) => setSelectedVideoId(v.id)}
              />
            </>
          ) : activeSection === 'reels' ? (
            <ContentRankingSection
              videos={filteredByPillar}
              totalActiveVideos={payload?.totals.monthly.activeVideos}
              selectedPillar={selectedPillar}
              onResetPillar={() => setSelectedPillar('ALL')}
              onSelectVideo={(v) => setSelectedVideoId(v.id)}
            />
          ) : activeSection === 'funnel' ? (
            <FunnelPerformanceSection
              videos={enrichedAll}
              onSelectVideo={(v) => setSelectedVideoId(v.id)}
              onSelectVideoById={(id) => setSelectedVideoId(id)}
              onChangeStage={handleChangeFunnelStage}
              allVideos={videosWithFunnel}
              asOfDate={payload?.meta.periodEnd ?? new Date().toISOString().slice(0, 10)}
            />
          ) : activeSection === 'status' ? (
            <StatusDataSection
              meta={payload?.meta}
              dbMode={dbMode}
              videos={videos}
              lastUpdated={lastUpdated}
            />
          ) : activeSection === 'market' ? (
            <MarketReferenceSection />
          ) : activeSection === 'radar' ? (
            <CompetitorRadarSection />
          ) : activeSection === 'pillars' ? (
            <>
              <PillarSection
                pillars={pillars}
                selectedPillar={selectedPillar}
                onSelectPillar={(p) => {
                  setSelectedPillar(p);
                  if (p !== 'ALL') setActiveSection('reels');
                }}
              />

              <TopProductsSection
                products={products}
                onSelectProduct={(p) => setSelectedProductId(p.productId)}
              />
            </>
          ) : (
            <>
              <WinningLibrarySection
                videos={enrichedAll}
                onSelectVideo={(v) => setSelectedVideoId(v.id)}
              />

              <HookIntelligenceSection hooks={hooks} />

              <CreativeGapSection
                gaps={dailyInsight.creativeGaps}
                videos={enrichedAll}
                products={products}
                onSelectVideo={(v) => setSelectedVideoId(v.id)}
                onSelectProduct={(p) => setSelectedProductId(p.productId)}
              />
            </>
          )}
        </main>

        {/* Minimal Clean Footer */}
        <footer className="border-t border-zinc-200 bg-white mt-8">
          <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-zinc-500">
            <span>Scentplus Creative Department • Official @scentplus TikTok Shop Open API</span>
            <span className="tabular-nums-mono font-mono text-[11px]">
              {(payload?.totals.monthly.activeVideos ?? videos.length).toLocaleString('id-ID')} video aktif ({videos.length} terindeks) • Target Bulanan Rp{(monthlyTargets[activeMonthKey] ?? DEFAULT_MONTHLY_TARGET).toLocaleString('id-ID')}
            </span>
          </div>
        </footer>
      </div>

      {/* Drawers & Modals */}
      <VideoDetailDrawer
        video={selectedVideo}
        onClose={() => setSelectedVideoId(null)}
        onSaveTagging={handleSaveTagging}
        onChangeFunnelStage={handleChangeFunnelStage}
      />

      <ProductDrilldownDrawer
        product={selectedProduct}
        onClose={() => setSelectedProductId(null)}
        onSelectVideo={(v) => setSelectedVideoId(v.id)}
      />

      <CsvImportModal
        isOpen={isCsvModalOpen}
        onClose={() => setIsCsvModalOpen(false)}
        onImportVideos={handleImportVideos}
      />
    </div>
  );
}

export default App;
