# Brief Report: Pusat Integrasi

Tanggal: 30 November 2026
Project Supabase: `pmulgfhxpqlsdkqhzhbh` (pusat-integrasi)
Dashboard admin: https://integrasi-pusat.vercel.app
Edge Function: `integrasi` (Deno), dijalankan cron per menit

Untuk: tim yang akan melakukan trial penarikan data ke dashboard uji (Ads, Live & Video, KOL).

---

## 1. Yang sudah dibangun

- **Edge Function `integrasi`**: satu fungsi untuk semua penarikan data, webhook, dan API admin. Penarikan berjalan otomatis per menit dengan batas waktu per run dan progres tersimpan di `sync_state`, sehingga bisa dilanjutkan.
- **Database Supabase**: tabel untuk pesanan, produk, retur, keuangan, live, iklan, affiliate, dan chat WhatsApp. Semua tabel memakai RLS; akses lewat service role.
- **Dashboard admin** (Vercel): menu Utama, Omnichannel, Live & Video, Affiliate, Ads, serta menu per marketplace (Shopee, TikTok Shop, TikTok Ads, WhatsApp Commerce), Status Sinkronisasi, dan Pengaturan.
- **Otorisasi**: Shopee Affiliate, Shopee Ads, Shopee Live (user-level), TikTok Shop, TikTok Ads, WhatsApp Commerce.
- **Fitur pendukung**: webhook TikTok Shop, backfill histori, pemilihan rentang waktu di semua tab, endpoint probe untuk uji izin dan bentuk respons.

---

## 2. Yang sudah bisa ditarik

### Shopee

| Area | Tabel | Isi saat ini | Rentang data | Status |
|---|---|---|---|---|
| Pesanan toko utama | `shopee_orders` | 842.961 baris | 5 Nov 2023 s/d 30 Nov 2026 | Berjalan |
| Produk | `shopee_products` | 27 | — | Berjalan |
| Iklan (Shopee Ads) | `shopee_ads_daily` | 31 hari | 30 Okt s/d 29 Nov 2026 | Berjalan, harian |
| Affiliate (AMS) | `affiliate_api_data` (api `shopee.*`) | 16 jenis endpoint | 30 hari terakhir | Berjalan, lihat bagian 3 |
| Affiliate performa | `shopee_affiliate_performance` | 976 | — | Berjalan |
| Live: sesi | `shopee_live_sessions` | 4.337 sesi | 1 Jan 2025 s/d 30 Nov 2026 | Detail sesi lengkap; penjualan dari laporan |
| Live: penjualan per sesi | kolom di `shopee_live_sessions` | 4.333 sesi punya omzet | sama dengan di atas | Dari laporan (CSV) yang digabung |
| Live: metrik API | `shopee_live_sessions` | 1 sesi | sesi yang sedang berjalan saja | Terbatas oleh API |
| Live: daftar tarik | `shopee_live_watch` | 4.337 sesi | — | Semua sudah ditarik, 25 error sudah dibersihkan |

### TikTok Shop

| Area | Tabel | Isi saat ini | Rentang data | Status |
|---|---|---|---|---|
| Pesanan | `tiktok_orders` | 1.105.930 | 4 Apr 2022 s/d 30 Nov 2026 | Berjalan |
| Produk | `tiktok_products` | 466 | — | Berjalan |
| Retur | `tiktok_returns` | 7.198 | — | Berjalan |
| Keuangan | `tiktok_finance` | 1.792 | — | Berjalan |
| Live: sesi | `tiktok_live_sessions` | 6.385 | 24 Jun s/d 30 Nov 2026 | Berjalan |
| Live: per menit | `tiktok_live_minutes` | 539.913 | — | Berjalan |
| Live: produk per sesi | `tiktok_live_products` | 23.400 | — | Berjalan |
| Live: per hari | `tiktok_live_daily` | 158 | — | Berjalan |
| Live: per jam | `tiktok_live_hourly` | 68 | — | Berjalan |
| Video: ringkasan | `affiliate_api_data` (api `tt.shop_videos_overview`) | 1 baris | 28 hari terakhir | Berjalan, struktur payload belum dibaca |
| Video: per video | `affiliate_api_data` (api `tt.shop_videos_performance`) | 60 halaman, 3.000 video | 28 hari terakhir | Sebagian (dari 26.500 video) |
| Affiliate: kampanye | `affiliate_api_data` (api `tt.partner_campaigns`) | 150 halaman, 3.000 record | — | Berjalan |
| Affiliate: detail kampanye | `affiliate_api_data` (api `tt.partner_campaign`) | 727 item | — | Berjalan, `records` 0 (bentuk payload belum dibaca) |
| Affiliate: sample rules | `affiliate_api_data` (api `tt.sample_rules`) | 24 | — | Berjalan |
| Affiliate: percakapan | `affiliate_api_data` (api `tt.conversations`) | 50 halaman | — | Berjalan |

