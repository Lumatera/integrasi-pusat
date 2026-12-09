import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requirePage } from '@/lib/access';
import { Kpi } from '@/components/kpi';
import { TrendChart } from '@/components/charts';
import { DataTable } from '@/components/data-table';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { rpc } from '@/lib/db';
import { parseFilters } from '@/lib/filters';
import { dateOnly, dateTime, int, pct, rp, safeDiv } from '@/lib/format';
import { videoListHref } from '../../_lib';

type Num = number | null;
interface Detail {
  meta: { title: string | null; creator_username: string | null; creator_name: string | null; author_type: string | null; post_time: string | null; last_date: string; normalized_at: string | null };
  lifetime: { first_date: string; last_date: string; days: number; views: Num; gmv: Num };
  totals: Record<string, Num>;
  daily: Record<string, unknown>[];
  extra: {
    day: string; duration_sec: Num; finish_rate: Num; ctr: Num; ctor: Num; gpm: Num; attributed_gmv: Num; indirect_gmv: Num; advertisable: boolean | null;
    products: { id: string; name: string }[]; hashtags: string[];
  } | null;
}

const PLATFORMS: Record<string, string> = { tiktok_shop: 'TikTok', shopee: 'Shopee' };

export default async function VideoDetailPage({ params, searchParams }: PageProps<'/video/[platform]/[id]'>) {
  await requirePage('marketplace', 'video');
  const { platform, id: raw } = await params;
  // post_id video brand Shopee berformat base64 (mengandung + / =), jadi didekode dan karakter itu diizinkan
  let id = raw;
  try { id = decodeURIComponent(raw); } catch { notFound(); }
  if (!PLATFORMS[platform] || !/^[\w.+/=-]{1,64}$/.test(id)) notFound();
  const sp = await searchParams;
  const f = parseFilters(sp);
  const back = videoListHref(f);

  let d: Detail | null;
  try {
    d = await rpc<Detail | null>('dash_video_detail', { p_platform: platform, p_video_id: id, p_from: f.from, p_to: f.to });
  } catch (e) {
    return <><PageHead title="Detail video" f={f} /><ErrorPanel error={e} /></>;
  }
  if (!d) {
    return (
      <>
        <PageHead title="Detail video" f={f} />
        <div className="empty">Video {id} tidak ditemukan di data {PLATFORMS[platform]}. <Link href={back}>Kembali ke daftar video</Link></div>
      </>
    );
  }

  const { meta, totals: t, lifetime: life, extra: x } = d;
  const creator = meta.creator_username ? `@${meta.creator_username}` : (meta.creator_name ?? 'Kreator tidak diketahui');
  const tiktokUrl = platform === 'tiktok_shop' && meta.creator_username ? `https://www.tiktok.com/@${meta.creator_username}/video/${id}` : null;
  const er = safeDiv((t.likes ?? 0) + (t.comments ?? 0) + (t.shares ?? 0), t.views);

  return (
    <>
      <p className="small"><Link href={back}>← Daftar video</Link></p>
      <PageHead title={`Video ${creator}`} desc={meta.title ?? undefined} f={f} updated={meta.normalized_at}
        source={platform === 'tiktok_shop' ? 'tiktok analytics shop_videos/performance (per hari)' : 'shopee ams get_content_performance'} />

      <div className="video-detail">
        <section className="panel video-player">
          {platform === 'tiktok_shop' ? (
            <iframe src={`https://www.tiktok.com/player/v1/${id}?description=0&music_info=0&rel=0`} title={`Video TikTok ${creator}`}
              allow="encrypted-media; fullscreen; picture-in-picture" loading="lazy" />
          ) : (
            <div className="empty">Video Shopee affiliate tidak bisa diputar di dashboard. Shopee tidak menyediakan player embed.</div>
          )}
          {tiktokUrl ? <a className="small" href={tiktokUrl} target="_blank" rel="noopener noreferrer">Buka di TikTok ↗</a> : null}
          {tiktokUrl ? <p className="small muted">Video yang dihapus atau dibuat privat tidak bisa diputar.</p> : null}
        </section>

        <div className="stack">
          <section className="kpis">
            <Kpi lead label="GMV" cur={t.gmv} f="rp" note={`Sepanjang data: ${rp(life.gmv)}`} />
            <Kpi label="Views" cur={t.views} f="int" note={`Sepanjang data: ${int(life.views)}`} />
            <Kpi label="Unit terjual" cur={t.items_sold} f="int" note={`${int(t.sku_orders)} pesanan SKU`} />
            <Kpi label="Engagement rate" cur={er} f="pct" note={`${int(t.likes)} like · ${int(t.comments)} komen · ${int(t.shares)} share`} />
            <Kpi label="Klik produk" cur={t.product_clicks} f="int" note={`CTR ${pct(safeDiv(t.product_clicks, t.product_impressions))} dari ${int(t.product_impressions)} impresi`} />
            <Kpi label="GMV per 1.000 views" cur={safeDiv(t.gmv, (t.views ?? 0) / 1000)} f="rp" note={`Follower baru ${int(t.new_followers)}`} />
          </section>

          <section className="panel stack">
            <div className="panel-head"><h2>Info video</h2></div>
            <dl className="video-facts">
              <dt>Kreator</dt><dd>{meta.creator_name ?? '–'} {meta.creator_username ? <span className="muted">@{meta.creator_username}</span> : null}</dd>
              <dt>Jenis</dt><dd>{meta.author_type === 'brand' ? 'Video brand' : meta.author_type === 'affiliate' ? 'Video affiliate' : '–'} · {PLATFORMS[platform]}</dd>
              <dt>Diunggah</dt><dd>{meta.post_time ? dateTime(meta.post_time) : '–'}</dd>
              <dt>Data tersedia</dt><dd>{dateOnly(life.first_date)} s.d. {dateOnly(life.last_date)} ({int(life.days)} hari)</dd>
              {x ? <>
                <dt>Durasi</dt><dd>{x.duration_sec == null ? '–' : `${int(x.duration_sec)} detik`}</dd>
                <dt>Produk ditag</dt><dd>{x.products.length ? x.products.map((p) => p.name).join(' · ') : '–'}</dd>
              </> : null}
            </dl>
            {x?.hashtags.length ? (
              <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>{x.hashtags.map((h) => <span key={h} className="chip">#{h}</span>)}</div>
            ) : null}
            {x ? (
              <p className="small muted">
                Angka harian TikTok {dateOnly(x.day)}: finish rate {pct(x.finish_rate)}, CTR {pct(x.ctr)}, CTOR {pct(x.ctor)}, GPM {rp(x.gpm)},
                GMV langsung {rp(x.attributed_gmv)}, GMV tidak langsung {rp(x.indirect_gmv)}{x.advertisable ? ', bisa dipakai iklan' : ''}.
              </p>
            ) : null}
          </section>
        </div>
      </div>

      <section className="panel">
        <div className="panel-head"><h2>GMV dan views per hari</h2><p>{int(t.days)} hari ada data dalam rentang filter</p></div>
        {d.daily.length ? <>
          <TrendChart data={d.daily} series={[{ key: 'gmv', label: 'GMV', color: 'var(--s1)' }]} />
          <TrendChart data={d.daily} format="int" height={160} series={[{ key: 'views', label: 'Views', color: 'var(--tiktok)' }]} />
        </> : <div className="empty">Tidak ada data video ini di rentang filter. Coba perluas rentang tanggal.</div>}
      </section>

      <section className="panel">
        <div className="panel-head"><h2>Rincian harian</h2></div>
        <DataTable rows={d.daily} search={false} initialSort={{ key: 'date' }} csv={`video-${id}`} cols={[
          { key: 'date', label: 'Tanggal', fmt: 'date' },
          { key: 'views', label: 'Views', fmt: 'int' },
          { key: 'likes', label: 'Like', fmt: 'int' },
          { key: 'comments', label: 'Komen', fmt: 'int' },
          { key: 'shares', label: 'Share', fmt: 'int' },
          { key: 'product_clicks', label: 'Klik produk', fmt: 'int' },
          { key: 'items_sold', label: 'Unit', fmt: 'int' },
          { key: 'gmv', label: 'GMV', fmt: 'rp' },
        ]} />
      </section>
    </>
  );
}
