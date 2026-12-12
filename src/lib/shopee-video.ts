// Shopee Video (video brand toko, app shopee_video). Data mentah disimpan edge function di affiliate_api_data
// dengan api 'shopee.video_*' (lihat shopeeVideoPull). Shopee hanya memberi periode tetap (7/30 hari s.d. kemarin),
// jadi halaman ini tidak memakai filter tanggal.

export type Raw = Record<string, unknown>;
export interface RawRow { api: string; item_key: string; payload: Raw; fetched_at: string }

export type Periode = '7d' | '30d';
export const PERIODE_KEY: Record<Periode, string> = { '7d': 'Last7d', '30d': 'Last30d' };

const n = (v: unknown): number | null => {
  if (v == null || v === '') return null;
  const x = Number(v);
  return Number.isFinite(x) ? x : null;
};
const obj = (v: unknown): Raw => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : {});
const arr = (v: unknown): Raw[] => (Array.isArray(v) ? (v as Raw[]) : []);
// post_time Shopee dalam milidetik epoch
const msIso = (v: unknown): string | null => { const x = n(v); return x ? new Date(x).toISOString() : null; };

// Baris terbaru per (api, item_key)
export function latest(rows: RawRow[]): Map<string, RawRow> {
  const m = new Map<string, RawRow>();
  for (const r of rows) {
    const k = `${r.api}|${r.item_key}`;
    const cur = m.get(k);
    if (!cur || r.fetched_at > cur.fetched_at) m.set(k, r);
  }
  return m;
}

export interface Kpis {
  sales: number | null; confirmedSales: number | null; orders: number | null; itemsSold: number | null;
  views: number | null; viewers: number | null; ctr: number | null; coRate: number | null; atc: number | null;
  likes: number | null; comments: number | null; shares: number | null; newFollowers: number | null;
  avgViewSec: number | null; videosWithProducts: number | null; revenueVideos: number | null; gpm: number | null;
}
export interface Source { label: string; sales: number | null; orders: number | null }
export interface Bar { label: string; value: number }

export interface ShopeeVideoView {
  endDate: string | null; fetchedAt: string | null;
  kpis: Kpis | null;
  sources: Source[];
  daily: Raw[];
  demo: { gender: Bar[]; age: Bar[]; location: Bar[]; hours: Raw[]; shopping: Bar[]; content: Bar[] } | null;
  videos: Raw[];
  products: Raw[];
}

const bars = (o: unknown, label: (k: string) => string = (k) => k): Bar[] =>
  Object.entries(obj(o)).map(([k, v]) => ({ label: label(k), value: n(v) ?? 0 })).filter((b) => b.value > 0).sort((a, b) => b.value - a.value);

const GENDER: Record<string, string> = { Male: 'Laki-laki', Female: 'Perempuan' };
// Shopee hanya memberi kode kelompok usia (urut dari termuda); rentang umurnya tidak disebut di respons API.
const ageLabel = (k: string) => (k === '-1' ? 'Tidak diketahui' : `Kelompok ${k}`);

