import Link from 'next/link';
import { canEditModule, requirePage } from '@/lib/access';
import { ActionForm } from '@/components/action-form';
import { Kpi } from '@/components/kpi';
import { DataTable } from '@/components/data-table';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { db } from '@/lib/db';
import { todayWib } from '@/lib/filters';
import { int, pct, rp } from '@/lib/format';
import { CATEGORY_LABEL, PARAM_KEYS, loadFinance, loadParams, loadPo, num, paramAt } from '@/lib/wild/data';
import { FORMULA_LABEL, PRODUCTS, productName, type InvoiceFormula } from '@/lib/wild/rules';
import { addAllocation, addInvoice, addPayment, cancelInvoice, voidAllocation, voidPayment } from '../actions';
import { Tabs, Verify } from '../_ui';

const TABS = [
  { id: 'ringkasan', label: 'Ringkasan' }, { id: 'parameter', label: 'Parameter' }, { id: 'invoice', label: 'Invoice' },
  { id: 'pembayaran', label: 'Pembayaran' }, { id: 'alokasi', label: 'Alokasi' }, { id: 'panduan', label: 'Panduan' },
];

function CategorySelect({ optional = false }: { optional?: boolean }) {
  return (
    <select className="input" name="category" aria-label="Kategori" required={!optional} defaultValue="">
      <option value="" disabled={!optional}>{optional ? 'Kategori belum jelas' : 'Pilih kategori'}</option>
      {Object.entries(CATEGORY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
    </select>
  );
}

export default async function WildFinance({ searchParams }: PageProps<'/wild/finance'>) {
  const me = await requirePage('wild', 'finance');
  const canEdit = canEditModule(me, 'wild');
  const sp = await searchParams;
  const tab = TABS.some((t) => t.id === sp.tab) ? String(sp.tab) : 'ringkasan';
  const today = todayWib();
  const view = async () => {
    const [fin, params] = await Promise.all([loadFinance(), loadParams()]);
    const po = await loadPo(params);
    const reports = tab === 'invoice'
      ? (await db().from('ws_reports').select('id, kind, period_from, period_to, version').eq('status', 'final').order('period_from', { ascending: false }).limit(200)).data ?? []
      : [];
    const invLabel = new Map(fin.invoices.map((i) => [i.id, i.inv_no]));
    const status = fin.reconciled ? 'Rekonsiliasi lengkap' : 'Belum final';

    const head = (
      <>
        <PageHead title="Wild Series · Finance" bare
          desc="Kewajiban (invoice) per kategori: Hak NAI, Produksi, Rebranding. Setiap pembayaran dicatat sekali dengan bukti, lalu dialokasikan ke invoice tanpa hitung ganda. Sisa kewajiban tidak final sebelum rekonsiliasi lengkap." />
        <Tabs base="/wild/finance" tabs={TABS} active={tab} />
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
      const formulas = params.filter((r) => r.key === 'invoice_formula').map((r) => ({ since: r.effective_from, formula: FORMULA_LABEL[r.value_text as InvoiceFormula] ?? r.value_text, note: r.note }));
      return (
        <>
          {head}
          <section className="panel">
            <div className="panel-head"><h2>Parameter keuangan yang berlaku hari ini</h2><p>Ubah lewat <Link href="/wild/target">Target & Kontrol PKS</Link> (selalu sebagai versi baru bertanggal berlaku).</p></div>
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
      const rows = fin.invoices.map((i) => ({ ...i, cat: CATEGORY_LABEL[i.category] ?? i.category, period: i.period_from ? `${i.period_from} – ${i.period_to ?? ''}` : '', evidence: i.evidence_url ? 'Ada' : 'Belum' }));
      return (
        <>
          {head}
          <section className="panel">
            <div className="panel-head"><h2>Invoice / kewajiban</h2></div>
            <DataTable rows={rows} empty="Belum ada invoice." cols={[
              { key: 'id', label: 'ID', fmt: 'int' }, { key: 'inv_no', label: 'No. invoice' }, { key: 'cat', label: 'Kategori' }, { key: 'issued_date', label: 'Tanggal', fmt: 'date' },
              { key: 'period', label: 'Periode' }, { key: 'amount', label: 'Nilai', fmt: 'rp' }, { key: 'allocated', label: 'Terbayar (alokasi)', fmt: 'rp' },
              { key: 'remaining', label: 'Sisa', fmt: 'rp' }, { key: 'status', label: 'Status', fmt: 'tag' }, { key: 'evidence', label: 'Bukti', link: 'evidence_url' }, { key: 'note', label: 'Catatan', fmt: 'clip' },
            ]} />
          </section>
          {canEdit ? (
            <div className="grid grid-2">
              <section className="panel stack">
                <div className="panel-head"><h2>Catat invoice</h2><p>Untuk Hak NAI, tautkan ke laporan Final agar nilainya bisa ditelusuri.</p></div>
                <ActionForm action={addInvoice} submit="Simpan invoice">
                  <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                    <input className="input" name="inv_no" placeholder="No. invoice" required />
                    <CategorySelect />
                    <input className="input" type="date" name="issued_date" aria-label="Tanggal invoice" required />
                    <input className="input" name="amount" inputMode="numeric" placeholder="Nilai (Rp)" required />
                    <input className="input" type="date" name="period_from" aria-label="Periode dari" />
                    <input className="input" type="date" name="period_to" aria-label="Periode sampai" />
                    <select className="input" name="report_id" defaultValue="" aria-label="Laporan Final">
                      <option value="">Tanpa laporan</option>
                      {reports.map((r) => <option key={r.id} value={r.id}>{r.kind} {r.period_from}{r.period_from === r.period_to ? '' : ` – ${r.period_to}`} v{r.version}</option>)}
                    </select>
                    <input className="input" name="evidence_url" placeholder="Link bukti (https://…)" />
                    <input className="input" name="note" placeholder="Catatan" />
                  </div>
                </ActionForm>
              </section>
              <section className="panel stack">
                <div className="panel-head"><h2>Batalkan invoice</h2><p>Invoice tidak dihapus; status jadi batal dan alokasinya harus dibatalkan dulu.</p></div>
                <ActionForm action={cancelInvoice} submit="Batalkan" danger confirmText="Batalkan invoice ini?">
                  <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                    <select className="input" name="id" required defaultValue="" aria-label="Invoice">
                      <option value="" disabled>Pilih invoice</option>
                      {fin.invoices.filter((i) => i.status === 'terbit').map((i) => <option key={i.id} value={i.id}>{i.inv_no} · {rp(i.amount)}</option>)}
                    </select>
                    <input className="input" name="reason" placeholder="Alasan" required />
                  </div>
                </ActionForm>
              </section>
            </div>
          ) : null}
        </>
      );
    }

    if (tab === 'pembayaran') {
      const rows = fin.payments.map((p) => ({ ...p, cat: p.category ? CATEGORY_LABEL[p.category] : null, state: p.voided_at ? 'Dibatalkan' : !p.evidence_url || !p.category ? 'Perlu diperiksa' : p.unallocated > 0 ? 'Belum teralokasi penuh' : 'OK', evidence: p.evidence_url ? 'Ada' : 'Belum' }));
      return (
        <>
          {head}
          <section className="panel">
            <div className="panel-head"><h2>Pembayaran</h2><p>Satu transfer = satu baris. Nomor referensi tidak boleh dobel.</p></div>
            <DataTable rows={rows} empty="Belum ada pembayaran." cols={[
              { key: 'id', label: 'ID', fmt: 'int' }, { key: 'pay_date', label: 'Tanggal', fmt: 'date' }, { key: 'amount', label: 'Nilai', fmt: 'rp' }, { key: 'cat', label: 'Kategori' },
              { key: 'ref', label: 'Referensi' }, { key: 'allocated', label: 'Dialokasikan', fmt: 'rp' }, { key: 'unallocated', label: 'Belum dialokasikan', fmt: 'rp' },
              { key: 'state', label: 'Status', fmt: 'tag' }, { key: 'evidence', label: 'Bukti', link: 'evidence_url' }, { key: 'note', label: 'Catatan', fmt: 'clip' },
            ]} />
          </section>
          {canEdit ? (
            <div className="grid grid-2">
              <section className="panel stack">
                <div className="panel-head"><h2>Catat pembayaran</h2><p>Tanpa bukti atau kategori tetap bisa disimpan, tetapi masuk daftar periksa.</p></div>
                <ActionForm action={addPayment} submit="Simpan pembayaran">
                  <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                    <input className="input" type="date" name="pay_date" aria-label="Tanggal bayar" required />
                    <input className="input" name="amount" inputMode="numeric" placeholder="Nilai (Rp)" required />
                    <CategorySelect optional />
                    <input className="input" name="ref" placeholder="No. referensi transfer" />
                    <input className="input" name="evidence_url" placeholder="Link bukti (https://…)" />
                    <input className="input" name="note" placeholder="Catatan" />
                  </div>
                </ActionForm>
              </section>
              <section className="panel stack">
                <div className="panel-head"><h2>Batalkan pembayaran</h2><p>Untuk input salah/dobel. Alokasinya harus dibatalkan dulu.</p></div>
                <ActionForm action={voidPayment} submit="Batalkan" danger confirmText="Batalkan pembayaran ini?">
                  <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                    <select className="input" name="id" required defaultValue="" aria-label="Pembayaran">
                      <option value="" disabled>Pilih pembayaran</option>
                      {fin.payments.filter((p) => !p.voided_at).map((p) => <option key={p.id} value={p.id}>#{p.id} {p.pay_date} · {rp(p.amount)}{p.ref ? ` · ${p.ref}` : ''}</option>)}
                    </select>
                    <input className="input" name="reason" placeholder="Alasan" required />
                  </div>
                </ActionForm>
              </section>
            </div>
          ) : null}
        </>
      );
    }

    if (tab === 'alokasi') {
      const rows = fin.allocations.map((a) => ({ ...a, inv: invLabel.get(a.invoice_id) ?? a.invoice_id, state: a.voided_at ? 'Dibatalkan' : 'Aktif' }));
      return (
        <>
          {head}
          <section className="panel">
            <div className="panel-head"><h2>Alokasi pembayaran ke invoice</h2><p>Database menolak alokasi yang melebihi sisa pembayaran atau sisa invoice.</p></div>
            <DataTable rows={rows} empty="Belum ada alokasi." cols={[
              { key: 'id', label: 'ID', fmt: 'int' }, { key: 'payment_id', label: 'Pembayaran #', fmt: 'int' }, { key: 'inv', label: 'Invoice' },
              { key: 'amount', label: 'Nilai', fmt: 'rp' }, { key: 'state', label: 'Status', fmt: 'tag' }, { key: 'created_by', label: 'Oleh' }, { key: 'created_at', label: 'Dicatat', fmt: 'datetime' },
            ]} />
          </section>
          {canEdit ? (
            <div className="grid grid-2">
              <section className="panel stack">
                <div className="panel-head"><h2>Alokasikan</h2></div>
                <ActionForm action={addAllocation} submit="Simpan alokasi">
                  <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                    <select className="input" name="payment_id" required defaultValue="" aria-label="Pembayaran">
                      <option value="" disabled>Pilih pembayaran</option>
                      {fin.payments.filter((p) => !p.voided_at && p.unallocated > 0).map((p) => <option key={p.id} value={p.id}>#{p.id} {p.pay_date} · sisa {rp(p.unallocated)}</option>)}
                    </select>
                    <select className="input" name="invoice_id" required defaultValue="" aria-label="Invoice">
                      <option value="" disabled>Pilih invoice</option>
                      {fin.invoices.filter((i) => i.status === 'terbit' && i.remaining > 0).map((i) => <option key={i.id} value={i.id}>{i.inv_no} ({CATEGORY_LABEL[i.category]}) · sisa {rp(i.remaining)}</option>)}
                    </select>
                    <input className="input" name="amount" inputMode="numeric" placeholder="Nilai (Rp)" required />
                  </div>
                </ActionForm>
              </section>
              <section className="panel stack">
                <div className="panel-head"><h2>Batalkan alokasi</h2></div>
                <ActionForm action={voidAllocation} submit="Batalkan" danger confirmText="Batalkan alokasi ini?">
                  <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                    <select className="input" name="id" required defaultValue="" aria-label="Alokasi">
                      <option value="" disabled>Pilih alokasi</option>
                      {fin.allocations.filter((a) => !a.voided_at).map((a) => <option key={a.id} value={a.id}>#{a.id} bayar #{a.payment_id} → {invLabel.get(a.invoice_id)} · {rp(a.amount)}</option>)}
                    </select>
                    <input className="input" name="reason" placeholder="Alasan" required />
                  </div>
                </ActionForm>
              </section>
            </div>
          ) : null}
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
              <li>Catat <b>invoice</b> (kewajiban) per kategori: Hak NAI dari laporan Final, Produksi dari PO/penerimaan, Rebranding dari tagihan terkait.</li>
              <li>Catat setiap <b>pembayaran</b> satu kali dengan link bukti transfer dan nomor referensi.</li>
              <li><b>Alokasikan</b> pembayaran ke invoice. Satu pembayaran boleh dipecah ke beberapa invoice, tetapi totalnya tidak boleh melebihi nilai pembayaran.</li>
              <li>Selesaikan daftar periksa di Ringkasan: pembayaran tanpa bukti, tanpa kategori, atau belum teralokasi.</li>
              <li>Sisa kewajiban baru dianggap final setelah daftar periksa kosong.</li>
            </ol>
            <h2>Aturan</h2>
            <ul className="small stack" style={{ paddingLeft: 18 }}>
              <li>Data tidak dihapus. Koreksi dilakukan dengan membatalkan (dengan alasan) lalu mencatat ulang; semua tercatat di audit log.</li>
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
