# Dokumentasi API Pusat Integrasi

Dokumen ini menjelaskan cara menghubungkan marketplace ke Pusat Integrasi, cara sistem lain menarik data,
dan daftar endpoint yang tersedia.

- Dashboard: https://integrasi-pusat.vercel.app/admin/
- Edge Function: `https://pmulgfhxpqlsdkqhzhbh.supabase.co/functions/v1/integrasi`
- Domain publik (rewrite Vercel): `https://integrasi-pusat.vercel.app`

Semua endpoint publik lewat domain Vercel. Path di bawah ini adalah path yang dilihat dari luar.

---

## 1. Autentikasi

| Jenis | Dipakai untuk | Cara kirim |
|---|---|---|
| Sesi admin | Dashboard dan semua `/admin/*` | Header `authorization: Bearer <token>`. Token dari `POST /auth/login`, berlaku 12 jam. |
| API client (`/data/v1/*`) | Sistem konsumer dengan scope tertentu (satu kunci per project) | Header `x-api-key: <kunci>`. Dibuat di Pengaturan → Sistem konsumer. Lihat `docs/API-DATA-V1.md`. |
| Cron (`/internal/*`) | pg_cron Supabase | Header `x-cron-secret`. |
| Webhook (`/webhooks/*`) | Marketplace | Tanda tangan dari marketplace. |

Kunci tidak boleh dipanggil dari browser. Panggil dari server.

Kode error umum: `401` tidak diizinkan, `400` parameter salah, `404` tidak ditemukan,
`409` konfigurasi belum lengkap (misalnya secret belum diisi), `500` gagal membaca atau menulis.

---

## 2. Menghubungkan marketplace

### 2.1 Alur umum

1. Buat koneksi: `POST /admin/connections`.
2. Isi kunci aplikasi (App Key, App Secret, Partner Key) lewat `PUT /admin/connections/{id}/secret`.
   Kunci disimpan di Supabase Vault, tidak pernah dikembalikan lewat API.
3. Otorisasi: `POST /admin/connections/{id}/authorize`. Sistem mengembalikan URL otorisasi marketplace.
   Setelah toko menyetujui, marketplace mengarahkan kembali ke URL callback (lihat 2.2).
4. Uji koneksi: `POST /admin/connections/{id}/probe`.
5. Sinkronisasi manual (opsional): `POST /admin/connections/{id}/sync`. Sinkronisasi rutin berjalan
   otomatis dari cron.
6. Hapus koneksi: `DELETE /admin/connections/{id}`.

Daftar koneksi: `GET /admin/connections`.

### 2.2 Redirect URL yang harus didaftarkan di portal marketplace

| Marketplace | Redirect URL |
|---|---|
| Shopee (toko, affiliate, ads) | `https://integrasi-pusat.vercel.app/shopee/callback` |
| Shopee Live | `https://integrasi-pusat.vercel.app/api/shopee-live/callback` |
| TikTok Shop | `https://integrasi-pusat.vercel.app/api/tiktok/callback` |
| TikTok Ads (TikTok for Business) | `https://integrasi-pusat.vercel.app/api/tiktok-ads/callback` |

### 2.3 Webhook

| Marketplace | Endpoint |
|---|---|
| Shopee | `POST /webhooks/shopee` |
| TikTok Shop | `POST /webhooks/tiktok` |

### 2.4 Label koneksi

Setiap koneksi punya `label` yang menentukan sinkronisasinya:

| Label | Isi |
|---|---|
| `shopee_shop` | Pesanan dan produk toko Shopee |
| `shopee_ads` | Iklan Shopee (per jam, per produk, per kampanye) |
| `shopee_affiliate` | Affiliate Shopee (konversi, detail, optimasi, AMS) |
| `shopee_live` | Sesi live Shopee |
| `tiktok_shop` | Pesanan, produk, live, video, affiliate, keuangan TikTok Shop |
| `tiktok_ads` | Kampanye dan laporan TikTok Ads |
| `whatsapp_shop` | Pesanan dan chat WhatsApp Commerce |

### 2.5 WhatsApp Commerce

WhatsApp Commerce memakai API key, bukan OAuth. Isi key lewat `PUT /admin/connections/{id}/secret`.
Uji dengan `POST /admin/wacommerce/probe` (path yang diizinkan: `/me`, `/chats`, `/orders`, `/chats/{id}`).

---

## 3. Data untuk sistem lain: `/data/v1/*`

Akses memakai API client. Setiap client punya daftar scope. Respons memakai paging `limit` dan `offset`.

| Endpoint | Scope |
|---|---|
| `GET /data/v1/connections` | `connections:read` |
| `GET /data/v1/overview` | `overview:read` |
| `GET /data/v1/orders/{shopee\|tiktok\|wacommerce}` | `orders:read` |
| `GET /data/v1/products/{shopee\|tiktok}` | `products:read` |
| `GET /data/v1/live/...` | `live:read` |
| `GET /data/v1/affiliate/creators` | `affiliate:read` |
| `GET /data/v1/chats` | `chats:read` |
| `GET /data/v1/returns` | `returns:read` |
| `GET /data/v1/finance` | `finance:read` |
| `GET /data/v1/fx` | `fx:read` |
| `GET /data/v1/sync-status` | `sync:read` |

Buat dan kelola client: `GET|POST /admin/api-clients`.

---

## 4. Data kampanye untuk sistem lain

Data kampanye harian (format tabel `campaign_daily`) tersedia lewat scope `ads:read`:
`GET /data/v1/ads/campaign-daily?from=&to=&platform=`. Lihat `docs/API-DATA-V1.md`.

