import { int } from '@/lib/format';
import { requirePage } from '@/lib/access';
import { Kpi } from '@/components/kpi';
import { TrendChart } from '@/components/charts';
import { DataTable } from '@/components/data-table';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { rpc } from '@/lib/db';
import { parseFilters } from '@/lib/filters';

type Row = Record<string, unknown>;
interface Vid { summary: Row[]; daily: Row[]; top: Row[] }
const cols = [
  { key: 'post_time', label: 'Diunggah', fmt: 'date' as const },
  { key: 'title', label: 'Judul', fmt: 'clip' as const },
  { key: 'creator_username', label: 'Akun' },
  { key: 'views', label: 'Views', fmt: 'int' as const },
  { key: 'likes', label: 'Likes', fmt: 'int' as const },
  { key: 'engagement_rate', label: 'Engagement', fmt: 'pct' as const },
  { key: 'product_clicks', label: 'Klik produk', fmt: 'int' as const },
  { key: 'items_sold', label: 'Terjual', fmt: 'int' as const },
  { key: 'gmv', label: 'GMV', fmt: 'rp' as const },
];

export default async function KolVideoPage({ searchParams }: PageProps<'/kol/video'>) {
  await requirePage('kol', 'video');
  const f = parseFilters(await searchParams);
  let d: Vid;
  // Produk per video (tt.video_products): snapshot API terbaru, tidak mengikuti filter tanggal. Gagal di sini tidak menghentikan halaman.
  const vp = await rpc<{ rows: Record<string, unknown>[]; fetched_at: string | null }>('dash_video_products').catch(() => null);
  try { d = await rpc<Vid>('dash_kol_video', { p_from: f.from, p_to: f.to }); }
  catch (e) { return <><PageHead title="Video Toko TikTok" f={f} /><ErrorPanel error={e} /></>; }
  const s = (a: string, cur: boolean) => d.summary.find((x) => (a === 'brand' ? x.author_type === 'brand' : x.author_type !== 'brand') && x.cur === cur) ?? {};
  const b = s('brand', true), bp = s('brand', false), a = s('affiliate', true), ap = s('affiliate', false);
  return (
    <>
      <PageHead title="Video Toko TikTok" desc="Performa per video TikTok yang memajang produk toko, dipisah antara video brand (akun toko sendiri) dan video affiliate (kreator). Shopee tidak menyediakan data per video."
        f={f} source="tiktok shop_videos performance → video_metrics_daily" />
      <section className="kpis">
        <Kpi lead label="GMV video brand" cur={b.gmv as number} prev={bp.gmv as number} f="rp" note={`${int(b.videos ?? 0)} video, ${int(b.videos_with_sales ?? 0)} laku`} />
        <Kpi label="Views video brand" cur={b.views as number} prev={bp.views as number} f="int" />
        <Kpi label="GMV video affiliate" cur={a.gmv as number} prev={ap.gmv as number} f="rp" note={`${int(a.videos ?? 0)} video, ${int(a.videos_with_sales ?? 0)} laku`} />
        <Kpi label="Views video affiliate" cur={a.views as number} prev={ap.views as number} f="int" />
        <Kpi label="Engagement brand" cur={b.engagement_rate as number} prev={bp.engagement_rate as number} f="pct" ratioDelta />
        <Kpi label="Engagement affiliate" cur={a.engagement_rate as number} prev={ap.engagement_rate as number} f="pct" ratioDelta />
      </section>
      <section className="panel">
        <div className="panel-head"><h2>GMV video per hari</h2></div>
        <TrendChart data={d.daily} kind="bar" stacked series={[{ key: 'brand', label: 'Brand', color: 'var(--s1)' }, { key: 'affiliate', label: 'Affiliate', color: 'var(--s3)' }]} />
      </section>
      <section className="panel">
        <div className="panel-head"><h2>Video brand</h2><p>200 teratas menurut GMV</p></div>
        <DataTable rows={d.top.filter((x) => x.author_type === 'brand')} initialSort={{ key: 'gmv' }} cols={cols} />
      </section>
      <section className="panel">
        <div className="panel-head"><h2>Video affiliate</h2><p>200 teratas menurut GMV</p></div>
        <DataTable rows={d.top.filter((x) => x.author_type !== 'brand')} initialSort={{ key: 'gmv' }} cols={cols} />
      </section>
      {vp?.rows.length ? (
        <section className="panel">
          <div className="panel-head"><h2>Produk per video</h2><p>Produk yang terjual dari tiap video (snapshot API terbaru{vp.fetched_at ? ` ${new Date(vp.fetched_at).toLocaleDateString('id-ID')}` : ''}, tidak mengikuti filter tanggal). GMV hanya ditampilkan bila TikTok melaporkannya dalam Rupiah.</p></div>
          <DataTable rows={vp.rows} csv="produk-per-video" label="Produk per video" initialSort={{ key: 'units_sold' }} cols={[
            { key: 'title', label: 'Video', fmt: 'clip' }, { key: 'username', label: 'Akun' }, { key: 'views', label: 'Views', fmt: 'int' },
            { key: 'product', label: 'Produk', fmt: 'clip' }, { key: 'units_sold', label: 'Terjual', fmt: 'int' }, { key: 'customers', label: 'Pembeli', fmt: 'int' },
            { key: 'clicks', label: 'Klik produk', fmt: 'int' }, { key: 'ctr', label: 'CTR', fmt: 'pct' }, { key: 'product_gmv', label: 'GMV produk', fmt: 'rp' },
          ]} />
        </section>
      ) : null}
    </>
  );
}
