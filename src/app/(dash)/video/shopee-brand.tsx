import Link from 'next/link';
import { Kpi } from '@/components/kpi';
import { TrendChart } from '@/components/charts';
import { DataTable } from '@/components/data-table';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { db } from '@/lib/db';
import { dateOnly, dateTime, int, pct, rp } from '@/lib/format';
import { buildShopeeVideo, isStale, type Bar, type Periode, type RawRow } from '@/lib/shopee-video';
import { VideoTabs } from './tabs';

// Ringkasan video brand toko Shopee (app shopee_video). Periode mengikuti Shopee: 7 atau 30 hari s.d. kemarin.
const APIS = ['shopee.video_overview', 'shopee.video_trend', 'shopee.video_demo', 'shopee.video_perf', 'shopee.video_products'];

function BarList({ title, rows, note }: { title: string; rows: Bar[]; note?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  const total = rows.reduce((a, r) => a + r.value, 0);
  return (
    <section className="panel stack" style={{ gap: 8 }}>
      <div className="panel-head"><h2>{title}</h2>{note ? <p>{note}</p> : null}</div>
      {rows.length === 0 ? <p className="small muted">Belum ada data.</p> : (
        <ul className="stack" style={{ gap: 6, listStyle: 'none', margin: 0, padding: 0 }}>
          {rows.map((r) => (
            <li key={r.label} className="stack" style={{ gap: 2 }}>
              <div className="row small" style={{ justifyContent: 'space-between', gap: 8 }}>
                <span>{r.label}</span><span className="muted">{int(r.value)} · {pct(total ? r.value / total : 0)}</span>
              </div>
              <div aria-hidden="true" style={{ height: 6, borderRadius: 3, background: 'var(--surface-3)' }}>
                <div style={{ width: `${(r.value / max) * 100}%`, height: '100%', borderRadius: 3, background: 'var(--s1)' }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// Tab "Brand Shopee" di halaman Video. Periode mengikuti Shopee (7/30 hari s.d. kemarin), bukan filter tanggal dashboard.
export async function ShopeeBrandVideo({ periode, qs }: { periode: Periode; qs: string }) {
  let rows: RawRow[]; let conn: { last_error: string | null } | null;
  try {
    const sb = db();
    const [raw, c] = await Promise.all([
      sb.from('affiliate_api_data').select('api, item_key, payload, fetched_at').in('api', APIS).order('fetched_at', { ascending: false }).limit(60),
      sb.from('marketplace_connections').select('last_error').eq('label', 'shopee_video').maybeSingle(),
    ]);
    if (raw.error) throw new Error(raw.error.message);
    rows = (raw.data ?? []) as RawRow[]; conn = c.data;
  } catch (e) {
    return <><PageHead title="Video" /><VideoTabs active="shopee" qs={qs} /><ErrorPanel error={e} /></>;
  }
  const v = buildShopeeVideo(rows, periode);
  const k = v.kpis;
  const stale = isStale(v.fetchedAt, new Date().getTime());
  const label = periode === '7d' ? '7 hari' : '30 hari';
  return (
    <>
      <PageHead title="Video" updated={v.fetchedAt}
        desc={`Performa video brand toko Shopee: penjualan, penonton, sumber penjualan, demografi, video teratas, dan produk dari video. Periode tetap dari Shopee, ${label} sampai ${dateOnly(v.endDate)}.`}
        source="shopee video API (get_overview_performance, get_metric_trend, get_user_demographics, get_video_performance_list, get_prodcut_performance_list)" />
      <VideoTabs active="shopee" qs={qs} />
      {stale || conn?.last_error ? (
        <div className="notice" role="alert">
          {stale ? `Data terakhir ditarik ${dateTime(v.fetchedAt)}, sinkronisasi per jam sedang berhenti. ` : null}
          {conn?.last_error ? <>Error terakhir: {conn.last_error} </> : null}
          <Link href="/settings?tab=koneksi">Buka Settings › Koneksi</Link>
        </div>
      ) : null}
      <nav className="seg" aria-label="Periode">
        <Link href="/video?tab=shopee&periode=7d" aria-current={periode === '7d' ? 'true' : undefined}>7 hari</Link>
        <Link href="/video?tab=shopee" aria-current={periode === '30d' ? 'true' : undefined}>30 hari</Link>
      </nav>
      {!k ? <div className="empty">Belum ada data Shopee Video. Pastikan koneksi Video aktif di Settings.</div> : (
        <section className="kpis">
          <Kpi lead label="Penjualan dari video" cur={k.sales} f="rp" note={`terkonfirmasi ${rp(k.confirmedSales, true)}`} />
          <Kpi label="Pesanan" cur={k.orders} f="int" note={`${int(k.itemsSold)} unit`} />
          <Kpi label="Views" cur={k.views} f="int" note={`${int(k.viewers)} penonton`} />
          <Kpi label="CTR produk" cur={k.ctr} f="pct" note={`${int(k.atc)} masuk keranjang`} />
          <Kpi label="Tingkat checkout" cur={k.coRate} f="pct" note="pesanan / penonton" />
          <Kpi label="Video menghasilkan penjualan" cur={k.revenueVideos} f="int" note={`dari ${int(k.videosWithProducts)} video berproduk`} />
          <Kpi label="Follower baru" cur={k.newFollowers} f="int" note={`${int(k.likes)} like, ${int(k.comments)} komen, ${int(k.shares)} share`} />
          <Kpi label="Rata-rata durasi tonton" cur={k.avgViewSec} f="ratio" note="detik" />
        </section>
      )}
      <div className="grid grid-main">
        <section className="panel">
          <div className="panel-head"><h2>Tren harian, 30 hari</h2><p>Penjualan (pesanan dibuat) dan views per hari</p></div>
          <TrendChart data={v.daily} series={[{ key: 'sales', label: 'Penjualan', color: 'var(--s1)' }, { key: 'confirmed', label: 'Terkonfirmasi', color: 'var(--s3)', dash: '4 3' }]} />
          <TrendChart data={v.daily} format="int" height={160} series={[{ key: 'views', label: 'Views', color: 'var(--shopee)' }]} />
        </section>
        <section className="panel">
          <div className="panel-head"><h2>Sumber penjualan</h2><p>Pembagian dari Shopee, {label}</p></div>
          <DataTable search={false} rows={v.sources.map((s) => ({ ...s, share: k?.sales ? (s.sales ?? 0) / k.sales : null }))} cols={[
            { key: 'label', label: 'Sumber' },
            { key: 'orders', label: 'Pesanan', fmt: 'int' },
            { key: 'sales', label: 'Penjualan', fmt: 'rp' },
            { key: 'share', label: 'Porsi', fmt: 'pct' },
          ]} />
        </section>
      </div>
      {v.demo ? (
        <>
          <section className="panel">
            <div className="panel-head"><h2>Jam aktif penonton</h2><p>30 hari, jam WIB</p></div>
            <TrendChart data={v.demo.hours} kind="bar" format="int" height={180} series={[{ key: 'aktif', label: 'Penonton aktif', color: 'var(--s1)' }]} />
          </section>
          <div className="grid grid-3">
            <BarList title="Jenis kelamin" rows={v.demo.gender} />
            <BarList title="Usia" rows={v.demo.age} note="Shopee hanya memberi kode kelompok usia, urut dari termuda" />
            <BarList title="Lokasi teratas" rows={v.demo.location} />
            <BarList title="Minat belanja" rows={v.demo.shopping} />
            <BarList title="Minat konten" rows={v.demo.content} />
          </div>
        </>
      ) : null}
      <section className="panel">
        <div className="panel-head"><h2>Video teratas</h2><p>Akumulasi 30 hari, {int(v.videos.length)} video. Klik judul untuk memutar video.</p></div>
        <DataTable rows={v.videos} initialSort={{ key: 'sales' }} cols={[
          { key: 'post_time', label: 'Diunggah', fmt: 'date' },
          { key: 'title', label: 'Judul', fmt: 'clip', link: 'video_url' },
          { key: 'views', label: 'Views', fmt: 'int' },
          { key: 'likes', label: 'Like', fmt: 'int' },
          { key: 'completion_rate', label: 'Ditonton habis', fmt: 'pct' },
          { key: 'avg_view_sec', label: 'Rata-rata tonton (dtk)', fmt: 'ratio' },
          { key: 'orders', label: 'Pesanan', fmt: 'int' },
          { key: 'sales', label: 'Penjualan', fmt: 'rp' },
          { key: 'confirmed_sales', label: 'Terkonfirmasi', fmt: 'rp' },
        ]} />
      </section>
      <section className="panel">
        <div className="panel-head"><h2>Produk dari video</h2><p>Produk yang terjual lewat video, 30 hari</p></div>
        <DataTable rows={v.products} initialSort={{ key: 'sales' }} cols={[
          { key: 'name', label: 'Produk', fmt: 'clip' },
          { key: 'orders', label: 'Pesanan', fmt: 'int' },
          { key: 'buyers', label: 'Pembeli', fmt: 'int' },
          { key: 'sales', label: 'Penjualan', fmt: 'rp' },
          { key: 'confirmed_sales', label: 'Terkonfirmasi', fmt: 'rp' },
        ]} />
      </section>
    </>
  );
}
