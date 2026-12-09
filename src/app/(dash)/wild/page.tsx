import Link from 'next/link';
import { canEditModule, requirePage } from '@/lib/access';
import { Kpi } from '@/components/kpi';
import { TrendChart } from '@/components/charts';
import { DataTable } from '@/components/data-table';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { parseFilters, todayWib } from '@/lib/filters';
import { dateOnly, int, pct, rp } from '@/lib/format';
import { hppAt, lastRefresh, loadAdj, loadAgg, loadFinance, loadParams, loadPo, loadSheetParams, num, paramAt, tariffAt, targetsAt } from '@/lib/wild/data';
import { CHANNEL_LABEL, PRODUCTS, PRODUCT_CODES, achievement, evaluationMonths, rekapValue, sumByProduct, total } from '@/lib/wild/rules';
import { db } from '@/lib/db';
import { Bar, SyncBar } from './_ui';

export default async function WildOverview({ searchParams }: PageProps<'/wild'>) {
  const me = await requirePage('wild', 'ringkasan');
  const sp = await searchParams;
  const f = parseFilters(sp);
  const rentang = sp.ringkas === 'rentang';
  const today = todayWib();
  const view = async () => {
    const params = await loadParams();
    const launch = paramAt(params, 'launch_date', null, today)?.value_text ?? '2026-06-15';
    const months = evaluationMonths(launch, today);
    const cur = months[months.length - 1];
    const { data: latestRow } = await db().from('ws_sales_lines').select('order_date').order('order_date', { ascending: false }).limit(1);
    const latest = latestRow?.[0]?.order_date ?? today;
    const tFrom = rentang ? f.from : latest; const tTo = rentang ? f.to : latest;
    const [aggAll, aggMonth, po, fin, run, aggTx, adjTx, sheetParams] = await Promise.all([
      loadAgg(f.from, f.to), cur ? loadAgg(cur.from, cur.to) : Promise.resolve([]), loadPo(params), loadFinance(), lastRefresh(),
      loadAgg(tFrom, tTo), loadAdj(tFrom, tTo), loadSheetParams(),
    ]);
    const txSales = total(sumByProduct(aggTx));
    const txRetur = adjTx.filter((a) => a.kind === 'retur').reduce((t, a) => t + a.qty, 0);
    const txComp = adjTx.filter((a) => a.kind === 'complimentary').reduce((t, a) => t + a.qty, 0);

    // Kewajiban sejak awal proyek: barang diterima (tab PO) × tarif acuan × hak NAI, dikurangi pembayaran tercatat di Finance.
    const recv = Object.fromEntries(PRODUCT_CODES.map((c) => [c, po.lines.filter((l) => l.product === c).reduce((t, l) => t + Number(l.qty_received_sheet ?? 0), 0)]));
    const recvTotal = total(recv);
    const poTotal = po.lines.reduce((t, l) => t + Number(l.qty), 0);
    const obligation = rekapValue(recv, tariffAt(params, launch), num(paramAt(params, 'nai_pct', null, launch)));
    const hppMap = hppAt(params, launch);
    const hppProd = PRODUCT_CODES.every((c) => hppMap[c] != null) ? PRODUCT_CODES.reduce((t, c) => t + recv[c] * (hppMap[c] ?? 0), 0) : null;
    const paidCount = fin.payments.filter((p) => !p.voided_at).length;
    const cutoff = sheetParams.find((r) => /cutoff/i.test(r.label))?.value_text ?? null;
    const agg = f.platform === 'all' ? aggAll : aggAll.filter((r) => r.channel === f.platform);
    const by = sumByProduct(agg);
    const tot = total(by);
    const channels = Object.keys(CHANNEL_LABEL).map((c) => {
      const rows = agg.filter((r) => r.channel === c);
      return { channel: CHANNEL_LABEL[c], qty: rows.reduce((t, r) => t + r.qty, 0), orders: rows.reduce((t, r) => t + r.orders, 0), share: tot ? rows.reduce((t, r) => t + r.qty, 0) / tot : null };
    }).filter((r) => r.qty > 0);
    const days = [...new Set(agg.map((r) => r.d))].sort();
    const series = days.map((d) => ({ date: d, ...sumByProduct(agg.filter((r) => r.d === d)) }));

    const targets = cur ? targetsAt(params, cur.from) : null;
    const mBy = sumByProduct(aggMonth);
    const mTot = total(mBy);
    const tTot = targets ? total(targets as Record<string, number>) : 0;
    const ach = achievement(mTot, tTot);

    return (
      <>
        <PageHead title="Wild Series · Ringkasan" f={f} updated={run?.finished_at}
          desc="Penjualan Dominant Wild (DOMW) & Side Effect Wild (SIDEFW) 50/100ml dari Shopee, TikTok Shop, WhatsApp, Lazada, dan Blibli. Bundle diurai ke komponen; SKU dicocokkan persis."
          source="ws_sales_lines (shop_order_items, wa_orders, upload) · ws_params · ws_po · ws_invoices" />
        <SyncBar run={run} canEdit={canEditModule(me, 'wild')} />

        <section className="panel stack">
          <div className="panel-head">
            <h2>Ringkasan transaksi</h2>
            <p>{rentang ? `Rentang filter ${dateOnly(tFrom)} – ${dateOnly(tTo)}` : `Tanggal terbaru · ${dateOnly(latest)}`} ·{' '}
              <Link href={rentang ? '/wild' : `/wild?ringkas=rentang&preset=${f.preset}${f.preset === 'custom' ? `&from=${f.from}&to=${f.to}` : ''}`}>{rentang ? 'Tanggal terbaru' : 'Tanggal ke tanggal (filter)'}</Link></p>
          </div>
          <div className="kpis">
            <Kpi label="Penjualan" cur={txSales} f="int" note="Qty sales sebelum retur" />
            <Kpi label="Retur" cur={txRetur} f="int" note="Retur pembeli berstatus Layak" />
            <Kpi label="Complimentary" cur={txComp} f="int" note="Barang keluar tanpa pembelian" />
          </div>
          <p className="small muted">Semua empat SKU Wild, rentang yang sama termasuk tanggal awal & akhir. Retur dan complimentary tidak dikurangi dari kartu penjualan.</p>
        </section>

        <section className="panel stack">
          <div className="panel-head">
            <h2>Ringkasan kewajiban Wild Series</h2>
            <p>Akumulasi sejak awal proyek{cutoff ? ` · cutoff Finance ${cutoff}` : ''}. <Link href="/wild/finance">Finance</Link></p>
          </div>
          <div className="kpis">
            <Kpi label="Barang diterima" cur={recvTotal} f="int" note={`${int(poTotal - recvTotal)} pcs belum diterima (tab PO)`} />
            <Kpi label="Kewajiban hak NAI (acuan)" cur={obligation} f="rp" note="Qty diterima × tarif acuan × hak NAI" />
            <Kpi label="Pembayaran dibukukan Finance" cur={fin.totals.paid} f="rp" note={`${int(paidCount)} transfer`} />
            <Kpi lead label="Sisa kewajiban menurut Finance" cur={obligation == null ? null : obligation - fin.totals.paid} f="rp" note="Kewajiban − pembayaran tercatat" />
          </div>
          <p className="small muted">HPP produksi {hppProd == null ? '–' : rp(hppProd)} (exclude packaging) · terbayar {obligation ? pct(fin.totals.paid / obligation) : '–'}. Angka acuan operasional; angka PKS final menunggu rekonsiliasi.</p>
        </section>

        
        <section className="kpis">
          <Kpi lead label="Total sales (pcs)" cur={tot} f="int" />
          <Kpi label="DOMW" cur={by.DOMW50 + by.DOMW100} f="int" note={`50ml ${int(by.DOMW50)} · 100ml ${int(by.DOMW100)}`} />
          <Kpi label="SIDEFW" cur={by.SIDEFW50 + by.SIDEFW100} f="int" note={`50ml ${int(by.SIDEFW50)} · 100ml ${int(by.SIDEFW100)}`} />
          <Kpi label="50ml" cur={by.DOMW50 + by.SIDEFW50} f="int" />
          <Kpi label="100ml" cur={by.DOMW100 + by.SIDEFW100} f="int" />
        </section>
        <div className="grid grid-main">
          <section className="panel">
            <div className="panel-head"><h2>Sales harian per produk (pcs)</h2></div>
            <TrendChart data={series} kind="bar" stacked format="int" series={PRODUCTS.map((p, i) => ({ key: p.code, label: p.name, color: `var(--s${i + 1})` }))} />
          </section>
          <section className="panel">
            <div className="panel-head"><h2>Per kanal</h2></div>
            <DataTable search={false} rows={channels} cols={[
              { key: 'channel', label: 'Kanal' }, { key: 'qty', label: 'Pcs', fmt: 'int' }, { key: 'orders', label: 'Pesanan', fmt: 'int', title: 'Jumlah pesanan unik per hari, dijumlahkan' }, { key: 'share', label: 'Porsi', fmt: 'pct' },
            ]} />
          </section>
        </div>

        {cur && targets ? (
          <section className="panel stack">
            <div className="panel-head">
              <h2>Target PKS bulan berjalan ({dateOnly(cur.from)} – {dateOnly(cur.to)})</h2>
              <p>Target gabungan {int(tTot)} pcs · aktual {int(mTot)} pcs · {pct(ach.ratio)} · sisa {int(ach.remaining ?? 0)} pcs. <Link href="/wild/target">Detail</Link></p>
            </div>
            <Bar ratio={ach.ratio} />
            <div className="table-wrap">
              <table className="t">
                <thead><tr><th>Produk</th><th className="num">Target</th><th className="num">Aktual</th><th className="num">Capaian</th><th className="num">Sisa</th><th>Progres</th></tr></thead>
                <tbody>
                  {PRODUCTS.map((p) => {
                    const a = achievement(mBy[p.code], targets[p.code]);
                    return <tr key={p.code}><td>{p.name}</td><td className="num">{int(targets[p.code] ?? 0)}</td><td className="num">{int(mBy[p.code])}</td>
                      <td className="num">{pct(a.ratio)}</td><td className="num">{int(a.remaining ?? 0)}</td><td><Bar ratio={a.ratio} /></td></tr>;
                  })}
                </tbody>
              </table>
            </div>
          </section>
        ) : null}

        <div className="grid grid-2">
          <section className="panel stack">
            <div className="panel-head"><h2>Stok & PO</h2><p><Link href="/wild/stok">Detail</Link></p></div>
            <div className="kpis">
              <Kpi label="Total PO" cur={po.totals.po} f="int" />
              <Kpi label="Dikirim" cur={po.totals.sent} f="int" />
              <Kpi label="Diterima" cur={po.totals.received} f="int" />
              <Kpi label="Dalam perjalanan" cur={po.totals.inTransit} f="int" />
              <Kpi label="Belum diterima" cur={po.totals.notReceived} f="int" />
              <Kpi label="HPP barang diterima" cur={po.totals.hppReceived} f="rp" />
            </div>
          </section>
          <section className="panel stack">
            <div className="panel-head"><h2>Finance</h2><p><Link href="/wild/finance">Detail</Link></p></div>
            <div className="kpis">
              <Kpi label="Total kewajiban" cur={fin.totals.obligation} f="rp" />
              <Kpi label="Total pembayaran" cur={fin.totals.paid} f="rp" />
              <Kpi label="Sisa kewajiban" cur={fin.totals.remaining} f="rp" note={fin.reconciled ? 'Rekonsiliasi lengkap' : 'Belum final: ada pembayaran perlu diperiksa'} />
              <Kpi label="Belum dialokasikan" cur={fin.totals.unallocated} f="rp" />
            </div>
            <p className="small muted">Nilai invoice tercatat {rp(fin.totals.obligation)}. Sisa kewajiban tidak final selama status rekonsiliasi belum lengkap.</p>
          </section>
        </div>
      </>
    );
  };
  try {
    return await view();
  } catch (e) {
    return <><PageHead title="Wild Series · Ringkasan" f={f} /><ErrorPanel error={e} /></>;
  }
}
