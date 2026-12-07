import { requirePage } from '@/lib/access';
import { Kpi } from '@/components/kpi';
import { TrendChart } from '@/components/charts';
import { DataTable } from '@/components/data-table';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { rpc } from '@/lib/db';
import { parseFilters } from '@/lib/filters';
import { safeDiv } from '@/lib/format';

type Row = Record<string, unknown>;
interface Trend { sources: Row[]; sources_by_platform: Row[]; daily: Row[]; rising: Row[] }
// Urutan seri tetap (lihat --s1..--s5 di globals.css); Lainnya selalu abu
const COLORS: Record<string, string> = { Video: 'var(--s1)', Showcase: 'var(--s2)', 'Link share': 'var(--s3)', Live: 'var(--s4)', 'Media sosial': 'var(--s5)', Lainnya: 'var(--s-other)' };

export default async function KolTrendPage({ searchParams }: PageProps<'/kol/tren'>) {
  await requirePage('kol', 'tren');
  const sp = await searchParams;
  const f = parseFilters(sp);
  let d: Trend;
  try { d = await rpc<Trend>('dash_kol_trend', { p_from: f.from, p_to: f.to, p_platform: f.platform }); }
  catch (e) { return <><PageHead title="Tren & Sumber Affiliate" f={f} /><ErrorPanel error={e} /></>; }
  const total = d.sources.reduce((s, r) => s + Number(r.gmv ?? 0), 0);
  const order = ['Video', 'Live', 'Link share', 'Showcase', 'Media sosial', 'Lainnya'];
  const present = order.filter((k) => d.sources.some((s) => s.src === k && Number(s.gmv ?? 0) > 0));
  const keep = new URLSearchParams(Object.fromEntries(Object.entries(sp).filter(([, v]) => typeof v === 'string')) as Record<string, string>);
  const rising = d.rising.map((r) => { const q = new URLSearchParams(keep); q.set('platform_kreator', String(r.platform)); q.set('kreator', String(r.creator)); return { ...r, href: `/kol/affiliate/detail?${q}`, baru: r.is_new ? 'Baru' : '' }; });
  return (
    <>
      <PageHead title="Tren & Sumber Affiliate" desc="Penjualan affiliate dipisah menurut sumber: video, live, link share, showcase (etalase TikTok), media sosial (Shopee: Facebook, Instagram, TikTok, WhatsApp, dll.), dan lainnya (aplikasi pihak ketiga)."
        f={f} source="kol_affiliate_orders · channel per order" />
      <section className="kpis">
        {order.filter((k) => d.sources.some((s) => s.src === k)).map((k, i) => {
          const s = d.sources.find((x) => x.src === k)!;
          return <Kpi key={k} lead={i === 0} label={k} cur={s.gmv} prev={s.gmv_prev} f="rp" note={`${Math.round((safeDiv(s.gmv, total) ?? 0) * 100)}% · ${Number(s.creators ?? 0).toLocaleString('id-ID')} kreator`} />;
        })}
      </section>
      <section className="panel">
        <div className="panel-head"><h2>Tren penjualan affiliate per sumber</h2><p>GMV harian</p></div>
        <TrendChart data={d.daily} kind="bar" stacked series={present.map((k) => ({ key: k, label: k, color: COLORS[k] }))} />
      </section>
      <div className="grid grid-2">
        <section className="panel stack"><h2>Sumber per platform</h2>
          <DataTable search={false} rows={d.sources_by_platform} initialSort={{ key: 'gmv' }} cols={[
            { key: 'platform', label: 'Platform', fmt: 'platform' }, { key: 'src', label: 'Sumber', fmt: 'tag' }, { key: 'gmv', label: 'GMV', fmt: 'rp' }, { key: 'orders', label: 'Order', fmt: 'int' },
          ]} />
        </section>
        <section className="panel stack"><h2>Ringkasan sumber</h2>
          <DataTable search={false} rows={d.sources.map((s) => ({ ...s, porsi: safeDiv(s.gmv, total), growth: safeDiv(Number(s.gmv ?? 0) - Number(s.gmv_prev ?? 0), s.gmv_prev) }))} initialSort={{ key: 'gmv' }} cols={[
            { key: 'src', label: 'Sumber', fmt: 'tag' }, { key: 'gmv', label: 'GMV', fmt: 'rp' }, { key: 'porsi', label: 'Porsi', fmt: 'pct' },
            { key: 'gmv_prev', label: 'Periode lalu', fmt: 'rp' }, { key: 'growth', label: 'Growth', fmt: 'pct' }, { key: 'creators', label: 'Kreator', fmt: 'int' },
          ]} />
        </section>
      </div>
      <section className="panel">
        <div className="panel-head"><h2>Affiliate naik daun</h2><p>GMV periode ini minimal Rp1 jt, diurutkan menurut kenaikan terbesar dibanding periode sebelumnya (dengan panjang sama)</p></div>
        <DataTable rows={rising} initialSort={{ key: 'delta' }} cols={[
          { key: 'platform', label: 'Platform', fmt: 'platform' }, { key: 'creator', label: 'Kreator', link: 'href' }, { key: 'creator_name', label: 'Nama', fmt: 'clip' },
          { key: 'gmv', label: 'GMV', fmt: 'rp' }, { key: 'gmv_prev', label: 'Periode lalu', fmt: 'rp' }, { key: 'delta', label: 'Naik', fmt: 'rp' },
          { key: 'growth', label: 'Growth', fmt: 'pct' }, { key: 'orders', label: 'Order', fmt: 'int' }, { key: 'baru', label: 'Status' },
        ]} />
      </section>
    </>
  );
}
