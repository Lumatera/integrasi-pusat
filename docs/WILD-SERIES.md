# Wild Series Control

Modul `wild` (menu **Wild Series**, hanya akun akses penuh: developer/superadmin). Pengganti situs lama di GPT Sites,
dibangun dari dokumen "Spesifikasi Fungsional & Aturan Bisnis — Wild Series Control v1.0 (baseline v107)".

Tampilan boleh berubah. Aturan bisnis dan rumus di bawah tidak boleh berubah tanpa adendum PKS, dan perubahan dicatat
sebagai versi parameter baru dengan tanggal berlaku.

## Halaman

| Path | Isi |
|---|---|
| `/wild` | Ringkasan: KPI sales per produk/ukuran, grafik harian, per kanal, target bulan berjalan, ringkasan PO & finance |
| `/wild/penjualan` | Filter produk/ukuran, kanal × produk, rekap harian, rincian transaksi (bukti) |
| `/wild/target` | Target & Kontrol PKS: capaian per bulan evaluasi, jadwal laporan, parameter + riwayat versi |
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

## Aturan inti

- SKU exact match; DOM ≠ DOMW, SIDE ≠ SIDEFW. Tidak cocok → pengecualian, tidak masuk total.
- Shopee/TikTok: status paid/returned, tanggal order WIB, qty − cancelled_qty, IDR saja.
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
