# API Data Pusat Integrasi (/data/v1)

Satu pintu untuk sistem lain. Setiap project membuat **kunci API** sendiri di **Pengaturan → Sistem konsumer**
dan hanya memilih scope yang dibutuhkan. Kunci hanya ditampilkan sekali saat dibuat.

**Base URL:** `https://integrasi-pusat.vercel.app/data/v1`
**Metode:** hanya `GET`.
**Autentikasi:** header `x-api-key: <kunci>`. Panggil dari server, jangan dari browser.

Kunci tanpa scope yang diminta akan ditolak dengan `401`.

## Parameter umum

| Parameter       | Keterangan                                                                 |
|-----------------|----------------------------------------------------------------------------|
| `connection_id` | UUID koneksi toko. Ambil dari `GET /data/v1/connections`.                  |
| `from`, `to`    | Rentang tanggal `YYYY-MM-DD` (WIB), inklusif. Tergantung endpoint.         |
| `limit`, `offset` | Paging untuk endpoint daftar.                                            |

## Daftar scope dan endpoint

### connections:read
- `GET /data/v1/connections`: daftar koneksi (label, marketplace, status, id).

### overview:read
- `GET /data/v1/overview`: ringkasan pesanan lintas marketplace per hari.

### seller:read (toko, pesanan, produk, retur)
- `GET /data/v1/seller/overview`
- `GET /data/v1/seller/orders/{shopee|tiktok|wacommerce}`
- `GET /data/v1/seller/products/{shopee|tiktok}`
- `GET /data/v1/seller/returns`
- `GET /data/v1/seller/returns/summary`

Path lama tetap berfungsi dengan scope yang sama: `orders:read` (`/data/v1/orders/...`),
`products:read` (`/data/v1/products/...`), `returns:read` (`/data/v1/returns`).

### ads:read (iklan Shopee dan TikTok)
- `GET /data/v1/ads/shopee`: ringkasan harian iklan Shopee.
- `GET /data/v1/ads/shopee/hourly`: performa per jam.
- `GET /data/v1/ads/shopee/cpc-hourly`: CPC per jam, dengan total biaya, GMV, dan ROAS.
- `GET /data/v1/ads/shopee/products`: performa per produk.
- `GET /data/v1/ads/tiktok`: ringkasan harian iklan TikTok per akun.
- `GET /data/v1/ads/tiktok/campaigns`: performa per kampanye, 28 hari sampai kemarin.
- `GET /data/v1/ads/campaign-daily?from=&to=&platform=`: baris kampanye harian dalam format tabel campaign_daily.
  Platform: `Shopee API`, `TikTok Ads API`. Rentang maksimal 31 hari.

### ams:read (Shopee AMS, KOL & Affiliate Shopee)
Semua memakai `connection_id` koneksi `shopee_affiliate`.
- `GET /data/v1/ams/shop`: performa toko (penjualan, pesanan, ROI, komisi, pembeli).
- `GET /data/v1/ams/campaigns`: ringkasan kampanye open dan targeted.
- `GET /data/v1/ams/products`: produk teratas berdasarkan penjualan.
- `GET /data/v1/ams/contents`: konten teratas (video dan live).
- `GET /data/v1/ams/validation`: tagihan AMS (total, belum dibayar, dipotong).
- `GET /data/v1/ams/suggested-rate`: batas saran komisi toko.
- `GET /data/v1/ams/affiliates`: affiliate yang direkomendasikan Shopee.

### video:read (video TikTok Shop, mengikuti rentang tanggal)
- `GET /data/v1/video/overview`: interval harian, dalam USD seperti dari TikTok. Kurs ada di `fx:read`.
- `GET /data/v1/video/products`: performa produk per video.
- `GET /data/v1/video/videos`: daftar video per video dengan metrik, dalam IDR. Sumber `video_metrics_daily` (angka harian, dijumlah dalam rentang).
  - Wajib: `from`, `to` (YYYY-MM-DD, WIB, maksimal 93 hari).
  - Opsional: `type` = `brand` (default, akun toko `@scentplus`) | `affiliate` | `all`; `platform` = `tiktok_shop` (default) | `shopee` | `all`; `creator` (username); `granularity` = `total` (default, satu baris per video) | `daily` (satu baris per video per hari); `sort` = `gmv` (default) | `views` | `orders` | `post_time`; `limit` (1–1000, default 100); `offset`.
  - Respons: `{ data: [...], totals, total, limit, offset, filters }`. Field per video: `platform`, `video_id`, `date` (hanya `daily`), `title`, `creator_username`, `creator_name`, `author_type`, `post_time`, `video_url`, `first_date`/`last_date`/`days` (hanya `total`), `views`, `likes`, `comments`, `shares`, `new_followers`, `product_impressions`, `product_clicks`, `ctr`, `items_sold`, `sku_orders`, `gmv`, `currency`.
  - Untuk sync harian: `?from=<kemarin>&to=<kemarin>&granularity=daily&limit=1000`, lanjutkan `offset` sampai habis. Angka hari terakhir bisa dikoreksi TikTok 1–3 hari, jadi ambil ulang 3 hari terakhir.

