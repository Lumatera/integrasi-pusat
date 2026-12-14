export interface MarketplaceCustomerRecord {
  id: number;
  nama: string;
  kontak: string;
  provinsi: string;
  totalOrder: number;
  totalQty: number;
  totalBelanjaRp: number;
  produkFavorit: string;
  sumberMarketplace: string;
  tahunAktif: string;
  orderPertama: string;
  terakhirBelanja: string;
  tipeBuyer?: string;
  terakhirBroadcast?: string;
}

export type BuyerTypeFilter = 'all' | 'retail' | 'reseller';
export type LifecycleFilter = 'all' | 'new_buyer' | 'repeat_buyer' | 'loyal_buyer';
export type FrequencyFilter =
  | 'all'
  | '1'
  | '2'
  | '3'
  | '2_3'
  | '4_5'
  | '5_plus'
  | '10_plus'
  | 'custom';
export type BroadcastStatusFilter = 'all' | 'never' | '7d' | '14d' | '30d' | 'blasted_only';

export const FREQUENCY_OPTIONS: { value: FrequencyFilter; label: string }[] = [
  { value: 'all', label: 'Frekuensi Order: Semua' },
  { value: '1', label: '1x Order (Baru Beli 1x)' },
  { value: '2', label: '2x Order' },
  { value: '3', label: '3x Order' },
  { value: '2_3', label: '2 – 3x Order (Repeat)' },
  { value: '4_5', label: '4 – 5x Order (Loyal)' },
  { value: '5_plus', label: '≥ 5x Order (Super Loyal)' },
  { value: '10_plus', label: '≥ 10x Order (VIP / Rutin)' },
  { value: 'custom', label: 'Custom Min – Max Order...' },
];

export type TahunFilter =
  | 'all'
  | 'loyal'
  | '2026'
  | '2025'
  | '2025_only'
  | '2024'
  | '2024_only'
  | '2023'
  | '2023_only'
  | '2022'
  | '2022_only';
export type TierFilter = 'all' | 'top' | 'high' | 'mid' | 'repeat' | 'new_buyer' | 'regular';
export type SortOption =
  | '-Total Belanja Rp'
  | '-Total Order'
  | '-Terakhir Belanja'
  | 'Terakhir Belanja'
  | 'Nama Customer';

export interface MarketplaceQueryParams {
  page: number;
  pageSize: number;
  sort: SortOption;
  tahun: TahunFilter;
  tier: TierFilter;
  marketplace: string;
  provinsi: string;
  varian: string;
  q: string;
  buyerType?: BuyerTypeFilter;
  lifecycle?: LifecycleFilter;
  frequency?: FrequencyFilter;
  minOrders?: number;
  maxOrders?: number;
  excludeBlasted?: BroadcastStatusFilter;
  offset?: number;
}

export interface MarketplaceQueryResult {
  records: MarketplaceCustomerRecord[];
  totalRows: number;
  isFirstPage: boolean;
  isLastPage: boolean;
  syncedAt: string;
}

interface RawMarketplaceRow {
  Id: number;
  ['Nama Customer']?: string;
  ['Kontak WhatsApp']?: string;
  ['Provinsi']?: string;
  ['Total Order']?: number | string;
  ['Total Qty']?: number | string;
  ['Total Belanja Rp']?: number | string;
  ['Produk Favorit']?: string;
  ['Sumber Marketplace']?: string;
  ['Tahun Aktif']?: string;
  ['Order Pertama']?: string;
  ['Terakhir Belanja']?: string;
  ['Tipe Buyer']?: string;
  ['Terakhir Broadcast']?: string;
}

export const MASTER_DB_STATS = {
  totalUniqueCustomers: 348688,
  topSpenders: 105,
  highSpenders: 194,
  midSpenders: 3952,
  loyalMultiYear: 8980,
  active2026: 2430,
  active2025: 22631,
  active2024: 232589,
  active2023: 89001,
  active2022: 11376,
  winBack2024: 229684,
  winBack2023: 83877,
  winBack2022: 10095,
};