---

## 5. Endpoint dashboard (admin)

Semua membutuhkan sesi admin. Parameter umum: `connection_id` (UUID koneksi) dan `from`, `to` (YYYY-MM-DD, WIB).

**Akun dan koneksi**
- `POST /auth/login`, `POST /auth/logout`
- `GET|POST /admin/users`
- `GET /admin/connections`, `POST /admin/connections`, `DELETE /admin/connections/{id}`
- `PUT /admin/connections/{id}/secret`, `POST /admin/connections/{id}/authorize`
- `POST /admin/connections/{id}/sync`, `POST /admin/connections/{id}/probe`
- `GET /admin/sync-status`
- `GET|PUT /admin/fx-rates` (kurs USD → IDR, dipakai untuk konversi GMV)

**Ringkasan**
- `GET /admin/overview`: pesanan per marketplace per hari.

**Shopee**
- Toko: `GET /admin/shopee/orders`, `GET /admin/shopee/products`, `PUT /admin/shopee/push-key`
- Affiliate: `GET /admin/shopee/affiliate`, `GET /admin/shopee/affiliate-conversion`, `GET /admin/shopee/affiliate-optimization`
- AMS: `GET /admin/shopee/ams` (performa toko, kampanye, produk, konten, validasi, saran komisi, rekomendasi affiliate)
- Ads: `GET /admin/ads/shopee`, `GET /admin/shopee-ads/hourly`, `GET /admin/shopee-ads/cpc-hourly`, `GET /admin/shopee-ads/products`
- Live: `GET /admin/shopee-live/summary`, `GET /admin/shopee-live/items`, `POST /admin/shopee-live/sessions`

**TikTok**
- Toko: `GET /admin/tiktok/orders`, `GET /admin/tiktok/products`, `GET /admin/tiktok/returns/summary`
- Affiliate: `GET /admin/tiktok/affiliate-orders`, `GET /admin/tiktok/affiliate/creators`, `GET /admin/tiktok/creator-outreach`
- Live: `GET /admin/tiktok/live/store-daily`, `GET /admin/tiktok/live/daily`, `GET /admin/tiktok/live/hourly`, `GET /admin/tiktok/live/sessions`, `GET /admin/tiktok/live/session`
- Video: `GET /admin/tiktok/video-products`, `GET /admin/tiktok/videos-overview`
- Keuangan: `GET /admin/tiktok/finance`
- Ads: `GET /admin/ads/tiktok`, `GET /admin/tiktok-ads/campaigns`

**WhatsApp Commerce**
- `GET /admin/wacommerce/orders`, `GET /admin/wacommerce/orders/summary`, `GET /admin/wacommerce/chats`, `GET /admin/wacommerce/chats/summary`, `POST /admin/wacommerce/probe`

**Affiliate API data (generik)**
- `GET /admin/affiliate/api-data`, `GET /admin/affiliate/api-items`

**Dashboard performanceads**

---

## 6. Sinkronisasi dan cron

| Endpoint | Header | Frekuensi | Isi |
|---|---|---|---|
| `POST /internal/sync-all` | `x-cron-secret` | Setiap menit (pg_cron) | Menjalankan semua job per koneksi sesuai jadwalnya masing-masing |
| `POST /internal/live-sync` | `x-cron-secret` | Setiap 5 menit | Sesi live inkremental |
| `POST /internal/probe` | `x-cron-secret` | Manual | Uji endpoint |

Job per koneksi memakai `sync_state` dengan kunci `<job>:<connection_id>:next_at` dan `last_error`.
Untuk memeriksa status: `GET /admin/sync-status`, atau lihat `sync_state` di database.

Jadwal utama:
- Produk: setiap 5 menit.
- Retur: setiap 15 menit.
- Pesanan TikTok affiliate, live per jam, video, outreach, dan iklan (Shopee dan TikTok): setiap jam.
- Affiliate Shopee (konversi dan detail): setiap jam. Optimasi dan AMS: setiap 6 jam.
- Keuangan TikTok: setiap jam.
- WhatsApp Commerce: setiap 15 menit.

---

## 7. Database

Tabel utama:
- `marketplace_connections`: koneksi dan statusnya.
- `affiliate_api_data`: penyimpanan generik per endpoint (`connection_id`, `api`, `item_key`, `payload`, `records`, `fetched_at`).
- `shopee_orders`, `shopee_live_sessions`, `shopee_ads_daily`, `tiktok_orders`, `tiktok_products`,
  `tiktok_returns`, `tiktok_ads_daily`, `tiktok_live_hourly`, `wa_orders`.
- `sync_state`: state job (`key`, `value`, `updated_at`).

Akses database hanya lewat service role di Edge Function. RLS aktif.

---

## 8. Rahasia dan key

| Nama | Tempat | Dipakai untuk |
|---|---|---|
| App Secret, Partner Key, token marketplace | Supabase Vault (`conn:{id}:*`) | Memanggil API marketplace |
| `x-cron-secret` | Edge Function secret | Endpoint `/internal/*` |
| API client keys | Tabel `api_clients` (disimpan sebagai hash) | `/data/v1/*` |

Jangan menyimpan key di kode atau di dokumen. Rotasi key dengan mengganti secret dan memberitahu sistem pemanggil.

---

## 9. Deploy

- Edge Function: `supabase functions deploy integrasi --project-ref pmulgfhxpqlsdkqhzhbh --no-verify-jwt --yes`
- Dashboard dan rewrite: `vercel --prod --yes` dari folder `integrasi-pusat`.
- Setiap perubahan `vercel.json` harus ikut di-deploy agar route publik berlaku.
