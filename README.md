# Pusat Integrasi: Marketplace Control Dashboard

Dashboard internal untuk enam modul: Shop, Live Commerce, Video, KOL & Affiliate, Ads, dan SKU & Bundling.
Data transaksi masuk dari API resmi Shopee, TikTok Shop, TikTok for Business, dan WhatsApp Commerce. Master SKU masuk lewat CSV dan input dashboard.

Acuan spesifikasi: `BRIEF.md` dan `API_PIPELINE_RULES.md` (folder `marketplace-dashboard`). Rencana dan penyimpangan dari spesifikasi: [docs/REBUILD-PLAN.md](docs/REBUILD-PLAN.md).

## Arsitektur singkat

```
API marketplace ──► Edge Function `integrasi` (konektor, OAuth, token refresh, backfill)
                    └► tabel per aplikasi API & per endpoint (shopee_orders, tiktok_orders, affiliate_api_data, ...)   ← raw
                         └► fungsi normalisasi (pg_cron) ─► tabel modul: shop_*, live_*, ads_*, kol_*, video_*
CSV master ─► validator (src/lib/sku) ─► raw_csv_imports ─► sku_*  (stok, HPP, harga, bundling, mapping)
tabel modul ─► mart_shop_daily, mart_overview_daily, mart_health_score_daily ─► alerts_evaluate() ─► ops_alerts
Next.js (src/app) ─► RPC dash_* lewat server (service role hanya di server) ─► halaman dashboard
```

Semua tabel modul memakai prefix di schema `public` (`core_`, `raw_`, `ops_`, `mart_`, `sku_`, `shop_`, `live_`, `ads_`, `kol_`, `video_`) karena API Supabase hanya membuka schema `public`. RLS aktif tanpa policy: browser tidak bisa membaca tabel apa pun.

## Struktur

```
src/app/(dash)/        halaman: / (Overview), shop, live, video, kol, ads, sku, health, decisions, settings
src/app/login/         login (akun admin yang sama dengan dashboard lama)
src/components/        filter global, KPI, grafik (Recharts), tabel (TanStack Table)
src/lib/sku/           parser & validator CSV master SKU (+ test)
src/lib/               akses database (server), format angka, filter tanggal WIB
supabase/migrations/   0015+ = rombak (fondasi, normalisasi, mart, alert, fungsi baca dashboard)
supabase/functions/integrasi/   Edge Function konektor API (tetap berjalan)
public/                halaman statis lama: /beranda, /privacy, /terms, /support, /docs, /admin (dashboard lama)
```

## Setup lokal

1. `npm install`
2. Buat `.env.local` (jangan di-commit):
   ```
   SUPABASE_URL=https://pmulgfhxpqlsdkqhzhbh.supabase.co
   SUPABASE_SERVICE_ROLE_KEY=<service role key, hanya di server>
   ```
3. `npm run dev`, buka http://localhost:3000, masuk dengan akun admin.
4. `npm test` untuk test parser CSV, validasi, dan perhitungan HPP/stok bundling.

Di Vercel, dua variabel di atas diset sebagai environment variable project (Production). Jangan pernah diberi prefix `NEXT_PUBLIC_`.

## Cara connect toko

Connect dan otorisasi ulang masih lewat dashboard lama di `/admin/` → Pengaturan → Koneksi (alur OAuth Shopee, TikTok Shop, TikTok Ads, WhatsApp sudah berjalan di Edge Function). Status koneksi tampil di halaman **Sync & Data Health**. Setelah scope TikTok ditambah, setiap toko perlu otorisasi ulang.

## Jadwal (pg_cron)

| Job | Jadwal | Isi |
|---|---|---|
| `integrasi-sync` | tiap menit | Edge Function menarik data API (incremental + backfill bertahap) |
| `shop-normalize` | tiap menit | order baru/berubah → `shop_orders`, `shop_order_items` (watermark per platform) |
| `pipeline-tick` | tiap 10 menit | normalisasi Live/Ads/KOL/Video (restatement 1 hari), mapping SKU, stok dari order, mart 7–30 hari, health score |
| `backfill-tick` | tiap menit | backfill historis per bulan (mapping + mart) sampai 2022-01, lalu berhenti sendiri |
| `alerts-evaluate` | menit 5 dan 35 | rules engine → `ops_alerts` |

## Menjalankan sync manual

Di SQL editor Supabase:

```sql
select shop_normalize_batch('shopee', 30000);      -- juga 'tiktok_shop', 'whatsapp'
select pipeline_tick();                            -- normalisasi modul + mart + health
select mart_refresh_shop('2026-11-01', '2026-11-30');
select mart_refresh_overview('2026-11-01', '2026-11-30');
select alerts_evaluate();
```

Setiap run tercatat di `ops_sync_runs` dan tampil di Sync & Data Health.

## Menambah modul baru

1. Simpan respons API per endpoint (tabel sendiri atau `affiliate_api_data` dengan `api` = `<app>.<endpoint>`).
2. Buat tabel modul `<modul>_*` + fungsi `<modul>_normalize(p_since)` yang upsert idempoten dan mencatat `ops_sync_runs`.
3. Panggil fungsi itu dari `pipeline_tick()`, tambahkan agregatnya ke `mart_refresh_overview` bila perlu.
4. Buat fungsi baca `dash_<modul>(p_from, p_to, p_platform)` dan halaman `src/app/(dash)/<modul>/page.tsx`.

## Aturan penting

- GMV gross tidak dikurangi apa pun. Cancel dan refund ditampilkan terpisah. Net revenue = GMV − cancel − refund.
- IDR saja. Data dengan mata uang lain ditolak (contoh: sesi live TikTok berlabel USD tidak dihitung).
- Stok dashboard adalah sumber kebenaran. Pengurangan stok dari order idempoten per platform + order + item. **Push stok ke marketplace belum aktif** dan hanya diaktifkan atas permintaan.
- **GATE PRODUKSI:** metode login produksi wajib ditentukan sebelum dashboard dipakai untuk keputusan bisnis sensitif. Saat ini dashboard memakai login admin yang sudah ada.
