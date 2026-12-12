import { requirePage } from '@/lib/access';
import { Kpi } from '@/components/kpi';
import { TrendChart } from '@/components/charts';
import { DataTable } from '@/components/data-table';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { rpc } from '@/lib/db';
import { parseFilters } from '@/lib/filters';
import { safeDiv } from '@/lib/format';
import { videoHref } from './_lib';
import { VideoTabs } from './tabs';
import { ShopeeBrandVideo } from './shopee-brand';

type Agg = Record<string, number> | null;
interface Video { cur: Agg; prev: Agg; daily: Record<string, unknown>[]; by_author: Record<string, unknown>[]; top: Record<string, unknown>[]; computed_at: string | null }

export default async function VideoPage({ searchParams }: PageProps<'/video'>) {
  await requirePage('marketplace', 'video');
  const sp = await searchParams;
  // Filter dashboard (tanpa tab/periode) dibawa antar tab
  const keep = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) if (k !== 'tab' && k !== 'periode' && typeof v === 'string') keep.set(k, v);
  const qs = keep.toString();
  if (sp.tab === 'shopee') return <ShopeeBrandVideo periode={sp.periode === '7d' ? '7d' : '30d'} qs={qs} />;
  const f = parseFilters(sp);
  let d: Video;
  try {
    d = await rpc<Video>('dash_video', { p_from: f.from, p_to: f.to, p_platform: f.platform });
  } catch (e) {
    return <><PageHead title="Video" f={f} /><VideoTabs active="all" qs={qs} /><ErrorPanel error={e} /></>;
  }
  const c = d.cur ?? {}; const p = d.prev ?? {};
  return (
    <>
      <PageHead title="Video" desc="Performa video per hari: video brand dan video affiliate. Shopee di tab ini dari konten ShopeeVideo affiliate (AMS); video brand toko Shopee ada di tab Brand Shopee."
        f={f} updated={d.computed_at} source="tiktok analytics shop_videos/performance (per hari) · shopee ams get_content_performance" />
      <VideoTabs active="all" qs={qs} />
      <section className="kpis">
        <Kpi lead label="GMV dari video" cur={c.gmv} prev={p.gmv} f="rp" />
        <Kpi label="Views" cur={c.views} prev={p.views} f="int" />
        <Kpi label="Video aktif" cur={c.videos} prev={p.videos} f="int" />
        <Kpi label="Engagement rate" cur={c.engagement_rate} prev={p.engagement_rate} f="pct" ratioDelta note="(like+komen+share)/views" />
        <Kpi label="Unit terjual" cur={c.items_sold} prev={p.items_sold} f="int" />
        <Kpi label="GMV per 1.000 views" cur={safeDiv(c.gmv, (c.views ?? 0) / 1000)} prev={safeDiv(p.gmv, (p.views ?? 0) / 1000)} f="rp" />
      </section>
      <div className="grid grid-main">
        <section className="panel">
          <div className="panel-head"><h2>Views dan GMV per hari</h2></div>
          <TrendChart data={d.daily} series={[{ key: 'gmv', label: 'GMV', color: 'var(--s1)' }]} />
          <TrendChart data={d.daily} format="int" height={160} series={[{ key: 'views', label: 'Views', color: 'var(--tiktok)' }]} />
        </section>
        <section className="panel">
          <div className="panel-head"><h2>Brand vs affiliate</h2></div>
          <DataTable search={false} rows={d.by_author} cols={[
            { key: 'platform', label: 'Platform', fmt: 'platform' },
            { key: 'author_type', label: 'Pembuat' },
            { key: 'videos', label: 'Video', fmt: 'int' },
            { key: 'views', label: 'Views', fmt: 'int' },
            { key: 'gmv', label: 'GMV', fmt: 'rp' },
          ]} />
        </section>
      </div>
      <section className="panel">
        <div className="panel-head"><h2>Video teratas</h2><p>Akumulasi dalam rentang, maksimal 300 video. Klik judul untuk memutar video dan melihat detailnya.</p></div>
        <DataTable rows={d.top.map((r) => ({ ...r, href: videoHref(f, String(r.platform), String(r.video_id)) }))} initialSort={{ key: 'gmv' }} cols={[
          { key: 'platform', label: 'Platform', fmt: 'platform' },
          { key: 'title', label: 'Judul', fmt: 'clip', link: 'href' },
          { key: 'creator_username', label: 'Kreator' },
          { key: 'author_type', label: 'Jenis' },
          { key: 'post_time', label: 'Diunggah', fmt: 'date' },
          { key: 'views', label: 'Views', fmt: 'int' },
          { key: 'engagement_rate', label: 'ER', fmt: 'pct' },
          { key: 'product_clicks', label: 'Klik produk', fmt: 'int' },
          { key: 'items_sold', label: 'Unit', fmt: 'int' },
          { key: 'gmv', label: 'GMV', fmt: 'rp' },
        ]} />
      </section>
    </>
  );
}