### TikTok Ads

| Area | Tabel | Isi saat ini | Rentang data | Status |
|---|---|---|---|---|
| Ads harian | `tiktok_ads_daily` | 49 | 30 Okt s/d 29 Nov 2026 | Berjalan |

Catatan: kampanye per advertiser (sekitar 606 kampanye menurut catatan sebelumnya) tidak terlihat di tabel terpisah. Perlu dicek sebelum dipakai untuk trial.

### WhatsApp Commerce

| Area | Tabel | Isi saat ini | Rentang data | Status |
|---|---|---|---|---|
| Pesanan | `wa_orders` | 4.373 | 30 Jun s/d 30 Nov 2026 | Berjalan |
| Chat | `wa_chats` | 84.153 | — | Berjalan |

### Webhook
- `webhook_events`: 10.915 event masuk.

---

## 3. Kelengkapan data dari endpoint

### Sudah lengkap atau berjalan
- Pesanan Shopee, TikTok Shop, dan WhatsApp Commerce.
- Retur dan keuangan TikTok Shop.
- Live TikTok Shop, per menit, per jam, per hari, dan per produk.
- Iklan harian Shopee dan TikTok Ads.
- Affiliate Shopee: rekomendasi affiliate (500 record), affiliate terkelola (348), produk kampanye open (500), kampanye targeted (158), dan detail targeted (1.969 record).
- Detail sesi live Shopee untuk seluruh 4.337 sesi (judul, waktu, status).

### Sebagian
- Video TikTok: 3.000 dari 26.500 video di jendela 28 hari. Batas 60 halaman dipasang untuk menjaga beban API. Menarik semuanya butuh sekitar 530 panggilan per siklus.
- Metrik live Shopee: hanya tersedia untuk sesi yang sedang berjalan. Sesi yang sudah selesai hanya punya detail; angka penjualan datang dari laporan.
- Affiliate TikTok Shop: `tt.partner_campaign` (detail kampanye) berjalan, tapi `records` 0, jadi bentuk payload-nya belum dipetakan.
- Ringkasan video `tt.shop_videos_overview`: payload-nya berbentuk objek, belum dipetakan ke tabel.

### Belum bisa ditarik
- Shopee Live: daftar sesi tidak tersedia lewat API (tiket ke Shopee masih menunggu).
- Shopee Live: produk per sesi dan komentar tidak dipakai (endpoint ada, belum diuji).
- Shopee Affiliate: beberapa endpoint masih gagal (`query_affiliate_list`, `conversion_report`, `validation_report`, `optimization_suggestion`).
- TikTok partner campaign products: gagal dengan kode 36009004 untuk sebagian kampanye.
- TikTok creator endpoints: kode 36009005, kemungkinan perlu scope tambahan.
- TikTok Affiliate Seller orders: belum punya parameter.
- Kampanye voucher (`1731289766265128136`): mengembalikan 98001004, bukan kampanye affiliate.

---

## 4. Endpoint yang ada tapi belum dipakai

Ini daftar dari `docs/endpoint-backlog.md`, yang belum diimplementasikan. Daftar lengkapnya ada di file itu.

### Shopee Affiliate (AMS, GET)
- `get_shop_performance`, `get_product_performance`, `get_content_performance`, `get_campaign_key_metrics_performance`, `get_open_campaign_performance`, `get_targeted_campaign_performance` sudah dipakai.
- Belum: `get_performance_data_update_time`, `get_targeted_campaign_addable_product_list`, `get_optimization_suggestion_product`, `batch_get_products_suggested_rate`, `get_open_campaign_batch_task_result`, `get_conversion_report`, `query_affiliate_list`.

### Shopee Live (GET, butuh user_id)
- Belum: `get_item_list`, `get_show_item`, `get_like_item_list`, `get_recent_item_list`, `get_item_set_list`, `get_item_set_item_list`, `get_session_item_metric`, `get_latest_comment_list`.
- Catatan: `get_session_item_metric` bisa memberi performa per produk di sesi, tapi kemungkinan hanya untuk sesi yang berjalan.

