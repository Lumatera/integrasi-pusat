import { canEditModule, requirePage } from '@/lib/access';
import { ActionForm } from '@/components/action-form';
import { DataTable } from '@/components/data-table';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { addDays, todayWib } from '@/lib/filters';
import { dateOnly, int, pct } from '@/lib/format';
import { PARAM_KEYS, loadAdj, loadAgg, loadParams, num, paramAt, targetsAt } from '@/lib/wild/data';
import { FORMULA_LABEL, PRODUCTS, achievement, evaluationMonths, monthlyQty, productName, sumByProduct, total, type InvoiceFormula } from '@/lib/wild/rules';
import { addParam } from '../actions';
import { Bar, ProductSelect, Verify } from '../_ui';

export default async function WildTarget({ searchParams }: PageProps<'/wild/target'>) {
  const me = await requirePage('wild', 'target');
  const canEdit = canEditModule(me, 'wild');
  const sp = await searchParams;
  const today = todayWib();
  const view = async () => {
    const params = await loadParams();
    const launch = paramAt(params, 'launch_date', null, today)?.value_text ?? '2026-06-15';
    const months = evaluationMonths(launch, today);
    const first = months[0]?.from ?? launch;
    const agg = await loadAgg(first, today);
    const adjByMonth = await Promise.all(months.map((m) => loadAdj(m.from, m.to)));
    const sel = months.find((m) => m.month === sp.bulan) ?? months[months.length - 1];

    const monthRows = months.map((m, i) => {
      const s = total(sumByProduct(agg.filter((r) => r.d >= m.from && r.d <= m.to)));
      const r = adjByMonth[i].filter((a) => a.kind === 'retur').reduce((t, a) => t + a.qty, 0);
      const c = adjByMonth[i].filter((a) => a.kind === 'complimentary').reduce((t, a) => t + a.qty, 0);
      const t = total(targetsAt(params, m.from) as Record<string, number>);
      const a = achievement(s, t);
      return { month: m.month, period: `${dateOnly(m.from)} – ${dateOnly(m.to)}`, target: t, sales: s, retur: r, comp: c, monthly: monthlyQty(s, r, c), ratio: a.ratio, remaining: a.remaining, href: `/wild/target?bulan=${m.month}` };
    });

    const selBy = sel ? sumByProduct(agg.filter((r) => r.d >= sel.from && r.d <= sel.to)) : null;
    const selT = sel ? targetsAt(params, sel.from) : null;

    // Jadwal pelaporan PKS: laporan pertama paling lambat N hari sejak launching, lalu tiap M hari.
    const firstDays = num(paramAt(params, 'first_report_days', null, today)) ?? 14;
    const every = num(paramAt(params, 'report_every_days', null, today)) ?? 7;
    const schedule: string[] = [addDays(launch, firstDays)];
    while (schedule[schedule.length - 1] < today) schedule.push(addDays(schedule[schedule.length - 1], every));

    const current = Object.keys(PARAM_KEYS).flatMap((k) => (PARAM_KEYS[k].perProduct ? PRODUCTS.map((p) => p.code as string) : [null]).map((prod) => {
      const r = paramAt(params, k, prod, today);
      return {
        param: PARAM_KEYS[k].label, product: prod ? productName(prod) : 'Semua',
        value: r ? (r.value_text ? (FORMULA_LABEL[r.value_text as InvoiceFormula] ?? r.value_text) : k.endsWith('_pct') ? pct(r.value) : int(r.value)) : 'belum diisi',
        since: r?.effective_from ?? null, note: r?.note ?? '', by: r?.created_by ?? '',
      };
    }));
    const history = params.map((r) => ({ ...r, param: PARAM_KEYS[r.key]?.label ?? r.key, product: r.product ? productName(r.product) : 'Semua', shown: r.value_text ?? r.value }));

    return (
      <>
        <PageHead title="Wild Series · Target & Kontrol PKS" bare
          desc={`Target PKS ${int(total(targetsAt(params, today) as Record<string, number>))} pcs kumulatif per bulan (gabungan DOMW & SIDEFW). Bulan evaluasi pertama mulai tanggal launching ${dateOnly(launch)}. Capaian tidak dibatasi 100%.`} />
        {sel && selBy && selT ? (
          <section className="panel stack">
            <div className="panel-head">
              <h2>Bulan evaluasi {sel.month} ({dateOnly(sel.from)} – {dateOnly(sel.to)})</h2>
              <p>Pilih bulan lain di tabel bawah.</p>
            </div>
            <div className="table-wrap">
              <table className="t">
                <thead><tr><th>Produk</th><th className="num">Porsi</th><th className="num">Target</th><th className="num">Aktual (sales)</th><th className="num">Capaian</th><th className="num">Sisa</th><th>Progres</th></tr></thead>
                <tbody>
                  {PRODUCTS.map((p) => {
                    const a = achievement(selBy[p.code], selT[p.code]);
                    return <tr key={p.code}><td>{p.name}</td><td className="num">{pct((selT[p.code] ?? 0) / (total(selT as Record<string, number>) || 1))}</td>
                      <td className="num">{int(selT[p.code] ?? 0)}</td><td className="num">{int(selBy[p.code])}</td><td className="num">{pct(a.ratio)}</td>
                      <td className="num">{int(a.remaining ?? 0)}</td><td><Bar ratio={a.ratio} /></td></tr>;
                  })}
                  {(() => {
                    const a = achievement(total(selBy), total(selT as Record<string, number>));
                    return <tr><td><b>Total gabungan</b></td><td className="num">100%</td><td className="num"><b>{int(total(selT as Record<string, number>))}</b></td><td className="num"><b>{int(total(selBy))}</b></td>
                      <td className="num"><b>{pct(a.ratio)}</b></td><td className="num"><b>{int(a.remaining ?? 0)}</b></td><td><Bar ratio={a.ratio} /></td></tr>;
                  })()}
                </tbody>
              </table>
            </div>
          </section>
        ) : null}

        <section className="panel">
          <div className="panel-head"><h2>Riwayat per bulan evaluasi</h2><p>Qty bulanan = Sales − Retur + Complimentary. Capaian target memakai sales.</p></div>
          <DataTable search={false} rows={monthRows} initialSort={{ key: 'month' }} cols={[
            { key: 'month', label: 'Bulan', link: 'href' }, { key: 'period', label: 'Periode' }, { key: 'target', label: 'Target', fmt: 'int' },
            { key: 'sales', label: 'Sales', fmt: 'int' }, { key: 'ratio', label: 'Capaian', fmt: 'pct' }, { key: 'remaining', label: 'Sisa', fmt: 'int' },
            { key: 'retur', label: 'Retur', fmt: 'int' }, { key: 'comp', label: 'Complimentary', fmt: 'int' }, { key: 'monthly', label: 'Qty bulanan', fmt: 'int' },
          ]} />
        </section>

        <div className="grid grid-2">
          <section className="panel stack">
            <div className="panel-head"><h2>Jadwal pelaporan PKS</h2></div>
            <p className="small">Laporan pertama paling lambat {firstDays} hari sejak launching ({dateOnly(schedule[0])}), lalu setiap {every} hari.</p>
            <p className="small">Jatuh tempo berikutnya: <b>{dateOnly(schedule[schedule.length - 1])}</b></p>
            <p className="small muted"><Verify>Tahun launching & mekanisme periode evaluasi</Verify> Tanggal launching dicatat 15 Juni; tahunnya diasumsikan 2026 sesuai data penjualan pertama. Ubah lewat parameter bila berbeda.</p>
          </section>
          {canEdit ? (
            <section className="panel stack">
              <div className="panel-head"><h2>Tambah versi parameter</h2><p>Nilai lama tidak ditimpa. Laporan Final yang sudah terbit tidak berubah.</p></div>
              <ActionForm action={addParam} submit="Simpan versi baru">
                <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                  <select className="input" name="key" required defaultValue="" aria-label="Parameter">
                    <option value="" disabled>Pilih parameter</option>
                    {Object.entries(PARAM_KEYS).map(([k, v]) => <option key={k} value={k}>{v.label}{v.perProduct ? ' (per produk)' : ''}</option>)}
                  </select>
                  <ProductSelect all required={false} />
                  <input className="input" name="value" placeholder="Nilai (formula: sales_only / sales_minus_return_plus_comp)" required />
                  <input className="input" type="date" name="effective_from" aria-label="Berlaku mulai" required />
                  <input className="input" name="note" placeholder="Dasar perubahan (no. PKS/adendum)" required />
                </div>
              </ActionForm>
            </section>
          ) : null}
        </div>

        <section className="panel">
          <div className="panel-head"><h2>Parameter yang berlaku hari ini</h2></div>
          <DataTable search={false} rows={current} cols={[
            { key: 'param', label: 'Parameter' }, { key: 'product', label: 'Produk' }, { key: 'value', label: 'Nilai' },
            { key: 'since', label: 'Berlaku sejak', fmt: 'date' }, { key: 'note', label: 'Dasar', fmt: 'clip' }, { key: 'by', label: 'Oleh' },
          ]} />
        </section>
        <section className="panel">
          <div className="panel-head"><h2>Riwayat versi parameter</h2></div>
          <DataTable rows={history} cols={[
            { key: 'param', label: 'Parameter' }, { key: 'product', label: 'Produk' }, { key: 'shown', label: 'Nilai' },
            { key: 'effective_from', label: 'Berlaku mulai', fmt: 'date' }, { key: 'note', label: 'Dasar', fmt: 'clip' },
            { key: 'created_by', label: 'Oleh' }, { key: 'created_at', label: 'Dicatat', fmt: 'datetime' },
          ]} />
        </section>
      </>
    );
  };
  try {
    return await view();
  } catch (e) {
    return <><PageHead title="Wild Series · Target & Kontrol PKS" bare /><ErrorPanel error={e} /></>;
  }
}
