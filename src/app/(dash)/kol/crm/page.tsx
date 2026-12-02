import { requirePage } from '@/lib/access';
import { Kpi } from '@/components/kpi';
import { DataTable } from '@/components/data-table';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { rpc } from '@/lib/db';
import { parseFilters } from '@/lib/filters';
import { dateTime, safeDiv } from '@/lib/format';

type Row = Record<string, unknown>;
interface Crm { synced_at: string | null; by_status: Record<string, number>; kols: Row[]; campaigns: Row[]; contents: Row[]; seedings: Row[]; payments: Row[] }
const STATUS: Record<string, string> = { active: 'Aktif', prospect: 'Prospek', inactive: 'Tidak aktif', blacklist: 'Blacklist' };

export default async function KolCrmPage({ searchParams }: PageProps<'/kol/crm'>) {
  await requirePage('kol', 'crm');
  const f = parseFilters(await searchParams);
  let d: Crm;
  try { d = await rpc<Crm>('dash_kol_crm', { p_from: f.from, p_to: f.to }); } catch (e) { return <><PageHead title="CRM KOL" f={f} /><ErrorPanel error={e} /></>; }
  if (!d.synced_at) {
    return (
      <>
        <PageHead title="CRM KOL" bare />
        <div className="notice" role="status">Data CRM KOL belum tersinkron. Developer atau Superadmin perlu menyimpan kunci wacommerce-kol di Settings → Sumber data luar.</div>
      </>
    );
  }
  const kols = d.kols.map((k) => ({ ...k, status: STATUS[String(k.status)] ?? k.status }));
  const camps = d.campaigns.map((c) => ({ ...c, cap_gmv: safeDiv(c.content_gmv, c.target_revenue), cap_konten: safeDiv(c.contents, c.target_content) }));
  const withAff = d.kols.filter((k) => Number(k.aff_gmv ?? 0) > 0);
  const affGmv = withAff.reduce((s, k) => s + Number(k.aff_gmv ?? 0), 0);
  const seedValue = d.seedings.reduce((s, x) => s + Number(x.total_value ?? 0), 0);
  const payPending = d.payments.filter((p) => p.status !== 'paid').reduce((s, p) => s + Number(p.amount ?? 0), 0);
  return (
    <>
      <PageHead title="CRM KOL" desc="Data KOL, kampanye, konten, seeding, dan pembayaran dari sistem KOL (wacommerce-kol), digabung dengan GMV affiliate dari API marketplace Integrasi (dicocokkan lewat username kreator). Data pribadi seperti WhatsApp dan alamat tidak disalin."
        f={f} updated={d.synced_at} source="Supabase wacommerce-kol (salinan tiap jam) + kol_affiliate_orders" />
      <section className="kpis">
        <Kpi lead label="KOL terdaftar" cur={d.kols.length} f="int" note={Object.entries(d.by_status).map(([k, v]) => `${STATUS[k] ?? k} ${v}`).join(' · ')} />
        <Kpi label="KOL dengan GMV affiliate" cur={withAff.length} f="int" note="di rentang terpilih" />
        <Kpi label="GMV affiliate KOL terdaftar" cur={affGmv} f="rp" />
        <Kpi label="Kampanye" cur={d.campaigns.length} f="int" note={`${d.campaigns.filter((c) => c.status === 'ongoing').length} berjalan`} />
        <Kpi label="Nilai seeding" cur={seedValue} f="rp" note={`${d.seedings.length} pengiriman`} />
        <Kpi label="Pembayaran belum lunas" cur={payPending} f="rp" />
      </section>
      <section className="panel">
        <div className="panel-head"><h2>Daftar KOL</h2><p>GMV, order, dan komisi affiliate dari API marketplace di rentang terpilih</p></div>
        <DataTable rows={kols} initialSort={{ key: 'aff_gmv' }} cols={[
          { key: 'creator_code', label: 'Kode' },
          { key: 'name', label: 'Nama' },
          { key: 'status', label: 'Status', fmt: 'tag' },
          { key: 'tier', label: 'Tier' },
          { key: 'accounts', label: 'Akun', fmt: 'clip' },
          { key: 'followers', label: 'Follower', fmt: 'int' },
          { key: 'aff_gmv', label: 'GMV affiliate', fmt: 'rp' },
          { key: 'aff_orders', label: 'Order', fmt: 'int' },
          { key: 'aff_commission', label: 'Komisi', fmt: 'rp' },
          { key: 'contents', label: 'Konten', fmt: 'int' },
          { key: 'next_action', label: 'Aksi berikutnya', fmt: 'clip' },
          { key: 'next_action_deadline', label: 'Deadline', fmt: 'date' },
        ]} />
      </section>
      <section className="panel">
        <div className="panel-head"><h2>Kampanye</h2><p>Realisasi dari konten yang tercatat di sistem KOL</p></div>
        <DataTable search={false} rows={camps} initialSort={{ key: 'start_date' }} cols={[
          { key: 'name', label: 'Kampanye' },
          { key: 'status', label: 'Status', fmt: 'tag' },
          { key: 'start_date', label: 'Mulai', fmt: 'date' },
          { key: 'end_date', label: 'Selesai', fmt: 'date' },
          { key: 'budget', label: 'Budget', fmt: 'rp' },
          { key: 'target_revenue', label: 'Target GMV', fmt: 'rp' },
          { key: 'content_gmv', label: 'GMV konten', fmt: 'rp' },
          { key: 'cap_gmv', label: 'Capaian GMV', fmt: 'pct' },
          { key: 'target_content', label: 'Target konten', fmt: 'int' },
          { key: 'contents', label: 'Konten', fmt: 'int' },
          { key: 'members', label: 'KOL', fmt: 'int' },
          { key: 'commission_rate', label: 'Komisi %', fmt: 'ratio' },
        ]} />
      </section>
      <section className="panel">
        <div className="panel-head"><h2>Konten</h2><p>Terbit 90 hari sebelum rentang sampai akhir rentang, atau belum terbit</p></div>
        <DataTable rows={d.contents} initialSort={{ key: 'views' }} cols={[
          { key: 'publish_date', label: 'Terbit', fmt: 'date' },
          { key: 'kol_name', label: 'KOL' },
          { key: 'platform', label: 'Platform' },
          { key: 'title', label: 'Judul', fmt: 'clip' },
          { key: 'status', label: 'Status', fmt: 'tag' },
          { key: 'views', label: 'Views', fmt: 'int' },
          { key: 'likes', label: 'Likes', fmt: 'int' },
          { key: 'gmv', label: 'GMV', fmt: 'rp' },
          { key: 'orders', label: 'Order', fmt: 'int' },
        ]} />
      </section>
      <div className="grid grid-2">
        <section className="panel stack"><h2>Seeding</h2>
          <DataTable search={false} rows={d.seedings} cols={[
            { key: 'created_at', label: 'Diajukan', fmt: 'date' }, { key: 'kol_name', label: 'KOL' }, { key: 'product_name', label: 'Produk', fmt: 'clip' },
            { key: 'total_value', label: 'Nilai', fmt: 'rp' }, { key: 'status', label: 'Status', fmt: 'tag' },
          ]} />
        </section>
        <section className="panel stack"><h2>Pembayaran</h2>
          <DataTable search={false} rows={d.payments} cols={[
            { key: 'requested_at', label: 'Diajukan', fmt: 'date' }, { key: 'kol_name', label: 'KOL' }, { key: 'payment_type', label: 'Jenis' },
            { key: 'amount', label: 'Jumlah', fmt: 'rp' }, { key: 'status', label: 'Status', fmt: 'tag' },
          ]} />
        </section>
      </div>
      <p className="small muted">Sinkron terakhir {dateTime(d.synced_at)}. Data diubah di sistem KOL; Integrasi hanya membaca.</p>
    </>
  );
}
