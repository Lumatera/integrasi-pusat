import { requirePage } from '@/lib/access';
import { Kpi } from '@/components/kpi';
import { TrendChart } from '@/components/charts';
import { DataTable } from '@/components/data-table';
import { ErrorPanel, PageHead } from '@/components/page-head';
import Link from 'next/link';
import { db, rpc } from '@/lib/db';
import { edge } from '@/lib/edge';
import { parseFilters } from '@/lib/filters';
import { int, rp, safeDiv } from '@/lib/format';

type Agg = Record<string, number> | null;
interface Opt {
  totals: { items: number; by_filter: Record<string, number> };
  items: { item_id: string; name: string | null; display_price: string | null; sold: number; suggest_min_rate: number | null; suggest_max_rate: number | null; prefill_rate: number | null; filters: string[] }[];
}
const OPT_LABEL: Record<string, string> = {
  product_opportunities: 'Peluang produk', optimize_increase_commission_rate: 'Naikkan komisi', optimize_extend_promotion_period: 'Perpanjang promosi',
};
interface Kol {
  cur: Agg; prev: Agg; shop_gmv: number | null; daily: Record<string, unknown>[]; by_channel: Record<string, unknown>[];
  creators: Record<string, unknown>[]; new_vs_returning: { kind: string; creators: number; gmv: number }[]; computed_at: string | null;
  live_cur: Agg; live_prev: Agg; live_creators: Record<string, unknown>[]; live_sessions: Record<string, unknown>[];
}