export function buildShopeeVideo(rows: RawRow[], periode: Periode): ShopeeVideoView {
  const m = latest(rows);
  const get = (api: string, key: string) => m.get(`shopee.video_${api}|${key}`);
  const ov = get('overview', PERIODE_KEY[periode]);
  const trend = get('trend', 'Last30d');
  const demo = get('demo', 'Last30d');
  const perf = get('perf', 'Last30d');
  const prods = get('products', 'Last30d');

  let kpis: Kpis | null = null;
  let sources: Source[] = [];
  if (ov) {
    const km = obj(ov.payload.key_metric), cv = obj(ov.payload.conversion), en = obj(ov.payload.engagement);
    const avg = n(km.avg_view_duration);
    kpis = {
      sales: n(km.placed_sales), confirmedSales: n(km.confirmed_sales), orders: n(km.placed_orders), itemsSold: n(km.placed_item_sold),
      views: n(en.total_views), viewers: n(km.total_viewers), ctr: n(cv.ctr), coRate: n(cv.placed_co_rate), atc: n(km.atc ?? cv.total_atc),
      likes: n(en.total_likes), comments: n(en.total_comments), shares: n(en.total_shares), newFollowers: n(en.video_new_followers),
      avgViewSec: avg == null ? null : avg / 1000, videosWithProducts: n(cv.video_with_products),
      revenueVideos: n(cv.placed_revenue_generating_videos), gpm: n(cv.placed_gpm),
    };
    sources = [
      { label: 'Discovery', sales: n(km.placed_discovery_sales), orders: n(km.placed_discovery_orders) },
      { label: 'Konversi', sales: n(km.placed_conversion_sales), orders: n(km.placed_conversion_orders) },
    ];
  }

  const daily = arr(trend?.payload.video_total_metric_list).map((d) => ({
    date: String(d.data_period ?? ''), sales: n(d.placed_sales) ?? 0, confirmed: n(d.confirmed_sales) ?? 0,
    orders: n(d.placed_orders) ?? 0, views: n(d.total_views) ?? 0, viewers: n(d.total_viewers) ?? 0, ctr: n(d.ctr),
  })).filter((d) => d.date).sort((a, b) => a.date.localeCompare(b.date));

  const dp = demo?.payload;
  const hours = dp ? Array.from({ length: 24 }, (_, h) => ({ date: `${String(h).padStart(2, '0')}.00`, aktif: n(obj(dp.activity)[String(h)]) ?? 0 })) : [];

  const videos = arr(perf?.payload.videos).map((v) => ({
    post_id: String(v.post_id ?? ''),
    post_time: msIso(v.post_time),
    title: String(v.caption ?? '').trim() || 'Video tanpa keterangan',
    video_url: typeof v.video_url === 'string' ? v.video_url : null,
    views: n(v.views) ?? 0, likes: n(v.likes) ?? 0, comments: n(v.comments) ?? 0, shares: n(v.shares) ?? 0,
    completion_rate: n(v.completion_rate), avg_view_sec: n(v.avg_views_duration) == null ? null : (n(v.avg_views_duration) as number) / 1000,
    orders: n(v.placed_orders) ?? 0, items_sold: n(v.placed_item_sold) ?? 0, sales: n(v.placed_sales) ?? 0, confirmed_sales: n(v.confirmed_sales) ?? 0,
  }));

  const products = arr(prods?.payload.products).map((p) => ({
    item_id: String(p.item_id ?? ''), name: String(p.name ?? '').trim() || String(p.item_id ?? ''),
    orders: n(p.placed_orders) ?? 0, buyers: n(p.placed_unique_buyers) ?? 0, sales: n(p.placed_sales) ?? 0,
    confirmed_orders: n(p.confirmed_orders) ?? 0, confirmed_sales: n(p.confirmed_sales) ?? 0,
  }));

  return {
    endDate: (ov?.payload.end_date as string | undefined) ?? (trend?.payload.end_date as string | undefined) ?? null,
    fetchedAt: [ov, trend, demo, perf, prods].map((r) => r?.fetched_at).filter((x): x is string => !!x).sort().pop() ?? null,
    kpis, sources, daily,
    demo: dp ? {
      gender: bars(dp.gender, (k) => GENDER[k] ?? k), age: bars(dp.age, ageLabel).sort((a, b) => a.label.localeCompare(b.label)),
      location: bars(dp.location).slice(0, 10), hours, shopping: bars(dp.shopping).slice(0, 10), content: bars(dp.content).slice(0, 10),
    } : null,
    videos, products,
  };
}

// Data dianggap basi bila tarikan terakhir lebih dari 26 jam lalu (sinkron normal tiap jam, data Shopee tertunda 1 hari).
export const isStale = (fetchedAt: string | null, now: number) => !fetchedAt || now - Date.parse(fetchedAt) > 26 * 3600 * 1000;
