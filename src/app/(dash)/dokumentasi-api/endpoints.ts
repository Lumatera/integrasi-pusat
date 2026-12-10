// Referensi endpoint API Data v1. Sumber kebenaran: dataRoute() di supabase/functions/integrasi/index.ts.
// Menambah endpoint baru di edge function → tambahkan juga entrinya di sini.

export interface Param { name: string; req?: boolean; desc: string }
export interface Endpoint { path: string; desc: string; params?: Param[]; note?: string }
export interface Group { scope: string; title: string; desc: string; sensitive?: boolean; endpoints: Endpoint[] }

const CONN: Param = { name: 'connection_id', req: true, desc: 'UUID koneksi toko, dari GET /data/v1/connections' };
const CONN_OPT: Param = { ...CONN, req: false };
const PAGE = (def: number, max: number): Param[] => [
  { name: 'limit', desc: `Jumlah baris (1–${max}, default ${def})` },
  { name: 'offset', desc: 'Lewati sejumlah baris untuk halaman berikutnya (default 0)' },
];
const RANGE: Param[] = [
  { name: 'from', req: true, desc: 'Tanggal awal YYYY-MM-DD (WIB, inklusif)' },
  { name: 'to', req: true, desc: 'Tanggal akhir YYYY-MM-DD (WIB, inklusif)' },
];
const RANGE_OPT: Param[] = RANGE.map((p) => ({ ...p, req: false }));

