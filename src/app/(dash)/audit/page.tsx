import Link from 'next/link';
import { requirePage } from '@/lib/access';
import { Kpi } from '@/components/kpi';
import { TrendChart } from '@/components/charts';
import { DataTable } from '@/components/data-table';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { rpc } from '@/lib/db';
import { parseFilters } from '@/lib/filters';
import { dateTime, int, num } from '@/lib/format';

type Row = Record<string, unknown>;
interface Data {
  mp_writes: Row[]; order_transitions: Row[]; order_changes: Row[]; order_daily: Row[]; live_changes: Row[];
  webhooks: Row[]; webhook_last: Record<string, string>; tt_conversations: { count: number; fetched_at: string | null };
}

const TABS = [
  { id: 'tulis', label: 'Tulis ke marketplace' },
  { id: 'pesanan', label: 'Perubahan pesanan' },
  { id: 'live', label: 'Perubahan sesi live' },
  { id: 'webhook', label: 'Webhook & chat' },
];

export default async function AuditPage({ searchParams }: PageProps<'/audit'>) {
  await requirePage('sistem', 'audit');
  const sp = await searchParams;
  const f = parseFilters(sp);
  const tab = TABS.some((t) => t.id === sp.tab) ? String(sp.tab) : 'tulis';
  let d: Data;
  try { d = await rpc<Data>('dash_audit', { p_from: f.from, p_to: f.to }); }
  catch (e) { return <><PageHead title="Audit & Chat" f={f} /><ErrorPanel error={e} /></>; }

  const failed = d.mp_writes.filter((w) => !!w.error || /error|fail|gagal/i.test(String(w.status ?? ''))).length;
  const changes = d.order_daily.reduce((t, r) => t + num(r.changes), 0);
  const whTotal = d.webhooks.reduce((t, r) => t + num(r.n), 0);
  const whPending = d.webhooks.reduce((t, r) => t + num(r.unprocessed), 0);
  const keep = new URLSearchParams(Object.fromEntries(Object.entries(sp).filter(([k, v]) => k !== 'tab' && typeof v === 'string')) as Record<string, string>);
  const href = (id: string) => { const q = new URLSearchParams(keep); q.set('tab', id); return `/audit?${q}`; };

  let body: React.ReactNode = null;
  if (tab === 'tulis') body = (
    <section className="panel stack">
      <div className="panel-head"><h2>Tulis ke marketplace</h2><p>Setiap ubah promo/iklan dari Kelola Promo & Iklan: siapa, aksi apa, dan hasilnya dari API marketplace (maks. 300 terbaru).</p></div>
      <DataTable rows={d.mp_writes} csv="audit-tulis-marketplace" label="Tulis marketplace" initialSort={{ key: 'created_at' }} empty="Belum ada perubahan ke marketplace di rentang ini." cols={[
        { key: 'created_at', label: 'Waktu', fmt: 'datetime' }, { key: 'username', label: 'Oleh' }, { key: 'action', label: 'Aksi' },
        { key: 'status', label: 'Status', fmt: 'tag' }, { key: 'error', label: 'Error', fmt: 'clip' }, { key: 'path', label: 'Endpoint', fmt: 'clip' },
        { key: 'request', label: 'Isi permintaan', fmt: 'clip' },
      ]} />
    </section>
  );
  if (tab === 'pesanan') body = (
    <div className="stack">
      <section className="panel stack">
        <div className="panel-head"><h2>Perubahan pesanan per hari</h2><p>Dicatat otomatis setiap status, GMV, cancel, atau refund pesanan berubah.</p></div>
        <TrendChart data={d.order_daily} kind="bar" format="int" series={[
          { key: 'changes', label: 'Perubahan', color: 'var(--s1)' }, { key: 'to_cancel', label: 'Jadi batal', color: 'var(--s4)' },
        ]} />
      </section>
      <section className="panel stack">
        <div className="panel-head"><h2>Perpindahan status</h2><p>Dari status lama ke status baru, dengan selisih nilai yang ditimbulkan.</p></div>
        <DataTable rows={d.order_transitions} csv="audit-transisi-pesanan" label="Transisi" initialSort={{ key: 'n' }} cols={[
          { key: 'platform', label: 'Platform', fmt: 'platform' }, { key: 'old_status', label: 'Dari' }, { key: 'new_status', label: 'Ke' },
          { key: 'n', label: 'Jumlah', fmt: 'int' }, { key: 'gmv_delta', label: 'Selisih GMV', fmt: 'rp' },
          { key: 'cancel_delta', label: 'Selisih cancel', fmt: 'rp' }, { key: 'refund_delta', label: 'Selisih refund', fmt: 'rp' },
        ]} />
      </section>
      <section className="panel stack">
        <div className="panel-head"><h2>Perubahan terbaru</h2><p>Maks. 300 perubahan terakhir di rentang ini.</p></div>
        <DataTable rows={d.order_changes} csv="audit-perubahan-pesanan" label="Perubahan pesanan" initialSort={{ key: 'changed_at' }} cols={[
          { key: 'changed_at', label: 'Waktu', fmt: 'datetime' }, { key: 'platform', label: 'Platform', fmt: 'platform' }, { key: 'order_id', label: 'Order' },
          { key: 'old_status', label: 'Status lama' }, { key: 'new_status', label: 'Status baru' }, { key: 'old_gmv', label: 'GMV lama', fmt: 'rp' },
          { key: 'new_gmv', label: 'GMV baru', fmt: 'rp' }, { key: 'cancel_delta', label: '+Cancel', fmt: 'rp' }, { key: 'refund_delta', label: '+Refund', fmt: 'rp' },
        ]} />
      </section>
    </div>
  );
  if (tab === 'live') body = (
    <section className="panel stack">
      <div className="panel-head"><h2>Perubahan angka sesi live</h2><p>Saat marketplace merevisi GMV/order/penonton sesi yang sudah lewat (maks. 300 terbaru). Klik judul untuk detail sesi.</p></div>
      <DataTable rows={d.live_changes.map((r) => ({ ...r, detail: `/live/sesi?p=${r.platform}&id=${encodeURIComponent(String(r.session_id))}` }))}
        csv="audit-perubahan-live" label="Perubahan live" initialSort={{ key: 'changed_at' }} cols={[
          { key: 'changed_at', label: 'Waktu', fmt: 'datetime' }, { key: 'platform', label: 'Platform', fmt: 'platform' },
          { key: 'title', label: 'Sesi', fmt: 'clip', link: 'detail' }, { key: 'host', label: 'Host' },
          { key: 'old_gmv', label: 'GMV lama', fmt: 'rp' }, { key: 'new_gmv', label: 'GMV baru', fmt: 'rp' }, { key: 'gmv_delta', label: 'Selisih', fmt: 'rp' },
          { key: 'old_orders', label: 'Order lama', fmt: 'int' }, { key: 'new_orders', label: 'Order baru', fmt: 'int' },
        ]} />
    </section>
  );
  if (tab === 'webhook') body = (
    <div className="stack">
      <section className="panel stack">
        <div className="panel-head"><h2>Webhook marketplace</h2>
          <p>Terakhir diterima: {Object.entries(d.webhook_last).map(([p, t]) => `${p} ${dateTime(t)}`).join(' · ') || '–'}. Isi webhook tidak ditampilkan.</p></div>
        <DataTable search={false} rows={d.webhooks} csv="audit-webhook" label="Webhook" initialSort={{ key: 'n' }} cols={[
          { key: 'provider', label: 'Sumber' }, { key: 'event_code', label: 'Event' }, { key: 'status', label: 'Status', fmt: 'tag' },
          { key: 'n', label: 'Jumlah', fmt: 'int' }, { key: 'unprocessed', label: 'Belum diproses', fmt: 'int' }, { key: 'last_received', label: 'Terakhir', fmt: 'datetime' },
        ]} />
      </section>
      <section className="panel">
        <div className="panel-head"><h2>Chat TikTok Shop</h2>
          <p>{int(d.tt_conversations.count)} percakapan pembeli tercatat (snapshot {dateTime(d.tt_conversations.fetched_at)}). API saat ini hanya mengirim ID percakapan, belum isi pesannya; chat WhatsApp ada di <Link href="/happiness/live-chat">Customer Happiness → Live Chat</Link>.</p></div>
      </section>
    </div>
  );

  return (
    <>
      <PageHead title="Audit & Chat" f={f} source="mp_write_log · shop_orders_history · live_sessions_history · webhook_events · API TikTok conversations"
        desc="Jejak perubahan: tulis ke marketplace dari dashboard, perubahan status & nilai pesanan, revisi angka sesi live, dan webhook yang masuk." />
      <section className="kpis">
        <Kpi lead label="Tulis ke marketplace" cur={d.mp_writes.length} f="int" note={failed ? `${int(failed)} gagal` : 'tidak ada yang gagal'} />
        <Kpi label="Perubahan pesanan" cur={changes} f="int" />
        <Kpi label="Revisi sesi live" cur={d.live_changes.length} f="int" note={d.live_changes.length >= 300 ? 'maks. 300 ditampilkan' : undefined} />
        <Kpi label="Webhook masuk" cur={whTotal} f="int" note={whPending ? `${int(whPending)} belum diproses` : undefined} />
        <Kpi label="Percakapan TikTok" cur={d.tt_conversations.count} f="int" />
      </section>
      <nav className="tabs" aria-label="Bagian audit">
        {TABS.map((t) => <Link key={t.id} href={href(t.id)} aria-current={tab === t.id ? 'page' : undefined}>{t.label}</Link>)}
      </nav>
      {body}
    </>
  );
}
