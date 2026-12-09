import Link from 'next/link';
import { canEditModule, requirePage } from '@/lib/access';
import { Kpi } from '@/components/kpi';
import { DataTable } from '@/components/data-table';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { todayWib } from '@/lib/filters';
import { dateOnly, pct, rp } from '@/lib/format';
import { loadFinance, loadMaster, loadParams, matchDebits, num, paramAt } from '@/lib/wild/data';
import { SheetSources } from '../_ui';

const MONTH_NAME = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const monthLabel = (m: string) => `${MONTH_NAME[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;

export default async function WildPembayaran({ searchParams }: PageProps<'/wild/pembayaran'>) {
  const me = await requirePage('wild', 'pembayaran');
  const canEdit = canEditModule(me, 'wild');
  const sp = await searchParams;
  const today = todayWib();
  const view = async () => {
    const [fin, master, params] = await Promise.all([loadFinance(), loadMaster(), loadParams()]);
    const invoices = fin.invoices.filter((i) => i.status === 'terbit');
    const months = [...new Set([...invoices.map((i) => i.issued_date.slice(0, 7)), ...master.plans.map((p) => p.plan_date?.slice(0, 7)).filter(Boolean) as string[]])].sort();
    const month = typeof sp.bulan === 'string' && months.includes(sp.bulan) ? sp.bulan
      : months.filter((m) => m <= today.slice(0, 7)).pop() ?? months[months.length - 1] ?? today.slice(0, 7);
    const target = num(paramAt(params, 'nai_commitment', null, `${month}-01`));

    // Periode invoice: pembayaran dihitung dari alokasi Finance ke invoice bertanggal di bulan itu (transfer bulan berikutnya ikut).
    const invM = invoices.filter((i) => i.issued_date.startsWith(month));
    const invIds = new Set(invM.map((i) => i.id));
    const payById = new Map(fin.payments.map((p) => [p.id, p]));
    const invById = new Map(fin.invoices.map((i) => [i.id, i]));
    const allocM = fin.allocations.filter((a) => !a.voided_at && a.invoice_id != null && invIds.has(a.invoice_id));
    const paidM = allocM.reduce((t, a) => t + a.amount, 0);
    const invTotal = invM.reduce((t, i) => t + i.amount, 0);
    const transfers = allocM.map((a) => {
      const p = payById.get(a.payment_id);
      return { date: p?.pay_date ?? null, ref: p?.ref ?? `#${a.payment_id}`, inv: invById.get(a.invoice_id!)?.inv_no ?? '', amount: a.amount, alloc: a.alloc_ref, period: monthLabel(month) };
    }).sort((a, b) => String(a.date).localeCompare(String(b.date)));

    // Master payment: rencana & status pengajuan ke CV NAI; debit bank dari Mutasi Moota.
    const payPlans = master.plans.filter((p) => p.data_kind === 'Payment');
    const plansM = payPlans.filter((p) => p.plan_date?.startsWith(month));
    const active = payPlans.filter((p) => p.in_recap);
    const waiting = payPlans.filter((p) => p.in_recap && /pending|perlu validasi/i.test(p.status_approval ?? '') && !(p.paid && p.paid > 0));
    const paidPlans = payPlans.filter((p) => /^paid$/i.test(p.status_payment ?? '') || (p.paid ?? 0) > 0);
    const { matched, unusedDebits } = matchDebits(paidPlans.map((p) => ({ id: p.id, date: p.plan_date, amount: Number(p.paid ?? p.nominal ?? 0), desc: p.description })), master.debits);
    const unmatchedPaid = matched.filter((m) => !m.debit);
    const debitsM = master.debits.filter((d) => d.bank_date?.startsWith(month));
    const lastDebit = master.debits.map((d) => d.bank_date).filter(Boolean).sort().pop() ?? null;

    // Finance vs bank: setiap transfer Finance dicari pasangan debit Moota (nominal & tanggal ±3 hari) pada rentang data bank.
    const finPays = fin.payments.filter((p) => !p.voided_at && (!lastDebit || p.pay_date <= lastDebit) && (!master.debits[0]?.bank_date || p.pay_date >= master.debits[0].bank_date!));
    const finVsBank = matchDebits(finPays.map((p) => ({ id: p.ref ?? `#${p.id}`, date: p.pay_date, amount: p.amount })), master.debits);
    const finDiff = [
      ...finVsBank.matched.filter((m) => !m.debit).map((m) => ({ side: 'Finance tanpa debit bank', ref: m.id, date: m.date, amount: m.amount })),
      ...finVsBank.unusedDebits.map((d) => ({ side: 'Debit bank tanpa transfer Finance', ref: d.mutasi_id, date: d.bank_date, amount: d.amount })),
    ];

    return (
      <>
        <PageHead title="Wild Series · Pembayaran & Mutasi" bare
          desc="Alokasi invoice dari Finance, rencana pembayaran ke CV NAI dari spreadsheet master, dan debit bank Mandiri (Mutasi Moota). Sumber hanya dibaca; hanya baris CV NAI yang disimpan." />
        <SheetSources keys={['fin_invoice', 'fin_payment', 'fin_alloc', 'master_plan', 'master_moota', 'master_recon']} canEdit={canEdit} />

        <nav className="tabs" aria-label="Periode">
          {months.map((m) => <Link key={m} href={`/wild/pembayaran?bulan=${m}`} aria-current={m === month ? 'page' : undefined}>{monthLabel(m)}</Link>)}
        </nav>

        <section className="panel stack">
          <div className="panel-head"><h2>Target pembayaran NAI · {monthLabel(month)}</h2>
            <p>Dasar periode: tanggal invoice di Finance; realisasi = alokasi Finance ke invoice bulan ini (transfer setelah akhir bulan ikut dihitung).</p></div>
          <div className="kpis">
            <Kpi lead label="Target" cur={target} f="rp" note="Komitmen hak NAI per bulan" />
            <Kpi label={`Pembayaran kewajiban ${monthLabel(month)}`} cur={paidM} f="rp" note={`${invM.length} invoice · nilai ${rp(invTotal)}`} />
            <Kpi label="Sisa target" cur={target == null ? null : target - paidM} f="rp" />
            <Kpi label="Pencapaian" cur={target ? paidM / target : null} f="pct" />
            <Kpi label="Sisa invoice periode ini" cur={invTotal - paidM} f="rp" />
          </div>
          <DataTable search={false} rows={invM.map((i) => ({ inv: i.inv_no, date: i.issued_date, amount: i.amount, alloc: i.allocated, rest: i.remaining }))} empty="Belum ada invoice bertanggal di bulan ini." cols={[
            { key: 'inv', label: 'Invoice' }, { key: 'date', label: 'Tanggal invoice', fmt: 'date' }, { key: 'amount', label: 'Nilai invoice', fmt: 'rp' },
            { key: 'alloc', label: 'Pembayaran dialokasikan', fmt: 'rp' }, { key: 'rest', label: 'Sisa invoice', fmt: 'rp' },
          ]} />
          <div className="panel-head"><h2>Transfer yang dialokasikan ke invoice {monthLabel(month)}</h2></div>
          <DataTable search={false} rows={transfers} empty="Belum ada alokasi." cols={[
            { key: 'date', label: 'Tanggal transfer', fmt: 'date' }, { key: 'ref', label: 'Referensi Finance' }, { key: 'inv', label: 'Invoice tujuan' },
            { key: 'amount', label: 'Dialokasikan', fmt: 'rp' }, { key: 'alloc', label: 'ID alokasi' },
          ]} />
        </section>

        <section className="panel stack">
          <div className="panel-head"><h2>Kontrol pembayaran NAI</h2><p>Master: jadwal & proses pengajuan. Finance: invoice & alokasi. Debit bank: Mutasi Moota (data s.d. {dateOnly(lastDebit)}).</p></div>
          <div className="kpis">
            <Kpi label="Pengajuan aktif" cur={active.length} f="int" note="Payment, masuk rekap di master" />
            <Kpi label="Menunggu approval" cur={waiting.length} f="int" note="Approval PENDING / perlu validasi, belum dibayar" />
            <Kpi label="Debit bank NAI" cur={master.debits.length} f="int" note={rp(master.debits.reduce((t, d) => t + d.amount, 0))} />
            <Kpi label="PAID perlu dicocokkan" cur={unmatchedPaid.length} f="int" note="PAID di master tanpa debit cocok (nominal, ±3 hari)" />
          </div>
          {unmatchedPaid.length ? <div className="notice" role="status">{unmatchedPaid.length} pengajuan PAID di master belum punya pasangan debit bank yang cocok. PAID di master adalah status proses; realisasi target mengikuti alokasi invoice di Finance.</div> : null}
          <details>
            <summary><b>Rencana pembayaran {monthLabel(month)} ({plansM.length})</b></summary>
            <DataTable search={false} rows={plansM} empty="Tidak ada rencana di bulan ini." cols={[
              { key: 'plan_date', label: 'Jadwal', fmt: 'date' }, { key: 'id', label: 'ID payment' }, { key: 'description', label: 'Keperluan', fmt: 'clip' },
              { key: 'nominal', label: 'Rencana', fmt: 'rp' }, { key: 'paid', label: 'PAID', fmt: 'rp' }, { key: 'status_payment', label: 'Status payment', fmt: 'tag' }, { key: 'status_approval', label: 'Approval', fmt: 'tag' },
            ]} />
          </details>
          <details>
            <summary><b>Pencocokan PAID master dengan debit bank ({matched.length - unmatchedPaid.length}/{matched.length} cocok)</b></summary>
            <DataTable search={false} rows={matched.map((m) => ({ id: m.id, date: m.date, amount: m.amount, desc: m.desc, mutasi: m.debit?.mutasi_id ?? null, bank: m.debit?.bank_date ?? null, state: m.debit ? 'Cocok' : 'Cari bukti mutasi' }))} cols={[
              { key: 'id', label: 'ID payment' }, { key: 'date', label: 'Jadwal', fmt: 'date' }, { key: 'amount', label: 'PAID', fmt: 'rp' }, { key: 'desc', label: 'Keperluan', fmt: 'clip' },
              { key: 'mutasi', label: 'ID mutasi Moota' }, { key: 'bank', label: 'Tanggal bank', fmt: 'date' }, { key: 'state', label: 'Hasil', fmt: 'tag' },
            ]} />
          </details>
          <details>
            <summary><b>Debit bank ke CV NAI {monthLabel(month)} ({debitsM.length}) · {unusedDebits.length} debit belum terpasang ke pengajuan</b></summary>
            <DataTable search={false} rows={debitsM} empty="Tidak ada debit di bulan ini (atau data bank belum mencakup bulan ini)." cols={[
              { key: 'bank_date', label: 'Tanggal bank', fmt: 'date' }, { key: 'mutasi_id', label: 'ID mutasi' }, { key: 'amount', label: 'Debit', fmt: 'rp' }, { key: 'description', label: 'Uraian bank', fmt: 'clip' },
            ]} />
          </details>
          <details>
            <summary><b>Rekonsiliasi APRV PAID di master ({master.recon.length})</b></summary>
            <DataTable search={false} rows={master.recon} cols={[
              { key: 'id', label: 'ID pengajuan' }, { key: 'scheduled', label: 'Jadwal', fmt: 'date' }, { key: 'nominal', label: 'Nominal', fmt: 'rp' }, { key: 'approval', label: 'Approval', fmt: 'tag' },
              { key: 'paid_status', label: 'Status PAID', fmt: 'tag' }, { key: 'mutasi_id', label: 'Mutasi dipilih' }, { key: 'result', label: 'Hasil', fmt: 'clip' },
            ]} />
          </details>
        </section>

        <section className="panel stack">
          <div className="panel-head"><h2>Selisih Finance dengan debit bank</h2>
            <p>Transfer di Finance dicocokkan dengan debit Moota (nominal sama, tanggal ±3 hari) dalam rentang data bank. {finDiff.length ? `${finDiff.length} baris perlu diperiksa.` : 'Semua cocok.'}</p></div>
          <DataTable search={false} rows={finDiff} empty="Tidak ada selisih pada rentang data bank." cols={[
            { key: 'side', label: 'Temuan', fmt: 'tag' }, { key: 'ref', label: 'Referensi' }, { key: 'date', label: 'Tanggal', fmt: 'date' }, { key: 'amount', label: 'Nominal', fmt: 'rp' },
          ]} />
          <p className="small muted">Pembayaran tercatat Finance {rp(fin.totals.paid)} · terbayar {target ? pct(paidM / target) : '–'} dari target bulan ini. Mutasi Moota bukan rekening koran resmi.</p>
        </section>
      </>
    );
  };
  try {
    return await view();
  } catch (e) {
    return <><PageHead title="Wild Series · Pembayaran & Mutasi" bare /><ErrorPanel error={e} /></>;
  }
}
