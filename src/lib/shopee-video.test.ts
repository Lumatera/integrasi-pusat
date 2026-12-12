import { describe, expect, it } from 'vitest';
import { buildShopeeVideo, isStale, latest, type RawRow } from './shopee-video';

const row = (api: string, item_key: string, payload: Record<string, unknown>, fetched_at = '2026-12-09T15:03:00Z'): RawRow =>
  ({ api: `shopee.video_${api}`, item_key, payload, fetched_at });

const overview = (period: string, sales: number) => row('overview', period, {
  period, end_date: '2026-12-08',
  conversion: { ctr: 0.151, placed_co_rate: 0.0138, video_with_products: 109, placed_revenue_generating_videos: 23, placed_gpm: 104893 },
  engagement: { total_likes: 539, total_views: 159690, total_shares: 27, total_comments: 14, video_new_followers: 2172 },
  key_metric: { atc: 520, placed_sales: sales, confirmed_sales: 15453386, placed_orders: 67, total_viewers: 84447, avg_view_duration: 7749,
    placed_item_sold: 67, placed_discovery_sales: 13894633, placed_discovery_orders: 55, placed_conversion_sales: 2855753, placed_conversion_orders: 12 },
});

const rows: RawRow[] = [
  overview('Last30d', 16750386),
  overview('Last7d', 284000),
  row('trend', 'Last30d', { end_date: '2026-12-08', video_total_metric_list: [
    { data_period: '2026-11-10', placed_sales: 100, total_views: 9 },
    { data_period: '2026-11-09', placed_sales: 677193, total_views: 3724, placed_orders: 3 },
  ] }),
  row('demo', 'Last30d', { age: { '1': 392, '2': 1195, '-1': 122 }, gender: { Male: 2569, Female: 323 }, activity: { '20': 709 }, location: { 'KOTA BOGOR': 66 }, shopping: {}, content: {} }),
  row('perf', 'Last30d', { videos: [{ post_id: 'A', caption: '', post_time: 1794213520714, views: 1550, placed_sales: 1176000, placed_orders: 6, avg_views_duration: 4191, completion_rate: 0.1252 }] }),
  row('products', 'Last30d', { products: [{ item_id: 56869436728, name: 'DUO ELITE', placed_sales: 4522387, placed_orders: 20, placed_unique_buyers: 19 }] }),
];

describe('buildShopeeVideo', () => {
  it('KPI mengikuti periode yang dipilih', () => {
    expect(buildShopeeVideo(rows, '30d').kpis?.sales).toBe(16750386);
    expect(buildShopeeVideo(rows, '7d').kpis?.sales).toBe(284000);
  });
  it('durasi tonton dari milidetik ke detik, sumber penjualan discovery vs konversi', () => {
    const v = buildShopeeVideo(rows, '30d');
    expect(v.kpis?.avgViewSec).toBeCloseTo(7.749);
    expect(v.sources).toEqual([
      { label: 'Discovery', sales: 13894633, orders: 55 },
      { label: 'Konversi', sales: 2855753, orders: 12 },
    ]);
  });
  it('tren harian diurutkan per tanggal', () => {
    expect(buildShopeeVideo(rows, '30d').daily.map((d) => d.date)).toEqual(['2026-11-09', '2026-11-10']);
  });
  it('demografi: label Indonesia, usia tidak dikarang, 24 jam aktivitas', () => {
    const d = buildShopeeVideo(rows, '30d').demo!;
    expect(d.gender[0]).toEqual({ label: 'Laki-laki', value: 2569 });
    expect(d.age.map((a) => a.label)).toEqual(['Kelompok 1', 'Kelompok 2', 'Tidak diketahui']);
    expect(d.hours).toHaveLength(24);
    expect(d.hours[20]).toEqual({ date: '20.00', aktif: 709 });
  });
  it('video tanpa caption diberi judul pengganti, waktu unggah dari epoch ms', () => {
    const [v] = buildShopeeVideo(rows, '30d').videos;
    expect(v.title).toBe('Video tanpa keterangan');
    expect(v.post_time).toBe(new Date(1794213520714).toISOString());
    expect(v.avg_view_sec).toBeCloseTo(4.191);
  });
  it('tanpa data: semua bagian kosong, tidak error', () => {
    const v = buildShopeeVideo([], '30d');
    expect(v.kpis).toBeNull();
    expect(v.demo).toBeNull();
    expect(v.videos).toEqual([]);
  });
});

describe('latest & isStale', () => {
  it('ambil baris terbaru per api+periode', () => {
    const m = latest([overview('Last7d', 1), { ...overview('Last7d', 2), fetched_at: '2026-12-10T00:00:00Z' }]);
    expect((m.get('shopee.video_overview|Last7d')!.payload.key_metric as Record<string, number>).placed_sales).toBe(2);
  });
  it('basi bila lebih dari 26 jam', () => {
    const now = Date.parse('2026-12-12T10:00:00Z');
    expect(isStale('2026-12-09T15:04:36Z', now)).toBe(true);
    expect(isStale('2026-12-12T09:00:00Z', now)).toBe(false);
    expect(isStale(null, now)).toBe(true);
  });
});
