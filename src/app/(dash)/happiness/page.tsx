import { canEditModule, requirePage } from '@/lib/access';
import { db } from '@/lib/db';
import { piiFor } from '@/lib/visibility';
import { TRI_KPI_KEY, type TriKpiInput } from '@/lib/happiness/tri-kpi';
import { PageHead } from '@/components/page-head';
import {
  fetchChatsSummaryServer,
  fetchWacommerceOrdersServer,
} from '@/lib/happiness/wacommerce';
import { HappinessShell } from './happiness-shell';

type MetaRow = { account_id: string; stat_date: string; spend: number | string | null; currency: string | null };

/** Baris meta_ads_daily sejak Sep 2026, diambil per 1.000 (batas baris PostgREST). */
async function loadMetaRows(): Promise<MetaRow[]> {
  const out: MetaRow[] = [];
  for (let from = 0; from < 50_000; from += 1000) {
    const { data, error } = await db()
      .from('meta_ads_daily')
      .select('account_id, stat_date, spend, currency')
      .gte('stat_date', '2026-09-01')
      .order('stat_date')
      .order('campaign_id')
      .range(from, from + 999);
    if (error || !data?.length) break;
    out.push(...(data as MetaRow[]));
    if (data.length < 1000) break;
  }
  return out;
}

export default async function CustomerHappinessPage() {
  const me = await requirePage('crm', 'happiness');

  const [ordersRes, chatsRes, triRes, metaRes] = await Promise.all([
    fetchWacommerceOrdersServer(),
    fetchChatsSummaryServer(),
    db().from('ops_settings').select('value').eq('key', TRI_KPI_KEY).maybeSingle(),
    loadMetaRows(),
  ]);
  // Spend Meta Ads per bulan per akun (IDR saja) untuk Paid Promote KPI Tri.
  const metaSpend: Record<string, number> = {};
  for (const r of metaRes) {
    if (r.currency && r.currency !== 'IDR') continue;
    const k = `${String(r.stat_date).slice(0, 7)}|${r.account_id}`;
    metaSpend[k] = (metaSpend[k] ?? 0) + Number(r.spend ?? 0);
  }
  const triMonths = (triRes.data?.value as { months?: Record<string, Partial<TriKpiInput>> } | null)?.months ?? {};

  const sourceLabel =
    ordersRes.source === 'live'
      ? 'WACommerce Live API + WAHA'
      : `WACommerce Snapshot (${ordersRes.reason ?? 'fallback'})`;

  return (
    <>
      <PageHead
        title="Customer Happiness"
        desc="Dashboard Team Dea — Customer Happiness Overview, Funnel, Channel & Campaign Performance."
        updated={ordersRes.syncedAt}
        source={sourceLabel}
      />

      <HappinessShell
        initialOrders={piiFor(me, ordersRes.orders)}
        initialChatsByDate={chatsRes.byDate}
        initialWahaStatus={chatsRes.wahaStatus}
        initialSource={ordersRes.source}
        initialSyncedAt={ordersRes.syncedAt}
        triMonths={triMonths}
        metaSpend={metaSpend}
        canEditTri={canEditModule(me, 'crm')}
      />
    </>
  );
}