export const GROUPS: Group[] = [
  {
    scope: 'connections:read', title: 'Koneksi toko', desc: 'Daftar toko/aplikasi marketplace yang terhubung. Panggil pertama kali untuk mendapatkan connection_id.',
    endpoints: [{ path: '/data/v1/connections', desc: 'Daftar koneksi: id, marketplace, label, shop_id, status, masa berlaku token.' }],
  },
  {
    scope: 'overview:read', title: 'Ringkasan', desc: 'Ringkasan pesanan lintas marketplace per hari.',
    endpoints: [{ path: '/data/v1/overview', desc: 'Ringkasan pesanan harian lintas marketplace.', params: [{ name: 'days', desc: 'Jumlah hari ke belakang (1–365, default 30)' }] }],
  },
  {
    scope: 'seller:read', title: 'Toko: pesanan, produk, retur', desc: 'Satu scope untuk data toko. Path lama /data/v1/orders/…, /products/…, /returns tetap berfungsi dengan scope orders:read, products:read, returns:read.',
    endpoints: [
      { path: '/data/v1/seller/overview', desc: 'Ringkasan pesanan harian (sama dengan /overview).', params: [{ name: 'days', desc: 'Jumlah hari (1–365, default 30)' }] },
      { path: '/data/v1/seller/orders/{shopee|tiktok|wacommerce}', desc: 'Daftar pesanan mentah per marketplace, terbaru dulu (urut update_time; Wacommerce urut paid_at).', params: [CONN, ...PAGE(50, 200)] },
      { path: '/data/v1/seller/products/{shopee|tiktok}', desc: 'Daftar produk per marketplace.', params: [CONN, ...PAGE(50, 200)] },
      { path: '/data/v1/seller/returns', desc: 'Retur TikTok Shop (return_id, order_id, status, update_time, payload).', params: [CONN, ...PAGE(50, 1000)] },
      { path: '/data/v1/seller/returns/summary', desc: 'Ringkasan retur TikTok per status.', params: RANGE_OPT },
    ],
  },
  {
    scope: 'buyers:read', title: 'Pelanggan (CDP / Customer 360°)', sensitive: true,
    desc: 'Pesanan per invoice beserta data pembeli. Data pribadi: scope ini diberikan terpisah dan hanya untuk sistem yang disetujui pemilik data.',
    endpoints: [{
      path: '/data/v1/customers/orders', desc: 'Pesanan Shopee & TikTok Shop per tanggal pesanan (WIB): status, nilai (gmv, buyer_paid, cancel_amount, refund_amount), items (SKU, nama, variasi, qty, harga, qty batal/retur), dan buyer (user_id, username, name, phone, province, city, district, zipcode).',
      params: [...RANGE, { name: 'platform', desc: 'shopee atau tiktok_shop' }, CONN_OPT, { name: 'limit', desc: 'Jumlah pesanan (1–500, default 200)' }, { name: 'offset', desc: 'Lewati sejumlah pesanan (default 0)' }],
      note: 'Rentang maksimal 31 hari. Nama & HP bisa tersamar (*) oleh marketplace; name_masked / phone_masked bernilai true bila tersamar.',
    }],
  },
  {
    scope: 'ads:read', title: 'Iklan Shopee & TikTok', desc: 'Performa iklan per hari, jam, produk, dan kampanye.',
    endpoints: [
      { path: '/data/v1/ads/shopee', desc: 'Ringkasan harian iklan Shopee.', params: RANGE_OPT },
      { path: '/data/v1/ads/shopee/hourly', desc: 'Performa iklan Shopee per jam.', params: RANGE_OPT },
      { path: '/data/v1/ads/shopee/cpc-hourly', desc: 'CPC per jam dengan total biaya, GMV, dan ROAS.', params: RANGE_OPT },
      { path: '/data/v1/ads/shopee/products', desc: 'Performa iklan per produk.', params: RANGE_OPT },
      { path: '/data/v1/ads/tiktok', desc: 'Ringkasan harian iklan TikTok per akun iklan.', params: RANGE_OPT },
      { path: '/data/v1/ads/tiktok/campaigns', desc: 'Performa per kampanye TikTok, 28 hari sampai kemarin.' },
      { path: '/data/v1/ads/campaign-daily', desc: 'Baris kampanye harian dalam format tabel campaign_daily.', params: [...RANGE, { name: 'platform', desc: '"Shopee API" atau "TikTok Ads API"' }], note: 'Rentang maksimal 31 hari.' },
    ],
  },
  {
    scope: 'ams:read', title: 'Shopee AMS (affiliate Shopee)', desc: 'Data Affiliate Marketing Solution Shopee. Semua memakai connection_id koneksi shopee_affiliate.',
    endpoints: [
      { path: '/data/v1/ams/shop', desc: 'Performa toko: penjualan, pesanan, ROI, komisi, pembeli.', params: [CONN] },
      { path: '/data/v1/ams/campaigns', desc: 'Ringkasan kampanye open & targeted.', params: [CONN] },
      { path: '/data/v1/ams/products', desc: 'Produk teratas menurut penjualan affiliate.', params: [CONN] },
      { path: '/data/v1/ams/contents', desc: 'Konten teratas (video & live) affiliate.', params: [CONN] },
      { path: '/data/v1/ams/validation', desc: 'Tagihan AMS: total, belum dibayar, dipotong.', params: [CONN] },
      { path: '/data/v1/ams/suggested-rate', desc: 'Batas saran komisi toko.', params: [CONN] },
      { path: '/data/v1/ams/affiliates', desc: 'Affiliate yang direkomendasikan Shopee.', params: [CONN] },
    ],
  },
  {
    scope: 'affiliate:read', title: 'KOL & affiliate', desc: 'Kreator dan pesanan affiliate TikTok & Shopee.',
    endpoints: [
      { path: '/data/v1/affiliate/creators', desc: 'Kreator affiliate TikTok beserta performanya.', params: RANGE_OPT },
      { path: '/data/v1/affiliate/tiktok/orders', desc: 'Ringkasan pesanan affiliate TikTok.', params: RANGE_OPT },
      { path: '/data/v1/affiliate/shopee', desc: 'Daftar affiliate Shopee.', params: RANGE_OPT },
      { path: '/data/v1/affiliate/shopee/conversion', desc: 'Konversi pesanan affiliate Shopee.', params: RANGE_OPT },
      { path: '/data/v1/affiliate/shopee/optimization', desc: 'Saran optimasi produk affiliate Shopee.' },
    ],
  },
  {
    scope: 'video:read', title: 'Video', desc: 'Performa video TikTok & Shopee, brand dan affiliate.',
    endpoints: [
      { path: '/data/v1/video/videos', desc: 'Daftar video per video dengan metrik dalam IDR (sumber video_metrics_daily, angka harian dijumlah dalam rentang).',
        params: [...RANGE, { name: 'type', desc: 'brand (default) | affiliate | all' }, { name: 'platform', desc: 'tiktok_shop (default) | shopee | all' }, { name: 'creator', desc: 'Username kreator' },
          { name: 'granularity', desc: 'total (default, satu baris per video) | daily (per video per hari)' }, { name: 'sort', desc: 'gmv (default) | views | orders | post_time' }, ...PAGE(100, 1000)],
        note: 'Rentang maksimal 93 hari. Respons: { data, totals, total, limit, offset, filters }. Untuk sinkron harian ambil ulang 3 hari terakhir karena angka bisa terkoreksi 1–3 hari.' },
      { path: '/data/v1/video/overview', desc: 'Interval harian video TikTok (USD seperti dari TikTok; kurs di fx:read).', params: RANGE_OPT },
      { path: '/data/v1/video/products', desc: 'Performa produk per video.', params: RANGE_OPT },
    ],
  },
  {
    scope: 'live:read', title: 'Live commerce', desc: 'Sesi live TikTok & Shopee.',
    endpoints: [
      { path: '/data/v1/live/sessions', desc: 'Daftar sesi live TikTok, terbaru dulu.', params: [CONN, { name: 'account_type', desc: 'Jenis akun live (opsional)' }, ...PAGE(50, 200)] },
      { path: '/data/v1/live/session', desc: 'Detail satu sesi live beserta produk (maks 100, urut GMV).', params: [CONN, { name: 'live_id', req: true, desc: 'ID sesi live' }] },
      { path: '/data/v1/live/store-daily', desc: 'Ringkasan live harian toko TikTok (alias /live/daily).', params: RANGE_OPT },
      { path: '/data/v1/live/hourly', desc: 'Performa live per jam.', params: RANGE_OPT },
      { path: '/data/v1/live/shopee', desc: 'Ringkasan sesi live Shopee.', params: RANGE_OPT },
      { path: '/data/v1/live/shopee/items', desc: 'Produk per sesi live Shopee.', params: RANGE_OPT },
    ],
  },
  {
    scope: 'finance:read', title: 'Keuangan TikTok Shop', sensitive: true, desc: 'Settlement, penarikan dana, dan pesanan belum settle.',
    endpoints: [
      { path: '/data/v1/finance/tiktok', desc: 'Ringkasan settlement, penarikan, dan pesanan belum settle.', params: RANGE_OPT },
      { path: '/data/v1/finance', desc: 'Data keuangan mentah per pesanan (path lama).', params: [CONN, ...PAGE(50, 1000)] },
    ],
  },
  {
    scope: 'logistics:read', title: 'Logistik TikTok Shop', desc: 'Paket dan gudang.',
    endpoints: [
      { path: '/data/v1/logistics/packages', desc: 'Paket menurut tanggal pembuatan: total, jumlah per status & per hari, dan daftar paket.', params: [CONN, ...RANGE] },
      { path: '/data/v1/logistics/warehouses', desc: 'Daftar gudang (versi terakhir yang tercatat harian).', params: [CONN] },
    ],
  },
  {
    scope: 'chats:read', title: 'Chat WhatsApp Commerce', sensitive: true, desc: 'Percakapan pelanggan Wacommerce (berisi data pribadi).',
    endpoints: [{ path: '/data/v1/chats', desc: 'Daftar chat, terbaru dulu (urut updated_at).', params: [CONN, ...PAGE(50, 200)] }],
  },
  {
    scope: 'fx:read', title: 'Kurs', desc: 'Kurs USD → IDR per tanggal, untuk mengonversi data TikTok berdenominasi USD.',
    endpoints: [{ path: '/data/v1/fx', desc: 'Kurs USD → IDR per tanggal.' }],
  },
  {
    scope: 'sync:read', title: 'Status sinkronisasi', desc: 'Kesegaran data tiap koneksi. Cek sebelum menarik data untuk memastikan data terbaru sudah masuk.',
    endpoints: [{ path: '/data/v1/sync-status', desc: 'Status sinkronisasi tiap koneksi.' }],
  },
];

