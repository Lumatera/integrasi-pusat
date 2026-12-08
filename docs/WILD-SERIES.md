# Wild Series Control

Modul `wild` (menu **Wild Series**, hanya akun akses penuh: developer/superadmin; perhitungan & kontrol tanggung jawab pemilik). Pengganti situs lama di GPT Sites,
dibangun dari dokumen "Spesifikasi Fungsional & Aturan Bisnis — Wild Series Control v1.0 (baseline v107)".

Tampilan boleh berubah. Aturan bisnis dan rumus di bawah tidak boleh berubah tanpa adendum PKS, dan perubahan dicatat
sebagai versi parameter baru dengan tanggal berlaku.

## Halaman

| Path | Isi |
|---|---|
| `/wild` | Ringkasan: KPI sales per produk/ukuran, grafik harian, per kanal, target bulan berjalan, ringkasan PO & finance |
| `/wild/penjualan` | Filter produk/ukuran, kanal × produk, rekap harian, rincian transaksi (bukti) |
| `/wild/target` | Target PKS: capaian unit & **nilai Rupiah** per ukuran/SKU, alokasi target hak NAI Rp1 M, parameter + riwayat versi |
| `/wild/kontrol` | Kontrol PKS: ringkasan akta, arus perhitungan kontrak, jadwal (laporan pertama, evaluasi, lead time, batas kirim, target selesai) |
| `/wild/pengajuan` | Pengajuan Harga khusus: Draft BD → Review tim → Persetujuan NAI (bukti) → Pelaksanaan → Evaluasi; peran tim |
| `/wild/pembayaran` | Pembayaran & Mutasi: target pembayaran NAI per bulan (alokasi invoice), rencana master, debit bank Moota, pencocokan |
| `/wild/stok` | PO, pengiriman vendor, penerimaan (PIC, bukti, selisih), HPP barang diterima, stok gudang |
| `/wild/finance` | Tab Ringkasan, Parameter, Invoice, Pembayaran, Alokasi, Panduan |
| `/wild/report` | Report NAI Daily/Weekly/Monthly (pratinjau → Final), Report History, revisi, cetak/PDF |
| `/wild/rekonsiliasi` | Rekap per sumber, dasar tanggal, pengecualian SKU, status COD, Daily vs Weekly, upload Lazada/Blibli, retur/comp, audit log |
| `/wild/panduan` | Aturan & rumus |

## Data (migrasi `0074_wild_series.sql`)

- `ws_products`, `ws_params` (key, product, value/value_text, effective_from). Nilai dibaca dengan `ws_param(key, product, date)`.
- `ws_sales_lines`: hasil penjualan per komponen produk Wild, diisi ulang oleh `ws_refresh(p_from, p_to)`
  (pg_cron `wild-refresh` tiap 5 menit untuk 45 hari terakhir; tombol **Muat Ulang Modul**). Log di `ops_sync_runs` (module `wild`).
- `ws_sku_components`: SKU tunggal & bundle → produk Wild, exact match lewat `sku_single`, `sku_bundle`, `sku_bundle_component`.
- `ws_wa_state`, `ws_order_events`: status WhatsApp & riwayatnya. Waktu kirim COD = pertama kali resi terlihat
  (pesanan lama saat modul dipasang memakai tanggal pesanan, ditandai perkiraan).
- `ws_manual_orders`: upload CSV Lazada/Blibli (`order_id, tanggal, sku, qty[, nilai, status]`), semua-atau-tidak.
- `ws_adjustments`: retur/complimentary (sumber Barang In/Out), dibatalkan dengan alasan, tidak dihapus.
- `ws_po`, `ws_po_lines`, `ws_shipments` (`qty_received` null = dalam perjalanan).
- `ws_invoices`, `ws_payments`, `ws_allocations` (trigger menolak alokasi melebihi sisa pembayaran/invoice).
- `ws_reports`: snapshot Final (payload tidak bisa diubah, tidak bisa dihapus; revisi = versi baru, lama → `digantikan`).
- `ws_audit`: semua perubahan dari halaman.