### live:read (live Shopee dan TikTok)
- `GET /data/v1/live/sessions`: daftar sesi live TikTok.
- `GET /data/v1/live/session`: detail satu sesi.
- `GET /data/v1/live/store-daily` (alias `/live/daily`): ringkasan live harian toko TikTok.
- `GET /data/v1/live/hourly`: performa live per jam.
- `GET /data/v1/live/shopee`: ringkasan sesi live Shopee.
- `GET /data/v1/live/shopee/items`: produk per sesi live Shopee.

### affiliate:read (KOL & Affiliate)
- `GET /data/v1/affiliate/creators`: creator affiliate TikTok.
- `GET /data/v1/affiliate/tiktok/orders`: pesanan affiliate TikTok.
- `GET /data/v1/affiliate/shopee`: daftar affiliate Shopee.
- `GET /data/v1/affiliate/shopee/conversion`: konversi pesanan affiliate Shopee.
- `GET /data/v1/affiliate/shopee/optimization`: saran optimasi produk affiliate Shopee.

### finance:read (keuangan TikTok Shop)
- `GET /data/v1/finance/tiktok`: ringkasan settlement, penarikan, dan pesanan belum settle.
- `GET /data/v1/finance`: data keuangan mentah (path lama).

### fx:read
- `GET /data/v1/fx`: kurs USD → IDR per tanggal.

### chats:read
- `GET /data/v1/chats`: chat WhatsApp Commerce.

### buyers:read (pesanan + data pembeli, untuk CDP / Customer 360°)
- `GET /data/v1/customers/orders?from=&to=[&platform=shopee|tiktok_shop][&connection_id=][&limit=200][&offset=0]`:
  pesanan per invoice (Shopee dan TikTok Shop) berdasarkan tanggal pesanan WIB. Rentang maksimal 31 hari, `limit` maksimal 500.
  Tiap pesanan berisi status, nilai (`gmv`, `buyer_paid`, `cancel_amount`, `refund_amount`), `items` (SKU seller, SKU platform,
  nama, variasi, qty, harga, qty batal/retur), dan `buyer` (`user_id`, `username`, `name`, `phone`, `province`, `city`, `district`, `zipcode`).
- Data pembeli bersifat pribadi. Scope ini diberikan terpisah dan hanya untuk sistem yang disetujui pemilik data.
- Nama dan No. HP bisa tersamar (`*`) dari marketplace sesuai kebijakan Shopee/TikTok untuk logistik terintegrasi.
  `name_masked` / `phone_masked` bernilai `true` bila tersamar. Nilai asli yang pernah tertangkap tidak ditimpa nilai tersamar.

### sync:read
- `GET /data/v1/sync-status`: status sinkronisasi tiap koneksi.

### logistics:read (paket dan gudang TikTok Shop)
- `GET /data/v1/logistics/packages?connection_id=&from=&to=`: paket berdasarkan tanggal pembuatan, dengan jumlah per status dan per hari.
- `GET /data/v1/logistics/warehouses?connection_id=`: daftar gudang, versi terakhir yang tercatat harian.

## Format respons

Sukses: `{ "data": ... }` (atau `{ "data": [...], "count": n }` untuk daftar).
Gagal: `{ "error": "pesan" }`.

| Status | Arti                                              |
|--------|---------------------------------------------------|
| 200    | Berhasil                                          |
| 400    | Parameter tidak valid                             |
| 401    | Kunci tidak ada, salah, atau tidak punya scope    |
| 404    | Endpoint tidak ditemukan                          |
| 405    | Metode selain GET                                 |
| 409    | Konfigurasi koneksi belum lengkap                 |
| 500    | Gagal membaca data                                |

## Contoh

```bash
curl -s "https://integrasi-pusat.vercel.app/data/v1/ads/campaign-daily?from=2026-11-24&to=2026-12-01&platform=Shopee%20API" \
  -H "x-api-key: $KUNCI_API"
```
