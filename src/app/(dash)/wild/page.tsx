import Link from 'next/link';
import { canEditModule, requirePage } from '@/lib/access';
import { Kpi } from '@/components/kpi';
import { TrendChart } from '@/components/charts';
import { DataTable } from '@/components/data-table';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { parseFilters, todayWib } from '@/lib/filters';
import { int, pct, rp } from '@/lib/format';
import { lastRefresh, loadAgg, loadFinance, loadParams, loadPo, paramAt, targetsAt } from '@/lib/wild/data';
import { CHANNEL_LABEL, PRODUCTS, achievement, evaluationMonths, sumByProduct, total } from '@/lib/wild/rules';
import { Bar, SyncBar } from './_ui';

export default async function WildOverview({ searchParams }: PageProps<'/wild'>) {
  const me = await requirePage('wild', 'ringkasan');
  const f = parseFilters(await searchParams);
  const today = todayWib();
  const view = async () => {
    const params = await loadParams();
    const launch = paramAt(params, 'launch_date', null, today)?.value_text ?? '2026-06-15';
    const months = evaluationMonths(launch, today);
    const cur = months[months.length - 1];
    const [aggAll, aggMonth, po, fin, run] = await Promise.all([
      loadAgg(f.from, f.to), cur ? loadAgg(cur.from, cur.to) : Promise.resolve([]), loadPo(params), loadFinance(), lastRefresh(),
    ]);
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
              <h2>Target PKS bulan berjalan ({cur.from} – {cur.to})</h2>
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
