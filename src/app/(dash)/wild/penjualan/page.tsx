import Link from 'next/link';
import { canEditModule, requirePage } from '@/lib/access';
import { TrendChart } from '@/components/charts';
import { DataTable } from '@/components/data-table';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { db } from '@/lib/db';
import { parseFilters } from '@/lib/filters';
import { int, rp } from '@/lib/format';
import { hppAt, lastRefresh, loadAgg, loadParams, num, paramAt, tariffAt } from '@/lib/wild/data';
import { CHANNEL_LABEL, DATE_BASIS_LABEL, PRODUCTS, PRODUCT_CODES, daysBetween, productName, sumByProduct, total, type ProductCode } from '@/lib/wild/rules';
import { SyncBar } from '../_ui';

const LIMIT = 1000;   // batas baris PostgREST per permintaan

export default async function WildSales({ searchParams }: PageProps<'/wild/penjualan'>) {
  const me = await requirePage('wild', 'penjualan');
  const sp = await searchParams;
  const f = parseFilters(sp);
  const produk = typeof sp.produk === 'string' && PRODUCT_CODES.includes(sp.produk as never) ? sp.produk : null;
  const ukuran = sp.ukuran === '50' || sp.ukuran === '100' ? Number(sp.ukuran) : null;
  const keep = (o: Record<string, string | null>) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries({ preset: f.preset, from: f.preset === 'custom' ? f.from : null, to: f.preset === 'custom' ? f.to : null, platform: f.platform === 'all' ? null : f.platform, produk, ukuran: ukuran ? String(ukuran) : null, ...o })) if (v) q.set(k, v);
    return `/wild/penjualan?${q.toString()}`;
  };
  const view = async () => {
    const okProduct = (c: string) => (!produk || c === produk) && (!ukuran || PRODUCTS.find((p) => p.code === c)?.size === ukuran);
    const [aggAll, run, params] = await Promise.all([loadAgg(f.from, f.to), lastRefresh(), loadParams()]);
    const agg = aggAll.filter((r) => (f.platform === 'all' || r.channel === f.platform) && okProduct(r.product));
    let q = db().from('ws_sales_lines')
      .select('order_date, channel, order_id, product, qty, parent_sku, parent_type, parent_qty, comp_qty, line_value, status, date_basis, cod')
      .gte('order_date', f.from).lte('order_date', f.to).order('order_date', { ascending: false }).limit(LIMIT);
    if (f.platform !== 'all') q = q.eq('channel', f.platform);
    const codes = PRODUCT_CODES.filter(okProduct);
    q = q.in('product', codes);
    const { data: lines, error } = await q;
    if (error) throw error;

    const byDay = daysBetween(f.from, f.to).map((d) => {
      const b = sumByProduct(agg.filter((r) => r.d === d));
      return { date: d, ...b, total: total(b) };
    });
    const channels = [...new Set(agg.map((r) => r.channel))];
    const matrix = channels.map((c) => {
      const b = sumByProduct(agg.filter((r) => r.channel === c));
      return { channel: CHANNEL_LABEL[c] ?? c, ...b, total: total(b) };
    });
    const tot = sumByProduct(agg);
    // Rekap nilai per tanggal × SKU (tarif & HPP mengikuti parameter yang berlaku pada tanggal itu)
    const valueRows = [...new Set(agg.map((r) => `${r.d}|${r.product}`))].map((k) => {
      const [d, code] = k.split('|') as [string, ProductCode];
      const rs = agg.filter((r) => r.d === d && r.product === code);
      const qty = rs.reduce((t, r) => t + r.qty, 0);
      const tarif = tariffAt(params, d)[code];
      const nai = num(paramAt(params, 'nai_pct', null, d));
      const hpp = hppAt(params, d)[code];
      return {
        date: d, product: productName(code), qty, tarif,
        rekap: tarif == null || nai == null ? null : Math.round(qty * tarif * nai), hpp, hppTotal: hpp == null ? null : qty * hpp,
        sources: [...new Set(rs.map((r) => CHANNEL_LABEL[r.channel] ?? r.channel))].join(', '),
      };
    }).sort((a, b) => (a.date === b.date ? a.product.localeCompare(b.product) : a.date < b.date ? 1 : -1));
    const rekapTot = valueRows.every((r) => r.rekap != null) ? valueRows.reduce((t, r) => t + (r.rekap ?? 0), 0) : null;
    const rows = (lines ?? []).map((l) => ({
      ...l, product: productName(l.product), channel: CHANNEL_LABEL[l.channel] ?? l.channel,
      parent: l.parent_type === 'bundle' ? `${l.parent_sku} (bundle ${l.parent_qty} × ${l.comp_qty})` : l.parent_sku,
      basis: DATE_BASIS_LABEL[l.date_basis] ?? l.date_basis, value: l.parent_type === 'single' ? l.line_value : null,
    }));

    return (
      <>
        <PageHead title="Wild Series · Penjualan" f={f} updated={run?.finished_at}
          desc="Sales = pesanan yang memenuhi aturan kelayakan (Shopee/TikTok: dibayar, tanggal order; WhatsApp non-COD: tanggal bayar; COD: sejak dikirim, dihitung sekali). Retur & complimentary tidak masuk di sini."
          source="ws_sales_lines" />
        <SyncBar run={run} canEdit={canEditModule(me, 'wild')} />
        <nav className="tabs" aria-label="Filter produk">
          <Link href={keep({ produk: null, ukuran: null })} aria-current={!produk && !ukuran ? 'page' : undefined}>Semua</Link>
          {PRODUCTS.map((p) => <Link key={p.code} href={keep({ produk: p.code, ukuran: null })} aria-current={produk === p.code ? 'page' : undefined}>{p.name}</Link>)}
          <Link href={keep({ produk: null, ukuran: '50' })} aria-current={ukuran === 50 ? 'page' : undefined}>50ml</Link>
          <Link href={keep({ produk: null, ukuran: '100' })} aria-current={ukuran === 100 ? 'page' : undefined}>100ml</Link>
        </nav>
        <section className="panel">
          <div className="panel-head"><h2>Sales harian (pcs)</h2><p>Total {int(total(tot))} pcs</p></div>
          <TrendChart data={byDay} kind="bar" stacked format="int"
            series={PRODUCTS.filter((p) => okProduct(p.code)).map((p, i) => ({ key: p.code, label: p.name, color: `var(--s${i + 1})` }))} />
        </section>
        <section className="panel">
          <div className="panel-head"><h2>Kanal × produk (pcs)</h2></div>
          <DataTable search={false} rows={matrix} cols={[
            { key: 'channel', label: 'Kanal' }, ...PRODUCTS.map((p) => ({ key: p.code, label: p.name, fmt: 'int' as const })), { key: 'total', label: 'Total', fmt: 'int' },
          ]} />
        </section>
        <section className="panel">
          <div className="panel-head"><h2>Rekap harian</h2></div>
          <DataTable search={false} rows={byDay} initialSort={{ key: 'date' }} cols={[
            { key: 'date', label: 'Tanggal', fmt: 'date' }, ...PRODUCTS.map((p) => ({ key: p.code, label: p.name, fmt: 'int' as const })), { key: 'total', label: 'Total', fmt: 'int' },
          ]} />
        </section>
        <section className="panel">
          <div className="panel-head"><h2>Rekap nilai per tanggal × SKU</h2>
            <p>{int(valueRows.length)} baris · rekap acuan {rekapTot == null ? '–' : rp(rekapTot)}. Rekap = qty × tarif acuan × hak NAI; HPP sudah termasuk hak NAI.</p></div>
          <DataTable rows={valueRows} csv={`wild-rekap-nilai-${f.from}-${f.to}`} cols={[
            { key: 'date', label: 'Tanggal', fmt: 'date' }, { key: 'product', label: 'Produk' }, { key: 'qty', label: 'Qty', fmt: 'int' },
            { key: 'tarif', label: 'Tarif acuan', fmt: 'rp' }, { key: 'rekap', label: 'Rekap hak NAI', fmt: 'rp' }, { key: 'hpp', label: 'HPP produksi / unit', fmt: 'rp' },
            { key: 'hppTotal', label: 'HPP produksi', fmt: 'rp' }, { key: 'sources', label: 'Sumber' },
          ]} />
        </section>
        <section className="panel">
          <div className="panel-head">
            <h2>Rincian transaksi (bukti)</h2>
            <p>{rows.length >= LIMIT ? `${int(LIMIT)} baris terbaru; persempit rentang untuk melihat semua.` : `${int(rows.length)} baris komponen produk.`} Nilai hanya untuk SKU tunggal; nilai bundle mencakup produk lain sehingga tidak dibagi.</p>
          </div>
          <DataTable rows={rows} initialSort={{ key: 'order_date' }} csv={`wild-transaksi-${f.from}-${f.to}`} cols={[
            { key: 'order_date', label: 'Tanggal', fmt: 'date' }, { key: 'channel', label: 'Kanal' }, { key: 'order_id', label: 'Order ID' },
            { key: 'product', label: 'Produk' }, { key: 'qty', label: 'Pcs', fmt: 'int' }, { key: 'parent', label: 'SKU asal', fmt: 'clip' },
            { key: 'value', label: 'Nilai', fmt: 'rp' }, { key: 'status', label: 'Status', fmt: 'tag' }, { key: 'basis', label: 'Dasar tanggal' },
          ]} />
        </section>
      </>
    );
  };
  try {
    return await view();
  } catch (e) {
    return <><PageHead title="Wild Series · Penjualan" f={f} /><ErrorPanel error={e} /></>;
  }
}
