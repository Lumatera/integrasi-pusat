import { requirePage } from '@/lib/access';
import { PageHead } from '@/components/page-head';
import { Verify } from '../_ui';

export default async function WildGuide() {
  await requirePage('wild', 'panduan');
  return (
    <>
      <PageHead title="Wild Series · Panduan" bare desc="Aturan bisnis & rumus modul. Tampilan boleh berubah; aturan dan rumus di bawah tidak boleh berubah tanpa adendum PKS yang dicatat sebagai parameter baru." />
      <div className="grid grid-2">
        <section className="panel stack">
          <h2>Produk & SKU</h2>
          <ul className="small stack" style={{ paddingLeft: 18 }}>
            <li>Produk: Dominant Wild 50ml/100ml (DOMW50, DOMW100) dan Side Effect Wild 50ml/100ml (SIDEFW50, SIDEFW100).</li>
            <li>SKU: SCNT-DOMW-50-BOX-U, SCNT-DOMW-100-BOX-U, SCNT-SIDEFW-50-BOX-U, SCNT-SIDEFW-100-BOX-U.</li>
            <li>Pencocokan SKU <b>persis</b>, tanpa fuzzy. DOM ≠ DOMW, SIDE ≠ SIDEFW. SKU yang tidak cocok masuk daftar pengecualian dan tidak pernah masuk total.</li>
            <li>Bundle diurai ke komponen sesuai qty komponen di master bundle (modul SKU & Bundling). Bundle tanpa komponen valid = error mapping.</li>
            <li><Verify>Belum didukung</Verify> Perubahan isi bundle bertanggal berlaku belum tersedia di master bundle; isi bundle yang aktif saat ini dipakai untuk semua tanggal.</li>
          </ul>
        </section>
        <section className="panel stack">
          <h2>Pengakuan penjualan</h2>
          <ul className="small stack" style={{ paddingLeft: 18 }}>
            <li>Shopee & TikTok Shop: pesanan dibayar (termasuk yang kemudian retur), tanggal order WIB, qty dikurangi qty batal.</li>
            <li>WhatsApp non-COD: dihitung saat dibayar (tanggal bayar).</li>
            <li>WhatsApp COD: dihitung saat dikirim walau belum dibayar. COD → PAID tidak menambah hitungan. Dibuat, belum dikirim, batal, atau gagal kirim tidak dihitung. Retur lewat adjustment.</li>
            <li>Dedupe memakai kunci pesanan yang stabil (kanal + order ID + baris). Riwayat status disimpan.</li>
            <li>Lazada & Blibli: dari upload CSV; status yang terlihat batal/retur tidak dihitung.</li>
            <li>Semua periode memakai WIB.</li>
          </ul>
        </section>
        <section className="panel stack">
          <h2>Laporan</h2>
          <ul className="small stack" style={{ paddingLeft: 18 }}>
            <li><b>Daily</b> = sales saja. <b>Weekly</b> = jumlah Daily. <b>Monthly</b> mulai Agustus = sales saja (sama seperti Weekly), ditambah kewajiban complimentary yang ditagihkan bulan itu; retur hanya dilampirkan dan bukan kewajiban (sumber Barang In/Out).</li>
            <li>Juni–Juli memakai metode lama: Sales − Retur + Complimentary. Metode yang dipakai mengikuti formula invoice di parameter pada tanggal periode.</li>
            <li>Laporan diterbitkan dengan status Final (snapshot tetap). Koreksi = versi revisi baru; versi lama berstatus Digantikan dan tetap tersimpan.</li>
            <li>Laporan pertama paling lambat 14 hari sejak launching, berikutnya tiap 7 hari.</li>
            <li>PDF: buka laporan di Report History, klik Cetak / Simpan PDF.</li>
          </ul>
        </section>
        <section className="panel stack">
          <h2>Target PKS</h2>
          <ul className="small stack" style={{ paddingLeft: 18 }}>
            <li>5.500 pcs/bulan gabungan: DOMW50 1.788, SIDEFW50 1.787, DOMW100 962, SIDEFW100 963.</li>
            <li>Capaian % tidak dibatasi 100%. Sisa = target − aktual.</li>
            <li>Launching 15 Juni. <Verify>Perlu verifikasi</Verify> Bulan evaluasi memakai bulan kalender; bulan pertama dimulai dari tanggal launching.</li>
          </ul>
        </section>
        <section className="panel stack">
          <h2>Revenue & hak NAI</h2>
          <ul className="small stack" style={{ paddingLeft: 18 }}>
            <li>Net Revenue = Gross − biaya penjualan. Hak NAI ≈ 65%. Porsi AKN 35% bukan laba bersih AKN.</li>
            <li>Invoice Jun–Jul = (Sales − Retur + Comp) × hak NAI. Mulai Agustus = Sales × hak NAI; complimentary ditagihkan terpisah di report bulanan, retur dilampirkan dan bukan kewajiban. Berlaku sesuai tanggal di parameter.</li>
            <li>Persentase hak NAI diambil dari parameter. Bila parameter kosong, nilai rekap NAI tampil “–” dan laporan memberi tanda perlu verifikasi; tidak ada angka bawaan.</li>
            <li>HPP tidak dipotong ulang. HPP 50ml Rp49.100, 100ml Rp73.000; HPP pengadaan = qty diterima × HPP.</li>
            <li><Verify>Perlu verifikasi</Verify> Harga dasar per pcs untuk nilai invoice belum ada di dokumen. Selama kosong, nilai invoice tidak dihitung.</li>
          </ul>
        </section>
        <section className="panel stack">
          <h2>Stok, PO & Finance</h2>
          <ul className="small stack" style={{ paddingLeft: 18 }}>
            <li>Dalam perjalanan ≠ diterima. Penerimaan mencatat PO, pengiriman, tanggal, qty kirim/terima, selisih, bukti, PIC.</li>
            <li><Verify>Historis, perlu verifikasi</Verify> PO total 72.500 pcs, 3 pengiriman, minimal 20.000 per pengiriman, lead time 45 hari.</li>
            <li>Setiap pembayaran dicatat sekali dengan bukti; alokasi tidak boleh hitung ganda. Pembayaran tanpa bukti/tak teridentifikasi masuk daftar periksa. Sisa tidak final sebelum rekonsiliasi.</li>
          </ul>
        </section>
        <section className="panel stack">
          <h2>Sinkronisasi & audit</h2>
          <ul className="small stack" style={{ paddingLeft: 18 }}>
            <li>Data dihitung ulang oleh scheduler database tiap 5 menit (45 hari terakhir untuk Shopee/TikTok; seluruh data WhatsApp & upload).</li>
            <li>Bila sinkronisasi gagal, data terakhir yang valid tetap dipakai dan error tampil di status sinkron.</li>
            <li>Tombol <b>Muat Ulang Modul</b> menjalankan perhitungan ulang segera.</li>
            <li>Semua perubahan tercatat di Audit log (Rekonsiliasi & Sumber).</li>
          </ul>
        </section>
        <section className="panel stack">
          <h2>Prinsip</h2>
          <ul className="small stack" style={{ paddingLeft: 18 }}>
            <li>Nilai atau rumus yang belum ada di dokumen tidak dikarang; ditandai <Verify>perlu verifikasi</Verify>.</li>
            <li>Data tidak dihapus. Koreksi = batalkan dengan alasan lalu catat ulang.</li>
          </ul>
        </section>
      </div>
    </>
  );
}
