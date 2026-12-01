import { requireSession } from '@/lib/auth';
import { Kpi } from '@/components/kpi';
import { TrendChart } from '@/components/charts';
import { DataTable } from '@/components/data-table';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { rpc } from '@/lib/db';
import { parseFilters } from '@/lib/filters';
import { int, rp, safeDiv } from '@/lib/format';

type Agg = Record<string, number> | null;
interface Kol {
  cur: Agg; prev: Agg; shop_gmv: number | null; daily: Record<string, unknown>[]; by_channel: Record<string, unknown>[];
  creators: Record<string, unknown>[]; new_vs_returning: { kind: string; creators: number; gmv: number }[]; computed_at: string | null;
}

export default async function KolPage({ searchParams }: PageProps<'/kol'>) {
  await requireSession();
  const f = parseFilters(await searchParams);
  let d: Kol;
  try {
    d = await rpc<Kol>('dash_kol', { p_from: f.from, p_to: f.to, p_platform: f.platform });
  } catch (e) {
    return <><PageHead title="KOL & Affiliate" f={f} /><ErrorPanel error={e} /></>;
  }
  const c = d.cur ?? {}; const p = d.prev ?? {};
  const baru = d.new_vs_returning.find((x) => x.kind === 'baru'); const lama = d.new_vs_returning.find((x) => x.kind === 'lama');
  return (
    <>
      <PageHead title="KOL & Affiliate" desc="Hanya data affiliate: order atribusi kreator, komisi, dan channel. Shopee: 3 bulan kalender terakhir (batas API)."
        f={f} updated={d.computed_at} source="shopee affiliate get_conversion_report · tiktok affiliate_seller orders/search → kol_affiliate_orders" />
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
    </>
  );
}
