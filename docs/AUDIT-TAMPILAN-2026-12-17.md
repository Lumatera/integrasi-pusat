# Audit keseragaman tampilan — 17 Des 2026

Dikerjakan: **Senin 21 Des 2026, 08.00 WIB**. Aturan: hanya tampilan; data dan metrik tidak diubah.

Metode: login `claude-dev`, 57 halaman dashboard dimuat di browser (iframe, menunggu streaming selesai), dihitung panel, judul panel, tabel, KPI, tab, gaya tombol, dan jumlah `style=` inline; 6 halaman dicek dengan screenshot.

## Sudah seragam

Judul halaman (26px/600), judul panel (15px/600), kartu KPI + kartu utama ungu gelap, header tabel, filter tanggal global, chip Update/Sumber. Modul Shop, Live, KOL, Ads, CRM, Gudang, Wild, Sistem memakai komponen yang sama.

## Masih berbeda

- [ ] **1. Customer Happiness** (`/happiness`, `/happiness/cdp`, `/happiness/live-chat`, `/happiness/broadcast`). Tailwind dengan tema hijau `#127a60`; label HURUF KAPITAL berjarak, timestamp monospace, tab dua tingkat, header tabel kapital kecil tanpa latar, ±10 gaya tombol sendiri. **Kode milik Aniq: koordinasi dulu, jangan diubah tanpa izin.**
- [ ] **2. Creative Studio** (`/creative`). Tailwind zinc + emerald, tombol hitam "Impor CSV", label "PERIODE:" kapital, footer monospace, filter periode sendiri (bukan filter bar global). Pemilik kode belum jelas (author git `unknown`): tanyakan dulu.
- [ ] **3. SKU & Bundling** (`/sku`). Tabel tidak dibungkus `.panel`. Kolom isian "Stok · HPP · Harga" terpotong di kanan (kotak harga tidak terlihat, placeholder "tidak dilacak" terpotong). 605 `style=` inline. Prioritas tinggi: dipakai staff.
- [ ] **4. Panel tanpa judul (`.panel-head`)**: `/live/pengajuan` (3 panel), `/wild/panduan` (9), `/promo/campaign` (3), `/kol/affiliate`, `/akun` (3), `/akses`.
- [ ] **5. Tab beda gaya**: `/live/jadwal` dan `/live/kalender` memakai `kal-tabs`, bukan `.tabs` standar. (Happiness dan Creative juga tab sendiri, ikut poin 1–2.)
- [ ] **6. Halaman form padat masih tabel + isian inline**: `/live/kehadiran` (222 `style=`, 44 `details`), `/kol/samples` (197), `/promo/kelola` (187). Belum memakai pola kartu Settings/Pengaturan Live.

## Wajar beda (tidak perlu diubah)

Kartu marketplace `/shop` (`mp-*`), grid jadwal mingguan (`wk-*`), kalender (`dcal-*`), Dokumentasi API (`apidoc-*`): komponen khusus sesuai fungsinya.

## Sudah diperbaiki 17 Des (bukan tampilan)

- `/kol/campaign` kosong: `dash_affiliate_campaigns` error "cannot extract elements from a scalar" (Shopee mengirim `list: null`). Migrasi 0132.
- `/live/misi` gagal: `live_videos_host` statement timeout (16,7 dtk → 0,46 dtk) lewat index parsial video brand. Migrasi 0132.
