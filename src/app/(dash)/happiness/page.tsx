import Link from 'next/link';
import { requirePage } from '@/lib/access';
import { Kpi } from '@/components/kpi';
import { TrendChart } from '@/components/charts';
import { DataTable } from '@/components/data-table';
import { PageHead } from '@/components/page-head';
import { parseFilters } from '@/lib/filters';
import { int, pct, rp } from '@/lib/format';
import {
  fetchChatsSummaryServer,
  fetchWacommerceOrdersServer,
} from '@/lib/happiness/wacommerce';
import { computeHappinessOverview } from '@/lib/happiness/compute';

export default async function CustomerHappinessPage({
  searchParams,
}: PageProps<'/happiness'>) {
  await requirePage('happiness', 'overview');
  const f = parseFilters(await searchParams);

  const [ordersRes, chatsRes] = await Promise.all([
    fetchWacommerceOrdersServer(),
    fetchChatsSummaryServer(),
  ]);

  const data = computeHappinessOverview(ordersRes.orders, chatsRes.byDate, f.from, f.to);
  const t = data.totals;

  const sourceRows = data.sourcePerformance.map((s) => ({
    label: s.label,
    revenue: s.revenue,
    share: s.shareRevPct / 100,
    aov: s.aov,
    ordersCreated: s.ordersCreated,
    paid: s.paid,
    unpaid: s.unpaid,
    cvr: s.cvr / 100,
  }));

  const campaignRows = data.campaigns.map((c) => ({
    campaignName: c.campaignName,
    subChannel: c.subChannel,
    ordersCreated: c.ordersCreated,
    paid: c.paid,
    unpaid: c.unpaid,
    revenue: c.revenue,
    aov: c.aov,
    cvr: c.cvr / 100,
  }));

  const sourceLabel =
    ordersRes.source === 'live'
      ? 'WACommerce Live API + WAHA'
      : 'WACommerce Snapshot (CRM_API_KEY belum diset)';

  return (
    <>
      <PageHead
        title="Customer Happiness"
        desc="Monitoring performa akuisisi organik, retensi, dan konversi WA Commerce (Team Dea)."
        f={f}
        updated={ordersRes.syncedAt}
        source={sourceLabel}
      />

      <nav className="tabs" aria-label="Sub-tab Customer Happiness">
        <Link href="/happiness" aria-current="page">
          Overview
        </Link>
        <span className="chip" title="Tahap migrasi berikutnya">
          CDP (Segera)
        </span>
        <span className="chip" title="Tahap migrasi berikutnya">
          Live Chat (Segera)
        </span>
        <span className="chip" title="Tahap migrasi berikutnya">
          Broadcast Center (Segera)
        </span>
      </nav>

      {ordersRes.source === 'snapshot' ? (
        <div className="notice" role="status">
          Menampilkan data snapshot WACommerce. Tambahkan <code>CRM_API_KEY</code> di environment
          Pusat Integrasi untuk sinkronisasi live otomatis.
        </div>
      ) : null}

      <section className="kpis">
        <Kpi lead label="Omzet Customer Happiness" cur={t.revenue} f="rp" />
        <Kpi label="Order Paid" cur={t.paidOrders} f="int" note={`dari ${int(t.ordersCreated)} order masuk`} />
        <Kpi label="Order Pending / Unpaid" cur={t.unpaidOpen} f="int" note={`Batal/Exp: ${int(t.cancelled)}`} />
        <Kpi label="AOV (Rata-rata Order)" cur={t.aov} f="rp" />
        <Kpi label="Konversi Order → Paid" cur={t.orderToPaidPct / 100} f="pct" />
        <Kpi
          label="Inbound Leads"
          cur={t.inboundLeads}
          f="int"
          note={t.isChatsLive ? `WAHA: ${chatsRes.wahaStatus}` : 'Chat summary offline'}
        />
      </section>

      <div className="grid grid-main">
        <section className="panel">
          <div className="panel-head">
            <h2>Tren Omzet &amp; Order Paid Harian</h2>
            <p className="muted">{data.dailyTraffic.length} hari pada rentang terpilih</p>
          </div>
          <TrendChart
            data={data.dailyTraffic as unknown as Record<string, unknown>[]}
            series={[
              { key: 'revenue', label: 'Omzet (Rp)', color: 'var(--s1)' },
            ]}
            hint={{ key: 'paid', label: 'Order Paid', format: 'int' }}
          />
        </section>

        <section className="panel stack">
          <div className="panel-head">
            <h2>Ringkasan Funnel</h2>
            <p className="muted">Konversi dari chat masuk hingga transaksi lunas</p>
          </div>
          <div className="kpis" style={{ gridTemplateColumns: '1fr 1fr' }}>
            <div className="kpi">
              <span className="label">Order Masuk</span>
              <span className="value">{int(t.ordersCreated)}</span>
              <span className="sub">Pending: {int(t.unpaidOpen)}</span>
            </div>
            <div className="kpi">
              <span className="label">Order Paid</span>
              <span className="value">{int(t.paidOrders)}</span>
              <span className="sub">CVR: {pct(t.orderToPaidPct / 100)}</span>
            </div>
          </div>
          <p className="muted small">
            Estimasi potensi belum terbayar/batal: <b>{rp(t.lossRevenueEstimate, true)}</b> ·
            Atribusi di luar Happiness (Meta Ads: {int(data.excludedNote.metaAdsCount)} order /{' '}
            {rp(data.excludedNote.metaAdsRevenue, true)}, Tanpa Atribusi:{' '}
            {int(data.excludedNote.tanpaAttrCount)} order).
          </p>
        </section>
      </div>

      <section className="panel">
        <div className="panel-head">
          <h2>Kontribusi Sumber Channel</h2>
          <p className="muted">Rincian sub-channel organik &amp; retensi (ScentplusClub, Instagram, TikTok, Story WA, Threads)</p>
        </div>
        <DataTable
          search={false}
          rows={sourceRows}
          cols={[
            { key: 'label', label: 'Sub-Channel' },
            { key: 'revenue', label: 'Omzet', fmt: 'rp' },
            { key: 'share', label: 'Share', fmt: 'pct' },
            { key: 'aov', label: 'AOV', fmt: 'rp' },
            { key: 'ordersCreated', label: 'Order Masuk', fmt: 'int' },
            { key: 'paid', label: 'Paid', fmt: 'int' },
            { key: 'unpaid', label: 'Pending', fmt: 'int' },
            { key: 'cvr', label: 'CVR', fmt: 'pct' },
          ]}
        />
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>Performa Campaign</h2>
          <p className="muted">Urutan berdasarkan omzet terbesar pada periode terpilih</p>
        </div>
        <DataTable
          rows={campaignRows}
          cols={[
            { key: 'campaignName', label: 'Campaign', fmt: 'clip' },
            { key: 'subChannel', label: 'Channel', fmt: 'tag' },
            { key: 'ordersCreated', label: 'Order Masuk', fmt: 'int' },
            { key: 'paid', label: 'Paid', fmt: 'int' },
            { key: 'unpaid', label: 'Pending', fmt: 'int' },
            { key: 'revenue', label: 'Omzet', fmt: 'rp' },
            { key: 'aov', label: 'AOV', fmt: 'rp' },
            { key: 'cvr', label: 'CVR', fmt: 'pct' },
          ]}
        />
      </section>
    </>
  );
}