export const INDONESIA_PROVINCES = [
  'DKI JAKARTA',
  'JAWA BARAT',
  'BANTEN',
  'JAWA TENGAH',
  'DI YOGYAKARTA',
  'JAWA TIMUR',
  'BALI',
  'SUMATERA UTARA',
  'SUMATERA BARAT',
  'SUMATERA SELATAN',
  'RIAU',
  'KEPULAUAN RIAU',
  'JAMBI',
  'BENGKULU',
  'LAMPUNG',
  'KEPULAUAN BANGKA BELITUNG',
  'ACEH',
  'KALIMANTAN BARAT',
  'KALIMANTAN TENGAH',
  'KALIMANTAN SELATAN',
  'KALIMANTAN TIMUR',
  'KALIMANTAN UTARA',
  'SULAWESI SELATAN',
  'SULAWESI UTARA',
  'SULAWESI TENGAH',
  'SULAWESI TENGGARA',
  'SULAWESI BARAT',
  'GORONTALO',
  'NUSA TENGGARA BARAT',
  'NUSA TENGGARA TIMUR',
  'MALUKU',
  'MALUKU UTARA',
  'PAPUA',
];

export const POPULAR_VARIANTS = [
  { value: 'HRNY', label: 'H12NY / HRNY Series' },
  { value: 'PRO-PLAYER', label: 'Pro Player Series' },
  { value: 'DOM', label: 'Dominance (DOM)' },
  { value: 'ELITE', label: 'Elite Series' },
  { value: 'MR-CRUSH', label: 'Mr Crush Series' },
  { value: '925', label: '925 Series' },
  { value: 'STAY', label: 'Staycation / Stay' },
  { value: 'TKYO', label: 'Tokyo Series' },
  { value: 'SID-EFF', label: 'Side Effect' },
];

export const MARKETPLACE_OPTIONS = [
  'WA Commerce',
  'Shopee',
  'TikTok',
  'Tokopedia',
  'Lazada',
  'Website',
  'Shopify',
];

function mapRow(r: RawMarketplaceRow): MarketplaceCustomerRecord {
  return {
    id: r.Id,
    nama: (r['Nama Customer'] || '-').trim(),
    kontak: (r['Kontak WhatsApp'] || '').trim(),
    provinsi: (r['Provinsi'] || '').trim(),
    totalOrder: Number(r['Total Order']) || 0,
    totalQty: Number(r['Total Qty']) || 0,
    totalBelanjaRp: Number(r['Total Belanja Rp']) || 0,
    produkFavorit: (r['Produk Favorit'] || '').trim(),
    sumberMarketplace: (r['Sumber Marketplace'] || '').trim(),
    tahunAktif: (r['Tahun Aktif'] || '').trim(),
    orderPertama: (r['Order Pertama'] || '').trim(),
    terakhirBelanja: (r['Terakhir Belanja'] || '').trim(),
    tipeBuyer: (r['Tipe Buyer'] || '').trim(),
    terakhirBroadcast: (r['Terakhir Broadcast'] || '').trim(),
  };
}

