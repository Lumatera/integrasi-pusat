import Link from 'next/link';
import { requirePage } from '@/lib/access';
import { Kpi } from '@/components/kpi';
import { TrendChart } from '@/components/charts';
import { DataTable } from '@/components/data-table';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { rpc } from '@/lib/db';
import { parseFilters } from '@/lib/filters';
import { dateOnly, int, platformLabel, rp, statusLabel } from '@/lib/format';

type Row = Record<string, unknown>;
interface Detail {
  profile: { creator: string; platform: string; name: string | null; first_order: string | null; last_order: string | null; lifetime_gmv: number | null; lifetime_orders: number; lifetime_commission: number | null };
  cur: Record<string, number> | null; prev: Record<string, number> | null; daily: Row[]; monthly: Row[]; sources: Row[]; products: Row[]; videos: Row[]; lives: Row[];
  crm: { creator_code: string; name: string; status: string; tier: string | null; followers: number | null; next_action: string | null; next_action_deadline: string | null } | null;
}

export default async function AffiliateDetailPage({ searchParams }: PageProps<'/kol/affiliate/detail'>) {
  await requirePage('kol', 'affiliate');
  const sp = await searchParams;
  const f = parseFilters(sp);
  const platform = typeof sp.platform_kreator === 'string' ? sp.platform_kreator : '';
  const creator = typeof sp.kreator === 'string' ? sp.kreator : '';
  if (!['tiktok_shop', 'shopee'].includes(platform) || !creator) return <><PageHead title="Detail Affiliate" bare /><div className="notice">Pilih kreator dari <Link href="/kol/affiliate">Daftar Affiliate</Link>.</div></>;
  let d: Detail;
  try { d = await rpc<Detail>('dash_kol_affiliate_detail', { p_platform: platform, p_creator: creator, p_from: f.from, p_to: f.to }); }
  catch (e) { return <><PageHead title="Detail Affiliate" f={f} /><ErrorPanel error={e} /></>; }
  const c = d.cur ?? {}; const p = d.prev ?? {}; const pr = d.profile;
  const back = new URLSearchParams(Object.fromEntries(Object.entries(sp).filter(([k, v]) => typeof v === 'string' && !['platform_kreator', 'kreator'].includes(k))) as Record<string, string>);
  return (
    <>
      <PageHead title={`@${creator}`} desc={`${pr.name ? `${pr.name} · ` : ''}${platformLabel(platform)} · order pertama ${dateOnly(pr.first_order)}, terakhir ${dateOnly(pr.last_order)}. Sepanjang data: ${rp(pr.lifetime_gmv ?? 0, true)} dari ${int(pr.lifetime_orders)} order.`} f={f} />
      <p className="small"><Link href={`/kol/affiliate?${back}`}>← Kembali ke Daftar Affiliate</Link></p>
      {d.crm ? (
        <div className="notice" role="status">Terdaftar di CRM KOL: <b>{d.crm.creator_code}</b> · {d.crm.name} · status {statusLabel(d.crm.status)}{d.crm.tier ? ` · tier ${d.crm.tier}` : ''}{d.crm.followers ? ` · ${int(d.crm.followers)} follower` : ''}{d.crm.next_action ? ` · aksi berikutnya: ${d.crm.next_action}${d.crm.next_action_deadline ? ` (${dateOnly(d.crm.next_action_deadline)})` : ''}` : ''}</div>
      ) : null}
      <section className="kpis">
        <Kpi lead label="GMV" cur={c.gmv} prev={p.gmv} f="rp" />
        <Kpi label="Order" cur={c.orders} prev={p.orders} f="int" />
        <Kpi label="Unit" cur={c.units} prev={p.units} f="int" />
        <Kpi label="Komisi" cur={c.commission} prev={p.commission} f="rp" invert />
        <Kpi label="Refund" cur={c.refund} prev={p.refund} f="rp" invert />
      </section>
      <div className="grid grid-2">
        <section className="panel"><div className="panel-head"><h2>Tren harian</h2></div>
          <TrendChart data={d.daily} kind="bar" series={[{ key: 'gmv', label: 'GMV', color: 'var(--s1)' }]} hint={{ key: 'orders', label: 'Order', format: 'int' }} />
        </section>
        <section className="panel"><div className="panel-head"><h2>Tren bulanan</h2><p>12 bulan terakhir</p></div>
          <TrendChart data={d.monthly} x="month" kind="bar" xInterval={0} series={[{ key: 'gmv', label: 'GMV', color: 'var(--s1)' }]} hint={{ key: 'orders', label: 'Order', format: 'int' }} />
        </section>
      </div>
      <div className="grid grid-2">
        <section className="panel stack"><h2>Sumber penjualan</h2>
          <DataTable search={false} rows={d.sources} initialSort={{ key: 'gmv' }} cols={[{ key: 'src', label: 'Sumber', fmt: 'tag' }, { key: 'channel', label: 'Channel' }, { key: 'gmv', label: 'GMV', fmt: 'rp' }, { key: 'orders', label: 'Order', fmt: 'int' }]} />
        </section>
        <section className="panel stack"><h2>Produk terjual</h2>
          <DataTable search={false} rows={d.products} initialSort={{ key: 'gmv' }} cols={[{ key: 'seller_sku', label: 'SKU' }, { key: 'units', label: 'Unit', fmt: 'int' }, { key: 'gmv', label: 'GMV', fmt: 'rp' }, { key: 'orders', label: 'Order', fmt: 'int' }]} />
        </section>
      </div>
      <section className="panel stack"><h2>Video kreator</h2>
        <DataTable rows={d.videos} initialSort={{ key: 'gmv' }} empty="Belum ada data video untuk kreator ini (Shopee tidak menyediakan video per kreator)." cols={[
          { key: 'post_time', label: 'Diunggah', fmt: 'date' }, { key: 'title', label: 'Judul', fmt: 'clip' }, { key: 'views', label: 'Views', fmt: 'int' },
          { key: 'likes', label: 'Likes', fmt: 'int' }, { key: 'items_sold', label: 'Terjual', fmt: 'int' }, { key: 'gmv', label: 'GMV', fmt: 'rp' },
        ]} />
      </section>
      <section className="panel stack"><h2>Sesi live kreator</h2>
        <DataTable rows={d.lives} initialSort={{ key: 'start_time' }} empty="Tidak ada sesi live affiliate kreator ini di rentang terpilih." cols={[
          { key: 'start_time', label: 'Mulai', fmt: 'datetime' }, { key: 'title', label: 'Judul', fmt: 'clip' }, { key: 'duration_min', label: 'Durasi (menit)', fmt: 'int' },
          { key: 'gmv', label: 'GMV', fmt: 'rp' }, { key: 'orders', label: 'Order', fmt: 'int' }, { key: 'viewers', label: 'Viewers', fmt: 'int' }, { key: 'views', label: 'Views', fmt: 'int' },
        ]} />
      </section>
    </>
  );
}
