# Rencana Rombak Besar: Integrasi Pusat → Marketplace Control Dashboard

Acuan: `/Users/maul/marketplace-dashboard/BRIEF.md` dan `API_PIPELINE_RULES.md`.

Keputusan user:
- Tidak membuat project Supabase baru. Data yang ada dirombak sesuai kebutuhan.
- Website lama (repo ini) dirombak penuh.
- Tidak ada push ke marketplace sampai user minta secara eksplisit.

## 1. Input master (sudah tersedia di folder marketplace-dashboard)

| File | Baris data | Isi |
|---|---|---|
| MASTER_SKU_TUNGGAL.csv | 187 | master SKU tunggal (kode, nama, brand, kategori, status, unit, qty stock) |
| MASTER_SKU_BUNDLING.csv | 837 | bundling dan komponen (SKU tunggal 1–5) |
| MASTER-STOCK.csv | 96 | stok cutoff gudang (SKU ERP, qty stock, dialokasikan) |
| HPP.csv | 111 | BOM per SKU, kolom TOTAL HPP |

Aturan dari spesifikasi: kolom QTY STOCK di MASTER_SKU_TUNGGAL diabaikan, stok awal dari MASTER-STOCK. SKU yang tidak ada di MASTER-STOCK = stok 0.

## 2. Pemetaan tabel lama → struktur baru

| Sekarang (project pmulgfhxpqlsdkqhzhbh) | Tujuan | Catatan |
|---|---|---|
| `marketplace_connections` | `core.connection` | tambah kolom status `connected / needs_reauth / not_connected`, `granted_scopes` |
| `shopee_orders`, `tiktok_orders`, `wa_orders` | `shop.orders`, `shop.order_items` | dinormalisasi per marketplace, `sku_id` mengacu ke `sku.sku_single` |
| `shopee_products`, `tiktok_products` | `shop.products` | |
| `tiktok_returns` | `shop.returns` | |
| `shopee_live_sessions`, `tiktok_live_hourly`, `tiktok_live_sessions` | `live.sessions`, `live.session_metrics` | TikTok live termasuk di fase 3 sesuai spesifikasi |
| `shopee_live_items`, `shopee_live_item_metric`, `shopee_live_comments` | `live.session_items`, `live.session_item_metrics`, `live.comments` | sudah dalam bentuk per endpoint |
| `shopee_ads_daily`, `tiktok_ads_daily`, `tt_ads.campaign_daily` (affiliate_api_data) | `ads.campaign_metrics_daily`, `ads.campaigns` | |
| `affiliate_api_data` `shopee.conversion`, `shopee.affiliate_detail`, `shopee.ams_day` | `kol.affiliate_sales_daily`, `kol.creators`, `kol.commissions` | |
| `affiliate_api_data` `tt.affiliate_orders`, `tt.sample_applications`, `tt.creator_outreach` | `kol.affiliate_sales_daily`, `kol.samples`, `kol.outreach` | TikTok affiliate fase 3 |
| `affiliate_api_data` `tt.videos_daily`, `tt.shop_videos_performance` | `video.videos`, `video.video_metrics_daily` | fase 3 |
| `tiktok_finance`, `tt.fin_*` | `shop.settlements`, `shop.withdrawals`, `shop.unsettled_orders` | |
| `sync_state` | `ops.sync_runs` (+ watermark per endpoint) | key-value lama dipecah jadi baris audit |
| `affiliate_api_data` lainnya (probe, test) | dihapus setelah verifikasi | |

Data tabel lama dipindah dengan migrasi terverifikasi (jumlah baris dan total dicek sebelum tabel lama dihapus). Tidak ada penghapusan tanpa konfirmasi tertulis.

## 3. Fase kerja

**Fase 0: Fondasi**
- Migrasi schema `core`, `raw`, `ops`, `mart`, `sku`, `shop`, `live`, `ads`, `kol`, `video`.
- Dashboard dipindah ke Next.js + TypeScript, dengan halaman per modul kosong.
- Selesai jika: migrasi berhasil, build jalan, halaman kosong tampil.