## Sumber spreadsheet (migrasi `0075_wild_sheets.sql`)

Stock, PO, Surat Jalan, Retur, Complimentary, Sales Lazada, dan Finance **hanya** diubah di Google Spreadsheet.
Form input manualnya sudah dihapus dari halaman; dashboard membaca saja.

| Sumber (`ws_sheet_sources.key`) | Spreadsheet · tab | Ke tabel | Aturan |
|---|---|---|---|
| `stock` | DATA PENJUALAN DAN PO · Master Stock | `ws_stock` | baris SKU Wild; ERP, WACOM, dialokasikan, fisik, selisih SO |
| `po` | DATABASE PENJUALAN DAN PO · PO Q2 DOMINANT WILD SERIES 2026 | `ws_po`, `ws_po_lines` | hanya tab rekap (tab PART tidak dibaca); kolom DI TERIMA per tanggal → `receipts` |
| `sj` | DATA PENJUALAN DAN PO · Tracking Surat Jalan | `ws_shipments` | baris SKU Wild, dijumlah per no. SJ × produk; diterima = tanggal SJ |
| `retur` | Barang In dan Out · Database Return OUT | `ws_adjustments` (retur) | kategori **Penjualan** dan status **Layak** saja |
| `comp` | Barang In dan Out · Database Barang Keluar Tanpa Pembelian | `ws_adjustments` (complimentary) | **semua** kategori (Free Gift, Sample, Aset Konten, Aset Live, Keperluan Pribadi) |
| `lazada` | Lazada_Raw · semua tab `Lazada_YYYY_MM` | `ws_manual_orders` (lazada) | SKU DOMW/SIDEFW; item batal/gagal/retur tidak dihitung; **data pribadi pembeli tidak diambil** |
| `fin_param`, `fin_invoice`, `fin_payment`, `fin_alloc` | Wild Series Control · Parameter, Invoice, Pembayaran, Alokasi | `ws_sheet_params`, `ws_invoices`, `ws_payments`, `ws_allocations` | status verifikasi Ditolak/Batal = batal; tanggal Invoice dibaca bulan/tanggal, Pembayaran & Alokasi tanggal/bulan |

- Alur: pg_cron `wild-sheets` tiap 15 menit → `ws_sheets_trigger()` → Edge Function `/internal/wild-sheets` (service account,
  scope `spreadsheets.readonly`) → `ws_sheet_rows` → `ws_sheets_apply(p_sources)`. Tombol **Sinkron spreadsheet** di halaman memicu hal yang sama.
- Kredensial: secret Edge Function `GOOGLE_SERVICE_ACCOUNT_JSON` (isi file key JSON). Kelima spreadsheet di-share ke email service account sebagai **Viewer**.
- Setiap sumber berdiri sendiri: format berubah (judul kolom tidak ditemukan) → sumber itu berstatus error, data terakhir yang berhasil tetap dipakai.
- Baris dari sheet dicatat apa adanya; pengaman alokasi (`ws_allocation_guard`) hanya untuk input manual. Alokasi melebihi invoice
  dan uang muka tanpa invoice muncul di daftar periksa Finance.
- Rumus invoice di sheet (qty × HPP Rp122.100, kategori Rebranding) disimpan apa adanya; rumus modul (`invoice_formula`) tidak diubah.

## Tarif acuan & nilai Rupiah (migrasi `0076_wild_tarif.sql`)

- `harga_dasar` = tarif acuan operasional pemilik: 50 ml Rp250.000, 100 ml Rp350.000 (berlaku 15 Jun 2026; dikonfirmasi pemilik 7 Des 2026 tidak pernah berubah). Rekap hak NAI = qty × tarif × `nai_pct` (65%)
  → Rp162.500 / Rp227.500 per pcs. Acuan operasional, bukan Gross/Net Revenue terverifikasi. Teruji sama dengan situs lama
  (report 22–30 Nov = Rp245.765.000; kewajiban 72.206 pcs diterima = Rp12.505.870.000).