export default async function KolPage({ searchParams }: PageProps<'/kol'>) {
  await requirePage('kol', 'ringkasan');
  const f = parseFilters(await searchParams);
  let d: Kol;
  try {
    d = await rpc<Kol>('dash_kol', { p_from: f.from, p_to: f.to, p_platform: f.platform });
  } catch (e) {
    return <><PageHead title="KOL & Affiliate" f={f} /><ErrorPanel error={e} /></>;
  }
  const c = d.cur ?? {}; const p = d.prev ?? {};
  // Data tambahan dari Edge Function (pindahan dashboard lama). Gagal di sini tidak menghentikan halaman.
  const { data: conns } = await db().from('marketplace_connections').select('id, label').in('label', ['tiktok_shop', 'shopee_affiliate']);
  const cid = (l: string) => (conns ?? []).find((x) => x.label === l)?.id;
  const [opt, outreach, samples] = await Promise.all([
    cid('shopee_affiliate') ? edge<{ data: Opt }>(`/admin/shopee/affiliate-optimization?connection_id=${cid('shopee_affiliate')}`).then((r) => r.data).catch(() => null) : null,
    cid('tiktok_shop') ? edge<{ data: { total: number } }>(`/admin/tiktok/creator-outreach?connection_id=${cid('tiktok_shop')}`).then((r) => r.data).catch(() => null) : null,
    cid('tiktok_shop') ? edge<{ data: { by_status: Record<string, number> } }>(`/admin/tiktok/kol/samples?connection_id=${cid('tiktok_shop')}&status=PENDING`).then((r) => r.data).catch(() => null) : null,
  ]);
  const optRows = (opt?.items ?? []).map((it) => ({
    ...it, saran: it.suggest_min_rate != null && it.suggest_max_rate != null ? `${it.suggest_min_rate}–${it.suggest_max_rate}%` : '–',
    awal: it.prefill_rate != null ? `${it.prefill_rate}%` : '–', kategori: it.filters.map((f) => OPT_LABEL[f] ?? f).join(', '),
  }));
  const lc = d.live_cur ?? {}; const lp = d.live_prev ?? {};
  const baru = d.new_vs_returning.find((x) => x.kind === 'baru'); const lama = d.new_vs_returning.find((x) => x.kind === 'lama');
  return (
    <>
      <PageHead title="KOL & Affiliate" desc="Hanya data affiliate: order atribusi kreator, komisi, dan channel. Shopee: 3 bulan kalender terakhir (batas API)."
        f={f} updated={d.computed_at} source="shopee affiliate get_conversion_report · tiktok affiliate_seller orders/search → kol_affiliate_orders" />
      <div className="notice" role="status">
        <b>{int(samples?.by_status?.PENDING ?? 0)}</b> permintaan sampel kreator TikTok menunggu tinjauan. <Link href="/kol/samples">Buka permintaan sampel</Link>
        {outreach ? <span className="muted"> · Creator outreach tersimpan: {int(outreach.total)} record</span> : null}
      </div>
      <section className="kpis">
        <Kpi lead label="GMV affiliate" cur={c.gmv} prev={p.gmv} f="rp" />
        <Kpi label="Komisi" cur={c.commission} prev={p.commission} f="rp" invert />
        <Kpi label="ROI (GMV / komisi)" cur={safeDiv(c.gmv, c.commission)} prev={safeDiv(p.gmv, p.commission)} f="ratio" />
        <Kpi label="Order affiliate" cur={c.orders} prev={p.orders} f="int" />
        <Kpi label="Kreator aktif" cur={c.creators} prev={p.creators} f="int" />
        <Kpi label="Affiliate share" cur={safeDiv(c.gmv, d.shop_gmv)} f="pct" note="GMV affiliate / GMV toko" />
        <Kpi label="Refund affiliate" cur={c.refund_amount} prev={p.refund_amount} f="rp" invert />
      </section>
      <div className="grid grid-main">
        <section className="panel">
          <div className="panel-head"><h2>GMV dan komisi per hari</h2></div>
          <TrendChart data={d.daily} series={[
            { key: 'gmv', label: 'GMV', color: 'var(--ink)' },
            { key: 'commission', label: 'Komisi', color: 'var(--accent)' },
          ]} />
        </section>
        <section className="panel stack">
          <div className="panel-head"><h2>Kreator baru vs lama</h2><p>Baru = order affiliate pertama ada di rentang ini</p></div>
          <div className="kpis" style={{ gridTemplateColumns: '1fr 1fr' }}>
            <div className="kpi"><span className="label">Baru</span><span className="value">{int(baru?.creators ?? 0)}</span><span className="sub">{rp(baru?.gmv ?? 0, true)}</span></div>
            <div className="kpi"><span className="label">Lama</span><span className="value">{int(lama?.creators ?? 0)}</span><span className="sub">{rp(lama?.gmv ?? 0, true)}</span></div>
          </div>
          <h3>Per channel</h3>
          <DataTable search={false} rows={d.by_channel} cols={[
            { key: 'platform', label: 'Platform', fmt: 'platform' },
            { key: 'channel', label: 'Channel' },
            { key: 'orders', label: 'Order', fmt: 'int' },
            { key: 'gmv', label: 'GMV', fmt: 'rp' },
          ]} />
        </section>
      </div>
      <section className="panel">
        <div className="panel-head"><h2>Ranking kreator</h2><p>Maksimal 300 kreator dengan GMV tertinggi</p></div>
        <DataTable rows={d.creators} initialSort={{ key: 'gmv' }} cols={[
          { key: 'platform', label: 'Platform', fmt: 'platform' },
          { key: 'creator', label: 'Username' },
          { key: 'creator_name', label: 'Nama' },
          { key: 'is_new', label: 'Baru', fmt: 'bool' },
          { key: 'orders', label: 'Order', fmt: 'int' },
          { key: 'units', label: 'Unit', fmt: 'int' },
          { key: 'gmv', label: 'GMV', fmt: 'rp' },
          { key: 'commission', label: 'Komisi', fmt: 'rp' },
          { key: 'roi', label: 'ROI', fmt: 'ratio' },
          { key: 'refund_amount', label: 'Refund', fmt: 'rp' },
          { key: 'first_date', label: 'Order pertama', fmt: 'date' },
        ]} />
      </section>
      <section className="panel stack">
        <div className="panel-head">
          <h2>Sesi live kreator affiliate</h2>
          <p>Live kreator yang memajang produk toko, menurut tanggal sesi. Penjualannya sudah termasuk di GMV affiliate di atas (channel LIVE / Shopeelive). TikTok mencatat semua sesi (yang tidak laku GMV 0); Shopee hanya mencatat sesi yang menghasilkan penjualan, dengan penjualan dijumlahkan sampai hari ini dan views kumulatif. Shopee tidak menyediakan durasi, penonton unik, dan puncak penonton.</p>
        </div>
        <div className="kpis">
          <Kpi lead label="GMV live affiliate" cur={lc.gmv} prev={lp.gmv} f="rp" />
          <Kpi label="Sesi" cur={lc.sessions} prev={lp.sessions} f="int" />
          <Kpi label="Sesi dengan penjualan" cur={lc.sessions_with_sales} prev={lp.sessions_with_sales} f="int" />
          <Kpi label="Kreator live" cur={lc.creators} prev={lp.creators} f="int" />
          <Kpi label="Order" cur={lc.orders} prev={lp.orders} f="int" />
          <Kpi label="Viewers" cur={lc.viewers} prev={lp.viewers} f="int" note="TikTok saja" />
          <Kpi label="Views" cur={lc.views} prev={lp.views} f="int" />
        </div>
        <h3>Ranking kreator live</h3>
        <DataTable rows={d.live_creators} initialSort={{ key: 'gmv' }} cols={[
          { key: 'platform', label: 'Platform', fmt: 'platform' },
          { key: 'host', label: 'Kreator' },
          { key: 'sessions', label: 'Sesi', fmt: 'int' },
          { key: 'sessions_with_sales', label: 'Sesi laku', fmt: 'int' },
          { key: 'gmv', label: 'GMV', fmt: 'rp' },
          { key: 'orders', label: 'Order', fmt: 'int' },
          { key: 'viewers', label: 'Viewers', fmt: 'int' },
          { key: 'views', label: 'Views', fmt: 'int' },
          { key: 'duration_min', label: 'Durasi (menit)', fmt: 'int' },
          { key: 'last_live', label: 'Live terakhir', fmt: 'datetime' },
        ]} />
        <h3>Daftar sesi</h3>
        <DataTable rows={d.live_sessions} initialSort={{ key: 'gmv' }} cols={[
          { key: 'platform', label: 'Platform', fmt: 'platform' },
          { key: 'start_time', label: 'Mulai', fmt: 'datetime' },
          { key: 'host', label: 'Kreator' },
          { key: 'title', label: 'Judul', fmt: 'clip' },
          { key: 'duration_min', label: 'Durasi (menit)', fmt: 'int' },
          { key: 'gmv', label: 'GMV', fmt: 'rp' },
          { key: 'orders', label: 'Order', fmt: 'int' },
          { key: 'viewers', label: 'Viewers', fmt: 'int' },
          { key: 'views', label: 'Views', fmt: 'int' },
          { key: 'likes', label: 'Likes', fmt: 'int' },
          { key: 'peak_viewers', label: 'Puncak', fmt: 'int' },
          { key: 'conversion_rate', label: 'CVR', fmt: 'pct' },
        ]} />
      </section>
      <section className="panel stack">
        <div className="panel-head">
          <h2>Saran optimasi affiliate Shopee</h2>
          <p>Produk yang disarankan Shopee untuk dipromosikan affiliate, ditarik tiap 6 jam, tidak mengikuti rentang tanggal. 30 teratas menurut terjual.</p>
        </div>
        {opt ? (
          <div className="kpis">
            <Kpi lead label="Produk disarankan" cur={opt.totals.items} f="int" />
            <Kpi label="Peluang produk" cur={opt.totals.by_filter.product_opportunities ?? 0} f="int" />
            <Kpi label="Naikkan komisi" cur={opt.totals.by_filter.optimize_increase_commission_rate ?? 0} f="int" />
            <Kpi label="Perpanjang promosi" cur={opt.totals.by_filter.optimize_extend_promotion_period ?? 0} f="int" />
          </div>
        ) : <p className="small muted">Data optimasi belum tersedia.</p>}
        <DataTable rows={optRows} initialSort={{ key: 'sold' }} cols={[
          { key: 'name', label: 'Produk', fmt: 'clip' },
          { key: 'display_price', label: 'Harga' },
          { key: 'saran', label: 'Saran komisi' },
          { key: 'awal', label: 'Komisi awal' },
          { key: 'sold', label: 'Terjual', fmt: 'int' },
          { key: 'kategori', label: 'Kategori' },
        ]} />
      </section>
    </>
  );
}
