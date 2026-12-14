'use client';

import React, { useEffect, useState, useCallback, useRef } from 'react';
import {
  Database,
  Search,
  RefreshCw,
  MapPin,
  ShoppingBag,
  Copy,
  Check,
  MessageCircle,
  Download,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  SlidersHorizontal,
  RotateCcw,
  AlertCircle,
  CloudDownload,
  CheckCircle2,
  X,
  Fingerprint,
  ArrowUpRight,
  Layers,
  Building2,
  Users,
  TrendingUp,
  Filter,
  Repeat,
  CalendarClock,
  Server,
  BarChart3,
} from 'lucide-react';
import {
  MarketplaceCustomerRecord,
  TahunFilter,
  TierFilter,
  BuyerTypeFilter,
  LifecycleFilter,
  FrequencyFilter,
  SortOption,
  MASTER_DB_STATS,
  INDONESIA_PROVINCES,
  POPULAR_VARIANTS,
  MARKETPLACE_OPTIONS,
  FREQUENCY_OPTIONS,
  WacommerceSyncStatus,
  queryMarketplaceCustomers,
  fetchWacommerceSyncStatus,
  triggerWacommercePaidSync,
  getCustomerStatusTags,
  buildWaDraftMessage,
} from '../services/marketplaceService';
import {
  CdpOverviewResponse,
  CdpRefillRadarItem,
  RefillWindowFilter,
  RefillSortOption,
  MarketplaceOrderRow,
  Marketplace360Profile,
  fetchCdpOverview,
  fetchRefillRadar,
  fetchMarketplaceOrders,
  fetchMarketplaceProfile,
  triggerCdpSync,
} from '../services/cdpService';
import { Customer360Drawer } from './Customer360Drawer';
import { VerticalBarChart, DonutShareChart } from './DashboardCharts';
import { LiveChatIntent } from '../types';
import { formatCurrencyIDR, formatNumber, formatDateWIB } from '../utils/formatters';

interface MasterDatabaseModuleProps {
  onOpenInLiveChat?: (intent: LiveChatIntent) => void;
}

type ProfilingSubTab = 'customers' | 'analytics' | 'refill' | 'marketplace';