**Fase 1: Shop, Live, SKU & Bundling**
- Import CSV master (validasi ketat, seluruh file ditolak bila ada error).
- Order → stok (tanpa push) dan mapping SKU.
- Selesai jika: spot check angka cocok dengan portal, re-import tidak menggandakan data, HPP bundling = jumlah komponen.

**Fase 2: Overview & Data Health**
- `mart.overview_daily`, health score, Sync Monitor.

**Fase 3: Ads, KOL & Affiliate, Video**
- Termasuk TikTok affiliate, video, dan TikTok Shop Analytics sesuai scope yang sudah aktif.
- Setelah scope aktif, setiap toko harus otorisasi ulang. Cek `granted_scopes`.

**Fase 4: Alert & Decision Center**

**Fase 5: Push stok ke marketplace** (hanya setelah user minta secara eksplisit)

## 4. Yang perlu diverifikasi sebelum Fase 0 dimulai
- Migrasi DDL akan dijalankan di database produksi yang sama. Setiap migrasi dicek hasilnya sebelum lanjut.
- Tabel lama tidak dihapus sebelum data tersalin dan dicocokkan.

## 5. Status pelaksanaan (2026-12-02)

| Fase | Status | Bukti |
|---|---|---|
| 0 Fondasi | Selesai | Migrasi 0015–0023 diterapkan. Next.js 16 + TS di `src/`, build Vercel lulus, production di integrasi-pusat.vercel.app |
| 1 Shop + Live + SKU | Selesai | 1.954.404 order ternormalisasi = jumlah baris sumber (Shopee 843.485, TikTok 1.106.507, WA 4.412). Import CSV: 191 SKU tunggal, 96 stok, 828 bundling. Re-import: 0 perubahan. HPP bundling = jumlah komponen (dicek di `sku_bundle_view`). 20 test lulus |
| 2 Overview + Data Health | Selesai | `mart_shop_daily`, `mart_overview_daily`, `mart_health_score_daily`; backfill historis berjalan otomatis per bulan |
| 3 Ads, KOL, Video | Selesai (dari data yang sudah ditarik) | ads_campaign_daily 26.5 rb baris, kol_affiliate_orders 130 rb, video_metrics_daily 305 rb, live_sessions 9,7 rb; tabel `*_history` mencatat perubahan angka |
| 4 Alert & Decision Center | Selesai | 9 rule; diuji dengan data dummy dalam transaksi yang di-rollback (gmv_drop, roas_low, spend_jump terpicu) |
| 5 Push stok | Tidak dikerjakan | Menunggu permintaan eksplisit |

## 6. Penyimpangan dari spesifikasi (perlu diketahui)

1. **Schema**: modul dipisah dengan prefix tabel di `public` (`shop_orders`, bukan `shop.orders`) karena API Supabase hanya membuka `public`.
2. **Login tetap aktif**: spesifikasi tahap awal tanpa login, tetapi situs ini sudah dipakai produksi dan berisi data bisnis. Dashboard baru memakai akun admin yang sama dengan dashboard lama. Metode login produksi tetap keputusan user (GATE PRODUKSI).
3. **Konektor**: penarikan API tetap di Edge Function `integrasi` (sudah berjalan, token & backfill aktif). Lapisan raw = tabel per aplikasi API & per endpoint yang sudah ada; normalisasi ke tabel modul berjalan di database.
4. **OAuth connect / re-auth** masih lewat dashboard lama `/admin/`.
5. **Tidak ada DELETE/DROP** di migrasi rombak. Komponen bundling yang hilang dari CSV ditandai `active = false`. Tabel lama tidak dihapus.
6. **Definisi GMV**: nilai item (harga jual × qty) semua order kecuali yang belum dibayar (UNPAID), termasuk yang kemudian batal. Batal & refund terpisah.