export const ENDPOINT_COUNT = GROUPS.reduce((t, g) => t + g.endpoints.length, 0);

export const MCP_TOOLS: [string, string, string][] = [
  ['ringkasan_bisnis', 'mcp:read', 'Ringkasan lintas modul vs periode sebelumnya'],
  ['penjualan_toko', 'mcp:read', 'GMV, cancel, refund, net revenue, margin, harian & per platform'],
  ['produk_teratas', 'mcp:read', 'Produk terlaris per seller SKU + HPP'],
  ['performa_live', 'mcp:read', 'Dashboard live; per host bila host diisi'],
  ['performa_video', 'mcp:read', 'Video TikTok & Shopee; detail satu video'],
  ['shopee_video_insight', 'mcp:read', 'Ringkasan, tren, demografi, video & produk teratas Shopee Video'],
  ['performa_iklan', 'mcp:read', 'Spend, GMV iklan, ROAS, kampanye'],
  ['kol_affiliate', 'mcp:read', 'Affiliate & KOL; detail kreator'],
  ['keuangan', 'finance:read', 'Settlement, penarikan, pesanan belum settle'],
  ['komisi_crm', 'hr:read', 'Komisi CS per bulan (salinan terkunci bila ada)'],
  ['kesehatan_data', 'mcp:read', 'Kesegaran data & status sinkronisasi'],
  ['daftar_tabel', 'mcp:read', 'Tabel yang boleh dibaca sesuai izin + kolomnya'],
  ['ambil_data', 'mcp:read', 'Baris tabel yang diizinkan: kolom, filter, urutan, maks 500'],
];