export async function queryMarketplaceCustomers(
  params: MarketplaceQueryParams,
  signal?: AbortSignal
): Promise<MarketplaceQueryResult> {
  const qs = new URLSearchParams();
  qs.set('limit', String(params.pageSize));
  const effectiveOffset =
    typeof params.offset === 'number' && params.offset >= 0
      ? params.offset
      : params.page * params.pageSize;
  qs.set('offset', String(effectiveOffset));
  qs.set('sort', params.sort);
  if (params.tahun !== 'all') qs.set('tahun', params.tahun);
  if (params.tier !== 'all') qs.set('tier', params.tier);
  if (params.buyerType && params.buyerType !== 'all') qs.set('buyerType', params.buyerType);
  if (params.lifecycle && params.lifecycle !== 'all') qs.set('lifecycle', params.lifecycle);
  if (params.frequency && params.frequency !== 'all') {
    qs.set('frequency', params.frequency);
    if (params.frequency === 'custom') {
      if (typeof params.minOrders === 'number' && !isNaN(params.minOrders)) {
        qs.set('minOrders', String(params.minOrders));
      }
      if (typeof params.maxOrders === 'number' && !isNaN(params.maxOrders)) {
        qs.set('maxOrders', String(params.maxOrders));
      }
    }
  }
  if (params.excludeBlasted && params.excludeBlasted !== 'all') {
    qs.set('excludeBlasted', params.excludeBlasted);
  }
  if (params.marketplace !== 'all') qs.set('marketplace', params.marketplace);
  if (params.provinsi !== 'all') qs.set('provinsi', params.provinsi);
  if (params.varian.trim() && params.varian !== 'all') qs.set('varian', params.varian.trim());
  if (params.q.trim()) qs.set('q', params.q.trim());

  const res = await fetch(`/api/nocodb/marketplace?${qs.toString()}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });

  if (!res.ok) {
    throw new Error(`Master Database API error (HTTP ${res.status})`);
  }

  const data = await res.json();
  const list: RawMarketplaceRow[] = Array.isArray(data.list) ? data.list : [];
  const totalRows: number =
    typeof data.pageInfo?.totalRows === 'number' ? data.pageInfo.totalRows : list.length;

  return {
    records: list.map(mapRow),
    totalRows,
    isFirstPage: Boolean(data.pageInfo?.isFirstPage ?? params.page === 0),
    isLastPage: Boolean(
      data.pageInfo?.isLastPage ?? (params.page + 1) * params.pageSize >= totalRows
    ),
    syncedAt: new Date().toLocaleTimeString('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }),
  };
}

export function getSpendTierBadge(spend: number, orders: number): {
  label: string;
  className: string;
} {
  if (spend >= 5000000) {
    return {
      label: 'Top Spender',
      className: 'bg-amber-50 text-amber-800 border-amber-200',
    };
  }
  if (spend >= 3000000) {
    return {
      label: 'High Spender',
      className: 'bg-violet-50 text-violet-700 border-violet-200',
    };
  }
  if (spend >= 1000000) {
    return {
      label: 'Mid Spender',
      className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    };
  }
  if (orders >= 2) {
    return {
      label: 'Repeat Buyer',
      className: 'bg-sky-50 text-sky-700 border-sky-200',
    };
  }
  return {
    label: 'Regular',
    className: 'bg-slate-100 text-slate-600 border-slate-200',
  };
}

export function getCustomerStatusTags(rec: MarketplaceCustomerRecord): {
  isReseller: boolean;
  buyerTag: { label: string; className: string };
  lifecycleTag: { label: string; className: string };
  spendTag: { label: string; className: string };
} {
  const avgQty = rec.totalOrder > 0 ? rec.totalQty / rec.totalOrder : 0;
  const isReseller =
    (rec.tipeBuyer || '').toLowerCase() === 'reseller' || avgQty >= 15;

  const buyerTag = isReseller
    ? {
        label: 'B2B Reseller',
        className: 'bg-indigo-50 text-indigo-700 border-indigo-200',
      }
    : {
        label: 'B2C Retail',
        className: 'bg-slate-50 text-slate-600 border-slate-200',
      };

  const isMultiYear = rec.tahunAktif.includes(',');
  const lifecycleTag =
    rec.totalOrder >= 4 || isMultiYear
      ? {
          label: 'Loyal',
          className: 'bg-teal-50 text-teal-800 border-teal-200',
        }
      : rec.totalOrder >= 2
      ? {
          label: 'Repeat Buyer',
          className: 'bg-sky-50 text-sky-700 border-sky-200',
        }
      : {
          label: 'New Buyer',
          className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
        };

  const spendTag =
    rec.totalBelanjaRp >= 5000000
      ? {
          label: 'Top Spender',
          className: 'bg-amber-50 text-amber-800 border-amber-200',
        }
      : rec.totalBelanjaRp >= 3000000
      ? {
          label: 'High Spender',
          className: 'bg-violet-50 text-violet-700 border-violet-200',
        }
      : rec.totalBelanjaRp >= 1000000
      ? {
          label: 'Mid Spender',
          className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
        }
      : {
          label: 'Regular',
          className: 'bg-slate-100 text-slate-600 border-slate-200',
        };

  return { isReseller, buyerTag, lifecycleTag, spendTag };
}

export function buildWaDraftMessage(rec: MarketplaceCustomerRecord): string {
  const firstName = rec.nama.split(' ')[0] || 'Kak';
  const prodText = rec.produkFavorit ? ` varian *${rec.produkFavorit}*` : '';
  return `Halo Kak ${firstName}, terima kasih sudah pernah order Scentplus${prodText}! Khusus untuk pelanggan setia kami, ada promo spesial & bundling terbaru minggu ini. Boleh kami kirimkan katalog promonya, Kak?`;
}

export interface WacommerceSyncStatus {
  ok: boolean;
  configured: boolean;
  lastSyncAt: string | null;
  syncedOrderCount: number;
  lastSummary?: {
    source?: string;
    newOrders?: number;
    newCustomers?: number;
    updatedCustomers?: number;
    totalSyncedOrders?: number;
    syncedAt?: string;
  } | null;
  liveTotals?: {
    totalCustomers: number;
    active2026: number;
  };
}

export interface WacommerceSyncResult {
  ok: boolean;
  skipped?: boolean;
  reason?: string;
  newOrders?: number;
  newCustomers?: number;
  updatedCustomers?: number;
  skippedNoPhone?: number;
  syncedOrderCount?: number;
  totalSyncedOrders?: number;
  lastSyncAt?: string;
  syncedAt?: string;
  durationMs?: number;
  liveTotals?: {
    totalCustomers: number;
    active2026: number;
  };
  error?: string;
}

export async function fetchWacommerceSyncStatus(): Promise<WacommerceSyncStatus> {
  const res = await fetch('/api/nocodb/marketplace?action=sync-status', {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    throw new Error(`Sync status API error (HTTP ${res.status})`);
  }
  return res.json();
}

export async function triggerWacommercePaidSync(): Promise<WacommerceSyncResult> {
  const res = await fetch('/api/nocodb/marketplace?action=sync-wacommerce', {
    method: 'POST',
    headers: { Accept: 'application/json' },
  });
  const data = await res.json();
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || `Gagal sinkronisasi WA Commerce (HTTP ${res.status})`);
  }
  return data;
}

export interface CustomerDbPhoneProfile {
  totalOrder: number;
  totalBelanjaRp: number;
  sumberMarketplace: string;
  tahunAktif: string;
  orderPertama: string;
  terakhirBelanja: string;
  tipeBuyer?: string;
}

export async function checkPhonesInCustomerDB(
  phones: string[],
  signal?: AbortSignal
): Promise<Record<string, CustomerDbPhoneProfile>> {
  if (!phones || phones.length === 0) return {};
  const res = await fetch('/api/nocodb/marketplace?action=check-phones', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ phones }),
    signal,
  });
  if (!res.ok) return {};
  const data = await res.json();
  return data?.ok && data?.profiles && typeof data.profiles === 'object'
    ? (data.profiles as Record<string, CustomerDbPhoneProfile>)
    : {};
}

export function buildWaBroadcastLink(rec: MarketplaceCustomerRecord): string {
  return `https://wa.me/${rec.kontak}?text=${encodeURIComponent(buildWaDraftMessage(rec))}`;
}