- `nai_target_rp` per SKU (325/325/175/175 jt) dan `nai_commitment` Rp1 M/bulan (setelah bulan evaluasi pertama).
- Report (keputusan pemilik 7 Des 2026): Juni–Juli tetap metode lama (Sales − Retur + Comp) × 65%. Mulai Agustus weekly & monthly =
  sales × tarif × 65%. Retur dilampirkan, **bukan kewajiban** (barang kembali dari customer). Complimentary = barang keluar gratis yang
  ditanggung AKN: **kewajiban ke NAI** sebesar qty × tarif × 65%, ditagihkan di report **bulanan** (total kewajiban bulan = rekap sales + comp).
- Report historis = invoice Hak NAI di Finance; periode = sehari setelah invoice sebelumnya s.d. tanggal invoice (nama file bukti
  INV0017–INV0020 salah tempel, jadi tidak dipakai). Dibandingkan dengan hitungan dashboard per periode.
- `loadAgg` membaca `ws_agg` per potongan 31 hari (batas 1.000 baris PostgREST; sebelum perbaikan, data setelah ±Okt terpotong).

## Master payment & Pengajuan Harga (migrasi `0077_wild_master_pengajuan.sql`)

- Sumber `master_plan` (Rincian Detail, kolom I = rekening CV NAI 1340077777141), `master_moota` (Mutasi Moota, uraian berisi
  NUANSA AROMA INDONESIA, DB), `master_recon` (Rekonsiliasi APRV PAID, kolom E = rekening CV NAI). Edge Function hanya menyimpan baris
  yang cocok + baris judul kolom; data pembayaran lain perusahaan tidak disimpan. Tabel: `ws_pay_plans`, `ws_bank_debits`, `ws_pay_recon`.
- KPI: pengajuan aktif = Payment & masuk rekap; menunggu approval = PENDING/perlu validasi & belum dibayar; PAID perlu dicocokkan =
  PAID di master tanpa debit bank dengan nominal sama ±3 hari (pencocokan otomatis, usulan; pemeriksa tetap cek bukti Kopra).
- Pengajuan Harga: `ws_price_requests`, `ws_price_request_events`, `ws_team_roles` (bd/marketplace/finance/pemilik; akun akses penuh = pemilik).
  Aturan perpindahan status di `src/lib/wild/pengajuan.ts` (diuji). Pemeriksaan harian: `ws_daily_checks` (bar status di semua halaman Wild).

## Aturan inti

- SKU exact match; DOM ≠ DOMW, SIDE ≠ SIDEFW. Tidak cocok → pengecualian, tidak masuk total.
- Shopee/TikTok: status paid/returned, tanggal order WIB, qty − cancelled_qty, IDR saja.
  Diputuskan pemilik 8 Des 2026: penjualan diakui pada **tanggal pesanan**, termasuk pesanan yang masih dikirim
  (COD maupun non-COD), bukan saat diterima/selesai. Situs lama GPT Sites baru menghitung pesanan TikTok setelah terkirim,
  sehingga minggu berjalan di sana tampak lebih rendah; itu bukan acuan.
- WhatsApp non-COD: tanggal bayar. COD: sejak dikirim, dihitung sekali; batal/gagal/belum kirim tidak dihitung.
- Daily = sales; Weekly = Σ Daily; Monthly = Sales − Retur + Complimentary.
- Invoice: Jun–Jul `(S − R + C) × 65%`, mulai Agustus `S × 65%` (parameter `invoice_formula` bertanggal). HPP tidak dipotong ulang.
- Target 5.500 pcs/bulan (DOMW50 1788, SIDEFW50 1787, DOMW100 962, SIDEFW100 963), capaian tidak dibatasi.

## Perlu verifikasi (ditandai di UI)

- `harga_dasar` per produk (dasar nilai invoice) belum ada; nilai invoice tidak dihitung sampai diisi.
- Bulan evaluasi = bulan kalender, bulan pertama mulai launching 15 Jun 2026.
- PO historis 72.500 / 3 pengiriman / min 20.000 / lead time 45 hari.
- Isi bundle belum punya tanggal berlaku di master SKU.
- Format spreadsheet Lazada/Blibli dan Barang In/Out.
