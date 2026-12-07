import Link from 'next/link';
import { requirePage } from '@/lib/access';
import { Kpi } from '@/components/kpi';
import { DataTable } from '@/components/data-table';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { addDays, todayWib } from '@/lib/filters';
import { dateOnly, int, rp } from '@/lib/format';
import { loadParams, loadPo, loadSheetParams, num, paramAt, targetsAt } from '@/lib/wild/data';
import { total } from '@/lib/wild/rules';

// Tambah n bulan kalender pada tanggal ISO (tanggal dipotong ke akhir bulan bila perlu).
function addMonths(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))).toISOString().slice(0, 10);
}
const dmy = (s: string | null | undefined) => {
  const m = s?.match(/^(\d{2})-(\d{2})-(\d{4})$/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
};

export default async function WildKontrol() {
  await requirePage('wild', 'kontrol');
  const today = todayWib();
  const view = async () => {
    const [params, sheet] = await Promise.all([loadParams(), loadSheetParams()]);
    const po = await loadPo(params);
    // Tanggal kontrak dari tab Parameter spreadsheet Finance (bersumber & disahkan); cadangan: parameter modul.
    const sp = (re: RegExp) => dmy(sheet.find((r) => re.test(r.label))?.value_text);
    const launch = sp(/^tanggal launching/i) ?? paramAt(params, 'launch_date', null, today)?.value_text ?? '2026-06-15';
    const signed = sp(/penandatanganan pks/i);
    const poValid = sp(/po sah diterima/i);
    const firstShip = sp(/pengiriman pertama/i);
    const firstDays = num(paramAt(params, 'first_report_days', null, today)) ?? 14;
    const every = num(paramAt(params, 'report_every_days', null, today)) ?? 7;
    const lead = num(paramAt(params, 'po_lead_days', null, today)) ?? 45;
    const commitment = num(paramAt(params, 'nai_commitment', null, today));
    const target = total(targetsAt(params, today) as Record<string, number>);

    const firstReport = addDays(launch, firstDays);
    let next = firstReport;
    while (next < today) next = addDays(next, every);
    const evalEnd = addDays(addMonths(launch, 1), -1);
    const leadDue = poValid ? addDays(poValid, lead) : null;
    const shipDeadline = firstShip ? addMonths(firstShip, 3) : null;
    const projectEnd = signed ? addMonths(signed, 12) : null;
    const ships = [...new Map(po.shipments.map((s) => [s.ship_no, s])).values()];
    const lastShip = po.shipments.map((s) => s.sent_date).filter(Boolean).sort().pop() ?? null;
    const firstRecv = po.lines.flatMap((l) => (l.receipts ?? []).map((r) => r.date)).filter(Boolean).sort()[0] ?? null;

    const schedule = [
      { item: 'Laporan dan pembayaran pertama', date: firstReport, basis: `Paling lambat ${firstDays} hari kalender sejak launching · Pasal 12 ayat 6–7` },
      { item: 'Jadwal laporan/pembayaran berikutnya', date: next, basis: `Setiap ${every} hari kalender; jadwal ini belum membuktikan pembayaran` },
      { item: 'Akhir bulan evaluasi (acuan kalender)', date: evalEnd, basis: 'Satu bulan sejak launching; bukan otomatis bulan Juni' },
      { item: 'Lead time produksi', date: leadDue, basis: `Maksimal ${lead} hari kalender sejak PO sah diterima${poValid ? ` (${dateOnly(poValid)})` : ''}` },
      { item: 'Batas seluruh pengiriman', date: shipDeadline, basis: `3 bulan sejak pengiriman pertama${firstShip ? ` (${dateOnly(firstShip)})` : ''}; penerimaan bukan bukti tanggal kirim` },
      { item: 'Target penyelesaian project', date: projectEnd, basis: '12 bulan sejak penandatanganan, memperhatikan performa aktual' },
    ].map((r) => ({ ...r, status: r.date == null ? 'Tanggal sumber belum ada' : r.date < today ? 'Lewat' : 'Mendatang' }));

    return (
      <>
        <PageHead title="Wild Series · Kontrol PKS" bare
          desc="Akta No. 06, 19 Juni 2026 · PT Aromantika Kreasi Nusantara / CV Nuansa Aroma Indonesia. Halaman ini membedakan ketentuan kontrak, alokasi operasional, dan realisasi yang masih perlu rekonsiliasi." />
        <section className="kpis">
          <Kpi lead label="Target gabungan bulanan" cur={target} f="int" note="DOMW + SIDEFW, seluruh ukuran · Pasal 13 ayat 1" />
          <Kpi label="Komitmen setelah evaluasi" cur={commitment} f="rp" note="Per bulan; bulan pertama sejak launching adalah evaluasi · Pasal 12 ayat 15–19 & Pasal 13" />
          <div className="kpi"><span className="label">Target penyelesaian project</span><span className="value">{projectEnd ? dateOnly(projectEnd) : '–'}</span>
            <span className="sub">12 bulan sejak penandatanganan{signed ? ` ${dateOnly(signed)}` : ''}. Bukan pelunasan yang sudah terjadi.</span></div>
        </section>

        <section className="panel stack">
          <div className="panel-head"><h2>Arus perhitungan kontrak</h2></div>
          <ul className="small stack" style={{ paddingLeft: 18, margin: 0 }}>
            <li><b>Gross Revenue:</b> penerimaan pembayaran customer sebelum biaya, dari seluruh channel project.</li>
            <li><b>Biaya penjualan:</b> marketplace, campaign/advertising, komisi/transaksi; total estimasi sekitar 35% (27% + 6% + 2% bukan pengganti bukti biaya aktual).</li>
            <li><b>Net Revenue hak NAI:</b> Gross Revenue setelah penyesuaian retur yang didukung transaksi, dikurangi biaya penjualan. PKS menyebut sekitar 65%; jangan mengalikan Net Revenue dengan 65% lagi.</li>
            <li><b>HPP:</b> sudah termasuk hak NAI; tidak menjadi tagihan tambahan. HPP produksi standar 50 ml {rp(num(paramAt(params, 'hpp', 'DOMW50', today)))} / 100 ml {rp(num(paramAt(params, 'hpp', 'DOMW100', today)))} adalah informasi biaya operasional pemilik.</li>
            <li><b>Alokasi AKN:</b> biaya penjualan untuk keberlangsungan project, bukan laba otomatis 35%.</li>
            <li><b>Rebranding:</b> pisahkan biaya yang sudah termasuk HPP. Biaya lain tidak boleh mengurangi Gross Revenue tanpa persetujuan tertulis para pihak.</li>
          </ul>
          <div className="notice" role="status">Gross Revenue, biaya penjualan, dan Net Revenue aktual belum direkonsiliasi. Tarif acuan dan rekap 65% di halaman lain adalah acuan operasional, bukan bukti penerimaan customer, hak NAI final, atau transfer.</div>
        </section>

        <section className="panel stack">
          <div className="panel-head"><h2>Laporan, pembayaran & bulan evaluasi</h2><p>Tanggal sumber dari tab Parameter spreadsheet Finance.</p></div>
          <DataTable search={false} rows={schedule} cols={[
            { key: 'item', label: 'Kontrol' }, { key: 'date', label: 'Tanggal', fmt: 'date' }, { key: 'status', label: 'Status', fmt: 'tag' }, { key: 'basis', label: 'Dasar', fmt: 'clip' },
          ]} />
          <p className="small muted">Tanggal launching dan pengiriman tidak disimpulkan dari tanggal sales/penerimaan pertama. Overdue pembayaran dan progres pelunasan memerlukan bukti Finance. Fluktuasi penjualan tidak otomatis berarti wanprestasi; PKS mengatur evaluasi, musyawarah, serta prosedur teguran.</p>
        </section>

        <details className="panel">
          <summary><b>PO & pengiriman menurut PKS</b></summary>
          <div className="stack" style={{ marginTop: 12 }}>
            <p className="small">Total PO {int(po.totals.po)} pcs · diterima {int(po.totals.received)} pcs · kekurangan {int(po.totals.notReceived)} pcs · {ships.length} surat jalan Wild.
              Penerimaan pertama {firstRecv ? dateOnly(firstRecv) : '–'}, surat jalan terakhir {lastShip ? dateOnly(lastShip) : '–'}.</p>
            {shipDeadline && lastShip && lastShip > shipDeadline ? <div className="notice" role="status">Surat jalan terakhir ({dateOnly(lastShip)}) melewati batas seluruh pengiriman ({dateOnly(shipDeadline)}). Periksa adendum atau kesepakatan tertulis.</div> : null}
            {leadDue && firstShip && firstShip > leadDue ? <div className="notice" role="status">Pengiriman pertama ({dateOnly(firstShip)}) melewati lead time produksi ({dateOnly(leadDue)}).</div> : null}
            <p className="small"><Link href="/wild/stok">Buka Stok & PO</Link></p>
          </div>
        </details>
        <details className="panel">
          <summary><b>Retur, complimentary & rekonsiliasi Finance</b></summary>
          <ul className="small stack" style={{ paddingLeft: 18, marginTop: 12 }}>
            <li>Juni–Juli: (Sales − Retur + Complimentary) × hak NAI. Mulai Agustus: Sales × hak NAI; retur dan complimentary dicatat terpisah (parameter invoice_formula bertanggal).</li>
            <li>Retur = Database Return OUT kategori Penjualan berstatus Layak; complimentary = barang Wild keluar tanpa pembelian (spreadsheet Barang In dan Out).</li>
            <li>Perlakuan nominal complimentary terhadap hak NAI final mengikuti kesepakatan tertulis (Parameter Finance: &quot;Aturan complimentary disepakati&quot;).</li>
            <li>Pembayaran hanya mengurangi kewajiban bila dialokasikan ke invoice di tab Alokasi; satu transfer dihitung sekali.</li>
          </ul>
        </details>
        <details className="panel">
          <summary><b>Akses & kerahasiaan</b></summary>
          <ul className="small stack" style={{ paddingLeft: 18, marginTop: 12 }}>
            <li>Modul Wild Series hanya untuk akun yang diberi akses (akses penuh, atau divisi yang ditambahkan di halaman Akses).</li>
            <li>Bukti invoice, transfer, dan rekening hanya dibuka oleh pihak yang berwenang; dashboard menyimpan nama file bukti, bukan dokumennya.</li>
            <li>Data pribadi pembeli marketplace tidak disimpan di modul ini.</li>
          </ul>
        </details>
      </>
    );
  };
  try {
    return await view();
  } catch (e) {
    return <><PageHead title="Wild Series · Kontrol PKS" bare /><ErrorPanel error={e} /></>;
  }
}
