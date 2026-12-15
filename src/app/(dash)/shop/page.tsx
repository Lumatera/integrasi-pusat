import { requirePage } from '@/lib/access';
import { seesMoney } from '@/lib/visibility';
import { Kpi } from '@/components/kpi';
import { TrendChart } from '@/components/charts';
import { DataTable } from '@/components/data-table';
import { TopProducts, type MarketGroup, type TopItem } from '@/components/top-products';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { rpc } from '@/lib/db';
import { parseFilters } from '@/lib/filters';
import { int, num, pct, safeDiv } from '@/lib/format';

type Agg = Record<string, number> | null;
interface Shop { cur: Agg; prev: Agg; daily: Record<string, unknown>[]; by_platform: Record<string, unknown>[]; top_products: Record<string, unknown>[]; computed_at: string | null }

const margin = (a: Agg) => (a ? safeDiv(num(a.hpp_covered_revenue) - num(a.hpp), a.hpp_covered_revenue) : null);

export default async function ShopPage({ searchParams }: PageProps<'/shop'>) {
  const me = await requirePage('marketplace', 'shop');
  const money = seesMoney(me);   // staff: tanpa HPP & margin
  const f = parseFilters(await searchParams);
  let d: Shop;
  try {
    d = await rpc<Shop>('dash_shop', { p_from: f.from, p_to: f.to, p_platform: f.platform, p_shop: f.shop });
  } catch (e) {
    return <><PageHead title="Shop" f={f} /><ErrorPanel error={e} /></>;
  }
  const c = d.cur ?? {}; const p = d.prev ?? {};
  // Retur TikTok menurut waktu update retur (pindahan dashboard lama). Gagal di sini tidak menghentikan halaman.
  const showReturns = f.platform === 'all' || f.platform === 'tiktok_shop';
  const returns = showReturns ? await rpc<{ count: number; by_status: Record<string, number> }>('tiktok_returns_summary', { p_from: f.from, p_to: f.to }).catch(() => null) : null;
  const returnRows = Object.entries(returns?.by_status ?? {}).map(([status, n]) => ({ status, n })).sort((a, b) => b.n - a.n);
  const coverage = safeDiv(c.hpp_covered_revenue, c.net_revenue);
  // Baris dikirim ke tabel klien: kolom HPP dibuang untuk staff, bukan hanya disembunyikan.
  const byPlatform = d.by_platform.map(({ hpp, hpp_covered_revenue, ...r }): Record<string, unknown> => ({
    ...r, aov: safeDiv(r.gmv, r.orders), cancel_rate: safeDiv(r.cancel_amount, r.gmv),
    ...(money ? { margin: safeDiv(num(hpp_covered_revenue) - num(hpp), hpp_covered_revenue) } : {}),
  }));
  // 5 produk teratas per marketplace (query terpisah, supaya Wacommerce tidak tenggelam di peringkat gabungan)
  const MARKETS: { platform: MarketGroup['platform']; label: string }[] = [
    { platform: 'tiktok_shop', label: 'TikTok Shop' }, { platform: 'shopee', label: 'Shopee' }, { platform: 'whatsapp', label: 'Wacommerce' }, { platform: 'lazada', label: 'Lazada' },
  ];
  // Filter toko: satu toko hanya milik satu marketplace, jadi marketplace lain disembunyikan (bukan kartu kosong).
  const markets = MARKETS.filter((m) => (f.platform === 'all' || f.platform === m.platform)
    && (!f.shop || d.by_platform.some((x) => x.platform === m.platform)));
  const groups: MarketGroup[] = await Promise.all(markets.map(async (m) => ({
    ...m,
    gmv: (() => { const r = d.by_platform.find((x) => x.platform === m.platform); return r ? num(r.gmv) : null; })(),
    items: await rpc<TopItem[]>('shop_top_products', { p_from: f.from, p_to: f.to, p_platform: m.platform, p_limit: 5, p_shop: f.shop }).catch(() => []),
  })));
  return (
    <>
      <PageHead title="Shop" desc="Penjualan toko dari API order Shopee, TikTok Shop, WhatsApp Commerce, dan export pesanan Lazada."
        f={f} updated={d.computed_at} source="shopee get_order_detail · tiktok order/search · wa orders · export Lazada → shop_orders" />

      <section className="kpis">
        <Kpi lead label="GMV (gross)" cur={c.gmv} prev={p.gmv} f="rp" note="termasuk pesanan yang kemudian batal; Analytics TikTok tidak, jadi angkanya lebih kecil" />
        <Kpi label="Cancel" cur={c.cancel_amount} prev={p.cancel_amount} f="rp" invert />
        <Kpi label="Refund" cur={c.refund_amount} prev={p.refund_amount} f="rp" invert />
        <Kpi label="Net revenue" cur={c.net_revenue} prev={p.net_revenue} f="rp" />
        <Kpi label="Order" cur={c.orders} prev={p.orders} f="int" />
        <Kpi label="Order batal" cur={c.cancelled_orders} prev={p.cancelled_orders} f="int" invert />
        <Kpi label="Unit terjual" cur={c.units} prev={p.units} f="int" />
        <Kpi label="AOV" cur={safeDiv(c.gmv, c.orders)} prev={safeDiv(p.gmv, p.orders)} f="rp" />
        {money ? <Kpi label="Gross margin" cur={margin(d.cur)} prev={margin(d.prev)} f="pct" ratioDelta
          note={coverage != null ? `HPP lengkap untuk ${pct(coverage)} net revenue` : undefined} /> : null}
      </section>

      {num(c.unmapped_orders) > 0 ? (
        <div className="notice">
          {int(c.unmapped_orders)} order punya item yang SKU-nya belum ter-mapping ke master SKU, jadi HPP-nya belum dihitung.
          Petakan di <a href="/sku?tab=mapping">SKU &amp; Bundling → Mapping</a>.
        </div>
      ) : null}

      <section className="panel">
        <div className="panel-head"><h2>Penjualan harian</h2><p>GMV gross, net revenue, cancel, dan refund</p></div>
        <TrendChart data={d.daily} kind="bar" series={[
          { key: 'net_revenue', label: 'Net revenue', color: 'var(--s1)' },
          { key: 'cancel_amount', label: 'Cancel', color: 'var(--s4)' },
          { key: 'refund_amount', label: 'Refund', color: 'var(--s3)' },
        ]} stacked />
      </section>

      <section className="panel">
        <div className="panel-head"><h2>Per platform</h2></div>
        <DataTable search={false} rows={byPlatform} cols={[
          { key: 'platform', label: 'Platform', fmt: 'platform' },
          { key: 'orders', label: 'Order', fmt: 'int' },
          { key: 'gmv', label: 'GMV', fmt: 'rp' },
          { key: 'cancel_amount', label: 'Cancel', fmt: 'rp' },
          { key: 'cancel_rate', label: '% cancel', fmt: 'pct' },
          { key: 'refund_amount', label: 'Refund', fmt: 'rp' },
          { key: 'net_revenue', label: 'Net revenue', fmt: 'rp' },
          { key: 'aov', label: 'AOV', fmt: 'rp' },
          ...(money ? [{ key: 'margin', label: 'Gross margin', fmt: 'pct' as const, title: 'Dari order yang semua itemnya punya HPP' }] : []),
          { key: 'unmapped_orders', label: 'Order belum ter-mapping', fmt: 'int' },
        ]} />
      </section>

      <section className="panel">
        <div className="panel-head"><h2>Produk teratas</h2><p>Per seller SKU, order yang tidak batal, mengikuti rentang tanggal dan filter toko. Klik produk untuk melihat performanya.</p></div>
        <TopProducts groups={groups} />
      </section>
      {returns ? (
        <section className="panel">
          <div className="panel-head"><h2>Retur TikTok Shop</h2><p>{returns.count} retur/refund diperbarui di rentang ini, menurut status terakhir</p></div>
          <DataTable search={false} rows={returnRows} initialSort={{ key: 'n' }} cols={[
            { key: 'status', label: 'Status', fmt: 'tag' },
            { key: 'n', label: 'Jumlah', fmt: 'int' },
          ]} />
        </section>
      ) : null}
    </>
  );
}
