import Link from 'next/link';
import { canEditModule, requirePage } from '@/lib/access';
import { ActionForm } from '@/components/action-form';
import { DataTable } from '@/components/data-table';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { db } from '@/lib/db';
import { addDays, todayWib, validIso } from '@/lib/filters';
import { dateOnly, dateTime, int, pct, rp } from '@/lib/format';
import { computeReport, loadAdj, loadAgg, loadFinance, loadParams, num, paramAt, tariffAt } from '@/lib/wild/data';
import { CHANNEL_LABEL, FORMULA_LABEL, PRODUCT_CODES, calendarWeeks, invoiceBasis, monthRange, rekapValue, sumByProduct, total, type InvoiceFormula, type ReportPayload } from '@/lib/wild/rules';
import { finalizeReport } from '../actions';
import { Tabs } from '../_ui';
import { PrintButton } from './print-button';
import './print.css';

const KINDS = [{ id: 'daily', label: 'Daily' }, { id: 'weekly', label: 'Weekly' }, { id: 'monthly', label: 'Monthly' }, { id: 'riwayat', label: 'Report History' }];
const KIND_LABEL: Record<string, string> = { daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly' };
// Periode arsip historis (laporan yang dulu dikirim ke NAI).
const ARCHIVE = [['2026-06-15', '2026-06-24'], ['2026-06-25', '2026-07-07'], ['2026-07-08', '2026-07-19'], ['2026-07-20', '2026-07-31']];
const ISO = { test: (v: string) => validIso(v) };
const BLN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
// "15–24 Jun" bila satu bulan, "25 Jun–7 Jul" bila lintas bulan.
const shortRange = (a: string, b: string) => {
  const [da, ma] = [Number(a.slice(8)), BLN[Number(a.slice(5, 7)) - 1]];
  const [db, mb] = [Number(b.slice(8)), BLN[Number(b.slice(5, 7)) - 1]];
  return ma === mb ? `${da}–${db} ${mb}` : `${da} ${ma}–${db} ${mb}`;
};

function ReportView({ p, meta }: { p: ReportPayload; meta?: { version: number; status: string; created_by: string; created_at: string; note: string | null } }) {
  const monthly = p.kind === 'monthly';
  const showAdj = monthly || p.products.some((x) => x.retur || x.comp);
  const t = p.totals;
  const hasGross = t.gross != null;
  return (
    <section className="panel stack">
      <div className="panel-head">
        <h2>Laporan {KIND_LABEL[p.kind]} Wild Series · {dateOnly(p.from)}{p.from === p.to ? '' : ` – ${dateOnly(p.to)}`}</h2>
        <p>
          {meta ? <><span className={`tag${meta.status === 'final' ? ' ok' : ''}`}>{meta.status === 'final' ? 'Final' : 'Digantikan'} · v{meta.version}</span> diterbitkan {meta.created_by} {dateTime(meta.created_at)}{meta.note ? ` · ${meta.note}` : ''}</>
            : <span className="tag">Pratinjau (belum Final)</span>}
        </p>
      </div>
      <div className="kpis">
        <div className="kpi lead"><span className="label">Total nilai sales · acuan {p.naiPct == null ? 'hak NAI' : pct(p.naiPct)}</span>
          <span className="value">{t.invoice == null ? '–' : rp(t.invoice)}</span>
          <span className="sub">{int(t.sales)} pcs{hasGross ? ` · nilai acuan 100% ${rp(t.gross)}` : ''}</span></div>
        <div className="kpi"><span className="label">Total nilai retur · acuan</span><span className="value">{t.returValue == null ? '–' : rp(t.returValue)}</span>
          <span className="sub">{int(t.returInfo ?? 0)} pcs · {p.formula === 'sales_minus_return_plus_comp' ? 'mengurangi dasar invoice (metode Juni–Juli)' : 'dilampirkan; bukan kewajiban (barang kembali dari customer)'}</span></div>
        <div className="kpi"><span className="label">Total nilai complimentary · acuan</span><span className="value">{t.compValue == null ? '–' : rp(t.compValue)}</span>
          <span className="sub">{int(t.compInfo ?? 0)} pcs · {p.formula === 'sales_minus_return_plus_comp' ? 'menambah dasar invoice (metode Juni–Juli)' : t.compDue !== undefined ? 'kewajiban ke NAI, ditagihkan bulan ini' : 'informasi; ditagihkan di report bulanan'}</span></div>
        {t.compDue !== undefined ? (
          <div className="kpi"><span className="label">Total kewajiban bulan ini</span><span className="value">{t.totalDue == null ? '–' : rp(t.totalDue)}</span>
            <span className="sub">Rekap sales {t.invoice == null ? '–' : rp(t.invoice)} + complimentary {t.compDue == null ? '–' : rp(t.compDue)}</span></div>
        ) : null}
      </div>
      <div className="table-wrap">
        <table className="t">
          <thead><tr>
            <th>Produk</th>{p.channels.map((c) => <th key={c} className="num">{CHANNEL_LABEL[c] ?? c}</th>)}<th className="num">Sales</th>
            {showAdj ? <><th className="num">Retur</th><th className="num">Complimentary</th></> : null}
            {monthly ? <th className="num">Qty bulanan</th> : null}
            {!showAdj ? <><th className="num">Retur (info)</th><th className="num">Comp (info)</th></> : null}
            <th className="num">Dasar invoice</th><th className="num">Tarif acuan</th>{hasGross ? <th className="num">Basis acuan</th> : null}
            <th className="num">Rekap hak NAI</th><th className="num">HPP produksi sales</th>
          </tr></thead>
          <tbody>
            {p.products.map((x) => (
              <tr key={x.code}>
                <td>{x.name}</td>{p.channels.map((c) => <td key={c} className="num">{int(x.byChannel[c] ?? 0)}</td>)}<td className="num">{int(x.sales)}</td>
                {showAdj ? <><td className="num">{int(x.retur)}</td><td className="num">{int(x.comp)}</td></> : null}
                {monthly ? <td className="num">{int(x.final)}</td> : null}
                {!showAdj ? <><td className="num">{int(x.returInfo ?? 0)}</td><td className="num">{int(x.compInfo ?? 0)}</td></> : null}
                <td className="num">{x.basis == null ? '–' : int(x.basis)}</td><td className="num">{x.hargaDasar == null ? '–' : rp(x.hargaDasar)}</td>
                {hasGross ? <td className="num">{x.basis == null || x.hargaDasar == null ? '–' : rp(x.basis * x.hargaDasar)}</td> : null}
                <td className="num">{x.invoice == null ? '–' : rp(x.invoice)}</td><td className="num">{x.hppTotal == null ? '–' : rp(x.hppTotal)}</td>
              </tr>
            ))}
            <tr>
              <td><b>Total</b></td>{p.channels.map((c) => <td key={c} className="num"><b>{int(p.products.reduce((t, x) => t + (x.byChannel[c] ?? 0), 0))}</b></td>)}<td className="num"><b>{int(p.totals.sales)}</b></td>
              {showAdj ? <><td className="num"><b>{int(p.totals.retur)}</b></td><td className="num"><b>{int(p.totals.comp)}</b></td></> : null}
              {monthly ? <td className="num"><b>{int(p.totals.final)}</b></td> : null}
              {!showAdj ? <><td className="num"><b>{int(t.returInfo ?? 0)}</b></td><td className="num"><b>{int(t.compInfo ?? 0)}</b></td></> : null}
              <td className="num"><b>{p.totals.basis == null ? '–' : int(p.totals.basis)}</b></td><td />
              {hasGross ? <td className="num"><b>{p.products.every((x) => x.basis != null && x.hargaDasar != null) ? rp(p.products.reduce((s2, x) => s2 + (x.basis ?? 0) * (x.hargaDasar ?? 0), 0)) : '–'}</b></td> : null}
              <td className="num"><b>{p.totals.invoice == null ? '–' : rp(p.totals.invoice)}</b></td><td className="num"><b>{t.hppTotal == null ? '–' : rp(t.hppTotal)}</b></td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="small muted">
        {p.formula === 'sales_minus_return_plus_comp' ? 'Metode Juni–Juli: (Sales − Retur + Complimentary) × hak NAI. ' : monthly ? 'Monthly = sales × hak NAI seperti weekly, ditambah kewajiban complimentary; retur dilampirkan dan bukan kewajiban. ' : 'Daily/Weekly hanya menghitung sales; complimentary ditagihkan di report bulanan. '}
        Formula invoice: {p.formula ? FORMULA_LABEL[p.formula] : 'belum ada'} · hak NAI {p.naiPct == null ? '–' : pct(p.naiPct)}. Dihitung {dateTime(p.generatedAt)} (WIB).
        {' '}Rekap memakai tarif acuan pemilik (bukan Gross/Net Revenue terverifikasi). HPP sudah termasuk hak NAI, tidak ditagihkan kembali.
      </p>
      {p.issues.length ? (
        <div className="notice"><b>Perlu verifikasi</b><ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{p.issues.map((i) => <li key={i} className="small">{i}</li>)}</ul></div>
      ) : null}
      {p.kind !== 'daily' ? (
        <div className="table-wrap">
          <table className="t">
            <thead><tr><th>Tanggal</th><th className="num">Pcs</th></tr></thead>
            <tbody>{p.daily.map((d) => <tr key={d.d}><td>{dateOnly(d.d)}</td><td className="num">{int(d.qty)}</td></tr>)}</tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}

export default async function WildReport({ searchParams }: PageProps<'/wild/report'>) {
  const me = await requirePage('wild', 'report');
  const canEdit = canEditModule(me, 'wild');
  const sp = await searchParams;
  const s = (k: string) => (typeof sp[k] === 'string' ? (sp[k] as string) : '');
  const today = todayWib();
  const yesterday = addDays(today, -1);
  const tab = KINDS.some((k) => k.id === s('tab')) ? s('tab') : 'daily';
  const sb = db();
  const view = async () => {
    // Tampilan satu laporan tersimpan (untuk dicetak/PDF)
    if (s('id')) {
      const { data, error } = await sb.from('ws_reports').select('*').eq('id', Number(s('id'))).single();
      if (error) throw error;
      return (
        <>
          <div className="row no-print" style={{ gap: 8 }}>
            <Link className="btn ghost" href="/wild/report?tab=riwayat">← Report History</Link>
            <Link className="btn" href={`/wild/report/cetak?id=${data.id}`}>Buka format cetak (PDF, CV NAI)</Link>
            <PrintButton />
          </div>
          <ReportView p={data.payload as ReportPayload} meta={data} />
        </>
      );
    }

    const head = (
      <>
        <PageHead title="Wild Series · Report NAI" bare
          desc="Pratinjau dihitung dari data terkini. Terbitkan Final untuk menyimpan snapshot yang tidak bisa diubah; koreksi menerbitkan versi revisi baru dan versi lama tetap tersimpan." />
        <Tabs base="/wild/report" tabs={KINDS} active={tab} />
      </>
    );

    if (tab === 'riwayat') {
      const { data, error } = await sb.from('ws_reports')
        .select('id, kind, period_from, period_to, version, status, note, created_by, created_at, totals:payload->totals')
        .order('period_from', { ascending: false }).order('version', { ascending: false }).limit(1000);
      if (error) throw error;
      const rows = (data ?? []).map((r) => {
        const t = (r.totals ?? {}) as { sales?: number; final?: number; invoice?: number | null };
        return { ...r, kind: KIND_LABEL[r.kind] ?? r.kind, status: r.status === 'final' ? 'Final' : 'Digantikan', sales: t.sales ?? null, final: t.final ?? null, invoice: t.invoice ?? null, href: `/wild/report?id=${r.id}` };
      });
      // Report historis = invoice Hak NAI di spreadsheet Finance. Periode = sehari setelah invoice sebelumnya s.d. tanggal invoice
      // (bulan pertama mulai launching). Dibandingkan dengan hitungan dashboard untuk periode yang sama.
      const [fin, params] = await Promise.all([loadFinance(), loadParams()]);
      const launch = paramAt(params, 'launch_date', null, today)?.value_text ?? '2026-06-15';
      const invs = fin.invoices.filter((i) => i.status === 'terbit' && i.category !== 'produksi').sort((a, b) => (a.issued_date < b.issued_date ? -1 : 1));
      const aggAll = await loadAgg(launch, today);
      const hist = await Promise.all(invs.map(async (inv, i) => {
        const from = i === 0 ? launch : addDays(invs[i - 1].issued_date, 1);
        const to = inv.issued_date;
        const formula = (paramAt(params, 'invoice_formula', null, from)?.value_text ?? 'sales_only') as InvoiceFormula;
        const by = sumByProduct(aggAll.filter((r) => r.d >= from && r.d <= to));
        const adj = formula === 'sales_minus_return_plus_comp' ? await loadAdj(from, to) : [];
        const basisBy = Object.fromEntries(PRODUCT_CODES.map((c) => [c, invoiceBasis(formula, by[c],
          adj.filter((a) => a.kind === 'retur' && a.product === c).reduce((t, a) => t + a.qty, 0),
          adj.filter((a) => a.kind === 'complimentary' && a.product === c).reduce((t, a) => t + a.qty, 0))]));
        const dashQty = total(basisBy);
        const dashVal = rekapValue(basisBy, tariffAt(params, from), num(paramAt(params, 'nai_pct', null, from)));
        const nameMismatch = !!inv.evidence_name && !inv.evidence_name.match(new RegExp(`\\b${Number(to.slice(8, 10))}\\b`));
        return {
          inv: inv.inv_no, from, to, method: formula === 'sales_minus_return_plus_comp' ? '(Sales − retur + comp) × 65%' : 'Sales × 65%',
          qty: inv.qty, amount: inv.amount, dashQty, dashVal, dQty: inv.qty == null ? null : dashQty - Number(inv.qty), dVal: dashVal == null ? null : dashVal - inv.amount,
          evidence: inv.evidence_name, flag: nameMismatch ? 'Nama bukti tidak sesuai periode' : '',
          href: `/wild/report?tab=weekly&dari=${from}&sampai=${to}`,
        };
      }));
      return (
        <>
          {head}
          <section className="panel">
            <div className="panel-head"><h2>Report historis (invoice Hak NAI di Finance)</h2>
              <p>{hist.length} periode. Qty & nominal = report yang sudah ditagihkan; kolom dashboard = hitungan ulang dari data saat ini untuk periode yang sama. Klik periode untuk pratinjau.</p></div>
            <DataTable rows={hist} csv="wild-report-historis" empty="Belum ada invoice Hak NAI dari spreadsheet." cols={[
              { key: 'inv', label: 'Invoice' }, { key: 'from', label: 'Dari', fmt: 'date', link: 'href' }, { key: 'to', label: 'Sampai', fmt: 'date' }, { key: 'method', label: 'Metode' },
              { key: 'qty', label: 'Qty report', fmt: 'int' }, { key: 'amount', label: 'Nominal report', fmt: 'rp' }, { key: 'dashQty', label: 'Qty dashboard', fmt: 'int' },
              { key: 'dashVal', label: 'Nominal dashboard', fmt: 'rp' }, { key: 'dQty', label: 'Selisih qty', fmt: 'int' }, { key: 'dVal', label: 'Selisih nominal', fmt: 'rp' },
              { key: 'evidence', label: 'Bukti', fmt: 'clip' }, { key: 'flag', label: 'Catatan', fmt: 'clip' },
            ]} />
          </section>
          <section className="panel">
            <div className="panel-head"><h2>Report Final dari dashboard</h2><p>Klik periode untuk melihat & mencetak. Arsip historis: {ARCHIVE.map(([a, b]) => `${dateOnly(a)}–${dateOnly(b)}`).join(', ')} (terbitkan lewat tab Weekly dengan periode tersebut).</p></div>
            <DataTable rows={rows} empty="Belum ada laporan Final." cols={[
              { key: 'period_from', label: 'Dari', fmt: 'date', link: 'href' }, { key: 'period_to', label: 'Sampai', fmt: 'date' }, { key: 'kind', label: 'Jenis' },
              { key: 'version', label: 'Versi', fmt: 'int' }, { key: 'status', label: 'Status', fmt: 'tag' }, { key: 'sales', label: 'Sales', fmt: 'int' },
              { key: 'final', label: 'Qty laporan', fmt: 'int' }, { key: 'invoice', label: 'Hak NAI', fmt: 'rp' }, { key: 'note', label: 'Catatan revisi', fmt: 'clip' },
              { key: 'created_by', label: 'Oleh' }, { key: 'created_at', label: 'Diterbitkan', fmt: 'datetime' },
            ]} />
          </section>
        </>
      );
    }

    // Periode pratinjau
    let from: string; let to: string; let month = '';
    if (tab === 'daily') { from = ISO.test(s('dari')) ? s('dari') : yesterday; to = from; }
    else if (tab === 'weekly') {
      to = ISO.test(s('sampai')) ? s('sampai') : yesterday;
      from = ISO.test(s('dari')) ? s('dari') : addDays(to, -6);
      if (from > to) [from, to] = [to, from];
    } else {
      month = /^\d{4}-\d{2}$/.test(s('bulan')) ? s('bulan') : addDays(today.slice(0, 7) + '-01', -1).slice(0, 7);
      ({ from, to } = monthRange(month));
    }
    const [payload, { data: existing }] = await Promise.all([
      computeReport(tab as ReportPayload['kind'], from, to),
      sb.from('ws_reports').select('id, version, status, created_at').eq('kind', tab).eq('period_from', from).eq('period_to', to).order('version', { ascending: false }),
    ]);
    const finalRow = existing?.find((r) => r.status === 'final');
    const finished = to < today;

    return (
      <>
        {head}
        <section className="panel stack no-print">
          {tab === 'weekly' ? (
            <div className="rp-group">
              <span className="rp-label">Minggu kalender</span>
              <nav className="seg" aria-label="Minggu kalender">
                {calendarWeeks(to.slice(0, 7)).map((w) => (
                  <Link key={w.from} href={`/wild/report?tab=weekly&dari=${w.from}&sampai=${w.to}`} aria-current={w.from === from && w.to === to ? 'true' : undefined}>{w.label}</Link>
                ))}
              </nav>
            </div>
          ) : null}
          <form className="rp-group" method="get">
            <span className="rp-label">{tab === 'daily' ? 'Tanggal' : tab === 'monthly' ? 'Bulan' : 'Rentang khusus'}</span>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <input type="hidden" name="tab" value={tab} />
              {tab === 'daily' ? <input className="input" type="date" name="dari" defaultValue={from} aria-label="Tanggal" /> : null}
              {tab === 'weekly' ? <><input className="input" type="date" name="dari" defaultValue={from} aria-label="Dari" /><span className="muted">–</span><input className="input" type="date" name="sampai" defaultValue={to} aria-label="Sampai" /></> : null}
              {tab === 'monthly' ? <input className="input" type="month" name="bulan" defaultValue={month} aria-label="Bulan" /> : null}
              <button className="btn ghost" type="submit">Tampilkan</button>
            </div>
          </form>
          {tab === 'weekly' ? (
            <div className="rp-group">
              <span className="rp-label">Arsip Juni–Juli</span>
              <nav className="seg" aria-label="Arsip report Juni–Juli">
                {ARCHIVE.map(([a, b]) => (
                  <Link key={a} href={`/wild/report?tab=weekly&dari=${a}&sampai=${b}`} aria-current={a === from && b === to ? 'true' : undefined}>{shortRange(a, b)}</Link>
                ))}
              </nav>
            </div>
          ) : null}
          <p className="small">
            <Link className="btn" href={finalRow ? `/wild/report/cetak?id=${finalRow.id}` : `/wild/report/cetak?kind=${tab}&dari=${from}&sampai=${to}${month ? `&bulan=${month}` : ''}`}>
              Buka format cetak {finalRow ? `Final v${finalRow.version}` : '(pratinjau)'}
            </Link>
          </p>
          {finalRow ? <p className="small">Periode ini sudah punya laporan Final v{finalRow.version} ({dateTime(finalRow.created_at)}). <Link href={`/wild/report?id=${finalRow.id}`}>Lihat Final v{finalRow.version}</Link></p> : null}
        </section>

        <ReportView p={payload} />

        {canEdit ? (
          <section className="panel stack no-print">
            <div className="panel-head"><h2>{finalRow ? 'Terbitkan revisi' : 'Terbitkan Final'}</h2><p>Isi dihitung ulang di server saat diterbitkan.</p></div>
            {finished ? (
              <ActionForm action={finalizeReport} submit={finalRow ? `Terbitkan revisi v${finalRow.version + 1}` : 'Terbitkan Final'}
                confirmText={`Terbitkan laporan ${KIND_LABEL[tab]} ${dateOnly(from)}${from === to ? '' : ` – ${dateOnly(to)}`}? Snapshot Final tidak bisa diubah.`}>
                <input type="hidden" name="kind" value={tab} />
                <input type="hidden" name="from" value={from} />
                <input type="hidden" name="to" value={to} />
                {month ? <input type="hidden" name="month" value={month} /> : null}
                <input className="input" aria-label={finalRow ? 'Alasan revisi (wajib)' : 'Catatan laporan'} name="note" placeholder={finalRow ? 'Alasan revisi (wajib)' : 'Catatan (opsional)'} required={!!finalRow} />
              </ActionForm>
            ) : <p className="small muted">Periode belum selesai. Laporan Final hanya untuk periode yang sudah lewat.</p>}
          </section>
        ) : null}
      </>
    );
  };
  try {
    return await view();
  } catch (e) {
    return <><PageHead title="Wild Series · Report NAI" bare /><ErrorPanel error={e} /></>;
  }
}
