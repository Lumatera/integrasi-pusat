import Link from 'next/link';
import { canEditModule, requirePage } from '@/lib/access';
import { Kpi } from '@/components/kpi';
import { DataTable } from '@/components/data-table';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { todayWib } from '@/lib/filters';
import { int, pct, rp } from '@/lib/format';
import { CATEGORY_LABEL, PARAM_KEYS, loadFinance, loadParams, loadPo, loadSheetParams, num, paramAt } from '@/lib/wild/data';
import { FORMULA_LABEL, PRODUCTS, productName, type InvoiceFormula } from '@/lib/wild/rules';
import { SheetSources, Tabs, Verify } from '../_ui';

const TABS = [
  { id: 'ringkasan', label: 'Ringkasan' }, { id: 'parameter', label: 'Parameter' }, { id: 'invoice', label: 'Invoice' },
  { id: 'pembayaran', label: 'Pembayaran' }, { id: 'alokasi', label: 'Alokasi' }, { id: 'panduan', label: 'Panduan' },
];


export default async function WildFinance({ searchParams }: PageProps<'/wild/finance'>) {
  const me = await requirePage('wild', 'finance');
  const canEdit = canEditModule(me, 'wild');
  const sp = await searchParams;
  const tab = TABS.some((t) => t.id === sp.tab) ? String(sp.tab) : 'ringkasan';
  const today = todayWib();
  const view = async () => {
    const [fin, params] = await Promise.all([loadFinance(), loadParams()]);
    const po = await loadPo(params);
    const invLabel = new Map(fin.invoices.map((i) => [i.id, i.inv_no]));
    const status = fin.reconciled ? 'Rekonsiliasi lengkap' : 'Belum final';

    const head = (
      <>
        <PageHead title="Wild Series · Finance" bare
          desc="Invoice, pembayaran, alokasi, dan parameter dari spreadsheet Wild Series Control. Kewajiban per kategori: Hak NAI, Produksi, Rebranding. Sisa kewajiban tidak final sebelum rekonsiliasi lengkap." />
        <Tabs base="/wild/finance" tabs={TABS} active={tab} />
        <SheetSources keys={['fin_param', 'fin_invoice', 'fin_payment', 'fin_alloc']} canEdit={canEdit} />
      </>
    );

    if (tab === 'parameter') {
      const keys = ['hpp', 'harga_dasar', 'nai_pct', 'akn_pct', 'invoice_formula'];
      const rows = keys.flatMap((k) => (PARAM_KEYS[k]?.perProduct ? PRODUCTS.map((p) => p.code as string) : [null]).map((prod) => {
        const r = paramAt(params, k, prod, today);
        return {
          param: PARAM_KEYS[k]?.label ?? k, product: prod ? productName(prod) : 'Semua', since: r?.effective_from ?? null, note: r?.note ?? '',
          value: !r ? 'belum diisi' : r.value_text ? (FORMULA_LABEL[r.value_text as InvoiceFormula] ?? r.value_text) : k.endsWith('_pct') ? pct(r.value) : rp(r.value),
        };
      }));
      const sheetParams = await loadSheetParams();
      const formulas = params.filter((r) => r.key === 'invoice_formula').map((r) => ({ since: r.effective_from, formula: FORMULA_LABEL[r.value_text as InvoiceFormula] ?? r.value_text, note: r.note }));
      return (
        <>
          {head}
          <section className="panel">
            <div className="panel-head"><h2>Parameter Finance di spreadsheet</h2><p>Apa adanya dari tab Parameter (nilai, bukti, pengesah). Tidak mengubah rumus modul.</p></div>
            <DataTable search={false} rows={sheetParams} empty="Belum ada parameter dari spreadsheet." cols={[
              { key: 'label', label: 'Parameter' }, { key: 'value_text', label: 'Nilai' }, { key: 'ref', label: 'Referensi / bukti', fmt: 'clip' },
              { key: 'approved_by', label: 'Disahkan oleh' }, { key: 'note', label: 'Keterangan', fmt: 'clip' },
            ]} />
          </section>
          <section className="panel">
            <div className="panel-head"><h2>Parameter rumus modul yang berlaku hari ini</h2><p>Ubah lewat <Link href="/wild/target">Target & Kontrol PKS</Link> (selalu sebagai versi baru bertanggal berlaku).</p></div>
            <DataTable search={false} rows={rows} cols={[
              { key: 'param', label: 'Parameter' }, { key: 'product', label: 'Produk' }, { key: 'value', label: 'Nilai' },
              { key: 'since', label: 'Berlaku sejak', fmt: 'date' }, { key: 'note', label: 'Dasar', fmt: 'clip' },
            ]} />
          </section>
          <section className="panel">
            <div className="panel-head"><h2>Formula invoice per tanggal berlaku</h2></div>
            <DataTable search={false} rows={formulas} cols={[{ key: 'since', label: 'Berlaku mulai', fmt: 'date' }, { key: 'formula', label: 'Formula' }, { key: 'note', label: 'Dasar', fmt: 'clip' }]} />
          </section>
          <section className="panel stack">
            <p className="small">Net Revenue = Gross − biaya penjualan. Hak NAI ≈ {pct(num(paramAt(params, 'nai_pct', null, today)))}; porsi AKN {pct(num(paramAt(params, 'akn_pct', null, today)))} bukan laba bersih AKN. HPP tidak dipotong ulang dari hak NAI.</p>
            <p className="small"><Verify>Dasar nilai invoice</Verify> Harga dasar per pcs untuk menghitung nilai invoice belum diverifikasi. Selama kosong, nilai invoice di Report NAI tidak dihitung.</p>
          </section>
        </>
      );
    }

    if (tab === 'invoice') {
      const rows = fin.invoices.map((i) => ({ ...i, cat: CATEGORY_LABEL[i.category] ?? i.category, evidence: i.evidence_name ?? (i.evidence_url ? 'Ada' : 'Belum') }));
      return (
        <>
          {head}
          <section className="panel">
            <div className="panel-head"><h2>Invoice / kewajiban</h2></div>
            <DataTable rows={rows} empty="Belum ada invoice." cols={[
              { key: 'inv_no', label: 'No. invoice' }, { key: 'issued_date', label: 'Tanggal', fmt: 'date' }, { key: 'recipient', label: 'Penerima' }, { key: 'cat', label: 'Kategori' },
              { key: 'qty', label: 'Qty', fmt: 'int' }, { key: 'hpp_unit', label: 'HPP / unit', fmt: 'rp' }, { key: 'amount', label: 'Nilai', fmt: 'rp' }, { key: 'due_date', label: 'Jatuh tempo', fmt: 'date' },
              { key: 'allocated', label: 'Terbayar (alokasi)', fmt: 'rp' }, { key: 'remaining', label: 'Sisa', fmt: 'rp' }, { key: 'verify_status', label: 'Verifikasi', fmt: 'tag' },
              { key: 'status', label: 'Status', fmt: 'tag' }, { key: 'evidence', label: 'Bukti', fmt: 'clip' }, { key: 'pic', label: 'PIC' }, { key: 'note', label: 'Catatan', fmt: 'clip' },
            ]} />
          </section>
        </>
      );
    }

    if (tab === 'pembayaran') {
      const rows = fin.payments.map((p) => ({ ...p, cat: p.category ? CATEGORY_LABEL[p.category] : null, state: p.voided_at ? 'Dibatalkan' : !(p.evidence_url || p.evidence_name) || !p.category ? 'Perlu diperiksa' : p.unallocated > 0 ? 'Belum teralokasi penuh' : 'OK', evidence: p.evidence_name ?? (p.evidence_url ? 'Ada' : 'Belum') }));
      return (
        <>
          {head}
          <section className="panel">
            <div className="panel-head"><h2>Pembayaran</h2><p>Satu transfer = satu baris. Satu transfer ke beberapa invoice dirinci di Alokasi.</p></div>
            <DataTable rows={rows} empty="Belum ada pembayaran." cols={[
              { key: 'ref', label: 'Referensi' }, { key: 'pay_date', label: 'Tanggal', fmt: 'date' }, { key: 'recipient', label: 'Penerima' }, { key: 'cat', label: 'Kategori' },
              { key: 'amount', label: 'Nilai', fmt: 'rp' }, { key: 'allocated', label: 'Dialokasikan', fmt: 'rp' }, { key: 'unallocated', label: 'Belum dialokasikan', fmt: 'rp' },
              { key: 'verify_status', label: 'Verifikasi', fmt: 'tag' }, { key: 'state', label: 'Status', fmt: 'tag' }, { key: 'evidence', label: 'Bukti', fmt: 'clip' }, { key: 'pic', label: 'PIC' },
            ]} />
          </section>
        </>
      );
    }

    if (tab === 'alokasi') {
      const payRef = new Map(fin.payments.map((p) => [p.id, p.ref ?? `#${p.id}`]));
      const rows = fin.allocations.map((a) => ({
        ...a, pay: payRef.get(a.payment_id) ?? a.payment_id, inv: a.invoice_id == null ? 'Uang muka (tanpa invoice)' : invLabel.get(a.invoice_id) ?? a.invoice_id,
        reduce: a.reduce_balance == null ? null : a.reduce_balance ? 'Ya' : 'Tidak', state: a.voided_at ? 'Dibatalkan' : 'Aktif',
      }));
      return (
        <>
          {head}
          <section className="panel">
            <div className="panel-head"><h2>Alokasi pembayaran ke invoice</h2><p>Dicatat apa adanya dari sheet. Alokasi yang melebihi nilai invoice muncul di daftar periksa Ringkasan.</p></div>
            <DataTable rows={rows} empty="Belum ada alokasi." cols={[
              { key: 'alloc_ref', label: 'ID alokasi' }, { key: 'pay', label: 'Transfer' }, { key: 'inv', label: 'Invoice' }, { key: 'amount', label: 'Nilai', fmt: 'rp' },
              { key: 'reduce', label: 'Kurangi saldo NAI' }, { key: 'verify_status', label: 'Verifikasi', fmt: 'tag' }, { key: 'state', label: 'Status', fmt: 'tag' }, { key: 'note', label: 'Dasar / bukti', fmt: 'clip' },
            ]} />
          </section>
        </>
      );
    }

    if (tab === 'panduan') {
      return (
        <>
          {head}
          <section className="panel stack">
            <h2>Alur pencatatan</h2>
            <ol className="small stack" style={{ paddingLeft: 18 }}>
              <li>Semua pencatatan dilakukan di spreadsheet <b>Wild Series Control</b> (tab Invoice, Pembayaran, Alokasi, Parameter). Dashboard menarik datanya tiap 15 menit, atau saat tombol Sinkron spreadsheet ditekan.</li>
              <li>Catat <b>invoice</b> (kewajiban) per kategori: Hak NAI dari laporan Final, Produksi dari PO/penerimaan, Rebranding dari tagihan terkait.</li>
              <li>Catat setiap <b>pembayaran</b> satu kali dengan bukti transfer dan nomor referensi unik.</li>
              <li><b>Alokasikan</b> pembayaran ke invoice di tab Alokasi. Satu pembayaran boleh dipecah ke beberapa invoice, tetapi totalnya tidak boleh melebihi nilai pembayaran.</li>
              <li>Selesaikan daftar periksa di Ringkasan: pembayaran tanpa bukti, tanpa kategori, atau belum teralokasi.</li>
              <li>Sisa kewajiban baru dianggap final setelah daftar periksa kosong.</li>
            </ol>
            <h2>Aturan</h2>
            <ul className="small stack" style={{ paddingLeft: 18 }}>
              <li>Koreksi dilakukan di spreadsheet. Status verifikasi Ditolak/Batal di sheet membuat baris itu dianggap batal di dashboard.</li>
              <li>Hak NAI Jun–Jul = (Sales − Retur + Comp) × 65%; mulai Agustus = Sales × 65% dengan retur/comp dicatat terpisah. Berlaku sesuai tanggal di parameter.</li>
              <li>HPP tidak dipotong lagi dari hak NAI.</li>
              <li>Snapshot 10 Okt 2026 (belum final): barang diterima 58.294 pcs, belum diterima 14.206 pcs, pembayaran Rp2.645.435.000. Angka ini acuan pembanding saat input data historis, bukan saldo resmi.</li>
            </ul>
          </section>
        </>
      );
    }

    // Ringkasan
    const chk = fin.checks;
    return (
      <>
        {head}
        <section className="kpis">
          <Kpi lead label="Total kewajiban" cur={fin.totals.obligation} f="rp" />
          <Kpi label="Total pembayaran" cur={fin.totals.paid} f="rp" />
          <Kpi label="Sudah dialokasikan" cur={fin.totals.allocated} f="rp" />
          <Kpi label="Belum dialokasikan" cur={fin.totals.unallocated} f="rp" />
          <Kpi label="Sisa kewajiban" cur={fin.totals.remaining} f="rp" note={status} />
        </section>
        <section className="panel">
          <div className="panel-head"><h2>Per kategori</h2><p>Status: <span className={`tag${fin.reconciled ? ' ok' : ''}`}>{status}</span></p></div>
          <DataTable search={false} rows={fin.byCategory} cols={[
            { key: 'label', label: 'Kategori' }, { key: 'obligation', label: 'Kewajiban', fmt: 'rp' }, { key: 'paid', label: 'Pembayaran (kategori)', fmt: 'rp' },
            { key: 'allocated', label: 'Dialokasikan', fmt: 'rp' }, { key: 'remaining', label: 'Sisa', fmt: 'rp' },
          ]} />
        </section>
        <section className="panel stack">
          <div className="panel-head"><h2>Pengadaan (dari Stok & PO)</h2></div>
          <p className="small">Barang diterima {int(po.totals.received)} pcs · belum diterima {int(po.totals.notReceived)} pcs · HPP barang diterima {po.totals.hppReceived == null ? '–' : rp(po.totals.hppReceived)}.</p>
        </section>
        <section className="panel">
          <div className="panel-head"><h2>Daftar periksa</h2><p>Harus kosong sebelum sisa kewajiban dianggap final.</p></div>
          <DataTable search={false} empty="Tidak ada yang perlu diperiksa."
            rows={[
              ...chk.noEvidence.map((p) => ({ issue: 'Pembayaran tanpa bukti', ref: `#${p.id} ${p.ref ?? ''}`, date: p.pay_date, amount: p.amount })),
              ...chk.noCategory.map((p) => ({ issue: 'Pembayaran belum jelas kategorinya', ref: `#${p.id} ${p.ref ?? ''}`, date: p.pay_date, amount: p.amount })),
              ...chk.unallocated.map((p) => ({ issue: 'Pembayaran belum teralokasi penuh', ref: `#${p.id} ${p.ref ?? ''}`, date: p.pay_date, amount: p.unallocated })),
              ...chk.invoiceNoEvidence.map((i) => ({ issue: 'Invoice tanpa bukti', ref: i.inv_no, date: i.issued_date, amount: i.amount })),
              ...chk.overAllocated.map((i) => ({ issue: 'Alokasi melebihi nilai invoice', ref: i.inv_no, date: i.issued_date, amount: i.over })),
              ...chk.allocNoInvoice.map((a) => ({ issue: 'Alokasi tanpa invoice (uang muka)', ref: a.alloc_ref ?? `#${a.id}`, date: null, amount: a.amount })),
            ]}
            cols={[{ key: 'issue', label: 'Masalah', fmt: 'tag' }, { key: 'ref', label: 'Referensi' }, { key: 'date', label: 'Tanggal', fmt: 'date' }, { key: 'amount', label: 'Nilai', fmt: 'rp' }]} />
        </section>
      </>
    );
  };
  try {
    return await view();
  } catch (e) {
    return <><PageHead title="Wild Series · Finance" bare /><ErrorPanel error={e} /></>;
  }
}