### Shopee Ads (GET)
- Belum: `get_all_cpc_ads_hourly_performance`, `get_product_campaign_daily_performance`, `get_product_campaign_hourly_performance`, `get_shop_toggle_info`, `get_recommended_keyword_list`, `get_recommended_item_list`, `get_product_level_campaign_setting_info`, `get_create_product_ad_budget_suggestion`, `get_product_recommended_roi_target`.
- `get_total_balance` sudah diuji dan berhasil.

### TikTok Live & Video (analytics)
- Belum: `videos/performances` (202403), `shop/performance/.../performance_per_hour`, `shop_products/{id}/performance`, `shop_skus/performance`, `shop_videos/{id}/performance`, `shop_videos/{id}/products/performance`, `live_rooms/*` (view_trend, traffic, user_portraits, product_stats, interactive_trend, gmv_trend, core_stats), `products/bestselling`, `creators/bestselling`, `videos/bestselling`, `lives/bestselling`, `shop_products/performance` (202605), `shop_videos/batch_performance`, `shop/performance` (202609), `shop_performances/overview` (202610), `ai_report/*`.
- Diuji dan belum ada: `shop_performances/metrics` (kode 38011502, tidak didukung di region ID).
- Belum jelas: `lives/bestselling` (kode 28001022 "date cannot be empty", kemungkinan hanya perlu parameter tanggal).

### TikTok Affiliate
- Belum: `affiliate_creator/*` (profiles, showcases, samples, shop_products, videos status), `affiliate_partner/202405/campaigns`, `creator_content_details`, `target_collaborations`, `sample_applications`, `compass/offline_tasks`, `marketplace_creators`, `creator_outreach/records`, `orders/search` (affiliate seller).

### TikTok Finance
- Belum: `statements`, `withdrawals`, `orders/unsettled`, `payments`, `account_transactions`, `account_balances`, `statement_transactions`.
- Keuangan dasar sudah ada di `tiktok_finance`, tapi endpoint statement dan saldo belum.

### TikTok Fulfillment dan Logistik
- Belum: `packages/search`, `packages/{id}`, `orders/{id}/tracking`, `warehouses`, `delivery_options`, `shipping_providers`, `seller_templates`, `tracking` (logistik).

### TikTok Ads (TikTok for Business)
- Daftar baca belum dibangun: auth/akun (`advertiser/get`, `advertiser/info`, `bc/get`), saldo dan biaya (`advertiser/balance/get`, `transaction/get`), kampanye dan iklan (`campaign/get`, `adgroup/get`, `ad/get`, `gmv_max/campaign/get`), laporan (`report/integrated/get`, `gmv_max/report/get`), audience.
- Ini butuh keputusan soal redirect URL di portal TikTok for Business (harus mengarah ke endpoint callback sendiri).

### Yang butuh persetujuan per endpoint (tulis)
- Semua endpoint POST/tulis (buat, ubah, hapus, kirim) tidak dibangun. Ini mencakup Shopee Affiliate, Shopee Live, Shopee Ads, TikTok Ads, TikTok Shop fulfillment, dan affiliate.

---

## 5. Masalah yang masih terbuka

- Penghapusan tabel `shopee_live_report` ditolak saat dijalankan. Tabel itu masih ada, dan sudah tidak dipakai dashboard.
- Beberapa key `shopee_live:test:*` di `sync_state` masih berisi kunci push RTMP dari uji lama. Sebaiknya dihapus; butuh persetujuan.
- Video TikTok: 60 halaman dari 26.500 video. Keputusan: naikkan batas atau tidak.
- `tt.partner_campaign` (detail kampanye) dan `tt.shop_videos_overview` belum dipetakan ke tabel khusus.
- Shopee Live: daftar sesi dan metrik sesi yang sudah selesai tidak tersedia lewat API.
- Session ID live Shopee untuk agen: sumbernya belum ditetapkan. Jalurnya sudah ada (`POST /admin/shopee-live/sessions`).

---

## 6. Trial penarikan data

Tiga dashboard uji:
1. Ads: https://dbperfads.vercel.app/
2. Live & Video: https://dblive.vercel.app/
3. KOL: https://kolperf.vercel.app

Data yang paling siap untuk trial:
- Ads: `shopee_ads_daily`, `tiktok_ads_daily` (Okt s/d Nov 2026).
- Live & Video: `tiktok_live_sessions`, `tiktok_live_daily`, `tiktok_live_hourly`, `shopee_live_sessions`, dan video TikTok (sebagian).
- KOL: `affiliate_api_data` untuk `shopee.*` dan `tt.partner_campaigns`, serta `tiktok_live_sessions` (affiliate).

Belum saya cek apakah tiga dashboard uji itu sudah membaca tabel-tabel di atas. Itu perlu dicocokkan saat trial.
