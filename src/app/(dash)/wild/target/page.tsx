import { canEditModule, requirePage } from '@/lib/access';
import { ActionForm } from '@/components/action-form';
import { DataTable } from '@/components/data-table';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { addDays, todayWib } from '@/lib/filters';
import { dateOnly, int, pct, rp } from '@/lib/format';
import { PARAM_KEYS, loadAdj, loadAgg, loadParams, naiTargetsAt, num, paramAt, tariffAt, targetsAt } from '@/lib/wild/data';
import { FORMULA_LABEL, PRODUCTS, achievement, evaluationMonths, invoiceBasis, monthlyQty, productName, sumByProduct, total, type InvoiceFormula } from '@/lib/wild/rules';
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
      // Qty bulanan: metode lama Juni–Juli = Sales − Retur + Comp; mulai Agustus = sales (retur & comp dilampirkan terpisah)
      const f = paramAt(params, 'invoice_formula', null, m.from)?.value_text;
      return { month: m.month, period: `${dateOnly(m.from)} – ${dateOnly(m.to)}`, target: t, sales: s, retur: r, comp: c, monthly: f === 'sales_minus_return_plus_comp' ? monthlyQty(s, r, c) : s, ratio: a.ratio, remaining: a.remaining, href: `/wild/target?bulan=${m.month}` };
    });

    const selBy = sel ? sumByProduct(agg.filter((r) => r.d >= sel.from && r.d <= sel.to)) : null;
    const selT = sel ? targetsAt(params, sel.from) : null;

    // Nilai Rupiah bulan terpilih: target nilai acuan = target unit × tarif; realisasi = dasar invoice (formula bulan itu) × tarif;
    // rekap hak NAI = realisasi × hak NAI. Dibandingkan dengan komitmen Rp1 miliar & alokasi per SKU.
    const selIdx = sel ? months.indexOf(sel) : -1;
    const tarif = sel ? tariffAt(params, sel.from) : null;
    const naiPct = sel ? num(paramAt(params, 'nai_pct', null, sel.from)) : null;
    const formula = sel ? (paramAt(params, 'invoice_formula', null, sel.from)?.value_text ?? 'sales_only') as InvoiceFormula : 'sales_only';
    const commitment = sel ? num(paramAt(params, 'nai_commitment', null, sel.from)) : null;
    const naiT = sel ? naiTargetsAt(params, sel.from) : null;
    const selAdj = selIdx >= 0 ? adjByMonth[selIdx] : [];
    const adjQ = (k: string, c: string) => selAdj.filter((a) => a.kind === k && a.product === c).reduce((t, a) => t + a.qty, 0);
    const skuRows = sel && selBy && selT && tarif ? PRODUCTS.map((p) => {
      const basis = invoiceBasis(formula, selBy[p.code], adjQ('retur', p.code), adjQ('complimentary', p.code));
      const price = tarif[p.code];
      const targetVal = price == null || selT[p.code] == null ? null : (selT[p.code] ?? 0) * price;
      const realVal = price == null ? null : basis * price;
      const rekap = realVal == null || naiPct == null ? null : Math.round(realVal * naiPct);
      const a = achievement(selBy[p.code], selT[p.code]);
      return {
        code: p.code, name: p.name, size: p.size, ratioTarget: selT[p.code] != null ? (selT[p.code] ?? 0) / (total(selT as Record<string, number>) || 1) : null,
        target: selT[p.code], sales: selBy[p.code], achUnit: a.ratio, gapUnit: a.remaining, targetVal, realVal, achVal: targetVal && realVal != null ? realVal / targetVal : null,
        naiTarget: naiT?.[p.code] ?? null, rekap, achNai: naiT?.[p.code] && rekap != null ? rekap / (naiT[p.code] ?? 1) : null,
        gapNai: naiT?.[p.code] != null && rekap != null ? (naiT[p.code] ?? 0) - rekap : null,
      };
    }) : [];
    const sizeRows = [50, 100].map((sz) => {
      const rs = skuRows.filter((r) => r.size === sz);
      const sumN = (k: 'target' | 'sales' | 'targetVal' | 'realVal') => rs.some((r) => r[k] == null) ? null : rs.reduce((t, r) => t + Number(r[k] ?? 0), 0);
      const tgt = sumN('target'); const sal = sumN('sales') ?? 0; const tv = sumN('targetVal'); const rv = sumN('realVal');
      return { size: `${sz} ml`, target: tgt, sales: sal, achUnit: tgt ? sal / tgt : null, gapUnit: tgt == null ? null : tgt - sal, targetVal: tv, realVal: rv, achVal: tv && rv != null ? rv / tv : null };
    });
    const rekapTotal = skuRows.length && skuRows.every((r) => r.rekap != null) ? skuRows.reduce((t, r) => t + (r.rekap ?? 0), 0) : null;
    const inEval = selIdx === 0;   // bulan pertama sejak launching = periode evaluasi (minimum belum berlaku)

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
        <PageHead title="Wild Series · Target PKS" bare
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

        {sel && skuRows.length ? (
          <section className="panel stack">
            <div className="panel-head">
              <h2>Target nilai {sel.month}</h2>
              <p>Tarif acuan 50 ml {rp(tarif?.DOMW50)} / 100 ml {rp(tarif?.DOMW100)} · formula {FORMULA_LABEL[formula]}. Acuan operasional, bukan Gross/Net Revenue terverifikasi.</p>
            </div>
            <section className="kpis">
              <div className="kpi lead"><span className="label">Komitmen hak NAI per bulan</span><span className="value">{rp(commitment)}</span>
                <span className="sub">{inEval ? 'Bulan pertama = periode evaluasi; minimum belum berlaku' : 'Sesuai ketentuan evaluasi PKS (Pasal 12 & 13)'}</span></div>
              <div className="kpi"><span className="label">Target jumlah unit</span><span className="value">{int(total(selT as Record<string, number>))} pcs</span>
                <span className="sub">{int((selT?.DOMW50 ?? 0) + (selT?.SIDEFW50 ?? 0))} × 50 ml + {int((selT?.DOMW100 ?? 0) + (selT?.SIDEFW100 ?? 0))} × 100 ml</span></div>
              <div className="kpi"><span className="label">Realisasi rekap {pct(naiPct)} · acuan</span><span className="value">{rp(rekapTotal)}</span>
                <span className="sub">{commitment && rekapTotal != null ? `${pct(rekapTotal / commitment)} komitmen · gap ${rp(commitment - rekapTotal)}` : '–'}</span></div>
            </section>
            <DataTable search={false} rows={sizeRows} cols={[
              { key: 'size', label: 'Ukuran' }, { key: 'target', label: 'Target unit', fmt: 'int' }, { key: 'sales', label: 'Realisasi sales', fmt: 'int' },
              { key: 'achUnit', label: 'Achievement unit', fmt: 'pct' }, { key: 'gapUnit', label: 'Gap unit', fmt: 'int' }, { key: 'targetVal', label: 'Target nilai acuan', fmt: 'rp' },
              { key: 'realVal', label: 'Realisasi nilai acuan', fmt: 'rp' }, { key: 'achVal', label: 'Achievement nilai', fmt: 'pct' },
            ]} />
            <div className="panel-head"><h2>Target dan realisasi per SKU</h2><p>Gap = target − realisasi (negatif berarti melampaui target).</p></div>
            <DataTable search={false} rows={skuRows} cols={[
              { key: 'name', label: 'Produk' }, { key: 'ratioTarget', label: 'Rasio target', fmt: 'pct' }, { key: 'target', label: 'Target unit', fmt: 'int' },
              { key: 'sales', label: 'Realisasi sales', fmt: 'int' }, { key: 'achUnit', label: 'Achievement unit', fmt: 'pct' }, { key: 'gapUnit', label: 'Gap unit', fmt: 'int' },
              { key: 'targetVal', label: 'Target nilai acuan', fmt: 'rp' }, { key: 'realVal', label: 'Realisasi nilai acuan', fmt: 'rp' },
            ]} />
            <div className="panel-head"><h2>Alokasi target hak NAI {rp(commitment)}</h2><p>Rasio keputusan pemilik. Achievement dan gap adalah estimasi dari rekap operasional; pembayaran aktual ada di Finance.</p></div>
            <DataTable search={false} rows={skuRows} cols={[
              { key: 'name', label: 'Produk' }, { key: 'naiTarget', label: 'Target hak NAI', fmt: 'rp' }, { key: 'rekap', label: `Rekap ${pct(naiPct)} estimasi`, fmt: 'rp' },
              { key: 'achNai', label: 'Achievement estimasi', fmt: 'pct' }, { key: 'gapNai', label: 'Gap estimasi', fmt: 'rp' },
            ]} />
          </section>
        ) : null}

        <section className="panel">
          <div className="panel-head"><h2>Riwayat per bulan evaluasi</h2><p>Qty bulanan: Juni–Juli = Sales − Retur + Complimentary (metode lama); mulai Agustus = sales. Capaian target memakai sales.</p></div>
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
                  <input aria-label="Nilai (formula: sales_only / sales_minus_return_plus_comp)" className="input" name="value" placeholder="Nilai (formula: sales_only / sales_minus_return_plus_comp)" required />
                  <input className="input" type="date" name="effective_from" aria-label="Berlaku mulai" required />
                  <input aria-label="Dasar perubahan (no. PKS/adendum)" className="input" name="note" placeholder="Dasar perubahan (no. PKS/adendum)" required />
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
    return <><PageHead title="Wild Series · Target PKS" bare /><ErrorPanel error={e} /></>;
  }
}