export const MasterDatabaseModule: React.FC<MasterDatabaseModuleProps> = ({
  onOpenInLiveChat,
}) => {
  // Unified 1-page sub-tab navigation
  const [activeSubTab, setActiveSubTab] = useState<ProfilingSubTab>('customers');
  // Server-side query state
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [tahun, setTahun] = useState<TahunFilter>('all');
  const [tier, setTier] = useState<TierFilter>('all');
  const [buyerType, setBuyerType] = useState<BuyerTypeFilter>('all');
  const [lifecycle, setLifecycle] = useState<LifecycleFilter>('all');
  const [frequency, setFrequency] = useState<FrequencyFilter>('all');
  const [freqMinInput, setFreqMinInput] = useState<string>('');
  const [freqMaxInput, setFreqMaxInput] = useState<string>('');
  const [debouncedFreqMin, setDebouncedFreqMin] = useState<number | undefined>(undefined);
  const [debouncedFreqMax, setDebouncedFreqMax] = useState<number | undefined>(undefined);
  const [marketplace, setMarketplace] = useState<string>('all');
  const [provinsi, setProvinsi] = useState<string>('all');
  const [varian, setVarian] = useState<string>('all');
  const [customVarian, setCustomVarian] = useState<string>('');
  const [sort, setSort] = useState<SortOption>('-Total Belanja Rp');
  const [page, setPage] = useState<number>(0);
  const [pageSize, setPageSize] = useState<number>(25);

  // Live response state
  const [records, setRecords] = useState<MarketplaceCustomerRecord[]>([]);
  const [totalRows, setTotalRows] = useState<number>(MASTER_DB_STATS.totalUniqueCustomers);
  const [syncedAt, setSyncedAt] = useState<string>('');
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Selection & UI helpers
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [copiedPhone, setCopiedPhone] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [showAdvancedFilters, setShowAdvancedFilters] = useState<boolean>(false);

  // WA Commerce PAID Auto-Sync state
  const [syncStatus, setSyncStatus] = useState<WacommerceSyncStatus | null>(null);
  const [isSyncingWa, setIsSyncingWa] = useState<boolean>(false);
  const [syncNotice, setSyncNotice] = useState<{
    tone: 'emerald' | 'rose';
    text: string;
  } | null>(null);

  // CDP Overview & Customer 360° Drawer state
  const [cdpOverview, setCdpOverview] = useState<CdpOverviewResponse | null>(null);
  const [selected360, setSelected360] = useState<{ phone: string; name: string } | null>(null);

  // Lazy-loaded Paginated Refill Radar state (only fetches when tab 'refill' is active)
  const [refillRows, setRefillRows] = useState<CdpRefillRadarItem[]>([]);
  const [refillTotalRows, setRefillTotalRows] = useState<number>(0);
  const [refillTodayWib, setRefillTodayWib] = useState<string>('');
  const [refillPage, setRefillPage] = useState<number>(0);
  const [refillPageSize, setRefillPageSize] = useState<number>(25);
  const [refillWindow, setRefillWindow] = useState<RefillWindowFilter>('all');
  const [refillSort, setRefillSort] = useState<RefillSortOption>('PredictedRefillDate');
  const [refillSearchInput, setRefillSearchInput] = useState<string>('');
  const [refillDebouncedQ, setRefillDebouncedQ] = useState<string>('');
  const [isLoadingRefill, setIsLoadingRefill] = useState<boolean>(false);
  const [isExportingRefill, setIsExportingRefill] = useState<boolean>(false);
  const [refillError, setRefillError] = useState<string | null>(null);
  const refillAbortRef = useRef<AbortController | null>(null);

  // Lazy-loaded Live Shopee & TikTok Orders (Lapis 1 — Read-Only from Pusat Integrasi)
  const [mpChannel, setMpChannel] = useState<'shopee' | 'tiktok'>('shopee');
  const [mpPeriod, setMpPeriod] = useState<
    'today' | 'yesterday' | '7d' | '14d' | '30d' | 'this_month' | 'last_month' | 'custom'
  >('7d');
  const [mpDateFrom, setMpDateFrom] = useState<string>(() => {
    const d = new Date(Date.now() + 7 * 3600 * 1000 - 7 * 86400 * 1000);
    return d.toISOString().slice(0, 10);
  });
  const [mpDateTo, setMpDateTo] = useState<string>(() => {
    return new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
  });
  const [mpStatus, setMpStatus] = useState<'paid' | 'completed' | 'all' | 'cancelled'>('paid');
  const [mpSearchInput, setMpSearchInput] = useState<string>('');
  const [mpDebouncedQ, setMpDebouncedQ] = useState<string>('');
  const [mpPage, setMpPage] = useState<number>(0);
  const [mpPageSize, setMpPageSize] = useState<number>(25);
  const [mpOrders, setMpOrders] = useState<MarketplaceOrderRow[]>([]);
  const [mpEstTotal, setMpEstTotal] = useState<number>(0);
  const [mpIsLastPage, setMpIsLastPage] = useState<boolean>(false);
  const [isLoadingMp, setIsLoadingMp] = useState<boolean>(false);
  const [mpError, setMpError] = useState<string | null>(null);
  const mpAbortRef = useRef<AbortController | null>(null);

  // Marketplace 360° Profile Drawer state (Shopee buyer_username / TikTok user_id)
  const [selectedMp360, setSelectedMp360] = useState<{
    channel: 'shopee' | 'tiktok';
    buyerId: string;
  } | null>(null);
  const [mpProfile, setMpProfile] = useState<Marketplace360Profile | null>(null);
  const [isLoadingMpProfile, setIsLoadingMpProfile] = useState<boolean>(false);
  const [mpProfileError, setMpProfileError] = useState<string | null>(null);

  const jumpToCustomerSegment = (preset: {
    tier?: TierFilter;
    buyerType?: BuyerTypeFilter;
    lifecycle?: LifecycleFilter;
    tahun?: TahunFilter;
  }) => {
    setTahun(preset.tahun ?? 'all');
    setTier(preset.tier ?? 'all');
    setBuyerType(preset.buyerType ?? 'all');
    setLifecycle(preset.lifecycle ?? 'all');
    setFrequency('all');
    setFreqMinInput('');
    setFreqMaxInput('');
    setDebouncedFreqMin(undefined);
    setDebouncedFreqMax(undefined);
    setMarketplace('all');
    setProvinsi('all');
    setVarian('all');
    setCustomVarian('');
    setSearchInput('');
    setDebouncedQuery('');
    setPage(0);
    setActiveSubTab('customers');
  };

  const liveTotalCustomers =
    syncStatus?.liveTotals?.totalCustomers || MASTER_DB_STATS.totalUniqueCustomers;
  const liveActive2026 =
    syncStatus?.liveTotals?.active2026 || MASTER_DB_STATS.active2026;

  const loadSyncStatus = useCallback(async () => {
    try {
      const [st, cdp] = await Promise.all([
        fetchWacommerceSyncStatus().catch(() => null),
        fetchCdpOverview().catch(() => null),
      ]);
      if (st?.ok) setSyncStatus(st);
      if (cdp?.ok) setCdpOverview(cdp);
    } catch {
      // Non-fatal background check
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetchWacommerceSyncStatus().catch(() => null),
      fetchCdpOverview().catch(() => null),
    ])
      .then(([st, cdp]) => {
        if (!active) return;
        if (st?.ok) setSyncStatus(st);
        if (cdp?.ok) setCdpOverview(cdp);
      })
      .catch(() => {
        // Non-fatal background check
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSyncWacommerce = async () => {
    setIsSyncingWa(true);
    setSyncNotice(null);
    try {
      const [res] = await Promise.all([
        triggerWacommercePaidSync(),
        triggerCdpSync().catch(() => null),
      ]);
      fetchCdpOverview()
        .then((cdp) => {
          if (cdp?.ok) setCdpOverview(cdp);
        })
        .catch(() => {});
      const newOrders = Number(res.newOrders || 0);
      const newCust = Number(res.newCustomers || 0);
      const updCust = Number(res.updatedCustomers || 0);

      if (newOrders > 0) {
        setSyncNotice({
          tone: 'emerald',
          text: `Sync WA Commerce (PAID) selesai! +${formatNumber(newOrders)} order baru masuk (+${formatNumber(newCust)} customer baru, ${formatNumber(updCust)} customer diperbarui).`,
        });
      } else {
        setSyncNotice({
          tone: 'emerald',
          text: 'Semua order PAID WA Commerce sudah up-to-date di Customer Profiling (0 order baru).',
        });
      }

      setSyncStatus((prev) => ({
        ok: true,
        configured: true,
        lastSyncAt: res.lastSyncAt || res.syncedAt || new Date().toISOString(),
        syncedOrderCount: Number(res.totalSyncedOrders ?? res.syncedOrderCount ?? prev?.syncedOrderCount ?? 0),
        lastSummary: prev?.lastSummary || null,
        liveTotals: res.liveTotals || prev?.liveTotals,
      }));
      await loadData();
    } catch (err: unknown) {
      setSyncNotice({
        tone: 'rose',
        text: err instanceof Error ? err.message : 'Gagal sinkronisasi WA Commerce.',
      });
    } finally {
      setIsSyncingWa(false);
    }
  };

  const abortRef = useRef<AbortController | null>(null);

  // Debounce search input (400ms)
  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
      setPage(0);
    }, 400);
    return () => clearTimeout(t);
  }, [searchInput]);

  // Debounce Marketplace Orders search (350ms)
  useEffect(() => {
    const t = setTimeout(() => {
      setMpDebouncedQ(mpSearchInput.trim());
      setMpPage(0);
    }, 350);
    return () => clearTimeout(t);
  }, [mpSearchInput]);

  const getMpDateRange = useCallback((): {
    days: number;
    dateFrom?: string;
    dateTo?: string;
    label: string;
  } => {
    const nowWib = new Date(Date.now() + 7 * 3600 * 1000);
    const fmt = (d: Date) => d.toISOString().slice(0, 10);
    const todayStr = fmt(nowWib);
    if (mpPeriod === 'today') {
      return { days: 1, dateFrom: todayStr, dateTo: todayStr, label: 'Hari Ini' };
    }
    if (mpPeriod === 'yesterday') {
      const y = fmt(new Date(nowWib.getTime() - 86400 * 1000));
      return { days: 2, dateFrom: y, dateTo: y, label: 'Kemarin' };
    }
    if (mpPeriod === 'this_month') {
      const first = `${todayStr.slice(0, 8)}01`;
      return { days: 31, dateFrom: first, dateTo: todayStr, label: 'Bulan Ini' };
    }
    if (mpPeriod === 'last_month') {
      const yr = nowWib.getUTCFullYear();
      const mo = nowWib.getUTCMonth(); // 0-indexed
      const prevStart = new Date(Date.UTC(mo === 0 ? yr - 1 : yr, mo === 0 ? 11 : mo - 1, 1));
      const prevEnd = new Date(Date.UTC(yr, mo, 0));
      return { days: 62, dateFrom: fmt(prevStart), dateTo: fmt(prevEnd), label: 'Bulan Lalu' };
    }
    if (mpPeriod === 'custom') {
      return {
        days: 90,
        dateFrom: mpDateFrom || undefined,
        dateTo: mpDateTo || undefined,
        label: `${mpDateFrom || '...'} s/d ${mpDateTo || '...'}`,
      };
    }
    const daysNum = mpPeriod === '30d' ? 30 : mpPeriod === '14d' ? 14 : 7;
    return { days: daysNum, label: `${daysNum} Hari Terakhir` };
  }, [mpPeriod, mpDateFrom, mpDateTo]);

  const loadMarketplaceOrders = useCallback(async () => {
    if (activeSubTab !== 'marketplace') return;
    if (mpAbortRef.current) mpAbortRef.current.abort();
    const controller = new AbortController();
    mpAbortRef.current = controller;

    const range = getMpDateRange();
    setIsLoadingMp(true);
    setMpError(null);
    try {
      const res = await fetchMarketplaceOrders(
        {
          channel: mpChannel,
          days: range.days,
          dateFrom: range.dateFrom,
          dateTo: range.dateTo,
          status: mpStatus,
          q: mpDebouncedQ,
          page: mpPage,
          pageSize: mpPageSize,
        },
        controller.signal
      );
      setMpOrders(res.records || []);
      setMpEstTotal(Number(res.estimatedTotal || 0));
      setMpIsLastPage(Boolean(res.isLastPage));
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setMpError(
        err instanceof Error ? err.message : 'Gagal memuat riwayat order Shopee/TikTok'
      );
    } finally {
      setIsLoadingMp(false);
    }
  }, [activeSubTab, mpChannel, getMpDateRange, mpStatus, mpDebouncedQ, mpPage, mpPageSize]);

  const [prevSelectedMp360, setPrevSelectedMp360] = useState(selectedMp360);
  if (prevSelectedMp360 !== selectedMp360) {
    setPrevSelectedMp360(selectedMp360);
    if (!selectedMp360) {
      setMpProfile(null);
      setMpProfileError(null);
      setIsLoadingMpProfile(false);
    } else {
      setIsLoadingMpProfile(true);
      setMpProfileError(null);
    }
  }

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) loadMarketplaceOrders();
    });
    return () => {
      active = false;
      if (mpAbortRef.current) mpAbortRef.current.abort();
    };
  }, [loadMarketplaceOrders]);

  useEffect(() => {
    if (!selectedMp360) return;
    const controller = new AbortController();
    fetchMarketplaceProfile(selectedMp360.channel, selectedMp360.buyerId, 90, controller.signal)
      .then((prof) => setMpProfile(prof))
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setMpProfileError(err instanceof Error ? err.message : 'Gagal memuat profil 360°');
      })
      .finally(() => setIsLoadingMpProfile(false));
    return () => controller.abort();
  }, [selectedMp360]);

  // Debounce Refill Radar search (350ms)
  useEffect(() => {
    const t = setTimeout(() => {
      setRefillDebouncedQ(refillSearchInput.trim());
      setRefillPage(0);
    }, 350);
    return () => clearTimeout(t);
  }, [refillSearchInput]);

  const loadRefillRadar = useCallback(async () => {
    if (activeSubTab !== 'refill') return;
    if (refillAbortRef.current) {
      refillAbortRef.current.abort();
    }
    const controller = new AbortController();
    refillAbortRef.current = controller;

    setIsLoadingRefill(true);
    setRefillError(null);
    try {
      const res = await fetchRefillRadar(
        {
          page: refillPage,
          pageSize: refillPageSize,
          window: refillWindow,
          sort: refillSort,
          q: refillDebouncedQ,
        },
        controller.signal
      );
      setRefillRows(res.records || []);
      setRefillTotalRows(Number(res.totalRows || 0));
      setRefillTodayWib(res.todayWib || '');
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setRefillError(err instanceof Error ? err.message : 'Gagal memuat data Refill Radar');
    } finally {
      setIsLoadingRefill(false);
    }
  }, [activeSubTab, refillPage, refillPageSize, refillWindow, refillSort, refillDebouncedQ]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) loadRefillRadar();
    });
    return () => {
      active = false;
      if (refillAbortRef.current) refillAbortRef.current.abort();
    };
  }, [loadRefillRadar]);

  const handleExportRefillCsv = async () => {
    setIsExportingRefill(true);
    try {
      const res = await fetchRefillRadar({
        page: 0,
        pageSize: 200,
        window: refillWindow,
        sort: refillSort,
        q: refillDebouncedQ,
      });
      const rows = res.records || [];
      if (rows.length === 0) return;
      const headers = [
        'Nama',
        'WhatsApp',
        'Varian',
        'OrderTerakhir',
        'EstHabisParfum',
        'NominalRp',
        'Qty',
        'Provinsi',
      ];
      const csvLines = [
        headers.join(','),
        ...rows.map((r) =>
          [
            `"${String(r.CustomerName || '').replace(/"/g, '""')}"`,
            r.CustomerPhone,
            `"${String(r.ItemsSummary || '').replace(/"/g, '""')}"`,
            r.OrderDate,
            r.PredictedRefillDate,
            r.TotalAmountRp || 0,
            r.TotalQty || 1,
            `"${String(r.ShippingProvince || '-').replace(/"/g, '""')}"`,
          ].join(',')
        ),
      ];
      const blob = new Blob(['\uFEFF' + csvLines.join('\n')], {
        type: 'text/csv;charset=utf-8;',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `refill_radar_${refillWindow}_${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setIsExportingRefill(false);
    }
  };

  // Debounce custom frequency range (350ms)
  useEffect(() => {
    const t = setTimeout(() => {
      const pMin = parseInt(freqMinInput.replace(/[^0-9]/g, ''), 10);
      const pMax = parseInt(freqMaxInput.replace(/[^0-9]/g, ''), 10);
      setDebouncedFreqMin(!isNaN(pMin) ? pMin : undefined);
      setDebouncedFreqMax(!isNaN(pMax) ? pMax : undefined);
      setPage(0);
    }, 350);
    return () => clearTimeout(t);
  }, [freqMinInput, freqMaxInput]);

  const effectiveVarian = customVarian.trim() ? customVarian.trim() : varian;

  const loadData = useCallback(async () => {
    if (abortRef.current) {
      abortRef.current.abort();
    }
    const controller = new AbortController();
    abortRef.current = controller;

    setIsLoading(true);
    setErrorMsg(null);
    try {
      const res = await queryMarketplaceCustomers(
        {
          page,
          pageSize,
          sort,
          tahun,
          tier,
          buyerType,
          lifecycle,
          frequency,
          minOrders: frequency === 'custom' ? debouncedFreqMin : undefined,
          maxOrders: frequency === 'custom' ? debouncedFreqMax : undefined,
          marketplace,
          provinsi,
          varian: effectiveVarian,
          q: debouncedQuery,
        },
        controller.signal
      );
      setRecords(res.records);
      setTotalRows(res.totalRows);
      setSyncedAt(res.syncedAt);
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal memuat data dari Master Database NocoDB'
      );
    } finally {
      setIsLoading(false);
    }
  }, [
    page,
    pageSize,
    sort,
    tahun,
    tier,
    buyerType,
    lifecycle,
    frequency,
    debouncedFreqMin,
    debouncedFreqMax,
    marketplace,
    provinsi,
    effectiveVarian,
    debouncedQuery,
  ]);

  useEffect(() => {
    loadData();
    return () => {
      if (abortRef.current) abortRef.current.abort();
    };
  }, [loadData]);

  const resetFilters = () => {
    setSearchInput('');
    setDebouncedQuery('');
    setTahun('all');
    setTier('all');
    setBuyerType('all');
    setLifecycle('all');
    setFrequency('all');
    setFreqMinInput('');
    setFreqMaxInput('');
    setDebouncedFreqMin(undefined);
    setDebouncedFreqMax(undefined);
    setMarketplace('all');
    setProvinsi('all');
    setVarian('all');
    setCustomVarian('');
    setSort('-Total Belanja Rp');
    setPage(0);
    setSelectedIds(new Set());
  };

  const hasActiveFilters =
    tahun !== 'all' ||
    tier !== 'all' ||
    buyerType !== 'all' ||
    lifecycle !== 'all' ||
    frequency !== 'all' ||
    marketplace !== 'all' ||
    provinsi !== 'all' ||
    effectiveVarian !== 'all' ||
    debouncedQuery !== '';

  const totalPages = Math.max(1, Math.ceil(totalRows / pageSize));
  const startRow = totalRows === 0 ? 0 : page * pageSize + 1;
  const endRow = Math.min((page + 1) * pageSize, totalRows);

  const toggleSelectAllOnPage = () => {
    const allSelected =
      records.length > 0 && records.every((r) => selectedIds.has(r.id));
    if (allSelected) {
      const next = new Set(selectedIds);
      records.forEach((r) => next.delete(r.id));
      setSelectedIds(next);
    } else {
      const next = new Set(selectedIds);
      records.forEach((r) => next.add(r.id));
      setSelectedIds(next);
    }
  };

  const toggleSelectRow = (id: number) => {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedIds(next);
  };

  const handleCopyPhone = (phone: string) => {
    navigator.clipboard.writeText(phone);
    setCopiedPhone(phone);
    setTimeout(() => setCopiedPhone(null), 1500);
  };

  const handleExportCsvBatch = async () => {
    setIsExporting(true);
    try {
      let rowsToExport: MarketplaceCustomerRecord[] = [];
      if (selectedIds.size > 0) {
        rowsToExport = records.filter((r) => selectedIds.has(r.id));
      } else {
        // Export up to 200 filtered rows (safe WA daily broadcast batch size)
        const res = await queryMarketplaceCustomers({
          page: 0,
          pageSize: 200,
          sort,
          tahun,
          tier,
          buyerType,
          lifecycle,
          frequency,
          minOrders: frequency === 'custom' ? debouncedFreqMin : undefined,
          maxOrders: frequency === 'custom' ? debouncedFreqMax : undefined,
          marketplace,
          provinsi,
          varian: effectiveVarian,
          q: debouncedQuery,
        });
        rowsToExport = res.records;
      }

      const headers = [
        'Nama Customer',
        'Kontak WhatsApp',
        'Provinsi',
        'Total Order',
        'Total Qty',
        'Total Belanja Rp',
        'Produk Favorit',
        'Sumber Marketplace',
        'Tahun Aktif',
        'Order Pertama',
        'Terakhir Belanja',
      ];
      const csvLines = [
        headers.join(','),
        ...rowsToExport.map((r) =>
          [
            `"${r.nama.replace(/"/g, '""')}"`,
            r.kontak,
            `"${r.provinsi.replace(/"/g, '""')}"`,
            r.totalOrder,
            r.totalQty,
            r.totalBelanjaRp,
            `"${r.produkFavorit.replace(/"/g, '""')}"`,
            `"${r.sumberMarketplace.replace(/"/g, '""')}"`,
            `"${r.tahunAktif.replace(/"/g, '""')}"`,
            r.orderPertama,
            r.terakhirBelanja,
          ].join(',')
        ),
      ];

      const blob = new Blob(['\uFEFF' + csvLines.join('\n')], {
        type: 'text/csv;charset=utf-8;',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `scentplus_broadcast_batch_${rowsToExport.length}_cust.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Unified Header + Structured 3-Tab Switcher */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
        <div className="px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 border border-emerald-200/80 text-[#127a60] flex items-center justify-center shrink-0">
              <Database className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold text-slate-900 tracking-tight">
                  CDP (Customer Data Platform)
                </h2>
                <span
                  className="inline-flex items-center gap-1.5 text-3xs px-2 py-0.5 rounded-full bg-emerald-50 text-[#127a60] font-semibold border border-emerald-200/80"
                  title={
                    syncStatus?.lastSyncAt
                      ? `Auto-Sync WA Commerce (PAID only) aktif tiap 15 menit · Terakhir cek: ${new Date(syncStatus.lastSyncAt).toLocaleString('id-ID')} · ${formatNumber(syncStatus.syncedOrderCount)} order PAID tersinkron`
                      : 'Auto-Sync WA Commerce (PAID only) aktif tiap 15 menit'
                  }
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                  <span>Auto-Sync PAID · 15m</span>
                </span>
                {syncStatus?.lastSyncAt && (
                  <span className="text-3xs text-slate-400 font-mono hidden sm:inline">
                    Sync{' '}
                    {new Date(syncStatus.lastSyncAt).toLocaleTimeString('id-ID', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}{' '}
                    WIB
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-0.5 truncate">
                {formatNumber(liveTotalCustomers)} customer unik (100% PAID) lintas marketplace &amp; WA Commerce · OneID Engine aktif.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleSyncWacommerce}
              disabled={isSyncingWa}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-[#127a60] border border-emerald-200 text-xs font-semibold transition disabled:opacity-60"
              title="Tarik order WA Commerce berstatus PAID terbaru dari API ke NocoDB sekarang (otomatis anti-duplikat)"
            >
              <CloudDownload className={`w-3.5 h-3.5 ${isSyncingWa ? 'animate-bounce' : ''}`} />
              <span>{isSyncingWa ? 'Sync...' : 'Sync WA & CDP'}</span>
            </button>

            {activeSubTab === 'customers' && (
              <button
                type="button"
                onClick={handleExportCsvBatch}
                disabled={isExporting || totalRows === 0}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#127a60] hover:bg-[#0D5C48] text-white text-xs font-semibold transition shadow-2xs disabled:opacity-50"
                title="Export maksimal 200 kontak terfilter per batch agar aman untuk broadcast WA"
              >
                <Download className="w-3.5 h-3.5" />
                <span>
                  {isExporting
                    ? 'Menyiapkan...'
                    : selectedIds.size > 0
                    ? `Export (${selectedIds.size})`
                    : 'Export CSV'}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                loadData();
                loadSyncStatus();
              }}
              disabled={isLoading}
              className="inline-flex items-center justify-center p-1.5 rounded-xl bg-white hover:bg-slate-50 text-slate-600 border border-slate-200 transition disabled:opacity-60"
              title={syncedAt ? `Refresh data (Terakhir: ${syncedAt})` : 'Refresh data'}
              aria-label="Refresh data"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#127a60] ${isLoading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Page-Level Structured Navigation Tabs */}
        <div className="px-4 border-t border-slate-100 bg-slate-50/50 flex items-center gap-1 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveSubTab('customers')}
            className={`inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-semibold border-b-2 whitespace-nowrap transition -mb-px ${
              activeSubTab === 'customers'
                ? 'border-[#127a60] text-[#127a60] bg-white/80'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Daftar Customer</span>
            <span className="text-3xs font-mono px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-600">
              {formatNumber(liveTotalCustomers)}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSubTab('analytics')}
            className={`inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-semibold border-b-2 whitespace-nowrap transition -mb-px ${
              activeSubTab === 'analytics'
                ? 'border-[#127a60] text-[#127a60] bg-white/80'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            <span>Analitik &amp; CDP</span>
            <span className="text-3xs font-semibold px-1.5 py-0.5 rounded-full bg-emerald-50 text-[#127a60] border border-emerald-200/70">
              OneID
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSubTab('refill')}
            className={`inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-semibold border-b-2 whitespace-nowrap transition -mb-px ${
              activeSubTab === 'refill'
                ? 'border-amber-600 text-amber-800 bg-white/80'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <CalendarClock className="w-3.5 h-3.5" />
            <span>Refill Radar (±14 hr)</span>
            {cdpOverview && cdpOverview.counts.refillRadarCount > 0 && (
              <span className="text-3xs font-mono font-bold px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-900">
                {formatNumber(cdpOverview.counts.refillRadarCount)}
              </span>
            )}
          </button>

          {/* Soft-deleted tab: Shopee & TikTok (Belum Ter-Track WA) — kode & API tetap aman jika ingin diaktifkan kembali */}
          {false && (
          <button
            type="button"
            onClick={() => setActiveSubTab('marketplace')}
            className={`inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-semibold border-b-2 whitespace-nowrap transition -mb-px ${
              activeSubTab === 'marketplace'
                ? 'border-orange-600 text-orange-700 bg-white/80'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <ShoppingBag className="w-3.5 h-3.5" />
            <span>Shopee &amp; TikTok (Belum Ter-Track WA)</span>
            <span className="text-3xs font-semibold px-1.5 py-0.5 rounded-full bg-orange-50 text-orange-700 border border-orange-200/80">
              Terpisah
            </span>
          </button>
          )}
        </div>
      </div>

      {syncNotice && (
        <div
          className={`rounded-xl px-3.5 py-2.5 border text-xs flex items-center justify-between gap-3 ${
            syncNotice.tone === 'emerald'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-center gap-2">
            {syncNotice.tone === 'emerald' ? (
              <CheckCircle2 className="w-4 h-4 text-[#127a60] shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span className="font-medium">{syncNotice.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setSyncNotice(null)}
            className="p-0.5 rounded hover:bg-black/5 transition shrink-0"
            aria-label="Tutup notifikasi"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* TAB 1: DAFTAR CUSTOMER */}
      {activeSubTab === 'customers' && (
        <>
          {/* R1 SalesPro + R5 Uxerflow Executive KPI Strip (1 Primary Solid + 3 Clean Surface Cards) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="bg-[#127a60] text-white rounded-2xl p-4 shadow-sm flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2">
                <span className="text-2xs font-semibold text-emerald-50/90">Total Customer Unik (OneID)</span>
                <div className="w-7 h-7 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                  <Users className="w-4 h-4 text-white" aria-hidden="true" />
                </div>
              </div>
              <div className="text-2xl font-bold tracking-tight tabular-nums mt-2">
                {formatNumber(liveTotalCustomers)}
              </div>
              <div className="text-3xs text-emerald-50/85 mt-1.5 pt-2 border-t border-white/15">
                100% PAID lintas Marketplace &amp; WA Commerce
              </div>
            </div>

            <div className="bg-white rounded-2xl p-4 border border-slate-200/80 flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2">
                <span className="text-2xs font-semibold text-slate-500">Aktif 2026 (WA Commerce)</span>
                <div className="w-7 h-7 rounded-xl bg-emerald-50 text-[#127a60] flex items-center justify-center shrink-0">
                  <TrendingUp className="w-4 h-4" aria-hidden="true" />
                </div>
              </div>
              <div className="text-xl font-bold text-slate-900 tracking-tight tabular-nums mt-2">
                {formatNumber(liveActive2026)}
              </div>
              <div className="text-3xs text-slate-500 mt-1.5 pt-2 border-t border-slate-100">
                Terhubung auto-sync WA Commerce setiap 15 menit
              </div>
            </div>

            <button
              type="button"
              onClick={() => setActiveSubTab('refill')}
              className="bg-white hover:border-amber-300 rounded-2xl p-4 border border-slate-200/80 flex flex-col justify-between text-left transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#127a60]"
            >
              <div className="flex items-center justify-between gap-2 w-full">
                <span className="text-2xs font-semibold text-slate-500">Siap Refill (±14 Hari)</span>
                <div className="w-7 h-7 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
                  <CalendarClock className="w-4 h-4" aria-hidden="true" />
                </div>
              </div>
              <div className="text-xl font-bold text-amber-800 tracking-tight tabular-nums mt-2">
                {cdpOverview ? formatNumber(cdpOverview.counts.refillRadarCount) : '...'}
              </div>
              <div className="text-3xs text-amber-700 font-semibold mt-1.5 pt-2 border-t border-slate-100 w-full">
                Buka daftar Refill Radar
              </div>
            </button>

            <div className="bg-white rounded-2xl p-4 border border-slate-200/80 flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2">
                <span className="text-2xs font-semibold text-slate-500">Hasil Filter Saat Ini</span>
                <div className="w-7 h-7 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                  <Filter className="w-4 h-4" aria-hidden="true" />
                </div>
              </div>
              <div className="text-xl font-bold text-slate-900 tracking-tight tabular-nums mt-2">
                {formatNumber(totalRows)}
              </div>
              <div className="text-3xs text-slate-500 mt-1.5 pt-2 border-t border-slate-100">
                {selectedIds.size > 0
                  ? `${formatNumber(selectedIds.size)} baris dipilih untuk aksi massal`
                  : 'Centang baris untuk export batch cepat'}
              </div>
            </div>
          </div>

          {/* Compact 1-Line Search + Sort + Collapsible Filter Bar */}
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
        <div className="p-3 flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Cari Nama customer atau No. WA (628...)..."
              className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-200 bg-slate-50/50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#127a60]/20 focus:border-[#127a60]"
            />
          </div>

          <select
            aria-label="Urutkan Data"
            value={sort}
            onChange={(e) => {
              setSort(e.target.value as SortOption);
              setPage(0);
            }}
            className="px-3 py-2 text-xs rounded-xl border border-slate-200 bg-white text-slate-700 font-medium focus:outline-none focus:ring-2 focus:ring-[#127a60]/20 focus:border-[#127a60]"
          >
            <option value="-Total Belanja Rp">Urut: Belanja Tertinggi</option>
            <option value="-Total Order">Urut: Order Terbanyak</option>
            <option value="-Terakhir Belanja">Urut: Terbaru Belanja</option>
            <option value="Terakhir Belanja">Urut: Terlama (Win-Back)</option>
            <option value="Nama Customer">Urut: Nama (A–Z)</option>
          </select>

          {(() => {
            const activeAdvCount = [
              tahun !== 'all',
              tier !== 'all',
              marketplace !== 'all',
              buyerType !== 'all',
              lifecycle !== 'all',
              frequency !== 'all',
              provinsi !== 'all',
              effectiveVarian !== 'all',
            ].filter(Boolean).length;

            return (
              <button
                type="button"
                onClick={() => setShowAdvancedFilters((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-semibold transition ${
                  showAdvancedFilters || activeAdvCount > 0
                    ? 'bg-emerald-50 text-[#127a60] border-emerald-200'
                    : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-200'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Filter Lanjutan</span>
                {activeAdvCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-[#127a60] text-white text-3xs font-mono font-bold">
                    {activeAdvCount}
                  </span>
                )}
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform ${
                    showAdvancedFilters ? 'rotate-180' : ''
                  }`}
                />
              </button>
            );
          })()}

          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              title="Reset semua filter"
              className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-500 hover:text-slate-800 hover:bg-slate-50 transition"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Reset</span>
            </button>
          )}
        </div>

        {/* Collapsible Advanced Filters Panel */}
        {showAdvancedFilters && (
          <div className="px-3 pb-3 pt-2.5 border-t border-slate-100 bg-slate-50/40 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            {/* Tahun Aktif */}
            <select
              aria-label="Filter Tahun Aktif"
              value={tahun}
              onChange={(e) => {
                setTahun(e.target.value as TahunFilter);
                setPage(0);
              }}
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 bg-white text-slate-700 font-medium focus:outline-none focus:ring-2 focus:ring-[#127a60]/20 focus:border-[#127a60]"
            >
              <option value="all">Tahun Aktif: Semua (2022–2026)</option>
              <optgroup label="Pernah Belanja di Tahun">
                <option value="2026">Tahun 2026 ({formatNumber(liveActive2026)})</option>
                <option value="2025">Tahun 2025 (22.631)</option>
                <option value="2024">Tahun 2024</option>
                <option value="2023">Tahun 2023 (89.001)</option>
                <option value="2022">Tahun 2022 (11.376)</option>
              </optgroup>
              <optgroup label="Khusus / Lintas Tahun">
                <option value="loyal">Loyal Multi-Tahun (8.980)</option>
                <option value="2025_only">Hanya Tahun 2025 Saja (19.726)</option>
                <option value="2024_only">Hanya Tahun 2024 Saja (224.287)</option>
                <option value="2023_only">Hanya Tahun 2023 Saja (83.877)</option>
                <option value="2022_only">Hanya Tahun 2022 Saja (10.095)</option>
              </optgroup>
            </select>

            {/* Tier Spender */}
            <select
              aria-label="Filter Tier Spender"
              value={tier}
              onChange={(e) => {
                setTier(e.target.value as TierFilter);
                setPage(0);
              }}
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 bg-white text-slate-700 font-medium focus:outline-none focus:ring-2 focus:ring-[#127a60]/20 focus:border-[#127a60]"
            >
              <option value="all">Tier Belanja: Semua</option>
              <option value="top">Top Spender (≥ Rp 5 Juta)</option>
              <option value="high">High Spender (Rp 3 – 5 Juta)</option>
              <option value="mid">Mid Spender (Rp 1 – 3 Juta)</option>
              <option value="repeat">Repeat Buyer (≥ 2 Order)</option>
              <option value="new_buyer">New Buyer (1 Order)</option>
              <option value="regular">Regular (&lt; Rp 1 Juta)</option>
            </select>

            {/* Marketplace / Channel */}
            <select
              aria-label="Filter Channel & Marketplace"
              value={marketplace}
              onChange={(e) => {
                setMarketplace(e.target.value);
                setPage(0);
              }}
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 bg-white text-slate-700 font-medium focus:outline-none focus:ring-2 focus:ring-[#127a60]/20 focus:border-[#127a60]"
            >
              <option value="all">Channel: Semua (Marketplace + WA)</option>
              <option value="__MARKETPLACE_ONLY__">Semua Marketplace (Non-WA)</option>
              {MARKETPLACE_OPTIONS.map((mp) => (
                <option key={mp} value={mp}>
                  {mp}
                </option>
              ))}
            </select>

            {/* Tipe Buyer */}
            <select
              aria-label="Filter Tipe Buyer"
              value={buyerType}
              onChange={(e) => {
                setBuyerType(e.target.value as BuyerTypeFilter);
                setPage(0);
              }}
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 bg-white text-slate-700 font-medium focus:outline-none focus:ring-2 focus:ring-[#127a60]/20 focus:border-[#127a60]"
            >
              <option value="all">Tipe Buyer: Semua (Retail + Reseller)</option>
              <option value="retail">B2C Retail (End-User &lt; 15 pcs/ord)</option>
              <option value="reseller">B2B Reseller (≥ 15 pcs/order)</option>
            </select>

            {/* Lifecycle Status */}
            <select
              aria-label="Filter Status Order Lifecycle"
              value={lifecycle}
              onChange={(e) => {
                setLifecycle(e.target.value as LifecycleFilter);
                setPage(0);
              }}
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 bg-white text-slate-700 font-medium focus:outline-none focus:ring-2 focus:ring-[#127a60]/20 focus:border-[#127a60]"
            >
              <option value="all">Lifecycle: Semua Status Order</option>
              <option value="new_buyer">New Buyer (1x Order)</option>
              <option value="repeat_buyer">Repeat Buyer (2–3x Order)</option>
              <option value="loyal_buyer">Loyal / Power Buyer (≥ 4x Order)</option>
            </select>

            {/* Frekuensi Order (Preset + Custom Min-Max) */}
            <div className="space-y-1.5">
              <select
                aria-label="Filter Frekuensi Order"
                value={frequency}
                onChange={(e) => {
                  setFrequency(e.target.value as FrequencyFilter);
                  setPage(0);
                }}
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 bg-white text-slate-700 font-medium focus:outline-none focus:ring-2 focus:ring-[#127a60]/20 focus:border-[#127a60]"
              >
                {FREQUENCY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              {frequency === 'custom' && (
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={freqMinInput}
                    onChange={(e) => setFreqMinInput(e.target.value.replace(/[^0-9]/g, ''))}
                    placeholder="Min order (cth: 2)"
                    className="w-full px-2.5 py-1.5 text-2xs font-mono rounded-lg border border-emerald-200 bg-emerald-50/40 text-slate-800 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-[#127a60]"
                  />
                  <input
                    type="text"
                    inputMode="numeric"
                    value={freqMaxInput}
                    onChange={(e) => setFreqMaxInput(e.target.value.replace(/[^0-9]/g, ''))}
                    placeholder="Max order (cth: 8)"
                    className="w-full px-2.5 py-1.5 text-2xs font-mono rounded-lg border border-emerald-200 bg-emerald-50/40 text-slate-800 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-[#127a60]"
                  />
                </div>
              )}
            </div>

            {/* Provinsi */}
            <select
              aria-label="Filter Provinsi"
              value={provinsi}
              onChange={(e) => {
                setProvinsi(e.target.value);
                setPage(0);
              }}
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 bg-white text-slate-700 font-medium focus:outline-none focus:ring-2 focus:ring-[#127a60]/20 focus:border-[#127a60]"
            >
              <option value="all">Provinsi: Semua (33 Provinsi)</option>
              <option value="__EMPTY__">Tanpa Provinsi / Belum Terisi</option>
              {INDONESIA_PROVINCES.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>

            {/* Varian Populer */}
            <select
              aria-label="Filter Varian Parfum"
              value={varian}
              onChange={(e) => {
                setVarian(e.target.value);
                setCustomVarian('');
                setPage(0);
              }}
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 bg-white text-slate-700 font-medium focus:outline-none focus:ring-2 focus:ring-[#127a60]/20 focus:border-[#127a60]"
            >
              <option value="all">Varian Parfum: Semua</option>
              {POPULAR_VARIANTS.map((v) => (
                <option key={v.value} value={v.value}>
                  {v.label}
                </option>
              ))}
            </select>

            {/* Custom SKU / Varian keyword */}
            <input
              type="text"
              value={customVarian}
              onChange={(e) => {
                setCustomVarian(e.target.value);
                if (e.target.value.trim()) setVarian('all');
                setPage(0);
              }}
              placeholder="Ketik SKU/Varian lain (cth: 100ML)"
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-[#127a60]/20 focus:border-[#127a60]"
            />
          </div>
        )}
      </div>

      {/* Error State */}
      {errorMsg && (
        <div className="bg-rose-50 border border-rose-200 text-rose-700 rounded-2xl p-3.5 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Data Table */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
        <div className="px-4 py-2.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 bg-slate-50/60">
          <div className="text-xs text-slate-600 font-medium">
            {isLoading ? (
              <span>Memuat data dari NocoDB...</span>
            ) : (
              <span>
                Menampilkan{' '}
                <strong className="text-slate-900 font-mono">
                  {formatNumber(startRow)}–{formatNumber(endRow)}
                </strong>{' '}
                dari{' '}
                <strong className="text-[#127a60] font-mono">
                  {formatNumber(totalRows)}
                </strong>{' '}
                customer cocok
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span>Baris per halaman:</span>
            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(0);
              }}
              className="px-2 py-1 rounded-lg border border-slate-200 bg-white text-slate-700 font-mono text-xs"
            >
              <option value={25}>25</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200/80 bg-slate-50/40 text-3xs uppercase tracking-wider text-slate-500 font-semibold">
                <th className="py-2.5 px-3 w-8">
                  <input
                    type="checkbox"
                    aria-label="Pilih semua di halaman ini"
                    checked={
                      records.length > 0 && records.every((r) => selectedIds.has(r.id))
                    }
                    onChange={toggleSelectAllOnPage}
                    className="rounded border-slate-300 text-[#127a60] focus:ring-[#127a60]"
                  />
                </th>
                <th className="py-2.5 px-3">Customer &amp; WhatsApp</th>
                <th className="py-2.5 px-3">Total Belanja &amp; Tier</th>
                <th className="py-2.5 px-3 text-center">Order / Qty</th>
                <th className="py-2.5 px-3">Produk Favorit</th>
                <th className="py-2.5 px-3">Channel &amp; Tahun</th>
                <th className="py-2.5 px-3">Provinsi</th>
                <th className="py-2.5 px-3">Terakhir Belanja</th>
                <th className="py-2.5 px-3 text-right">Aksi WA</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {isLoading && records.length === 0 ? (
                Array.from({ length: 8 }).map((_, i) => (
                  <tr key={i} className="animate-pulse">
                    <td colSpan={9} className="py-3.5 px-4">
                      <div className="h-4 bg-slate-100 rounded w-full" />
                    </td>
                  </tr>
                ))
              ) : records.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-slate-400">
                    Tidak ada customer yang cocok dengan filter ini.
                  </td>
                </tr>
              ) : (
                records.map((rec) => {
                  const statusTags = getCustomerStatusTags(rec);
                  const isLoyal =
                    rec.tahunAktif.includes('2024') && rec.tahunAktif.includes('2025');
                  return (
                    <tr
                      key={rec.id}
                      className={`hover:bg-slate-50/80 transition-colors ${
                        selectedIds.has(rec.id) ? 'bg-emerald-50/40' : ''
                      }`}
                    >
                      <td className="py-2.5 px-3">
                        <input
                          type="checkbox"
                          checked={selectedIds.has(rec.id)}
                          onChange={() => toggleSelectRow(rec.id)}
                          className="rounded border-slate-300 text-[#127a60] focus:ring-[#127a60]"
                        />
                      </td>
                      <td className="py-2.5 px-3">
                        <button
                          type="button"
                          onClick={() => setSelected360({ phone: rec.kontak, name: rec.nama })}
                          className="font-semibold text-slate-900 hover:text-[#127a60] hover:underline text-left truncate max-w-[180px] block transition"
                          title="Buka Profil Customer 360° (OneID, RFM, Riwayat Item & Refill)"
                        >
                          {rec.nama}
                        </button>
                        <div className="flex items-center gap-1.5 text-2xs text-slate-500 font-mono mt-0.5">
                          <span>{rec.kontak}</span>
                          <button
                            type="button"
                            onClick={() => handleCopyPhone(rec.kontak)}
                            className="text-slate-400 hover:text-[#127a60] transition"
                            title="Salin nomor WA"
                          >
                            {copiedPhone === rec.kontak ? (
                              <Check className="w-3 h-3 text-emerald-600" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                          </button>
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-bold text-slate-900 font-mono whitespace-nowrap">
                          {formatCurrencyIDR(rec.totalBelanjaRp)}
                        </div>
                        <div className="flex flex-wrap items-center gap-1 mt-0.5">
                          <span
                            className={`inline-block text-3xs px-1.5 py-0.5 rounded-md border font-semibold ${statusTags.spendTag.className}`}
                          >
                            {statusTags.spendTag.label}
                          </span>
                          <span
                            className={`inline-block text-3xs px-1.5 py-0.5 rounded-md border font-semibold ${statusTags.lifecycleTag.className}`}
                          >
                            {statusTags.lifecycleTag.label}
                          </span>
                          {statusTags.isReseller && (
                            <span
                              className={`inline-block text-3xs px-1.5 py-0.5 rounded-md border font-bold ${statusTags.buyerTag.className}`}
                            >
                              B2B Reseller
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono">
                        <span className="font-bold text-slate-900">{rec.totalOrder}x</span>
                        <span className="text-slate-400 text-2xs block">
                          {rec.totalQty} pcs
                        </span>
                      </td>
                      <td className="py-2.5 px-3">
                        <div
                          className="text-slate-700 font-medium truncate max-w-[200px]"
                          title={rec.produkFavorit}
                        >
                          {rec.produkFavorit || '-'}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-1 text-2xs font-medium text-slate-700">
                          <ShoppingBag className="w-3 h-3 text-slate-400 shrink-0" />
                          <span className="truncate max-w-[130px]">
                            {rec.sumberMarketplace || '-'}
                          </span>
                        </div>
                        <span
                          className={`inline-block mt-0.5 text-3xs px-1.5 py-0.5 rounded-md font-semibold ${
                            isLoyal
                              ? 'bg-sky-50 text-sky-700 border border-sky-200'
                              : rec.tahunAktif.includes('2025')
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {isLoyal ? '2024 & 2025' : rec.tahunAktif || '-'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-1 text-2xs text-slate-600">
                          <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                          <span className="truncate max-w-[120px]">
                            {rec.provinsi || '-'}
                          </span>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="text-slate-800 font-medium">
                          {formatDateWIB(rec.terakhirBelanja)}
                        </div>
                        {rec.orderPertama && rec.orderPertama !== rec.terakhirBelanja && (
                          <div className="text-3xs text-slate-400">
                            1st: {formatDateWIB(rec.orderPertama)}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setSelected360({ phone: rec.kontak, name: rec.nama })}
                            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-800 text-slate-700 hover:text-white border border-slate-200 text-2xs font-semibold transition"
                            title="Lihat Profil Customer 360° (OneID, RFM & Riwayat Detail)"
                          >
                            <Fingerprint className="w-3 h-3" />
                            <span>360°</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onOpenInLiveChat?.({
                                waId: rec.kontak,
                                name: rec.nama,
                                draftMessage: buildWaDraftMessage(rec),
                              })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-[#127a60] text-[#127a60] hover:text-white border border-emerald-200/80 text-2xs font-semibold transition"
                            title="Buka percakapan customer ini langsung di Live Chats & Inbox"
                          >
                            <MessageCircle className="w-3 h-3" />
                            <span>Live Chat</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Server-Side Pagination Footer */}
        <div className="px-4 py-3 border-t border-slate-100 bg-slate-50/50 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-500">
            Halaman <strong className="text-slate-900 font-mono">{page + 1}</strong> dari{' '}
            <strong className="text-slate-900 font-mono">{formatNumber(totalPages)}</strong>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={page === 0 || isLoading}
              onClick={() => setPage(0)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-40"
            >
              Awal
            </button>
            <button
              type="button"
              disabled={page === 0 || isLoading}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>Prev</span>
            </button>
            <button
              type="button"
              disabled={page + 1 >= totalPages || isLoading}
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <span>Next</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

          {/* R5 Uxerflow Floating Bulk Action Bar */}
          {selectedIds.size > 0 && (
            <div
              role="region"
              aria-label="Aksi massal customer terpilih"
              className="fixed bottom-5 left-1/2 -translate-x-1/2 z-40 bg-slate-900 text-white rounded-2xl shadow-xl border border-slate-700/80 px-4 py-2.5 flex items-center gap-3"
            >
              <span className="text-xs font-semibold tabular-nums">
                {formatNumber(selectedIds.size)} dipilih
              </span>
              <span className="w-px h-4 bg-slate-700" aria-hidden="true" />
              <button
                type="button"
                onClick={handleExportCsvBatch}
                disabled={isExporting}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#127a60] hover:bg-[#0D5C48] text-white text-xs font-semibold transition cursor-pointer disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{isExporting ? 'Menyiapkan...' : 'Export CSV'}</span>
              </button>
              <button
                type="button"
                onClick={() => setSelectedIds(new Set())}
                aria-label="Batalkan pilihan"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium transition cursor-pointer"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Batal</span>
              </button>
            </div>
          )}
        </>
      )}

      {/* TAB 2: ANALITIK & CDP */}
      {activeSubTab === 'analytics' && (
        <div className="space-y-4">
          {/* 4 Core CDP Engine Health Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-2xs">
              <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
                <span>OneID Golden Records</span>
                <Database className="w-4 h-4 text-[#127a60]" />
              </div>
              <div className="text-2xl font-bold text-slate-900 mt-1.5 font-mono">
                {cdpOverview ? formatNumber(cdpOverview.counts.goldenRecords) : '—'}
              </div>
              <div className="text-3xs text-slate-500 mt-1">100% PAID · Anti-duplikat nomor WA</div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-2xs">
              <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
                <span>Itemized Orders (CDP)</span>
                <ShoppingBag className="w-4 h-4 text-emerald-600" />
              </div>
              <div className="text-2xl font-bold text-[#127a60] mt-1.5 font-mono">
                {cdpOverview ? formatNumber(cdpOverview.counts.itemizedOrders) : '—'}
              </div>
              <div className="text-3xs text-slate-500 mt-1">Invoice rinci WA Commerce &amp; Firebase</div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-2xs">
              <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
                <span>SKU &amp; Scent Items</span>
                <Layers className="w-4 h-4 text-sky-600" />
              </div>
              <div className="text-2xl font-bold text-sky-700 mt-1.5 font-mono">
                {cdpOverview ? formatNumber(cdpOverview.counts.skuOrderItems) : '—'}
              </div>
              <div className="text-3xs text-slate-500 mt-1">Baris botol parfum &amp; keluarga aroma</div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-2xs">
              <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
                <span>Resolved Identities</span>
                <Fingerprint className="w-4 h-4 text-amber-600" />
              </div>
              <div className="text-2xl font-bold text-amber-700 mt-1.5 font-mono">
                {cdpOverview ? formatNumber(cdpOverview.counts.resolvedIdentities) : '—'}
              </div>
              <div className="text-3xs text-slate-500 mt-1">Simpul identitas lintas channel</div>
            </div>
          </div>

          {/* Visual Charts Row: Spend Tier Bar Chart + Lifecycle Donut Chart */}
          {cdpOverview?.spenderBreakdown && cdpOverview?.lifecycleBreakdown && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 space-y-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Grafik Jumlah Customer per Tier Belanja
                  </h3>
                  <p className="text-2xs text-slate-500 mt-0.5">
                    Perbandingan populasi Top, High, Mid, dan Regular Spender (CLV)
                  </p>
                </div>
                <VerticalBarChart
                  bars={[
                    {
                      label: 'Top ≥5Jt',
                      value: cdpOverview.spenderBreakdown.top.count,
                      color: '#d97706',
                    },
                    {
                      label: 'High 3-5Jt',
                      value: cdpOverview.spenderBreakdown.high.count,
                      color: '#0284c7',
                    },
                    {
                      label: 'Mid 1-3Jt',
                      value: cdpOverview.spenderBreakdown.mid.count,
                      color: '#127a60',
                    },
                    {
                      label: 'Regular',
                      value: cdpOverview.spenderBreakdown.regular.count,
                      color: '#64748b',
                    },
                  ]}
                />
              </div>

              <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 space-y-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Proporsi New Buyer vs Repeat Buyer
                  </h3>
                  <p className="text-2xs text-slate-500 mt-0.5">
                    Rasio retensi pembelian berulang dari seluruh Golden Records
                  </p>
                </div>
                <DonutShareChart
                  centerValue={formatNumber(cdpOverview.counts.goldenRecords)}
                  centerLabel="Total Customer"
                  slices={[
                    {
                      label: 'Repeat Buyer (≥ 2x)',
                      value: cdpOverview.lifecycleBreakdown.repeatBuyer.count,
                      color: '#127a60',
                    },
                    {
                      label: 'New Buyer (1x)',
                      value: cdpOverview.lifecycleBreakdown.newBuyer.count,
                      color: '#94a3b8',
                    },
                  ]}
                />
              </div>
            </div>
          )}

          {/* 2-Column Strategic Breakdown */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Left: Distribusi Spender (%) */}
            <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-2xs space-y-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Distribusi Spender (%)</h3>
                <p className="text-2xs text-slate-500">
                  Proporsi nilai belanja kumulatif (CLV) · Klik segmen untuk lihat daftar customer
                </p>
              </div>

              {cdpOverview?.spenderBreakdown ? (
                <div className="space-y-2.5">
                  {[
                    {
                      key: 'top' as TierFilter,
                      label: 'Top Spender',
                      range: '≥ Rp 5 Juta',
                      count: cdpOverview.spenderBreakdown.top.count,
                      pct: cdpOverview.spenderBreakdown.top.pct,
                      barClass: 'bg-amber-500',
                      badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
                    },
                    {
                      key: 'high' as TierFilter,
                      label: 'High Spender',
                      range: 'Rp 3 – 5 Juta',
                      count: cdpOverview.spenderBreakdown.high.count,
                      pct: cdpOverview.spenderBreakdown.high.pct,
                      barClass: 'bg-violet-500',
                      badgeClass: 'bg-violet-50 text-violet-800 border-violet-200',
                    },
                    {
                      key: 'mid' as TierFilter,
                      label: 'Mid Spender',
                      range: 'Rp 1 – 3 Juta',
                      count: cdpOverview.spenderBreakdown.mid.count,
                      pct: cdpOverview.spenderBreakdown.mid.pct,
                      barClass: 'bg-emerald-500',
                      badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
                    },
                    {
                      key: 'regular' as TierFilter,
                      label: 'Regular Buyer',
                      range: '< Rp 1 Juta',
                      count: cdpOverview.spenderBreakdown.regular.count,
                      pct: cdpOverview.spenderBreakdown.regular.pct,
                      barClass: 'bg-slate-400',
                      badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
                    },
                  ].map((row) => (
                    <button
                      key={row.key}
                      type="button"
                      onClick={() => jumpToCustomerSegment({ tier: row.key })}
                      className="w-full text-left p-2.5 rounded-xl border border-slate-200/70 hover:border-[#127a60]/50 hover:bg-slate-50/70 transition group"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`text-3xs px-2 py-0.5 rounded-md border font-semibold ${row.badgeClass}`}
                          >
                            {row.label}
                          </span>
                          <span className="text-2xs text-slate-500">{row.range}</span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-mono font-bold text-slate-900">
                            {formatNumber(row.count)}
                          </span>
                          <span className="font-mono text-2xs font-bold text-[#127a60] w-14 text-right">
                            {row.pct.toFixed(2)}%
                          </span>
                          <ArrowUpRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-[#127a60] transition" />
                        </div>
                      </div>
                      <div className="mt-2 h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${row.barClass}`}
                          style={{ width: `${Math.max(row.pct, row.count > 0 ? 1.5 : 0)}%` }}
                        />
                      </div>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="space-y-2.5 animate-pulse">
                  {[1, 2, 3, 4].map((i) => (
                    <div key={i} className="h-11 bg-slate-100 rounded-xl" />
                  ))}
                </div>
              )}
            </div>

            {/* Right: B2B Reseller vs B2C Retail + Lifecycle */}
            <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-2xs flex flex-col justify-between gap-4">
              <div className="space-y-2.5">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Segmen Tipe Buyer (B2B vs B2C)</h3>
                  <p className="text-2xs text-slate-500">
                    Pemisahan otomatis Reseller (≥ 15 pcs dalam 1 pesanan) dan konsumen Retail harian
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => jumpToCustomerSegment({ buyerType: 'reseller' })}
                    className="text-left p-3.5 rounded-xl border border-indigo-200/80 bg-indigo-50/40 hover:bg-indigo-50 transition group"
                  >
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-900">
                        <Building2 className="w-4 h-4 text-indigo-600" />
                        <span>B2B Reseller</span>
                      </span>
                      <ArrowUpRight className="w-3.5 h-3.5 text-indigo-400 group-hover:text-indigo-700 transition" />
                    </div>
                    <div className="flex items-baseline gap-2 mt-2">
                      <span className="text-xl font-bold font-mono text-indigo-900">
                        {formatNumber(cdpOverview?.buyerTypeBreakdown?.reseller.count || 0)}
                      </span>
                      <span className="text-2xs font-mono font-bold text-indigo-700">
                        {(cdpOverview?.buyerTypeBreakdown?.reseller.pct || 0).toFixed(2)}%
                      </span>
                    </div>
                    <div className="text-3xs text-indigo-700/80 mt-1">
                      Baru (1x):{' '}
                      <strong>
                        {formatNumber(cdpOverview?.buyerTypeBreakdown?.resellerNewBuyer || 0)}
                      </strong>{' '}
                      · Top Spender:{' '}
                      <strong>
                        {formatNumber(cdpOverview?.buyerTypeBreakdown?.resellerTopSpender || 0)}
                      </strong>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => jumpToCustomerSegment({ buyerType: 'retail' })}
                    className="text-left p-3.5 rounded-xl border border-slate-200/80 bg-slate-50/50 hover:bg-slate-100/70 transition group"
                  >
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
                        <Users className="w-4 h-4 text-[#127a60]" />
                        <span>B2C Retail</span>
                      </span>
                      <ArrowUpRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-[#127a60] transition" />
                    </div>
                    <div className="flex items-baseline gap-2 mt-2">
                      <span className="text-xl font-bold font-mono text-slate-900">
                        {formatNumber(cdpOverview?.buyerTypeBreakdown?.retail.count || 0)}
                      </span>
                      <span className="text-2xs font-mono font-bold text-[#127a60]">
                        {(cdpOverview?.buyerTypeBreakdown?.retail.pct || 0).toFixed(2)}%
                      </span>
                    </div>
                    <div className="text-3xs text-slate-500 mt-1">
                      Pembeli personal lintas Shopee, TikTok &amp; WA
                    </div>
                  </button>
                </div>
              </div>

              {cdpOverview?.lifecycleBreakdown && (
                <div className="pt-3 border-t border-slate-100 space-y-2.5">
                  <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                    <Repeat className="w-3.5 h-3.5 text-[#127a60]" />
                    <span>Lifecycle Pelanggan (New vs Repeat)</span>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => jumpToCustomerSegment({ lifecycle: 'new_buyer' })}
                      className="text-left px-3 py-2.5 rounded-xl border border-slate-200/80 hover:border-slate-300 bg-white transition flex items-center justify-between"
                    >
                      <div>
                        <div className="text-3xs text-slate-500 font-medium">New Buyer (1x)</div>
                        <div className="text-sm font-bold font-mono text-slate-900 mt-0.5">
                          {formatNumber(cdpOverview.lifecycleBreakdown.newBuyer.count)}
                        </div>
                      </div>
                      <span className="text-xs font-mono font-bold text-slate-600">
                        {cdpOverview.lifecycleBreakdown.newBuyer.pct.toFixed(1)}%
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => jumpToCustomerSegment({ lifecycle: 'repeat_buyer' })}
                      className="text-left px-3 py-2.5 rounded-xl border border-emerald-200/80 hover:border-[#127a60] bg-emerald-50/40 transition flex items-center justify-between"
                    >
                      <div>
                        <div className="text-3xs text-emerald-800 font-medium">Repeat Buyer (≥2x)</div>
                        <div className="text-sm font-bold font-mono text-[#127a60] mt-0.5">
                          {formatNumber(cdpOverview.lifecycleBreakdown.repeatBuyer.count)}
                        </div>
                      </div>
                      <span className="text-xs font-mono font-bold text-[#127a60]">
                        {cdpOverview.lifecycleBreakdown.repeatBuyer.pct.toFixed(1)}%
                      </span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Connected Data Pipelines Strip */}
          <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-2xs space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
              <Server className="w-4 h-4 text-[#127a60]" />
              <span>Status Sumber Data &amp; Pipeline CDP</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-2xs">
              <div className="p-3 rounded-xl border border-emerald-200/80 bg-emerald-50/40">
                <div className="flex items-center justify-between font-bold text-emerald-900">
                  <span>WA Commerce API (2026)</span>
                  <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-3xs">
                    Auto-Sync 15m
                  </span>
                </div>
                <p className="text-slate-600 mt-1">
                  {syncStatus?.syncedOrderCount
                    ? `${formatNumber(syncStatus.syncedOrderCount)} order PAID tersinkron`
                    : 'Sinkronisasi otomatis order PAID aktif'}
                  {syncStatus?.lastSyncAt
                    ? ` · Cek terakhir ${new Date(syncStatus.lastSyncAt).toLocaleTimeString('id-ID', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })} WIB`
                    : ''}
                </p>
              </div>

              <div className="p-3 rounded-xl border border-slate-200/80 bg-slate-50/60">
                <div className="flex items-center justify-between font-bold text-slate-800">
                  <span>Firebase Cirebon (2025–2026)</span>
                  <span className="px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 text-3xs">
                    Migrated
                  </span>
                </div>
                <p className="text-slate-600 mt-1">
                  905 order terkonfirmasi resi (AWB) masuk CDP · 5.511 arsip mentah tersimpan aman.
                </p>
              </div>

              <button
                type="button"
                onClick={() => setActiveSubTab('marketplace')}
                className="text-left p-3 rounded-xl border border-orange-200/80 bg-orange-50/40 hover:bg-orange-50 transition"
              >
                <div className="flex items-center justify-between font-bold text-slate-800">
                  <span>Marketplace (Shopee &amp; TikTok)</span>
                  <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-3xs">
                    Live Read-Only
                  </span>
                </div>
                <p className="text-slate-600 mt-1">
                  Terhubung ke Pusat Integrasi (843K Shopee + 1,1 Jt TikTok) · Klik untuk lihat riwayat &amp; 360° per akun →
                </p>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: REFILL RADAR (±14 HARI) — Server-Side Paginated & Lazy Loaded */}
      {activeSubTab === 'refill' && (
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 bg-amber-50/40">
            <div className="flex items-center gap-2">
              <CalendarClock className="w-4 h-4 text-amber-600" />
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Refill Radar (±14 Hari Prediksi Habis Parfum)
                </h3>
                <p className="text-2xs text-slate-500">
                  Prioritas customer yang estimasi botol parfumnya segera habis — siap disapa ulang via WA
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-2xs font-mono font-bold px-2.5 py-1 rounded-full bg-amber-100 text-amber-900 border border-amber-200">
                {formatNumber(
                  refillSearchInput || refillWindow !== 'all'
                    ? refillTotalRows
                    : cdpOverview?.counts.refillRadarCount ?? refillTotalRows
                )}{' '}
                order terdeteksi
              </span>
              <button
                type="button"
                onClick={handleExportRefillCsv}
                disabled={isExportingRefill || refillTotalRows === 0}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-2xs font-semibold transition disabled:opacity-40"
                title="Download 200 order teratas format siap import ke Broadcast Center"
              >
                <Download className="w-3.5 h-3.5 text-[#127a60]" />
                <span>{isExportingRefill ? 'Menyiapkan...' : 'Export CSV (200)'}</span>
              </button>
            </div>
          </div>

          {/* Search & Filter Toolbar */}
          <div className="p-3 border-b border-slate-100 bg-slate-50/40 flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={refillSearchInput}
                onChange={(e) => setRefillSearchInput(e.target.value)}
                placeholder="Cari nama, no. WA, atau varian parfum..."
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-xl border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-[#127a60]/20 focus:border-[#127a60]"
              />
            </div>

            <select
              aria-label="Filter Jendela Refill"
              value={refillWindow}
              onChange={(e) => {
                setRefillWindow(e.target.value as RefillWindowFilter);
                setRefillPage(0);
              }}
              className="px-3 py-1.5 text-xs rounded-xl border border-slate-200 bg-white text-slate-700 font-medium focus:outline-none focus:ring-2 focus:ring-[#127a60]/20 focus:border-[#127a60]"
            >
              <option value="all">Semua Jendela (±14 Hari)</option>
              <option value="upcoming">Segera Habis (0 – 14 Hari ke Depan)</option>
              <option value="overdue">Sudah Lewat (1 – 14 Hari Lalu)</option>
            </select>

            <select
              aria-label="Urutkan Refill Radar"
              value={refillSort}
              onChange={(e) => {
                setRefillSort(e.target.value as RefillSortOption);
                setRefillPage(0);
              }}
              className="px-3 py-1.5 text-xs rounded-xl border border-slate-200 bg-white text-slate-700 font-medium focus:outline-none focus:ring-2 focus:ring-[#127a60]/20 focus:border-[#127a60]"
            >
              <option value="PredictedRefillDate">Urut: Est. Habis Terdekat</option>
              <option value="-PredictedRefillDate">Urut: Est. Habis Terjauh</option>
              <option value="-OrderDate">Urut: Order Terbaru</option>
              <option value="-TotalAmountRp">Urut: Nominal Tertinggi</option>
            </select>

            <select
              aria-label="Jumlah Baris Refill"
              value={refillPageSize}
              onChange={(e) => {
                setRefillPageSize(Number(e.target.value));
                setRefillPage(0);
              }}
              className="px-2.5 py-1.5 text-xs rounded-xl border border-slate-200 bg-white text-slate-700 font-medium focus:outline-none focus:ring-2 focus:ring-[#127a60]/20 focus:border-[#127a60]"
            >
              <option value={25}>25 / hal</option>
              <option value={50}>50 / hal</option>
              <option value={100}>100 / hal</option>
            </select>

            <button
              type="button"
              onClick={loadRefillRadar}
              disabled={isLoadingRefill}
              className="p-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 transition disabled:opacity-50"
              title="Muat ulang Refill Radar"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoadingRefill ? 'animate-spin' : ''}`} />
            </button>
          </div>

          {refillError && (
            <div className="px-4 py-2.5 bg-rose-50 border-b border-rose-200 text-rose-700 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{refillError}</span>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200/80 bg-slate-50/50 text-3xs uppercase tracking-wider text-slate-500 font-semibold">
                  <th className="py-2.5 px-4">Customer &amp; WhatsApp</th>
                  <th className="py-2.5 px-4">Produk Terakhir</th>
                  <th className="py-2.5 px-4">Nominal Order</th>
                  <th className="py-2.5 px-4">Est. Habis Parfum</th>
                  <th className="py-2.5 px-4">Domisili</th>
                  <th className="py-2.5 px-4 text-right">Aksi Cepat</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {isLoadingRefill && refillRows.length === 0 ? (
                  Array.from({ length: 6 }).map((_, idx) => (
                    <tr key={idx} className="animate-pulse">
                      <td className="py-3 px-4">
                        <div className="h-3.5 w-32 bg-slate-200 rounded mb-1.5" />
                        <div className="h-3 w-24 bg-slate-100 rounded" />
                      </td>
                      <td className="py-3 px-4">
                        <div className="h-3.5 w-48 bg-slate-200 rounded mb-1.5" />
                        <div className="h-3 w-20 bg-slate-100 rounded" />
                      </td>
                      <td className="py-3 px-4">
                        <div className="h-3.5 w-20 bg-slate-200 rounded" />
                      </td>
                      <td className="py-3 px-4">
                        <div className="h-5 w-24 bg-slate-200 rounded" />
                      </td>
                      <td className="py-3 px-4">
                        <div className="h-3.5 w-20 bg-slate-100 rounded" />
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="h-7 w-28 bg-slate-200 rounded ml-auto" />
                      </td>
                    </tr>
                  ))
                ) : refillRows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-400">
                      Tidak ada order yang masuk jendela ±14 hari estimasi isi ulang untuk filter ini.
                    </td>
                  </tr>
                ) : (
                  refillRows.map((rf) => {
                    const isOverdue = refillTodayWib && rf.PredictedRefillDate < refillTodayWib;
                    const isToday = refillTodayWib && rf.PredictedRefillDate === refillTodayWib;
                    const dateBadgeCls = isToday
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : isOverdue
                        ? 'bg-rose-50 text-rose-700 border-rose-200'
                        : 'bg-amber-50 text-amber-800 border-amber-200';
                    return (
                      <tr key={rf.OrderId} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-2.5 px-4">
                          <button
                            type="button"
                            onClick={() =>
                              setSelected360({ phone: rf.CustomerPhone, name: rf.CustomerName })
                            }
                            className="font-semibold text-slate-900 hover:text-[#127a60] hover:underline text-left block"
                          >
                            {rf.CustomerName}
                          </button>
                          <div className="flex items-center gap-1.5 text-2xs text-slate-500 font-mono mt-0.5">
                            <span>{rf.CustomerPhone}</span>
                            <button
                              type="button"
                              onClick={() => handleCopyPhone(rf.CustomerPhone)}
                              className="text-slate-400 hover:text-[#127a60]"
                              title="Salin nomor WA"
                            >
                              {copiedPhone === rf.CustomerPhone ? (
                                <Check className="w-3 h-3 text-emerald-600" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                            </button>
                          </div>
                        </td>
                        <td className="py-2.5 px-4">
                          <div
                            className="text-slate-700 font-medium truncate max-w-[240px]"
                            title={rf.ItemsSummary}
                          >
                            {rf.ItemsSummary || '-'}
                          </div>
                          <div className="text-3xs text-slate-400">
                            Order: {formatDateWIB(rf.OrderDate)}
                          </div>
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <div className="font-mono font-bold text-slate-900">
                            {formatCurrencyIDR(rf.TotalAmountRp)}
                          </div>
                          {typeof rf.TotalQty === 'number' && rf.TotalQty > 0 && (
                            <div className="text-3xs text-slate-400 font-mono">{rf.TotalQty} pcs</div>
                          )}
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-2xs font-mono font-semibold ${dateBadgeCls}`}
                          >
                            <span>{formatDateWIB(rf.PredictedRefillDate)}</span>
                            {isToday && <span className="text-3xs font-sans font-bold">· Hari Ini</span>}
                            {isOverdue && <span className="text-3xs font-sans font-bold">· Lewat</span>}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 text-2xs text-slate-600">
                          {rf.ShippingProvince || '-'}
                        </td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setSelected360({ phone: rf.CustomerPhone, name: rf.CustomerName })
                              }
                              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-800 text-slate-700 hover:text-white border border-slate-200 text-2xs font-semibold transition"
                            >
                              <Fingerprint className="w-3 h-3" />
                              <span>360°</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onOpenInLiveChat?.({
                                  waId: rf.CustomerPhone,
                                  name: rf.CustomerName,
                                  draftMessage: `Halo Kak ${rf.CustomerName}, semoga parfum Scentplus (${rf.ItemsSummary || 'favorit Kakak'}) masih wangi ya! Kalau sudah mulai menipis, lagi ada promo restock spesial buat Kakak bulan ini. Mau saya kirimkan katalognya Kak?`,
                                })
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-[#127a60] text-[#127a60] hover:text-white border border-emerald-200/80 text-2xs font-semibold transition"
                            >
                              <MessageCircle className="w-3 h-3" />
                              <span>Sapa Refill</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination Footer */}
          {refillTotalRows > 0 && (() => {
            const totalRefillPages = Math.max(1, Math.ceil(refillTotalRows / refillPageSize));
            const startIdx = refillPage * refillPageSize + 1;
            const endIdx = Math.min((refillPage + 1) * refillPageSize, refillTotalRows);
            return (
              <div className="px-4 py-3 border-t border-slate-100 bg-slate-50/40 flex flex-wrap items-center justify-between gap-2 text-2xs text-slate-600">
                <div>
                  Menampilkan <strong className="font-mono text-slate-900">{formatNumber(startIdx)}–{formatNumber(endIdx)}</strong> dari{' '}
                  <strong className="font-mono text-slate-900">{formatNumber(refillTotalRows)}</strong> order refill
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={refillPage === 0 || isLoadingRefill}
                    onClick={() => setRefillPage((p) => Math.max(0, p - 1))}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 font-semibold disabled:opacity-40 transition"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    <span>Prev</span>
                  </button>
                  <span className="px-2 font-mono font-semibold text-slate-700">
                    Hal {refillPage + 1} / {totalRefillPages}
                  </span>
                  <button
                    type="button"
                    disabled={refillPage + 1 >= totalRefillPages || isLoadingRefill}
                    onClick={() => setRefillPage((p) => Math.min(totalRefillPages - 1, p + 1))}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 font-semibold disabled:opacity-40 transition"
                  >
                    <span>Next</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {/* TAB 4: RIWAYAT SHOPEE & TIKTOK (Lapis 1 — Multi-ID OneID Live Read-Only) */}
      {activeSubTab === 'marketplace' && (
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 bg-orange-50/40">
            <div className="flex items-center gap-2">
              <ShoppingBag className="w-4 h-4 text-orange-600" />
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Riwayat Pesanan Live Shopee &amp; TikTok Shop (CDP Lapis 1)
                </h3>
                <p className="text-2xs text-slate-500">
                  Read-only live dari Pusat Integrasi · Klik akun buyer / tombol 360° untuk lihat seluruh riwayat &amp; SKU akun tersebut
                </p>
              </div>
            </div>
            <div className="inline-flex items-center p-0.5 rounded-xl bg-white border border-slate-200 shadow-2xs">
              <button
                type="button"
                onClick={() => {
                  setMpChannel('shopee');
                  setMpPage(0);
                }}
                className={`px-3 py-1 rounded-lg text-2xs font-bold transition ${
                  mpChannel === 'shopee'
                    ? 'bg-orange-600 text-white shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Shopee
              </button>
              <button
                type="button"
                onClick={() => {
                  setMpChannel('tiktok');
                  setMpPage(0);
                }}
                className={`px-3 py-1 rounded-lg text-2xs font-bold transition ${
                  mpChannel === 'tiktok'
                    ? 'bg-slate-900 text-white shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                TikTok Shop
              </button>
            </div>
          </div>

          {/* Search & Filter Toolbar */}
          <div className="p-3 border-b border-slate-100 bg-slate-50/40 flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={mpSearchInput}
                onChange={(e) => setMpSearchInput(e.target.value)}
                placeholder={
                  mpChannel === 'shopee'
                    ? 'Cari Username Shopee, Order SN, atau No. Resi...'
                    : 'Cari Order ID TikTok atau No. Resi...'
                }
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-xl border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-orange-500/20 focus:border-orange-500"
              />
            </div>

            <select
              aria-label="Rentang Waktu Order Marketplace"
              value={mpPeriod}
              onChange={(e) => {
                setMpPeriod(
                  e.target.value as
                    | 'today'
                    | 'yesterday'
                    | '7d'
                    | '14d'
                    | '30d'
                    | 'this_month'
                    | 'last_month'
                    | 'custom'
                );
                setMpPage(0);
              }}
              className="px-3 py-1.5 text-xs rounded-xl border border-slate-200 bg-white text-slate-700 font-medium focus:outline-none focus:border-orange-500"
            >
              <option value="today">Hari Ini</option>
              <option value="yesterday">Kemarin</option>
              <option value="7d">7 Hari Terakhir</option>
              <option value="14d">14 Hari Terakhir</option>
              <option value="30d">30 Hari Terakhir</option>
              <option value="this_month">Bulan Ini (MTD)</option>
              <option value="last_month">Bulan Lalu</option>
              <option value="custom">Custom Tanggal...</option>
            </select>

            {mpPeriod === 'custom' && (
              <div className="flex items-center gap-1.5">
                <input
                  type="date"
                  aria-label="Dari Tanggal"
                  value={mpDateFrom}
                  onChange={(e) => {
                    setMpDateFrom(e.target.value);
                    setMpPage(0);
                  }}
                  className="px-2.5 py-1.5 text-xs font-mono rounded-xl border border-orange-200 bg-orange-50/30 text-slate-800 focus:bg-white focus:outline-none focus:border-orange-500"
                />
                <span className="text-2xs text-slate-400">s/d</span>
                <input
                  type="date"
                  aria-label="Sampai Tanggal"
                  value={mpDateTo}
                  onChange={(e) => {
                    setMpDateTo(e.target.value);
                    setMpPage(0);
                  }}
                  className="px-2.5 py-1.5 text-xs font-mono rounded-xl border border-orange-200 bg-orange-50/30 text-slate-800 focus:bg-white focus:outline-none focus:border-orange-500"
                />
              </div>
            )}

            <select
              aria-label="Filter Status Order Marketplace"
              value={mpStatus}
              onChange={(e) => {
                setMpStatus(e.target.value as 'paid' | 'completed' | 'all' | 'cancelled');
                setMpPage(0);
              }}
              className="px-3 py-1.5 text-xs rounded-xl border border-slate-200 bg-white text-slate-700 font-medium focus:outline-none focus:border-orange-500"
            >
              <option value="paid">Status: PAID / Valid</option>
              <option value="completed">Completed Saja</option>
              <option value="all">Semua Status</option>
              <option value="cancelled">Cancelled</option>
            </select>

            <select
              aria-label="Baris per Halaman Marketplace"
              value={mpPageSize}
              onChange={(e) => {
                setMpPageSize(Number(e.target.value));
                setMpPage(0);
              }}
              className="px-2.5 py-1.5 text-xs rounded-xl border border-slate-200 bg-white text-slate-700 font-medium"
            >
              <option value={25}>25 / hal</option>
              <option value={50}>50 / hal</option>
            </select>

            <button
              type="button"
              onClick={loadMarketplaceOrders}
              disabled={isLoadingMp}
              className="p-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 transition disabled:opacity-50"
              title="Refresh data order marketplace"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoadingMp ? 'animate-spin' : ''}`} />
            </button>
          </div>

          {mpError && (
            <div className="px-4 py-2.5 bg-rose-50 border-b border-rose-200 text-rose-700 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{mpError}</span>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[860px]">
              <thead>
                <tr className="border-b border-slate-200/80 bg-slate-50/50 text-3xs uppercase tracking-wider text-slate-500 font-semibold">
                  <th className="py-2.5 px-4">Order ID &amp; Tanggal</th>
                  <th className="py-2.5 px-3">Akun Buyer (OneID)</th>
                  <th className="py-2.5 px-3">Rincian SKU &amp; Varian</th>
                  <th className="py-2.5 px-3">Nominal &amp; Qty</th>
                  <th className="py-2.5 px-3">Resi &amp; Status</th>
                  <th className="py-2.5 px-4 text-right">Aksi 360°</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {isLoadingMp && mpOrders.length === 0 ? (
                  Array.from({ length: 6 }).map((_, idx) => (
                    <tr key={idx} className="animate-pulse">
                      <td className="py-3 px-4"><div className="h-3.5 w-32 bg-slate-200 rounded mb-1" /><div className="h-3 w-20 bg-slate-100 rounded" /></td>
                      <td className="py-3 px-3"><div className="h-3.5 w-28 bg-slate-200 rounded" /></td>
                      <td className="py-3 px-3"><div className="h-3.5 w-48 bg-slate-200 rounded" /></td>
                      <td className="py-3 px-3"><div className="h-3.5 w-20 bg-slate-200 rounded" /></td>
                      <td className="py-3 px-3"><div className="h-5 w-24 bg-slate-200 rounded" /></td>
                      <td className="py-3 px-4 text-right"><div className="h-7 w-16 bg-slate-200 rounded ml-auto" /></td>
                    </tr>
                  ))
                ) : mpOrders.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-400">
                      Tidak ada pesanan ditemukan untuk filter &amp; rentang waktu ini.
                    </td>
                  </tr>
                ) : (
                  mpOrders.map((ord) => {
                    const isCancelled = ord.status.includes('CANCEL') || ord.status === 'UNPAID';
                    const isDone = ord.status === 'COMPLETED' || ord.status === 'DELIVERED';
                    const statusCls = isCancelled
                      ? 'bg-rose-50 text-rose-700 border-rose-200'
                      : isDone
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-sky-50 text-sky-700 border-sky-200';
                    return (
                      <tr key={ord.orderId} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <div className="font-mono font-bold text-slate-900 text-2xs">{ord.orderId}</div>
                          <div className="text-3xs text-slate-400 font-mono">
                            {ord.orderDate ? formatDateWIB(ord.orderDate) : '-'}
                          </div>
                        </td>
                        <td className="py-2.5 px-3">
                          {ord.buyerId && ord.buyerId !== '-' ? (
                            <button
                              type="button"
                              onClick={() =>
                                setSelectedMp360({ channel: mpChannel, buyerId: ord.buyerId })
                              }
                              className="text-left group"
                            >
                              <div className="font-semibold text-slate-900 group-hover:text-orange-700 group-hover:underline font-mono text-2xs">
                                {ord.buyerId}
                              </div>
                              <div className="text-3xs text-slate-400 font-mono">{ord.oneId}</div>
                            </button>
                          ) : (
                            <span className="text-slate-400 text-2xs">-</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 max-w-[300px]">
                          {ord.items.length === 0 ? (
                            <span className="text-slate-400">-</span>
                          ) : (
                            <div className="space-y-0.5">
                              {ord.items.slice(0, 2).map((it, idx) => (
                                <div key={idx} className="text-2xs text-slate-700 truncate" title={`${it.qty}x ${it.name} (${it.variation})`}>
                                  <span className="font-mono font-bold text-slate-900">{it.qty}x</span>{' '}
                                  <span>{it.variation || it.name}</span>
                                </div>
                              ))}
                              {ord.items.length > 2 && (
                                <div className="text-3xs text-slate-400">
                                  +{ord.items.length - 2} SKU lainnya
                                </div>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <div className="font-mono font-bold text-slate-900">
                            {formatCurrencyIDR(ord.totalRp)}
                          </div>
                          <div className="text-3xs text-slate-400 font-mono">
                            {ord.qty} pcs · {ord.paymentMethod}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span className={`inline-flex px-2 py-0.5 rounded-full text-3xs font-bold border ${statusCls}`}>
                            {ord.status}
                          </span>
                          {ord.trackingNumber && (
                            <div className="text-3xs font-mono text-slate-400 mt-0.5">
                              Resi: {ord.trackingNumber}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            disabled={!ord.buyerId || ord.buyerId === '-'}
                            onClick={() =>
                              setSelectedMp360({ channel: mpChannel, buyerId: ord.buyerId })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-900 text-slate-700 hover:text-white border border-slate-200 text-2xs font-semibold transition disabled:opacity-40"
                          >
                            <Fingerprint className="w-3 h-3" />
                            <span>360°</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination Footer */}
          <div className="px-4 py-3 border-t border-slate-100 bg-slate-50/40 flex flex-wrap items-center justify-between gap-2 text-2xs text-slate-600">
            <div>
              Halaman <strong className="font-mono text-slate-900">{mpPage + 1}</strong> · Menampilkan{' '}
              <strong className="font-mono text-slate-900">{mpOrders.length}</strong> pesanan
              {mpEstTotal > 0 && (
                <span>
                  {' '}
                  (estimasi ~<strong className="font-mono text-slate-900">{formatNumber(mpEstTotal)}</strong> order pada periode {getMpDateRange().label})
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={mpPage === 0 || isLoadingMp}
                onClick={() => setMpPage((p) => Math.max(0, p - 1))}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 font-semibold disabled:opacity-40 transition"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Prev</span>
              </button>
              <button
                type="button"
                disabled={mpIsLastPage || isLoadingMp}
                onClick={() => setMpPage((p) => p + 1)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 font-semibold disabled:opacity-40 transition"
              >
                <span>Next</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Marketplace Account 360° Slide-Over Drawer (Shopee buyer_username / TikTok user_id) */}
      {selectedMp360 && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex justify-end"
          onClick={() => setSelectedMp360(null)}
        >
          <div
            className="bg-white w-full max-w-xl h-full shadow-2xl border-l border-slate-200 flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-100 bg-slate-50/70 flex items-center justify-between">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span
                    className={`px-2 py-0.5 rounded-md text-3xs font-bold ${
                      selectedMp360.channel === 'shopee'
                        ? 'bg-orange-100 text-orange-800'
                        : 'bg-slate-900 text-white'
                    }`}
                  >
                    {selectedMp360.channel === 'shopee' ? 'Shopee' : 'TikTok Shop'}
                  </span>
                  <span className="text-3xs font-mono text-slate-500">
                    {selectedMp360.channel === 'shopee' ? 'SHP' : 'TTK'}-{selectedMp360.buyerId}
                  </span>
                </div>
                <h3 className="text-base font-bold text-slate-900 font-mono mt-1 truncate">
                  {selectedMp360.buyerId}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedMp360(null)}
                className="p-1.5 rounded-lg hover:bg-slate-200/70 text-slate-500"
                aria-label="Tutup profil 360"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {isLoadingMpProfile ? (
                <div className="py-12 text-center text-xs text-slate-500 flex flex-col items-center gap-2">
                  <RefreshCw className="w-5 h-5 animate-spin text-orange-600" />
                  <span>Memuat riwayat pesanan 90 hari terakhir dari Pusat Integrasi...</span>
                </div>
              ) : mpProfileError ? (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs">
                  {mpProfileError}
                </div>
              ) : mpProfile ? (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div className="p-3 rounded-xl border border-slate-200/80 bg-slate-50/60">
                      <div className="text-3xs text-slate-500">Total Belanja (90h)</div>
                      <div className="text-sm font-bold font-mono text-slate-900 mt-0.5">
                        {formatCurrencyIDR(mpProfile.totalBelanjaRp)}
                      </div>
                    </div>
                    <div className="p-3 rounded-xl border border-slate-200/80 bg-slate-50/60">
                      <div className="text-3xs text-slate-500">Order Valid</div>
                      <div className="text-sm font-bold font-mono text-slate-900 mt-0.5">
                        {mpProfile.totalOrder}x · {mpProfile.totalQty} pcs
                      </div>
                    </div>
                    <div className="p-3 rounded-xl border border-slate-200/80 bg-slate-50/60">
                      <div className="text-3xs text-slate-500">Max / 1 Order</div>
                      <div className="text-sm font-bold font-mono text-slate-900 mt-0.5">
                        {mpProfile.maxSingleOrderQty} pcs
                      </div>
                    </div>
                    <div className="p-3 rounded-xl border border-amber-200/80 bg-amber-50/50">
                      <div className="text-3xs text-amber-800">Est. Habis Parfum</div>
                      <div className="text-sm font-bold font-mono text-amber-900 mt-0.5">
                        {mpProfile.predictedRefillDate ? formatDateWIB(mpProfile.predictedRefillDate) : '-'}
                      </div>
                    </div>
                  </div>

                  <div className="p-3 rounded-xl border border-slate-200/80 bg-white space-y-1 text-xs">
                    <div className="text-3xs font-bold uppercase tracking-wider text-slate-400">
                      Profil Aroma &amp; Produk Favorit
                    </div>
                    <div className="font-semibold text-slate-800">{mpProfile.favoriteProduct}</div>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {mpProfile.scentBreakdown.map((sc) => (
                        <span
                          key={sc.family}
                          className="px-2 py-0.5 rounded-full bg-emerald-50 text-[#127a60] border border-emerald-200 text-3xs font-semibold"
                        >
                          {sc.family} ({sc.qty} pcs)
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    <div className="text-xs font-bold text-slate-900">
                      Riwayat Invoice ({mpProfile.orders.length} pesanan dalam 90 hari terakhir)
                    </div>
                    {mpProfile.orders.map((ord) => (
                      <div
                        key={ord.orderId}
                        className="p-3 rounded-xl border border-slate-200/80 bg-slate-50/40 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2 text-2xs">
                          <span className="font-mono font-bold text-slate-900">{ord.orderId}</span>
                          <span className="font-mono text-slate-500">
                            {ord.orderDate ? formatDateWIB(ord.orderDate) : '-'} ·{' '}
                            <strong className="text-slate-800">{ord.status}</strong>
                          </span>
                        </div>
                        <div className="space-y-1">
                          {ord.items.map((it, idx) => (
                            <div
                              key={idx}
                              className="flex items-center justify-between gap-2 text-2xs bg-white px-2.5 py-1.5 rounded-lg border border-slate-100"
                            >
                              <div className="min-w-0">
                                <div className="font-semibold text-slate-800 truncate">
                                  {it.qty}x {it.variation || it.name}
                                </div>
                                {it.sku && (
                                  <div className="text-3xs font-mono text-slate-400">{it.sku}</div>
                                )}
                              </div>
                              <div className="font-mono font-semibold text-slate-700 shrink-0">
                                {formatCurrencyIDR(it.price)}
                              </div>
                            </div>
                          ))}
                        </div>
                        <div className="flex items-center justify-between text-3xs text-slate-500 pt-1 border-t border-slate-200/60">
                          <span>
                            {ord.paymentMethod}
                            {ord.trackingNumber ? ` · Resi: ${ord.trackingNumber}` : ''}
                          </span>
                          <span className="font-mono font-bold text-slate-900 text-2xs">
                            Total: {formatCurrencyIDR(ord.totalRp)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              ) : null}
            </div>
          </div>
        </div>
      )}

      {/* Customer 360° Unified CDP Drawer */}
      <Customer360Drawer
        phone={selected360?.phone || null}
        fallbackName={selected360?.name}
        onClose={() => setSelected360(null)}
        onOpenInLiveChat={onOpenInLiveChat}
        onBuyerTypeChanged={() => {
          loadData();
          loadSyncStatus();
        }}
      />
    </div>
  );
};
