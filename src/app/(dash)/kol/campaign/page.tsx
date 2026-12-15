import Link from 'next/link';
import { requirePage } from '@/lib/access';
import { Kpi } from '@/components/kpi';
import { DataTable } from '@/components/data-table';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { rpc } from '@/lib/db';
import { int, num, rp } from '@/lib/format';

type Row = Record<string, unknown>;
interface Data { tt_campaigns: Row[]; sp_targeted: Row[]; sp_open: Row[]; sp_affiliates: Row[]; sp_performance: Row[]; fetched_at: string | null }

const TABS = [
  { id: 'tiktok', label: 'TikTok partner campaign' },
  { id: 'targeted', label: 'Shopee targeted campaign' },
  { id: 'open', label: 'Shopee open campaign' },
  { id: 'affiliator', label: 'Affiliator Shopee' },
  { id: 'performa', label: 'Performa affiliate Shopee (30 hari)' },
];
// Campaign TikTok yang belum diikuti jumlahnya ribuan (undangan agensi): tampilkan yang terbaru saja.
const MAX_UNREGISTERED = 300;

export default async function AffiliateCampaignPage({ searchParams }: PageProps<'/kol/campaign'>) {
  await requirePage('kol', 'campaign');
  const sp = await searchParams;
  const tab = TABS.some((t) => t.id === sp.tab) ? String(sp.tab) : 'tiktok';
  let d: Data;
  try { d = await rpc<Data>('dash_affiliate_campaigns'); }
  catch (e) { return <><PageHead title="Campaign Affiliate" /><ErrorPanel error={e} /></>; }

  const ttJoined = d.tt_campaigns.filter((r) => r.is_registered);
  const ttOpen = d.tt_campaigns.filter((r) => !r.is_registered);
  const spOngoing = d.sp_targeted.filter((r) => r.status === 'Ongoing');
  const sum = (rows: Row[], k: string) => rows.reduce((t, r) => t + num(r[k]), 0);
  const managed = d.sp_affiliates.filter((r) => r.kind === 'dikelola');

  let body: React.ReactNode = null;
  if (tab === 'tiktok') body = (
    <section className="panel stack">
      <div className="panel-head"><h2>Campaign partner TikTok</h2>
        <p>{int(ttJoined.length)} campaign diikuti toko · {int(ttOpen.length)} undangan lain{ttOpen.length > MAX_UNREGISTERED ? ` (${MAX_UNREGISTERED} terbaru ditampilkan)` : ''}. Komisi = komisi untuk kreator/agensi.</p></div>
      <DataTable rows={[...ttJoined, ...ttOpen.slice(0, MAX_UNREGISTERED)].map((r) => ({ ...r, ikut: r.is_registered ? 'Ya' : '' }))}
        csv="tiktok-partner-campaign" label="Campaign TikTok" initialSort={{ key: 'start_time' }} cols={[
          { key: 'name', label: 'Campaign', fmt: 'clip' }, { key: 'ikut', label: 'Diikuti' }, { key: 'status', label: 'Status', fmt: 'tag' },
          { key: 'type', label: 'Jenis' }, { key: 'commission_rate', label: 'Komisi', fmt: 'pct' },
          { key: 'ongoing_products', label: 'Produk aktif', fmt: 'int' }, { key: 'pending_products', label: 'Produk menunggu', fmt: 'int' },
          { key: 'start_time', label: 'Mulai', fmt: 'date' }, { key: 'end_time', label: 'Selesai', fmt: 'date' },
          { key: 'registration_end', label: 'Batas daftar', fmt: 'date' },
        ]} />
    </section>
  );
  if (tab === 'targeted') body = (
    <section className="panel stack">
      <div className="panel-head"><h2>Targeted campaign Shopee</h2><p>Campaign komisi khusus untuk affiliate terpilih, dengan penjualan dan estimasi komisi dari API AMS.</p></div>
      <DataTable rows={d.sp_targeted} csv="shopee-targeted-campaign" label="Targeted campaign" initialSort={{ key: 'sales' }} cols={[
        { key: 'name', label: 'Campaign', fmt: 'clip' }, { key: 'status', label: 'Status', fmt: 'tag' }, { key: 'source', label: 'Sumber' },
        { key: 'min_rate', label: 'Komisi min', fmt: 'pct' }, { key: 'max_rate', label: 'Komisi maks', fmt: 'pct' },
        { key: 'items', label: 'Produk', fmt: 'int' }, { key: 'affiliates', label: 'Affiliate', fmt: 'int' },
        { key: 'sales', label: 'Penjualan', fmt: 'rp' }, { key: 'items_sold', label: 'Terjual', fmt: 'int' },
        { key: 'est_commission', label: 'Est. komisi', fmt: 'rp' }, { key: 'budget_cost', label: 'Budget terpakai', fmt: 'rp' },
        { key: 'start_time', label: 'Mulai', fmt: 'date' }, { key: 'end_time', label: 'Selesai', fmt: 'date' },
      ]} />
    </section>
  );
  if (tab === 'open') body = (
    <section className="panel stack">
      <div className="panel-head"><h2>Open campaign Shopee</h2><p>Produk yang terbuka untuk semua affiliate, dengan penjualan dan estimasi komisi per produk.</p></div>
      <DataTable rows={d.sp_open} csv="shopee-open-campaign" label="Open campaign" initialSort={{ key: 'sales' }} cols={[
        { key: 'name', label: 'Produk', fmt: 'clip' }, { key: 'status', label: 'Status', fmt: 'tag' }, { key: 'commission_rate', label: 'Komisi', fmt: 'pct' },
        { key: 'sales', label: 'Penjualan', fmt: 'rp' }, { key: 'items_sold', label: 'Terjual', fmt: 'int' },
        { key: 'affiliates', label: 'Affiliate', fmt: 'int' }, { key: 'est_commission', label: 'Est. komisi', fmt: 'rp' },
      ]} />
    </section>
  );
  if (tab === 'affiliator') body = (
    <section className="panel stack">
      <div className="panel-head"><h2>Affiliator Shopee</h2><p>&quot;Dikelola&quot; = affiliate yang sudah bekerja sama dengan toko; &quot;rekomendasi&quot; = saran Shopee hari terakhir. GMV & order berupa rentang dari Shopee.</p></div>
      <DataTable rows={d.sp_affiliates} csv="shopee-affiliator" label="Affiliator" initialSort={{ key: 'gmv_max' }} cols={[
        { key: 'username', label: 'Username' }, { key: 'kind', label: 'Jenis', fmt: 'tag' }, { key: 'followers', label: 'Follower terbesar', fmt: 'int' },
        { key: 'channels', label: 'Kanal', fmt: 'clip' }, { key: 'gmv_min', label: 'GMV dari', fmt: 'rp' }, { key: 'gmv_max', label: 'GMV sampai', fmt: 'rp' },
        { key: 'orders_min', label: 'Order dari', fmt: 'int' }, { key: 'orders_max', label: 'Order sampai', fmt: 'int' }, { key: 'clicks', label: 'Klik', fmt: 'int' },
      ]} />
    </section>
  );
  if (tab === 'performa') body = (
    <section className="panel stack">
      <div className="panel-head"><h2>Performa affiliate Shopee</h2><p>30 hari terakhir per affiliate (snapshot terbaru), pesanan terkonfirmasi semua kanal.</p></div>
      <DataTable rows={d.sp_performance} csv="shopee-affiliate-performa" label="Performa affiliate" initialSort={{ key: 'sales' }} cols={[
        { key: 'name', label: 'Affiliate', fmt: 'clip' }, { key: 'username', label: 'Username' }, { key: 'sales', label: 'Penjualan', fmt: 'rp' },
        { key: 'orders', label: 'Order', fmt: 'int' }, { key: 'items_sold', label: 'Terjual', fmt: 'int' }, { key: 'clicks', label: 'Klik', fmt: 'int' },
        { key: 'est_commission', label: 'Est. komisi', fmt: 'rp' }, { key: 'roi', label: 'ROI', fmt: 'ratio' },
        { key: 'total_buyers', label: 'Pembeli', fmt: 'int' }, { key: 'new_buyers', label: 'Pembeli baru', fmt: 'int' },
      ]} />
    </section>
  );

  return (
    <>
      <PageHead title="Campaign Affiliate" updated={d.fetched_at ?? undefined}
        source="API TikTok partner campaign, Shopee AMS (targeted/open campaign, affiliator, performa)"
        desc="Campaign komisi affiliate yang sedang berjalan di TikTok Shop dan Shopee, beserta affiliator dan performanya. Data snapshot API terbaru, tidak mengikuti filter tanggal." />
      <section className="kpis">
        <Kpi lead label="Campaign TikTok diikuti" cur={ttJoined.length} f="int" note={`${int(ttOpen.length)} undangan lain`} />
        <Kpi label="Targeted Shopee berjalan" cur={spOngoing.length} f="int" note={`dari ${int(d.sp_targeted.length)} campaign`} />
        <Kpi label="Penjualan targeted Shopee" cur={sum(d.sp_targeted, 'sales')} f="rp" note={`est. komisi ${rp(sum(d.sp_targeted, 'est_commission'), true)}`} />
        <Kpi label="Penjualan open campaign" cur={sum(d.sp_open, 'sales')} f="rp" note={`${int(d.sp_open.length)} produk`} />
        <Kpi label="Affiliator dikelola" cur={managed.length} f="int" />
        <Kpi label="Penjualan affiliate 30 hari" cur={sum(d.sp_performance, 'sales')} f="rp" note={`${int(d.sp_performance.length)} affiliate Shopee`} />
      </section>
      <nav className="tabs" aria-label="Bagian campaign">
        {TABS.map((t) => <Link key={t.id} href={`/kol/campaign?tab=${t.id}`} aria-current={tab === t.id ? 'page' : undefined}>{t.label}</Link>)}
      </nav>
      {body}
    </>
  );
}
