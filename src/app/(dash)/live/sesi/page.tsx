import Link from 'next/link';
import { canViewSub, requirePage } from '@/lib/access';
import { findSub } from '@/lib/modules';
import { Kpi } from '@/components/kpi';
import { TrendChart } from '@/components/charts';
import { DataTable } from '@/components/data-table';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { rpc } from '@/lib/db';
import { dateTime, int, num, platformLabel, rp, safeDiv } from '@/lib/format';
import { maskEmail, maskName, maskPhone, seesPii } from '@/lib/visibility';

type Row = Record<string, unknown>;
interface Detail {
  session: Row; minutes: Row[]; products: Row[]; hourly: Row[]; daily: Row | null;
  watch: Row | null; comments: { t: string | null; username: string | null; content: string | null }[]; comment_count: number | null;
}

const MAX_POINTS = 240;
const hm = (iso: string) => new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' }).format(new Date(iso));

// Sesi panjang (TikTok bisa 20+ jam = 1.000+ titik): digabung per beberapa menit supaya grafik tetap ringan.
// GMV & aktivitas dijumlah; penonton memakai nilai tertinggi di kelompok itu.
function bucket(minutes: Row[]): Row[] {
  const size = Math.max(1, Math.ceil(minutes.length / MAX_POINTS));
  const out: Row[] = [];
  for (let i = 0; i < minutes.length; i += size) {
    const g = minutes.slice(i, i + size);
    const sum = (k: string) => g.reduce((t, r) => t + num(r[k]), 0);
    out.push({
      menit: hm(String(g[0].t)), gmv: sum('gmv'), items_sold: sum('items_sold'), product_clicks: sum('product_clicks'),
      comments: sum('comments'), likes: sum('likes'), new_followers: sum('new_followers'),
      viewers: Math.max(...g.map((r) => num(r.viewers))),
    });
  }
  return out;
}

export default async function LiveSessionPage({ searchParams }: PageProps<'/live/sesi'>) {
  const me = await requirePage('live', 'dashboard');
  const sp = await searchParams;
  const platform = sp.p === 'shopee' ? 'shopee' : 'tiktok_shop';
  const id = typeof sp.id === 'string' ? sp.id.slice(0, 64) : '';
  const back = <p className="small"><Link href="/live">← Kembali ke Dashboard Live</Link></p>;
  if (!id) return <><PageHead title="Detail sesi live" />{back}<div className="notice">Pilih sesi dari Daftar sesi di Dashboard Live.</div></>;

  let d: Detail | null;
  try {
    d = await rpc<Detail | null>('live_session_detail', { p_platform: platform, p_session: id });
  } catch (e) {
    return <><PageHead title="Detail sesi live" />{back}<ErrorPanel error={e} /></>;
  }
  if (!d) return <><PageHead title="Detail sesi live" />{back}<div className="notice">Sesi tidak ditemukan.</div></>;

  const s = d.session;
  // Sesi live kreator affiliate adalah data modul KOL: hanya dibuka bila akun juga boleh melihat KOL.
  if (s.host_type !== 'toko') {
    const k = findSub('kol', 'ringkasan');
    if (!k || !canViewSub(me, k.mod, k.sub)) return <><PageHead title="Detail sesi live" />{back}<div className="notice">Sesi ini milik kreator affiliate (modul KOL & Affiliate) dan tidak termasuk akses akunmu.</div></>;
  }
  const tiktok = platform === 'tiktok_shop';
  const curve = bucket(d.minutes);
  const step = Math.max(1, Math.ceil(d.minutes.length / MAX_POINTS));
  const pii = seesPii(me);
  const comments = pii ? d.comments : d.comments.map((c) => ({
    ...c, username: c.username ? maskName(c.username) : c.username, content: c.content ? maskEmail(maskPhone(c.content)) : c.content,
  }));
  const productGmv = d.products.reduce((t, r) => t + num(r.gmv), 0);

  return (
    <>
      <PageHead title={String(s.title || 'Detail sesi live')} updated={String(s.normalized_at ?? '')}
        source={tiktok ? 'live_sessions, tiktok_live_minutes, tiktok_live_products, tiktok_live_hourly, tiktok_live_daily'
          : 'live_sessions, shopee_live_items, shopee_live_item_metric, shopee_live_watch, shopee_live_comments'}
        desc={`${platformLabel(platform)} · host ${s.host ?? '–'} · mulai ${dateTime(s.start_time)}${s.end_time ? ` · selesai ${dateTime(s.end_time)}` : ''}`} />
      {back}

      <section className="kpis">
        <Kpi lead label="GMV" cur={num(s.gmv)} f="rp" />
        <Kpi label="Order" cur={num(s.orders)} f="int" />
        <Kpi label="Unit terjual" cur={num(s.items_sold)} f="int" />
        <Kpi label="Penonton" cur={num(s.viewers)} f="int" note={s.peak_viewers ? `puncak ${int(s.peak_viewers)}` : undefined} />
        <Kpi label="Durasi" cur={num(s.duration_min)} f="int" note="menit" />
        <Kpi label="GMV per menit" cur={safeDiv(s.gmv, s.duration_min)} f="rp" />
        <Kpi label="Konversi" cur={num(s.conversion_rate)} f="pct" />
        <Kpi label="Komentar · Likes" cur={num(s.comments)} f="int" note={`${int(s.likes)} likes · ${int(s.shares)} share`} />
      </section>

      {tiktok ? (
        <>
          <section className="panel stack">
            <div className="panel-head"><h2>Kurva per menit</h2>
              <p>{d.minutes.length ? `${int(d.minutes.length)} menit tercatat${step > 1 ? `, digabung per ${step} menit` : ''}. GMV & aktivitas dijumlah, penonton = tertinggi.` : 'Belum ada data per menit untuk sesi ini (data per menit TikTok tidak selalu tersedia).'}</p></div>
            {curve.length ? <>
              <TrendChart data={curve} x="menit" kind="area" series={[{ key: 'gmv', label: 'GMV', color: 'var(--tiktok)' }]} />
              <TrendChart data={curve} x="menit" format="int" series={[
                { key: 'viewers', label: 'Penonton', color: 'var(--s1)' },
                { key: 'product_clicks', label: 'Klik produk', color: 'var(--s2)' },
                { key: 'comments', label: 'Komentar', color: 'var(--s3)' },
              ]} />
            </> : null}
          </section>
          {d.hourly.length ? (
            <section className="panel stack">
              <div className="panel-head"><h2>Per jam di hari sesi (seluruh live toko)</h2><p>Dari ringkasan per jam TikTok untuk akun toko ini di tanggal yang sama, bukan hanya sesi ini.</p></div>
              <TrendChart data={d.hourly.map((h) => ({ ...h, jam: `${String(h.hour).padStart(2, '0')}:00` }))} x="jam" kind="bar" series={[
                { key: 'live_gmv', label: 'GMV atribusi live', color: 'var(--tiktok)' },
              ]} />
            </section>
          ) : null}
          {d.daily ? (
            <section className="kpis">
              <Kpi label="GMV live toko (hari ini)" cur={num(d.daily.live_gmv)} f="rp" note="semua sesi di tanggal ini" />
              <Kpi label="Tayangan" cur={num(d.daily.views)} f="int" />
              <Kpi label="Impresi produk" cur={num(d.daily.product_impressions)} f="int" />
              <Kpi label="CTR live" cur={num(d.daily.live_ctr)} f="pct" />
              <Kpi label="Rata-rata menonton" cur={num(d.daily.avg_viewing_duration)} f="int" note="detik" />
            </section>
          ) : null}
        </>
      ) : null}

      <section className="panel stack">
        <div className="panel-head"><h2>Produk di sesi ini</h2>
          <p>{tiktok ? `GMV langsung per produk${productGmv ? `, total ${rp(productGmv, true)}` : ''}.` : 'Etalase live Shopee dengan metrik item terakhir yang tercatat (klik, keranjang, terjual).'}</p></div>
        <DataTable rows={d.products} csv={`produk-sesi-${id}`} label="Produk sesi" initialSort={{ key: tiktok ? 'gmv' : 'items_sold' }}
          empty="Belum ada data produk untuk sesi ini." cols={tiktok ? [
            { key: 'name', label: 'Produk', fmt: 'clip' }, { key: 'gmv', label: 'GMV', fmt: 'rp' }, { key: 'items_sold', label: 'Terjual', fmt: 'int' },
            { key: 'orders', label: 'Order', fmt: 'int' }, { key: 'customers', label: 'Pembeli', fmt: 'int' }, { key: 'impressions', label: 'Impresi', fmt: 'int' },
            { key: 'clicks', label: 'Klik', fmt: 'int' }, { key: 'ctr', label: 'CTR', fmt: 'pct' }, { key: 'add_to_cart', label: 'Keranjang', fmt: 'int' },
            { key: 'ctor', label: 'Klik→order', fmt: 'pct' },
          ] : [
            { key: 'item_no', label: 'No', fmt: 'int' }, { key: 'name', label: 'Produk', fmt: 'clip' }, { key: 'price', label: 'Harga', fmt: 'rp' },
            { key: 'original_price', label: 'Harga coret', fmt: 'rp' }, { key: 'clicks', label: 'Klik', fmt: 'int' },
            { key: 'add_to_cart', label: 'Keranjang', fmt: 'int' }, { key: 'items_sold', label: 'Terjual', fmt: 'int' },
            { key: 'metric_at', label: 'Metrik per', fmt: 'datetime' },
          ]} />
      </section>

      {!tiktok ? (
        <section className="panel stack">
          <div className="panel-head"><h2>Komentar penonton</h2>
            <p>{d.comment_count ? `${int(d.comment_count)} komentar tersimpan${d.comment_count > comments.length ? `, ${int(comments.length)} terbaru ditampilkan` : ''}.` : 'Belum ada komentar tersimpan.'}
              {d.watch ? ` Dipantau ${int(d.watch.pull_count)}× (terakhir ${dateTime(d.watch.last_pulled_at)})${d.watch.last_error ? `, error terakhir: ${String(d.watch.last_error).slice(0, 120)}` : ''}.` : ''}
              {pii ? '' : ' Nama penonton serta nomor/email di komentar disamarkan.'}</p></div>
          {comments.length ? <DataTable rows={comments} csv={`komentar-sesi-${id}`} label="Komentar" initialSort={{ key: 't' }} cols={[
            { key: 't', label: 'Waktu', fmt: 'datetime' }, { key: 'username', label: 'Penonton' }, { key: 'content', label: 'Komentar' },
          ]} /> : null}
        </section>
      ) : null}
    </>
  );
}
