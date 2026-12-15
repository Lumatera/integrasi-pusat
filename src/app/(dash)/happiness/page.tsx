import { canEditModule, requirePage } from '@/lib/access';
import { db } from '@/lib/db';
import { TRI_KPI_KEY, type TriKpiInput } from '@/lib/happiness/tri-kpi';
import { PageHead } from '@/components/page-head';
import {
  fetchChatsSummaryServer,
  fetchWacommerceOrdersServer,
} from '@/lib/happiness/wacommerce';
import { HappinessShell } from './happiness-shell';

export default async function CustomerHappinessPage() {
  const me = await requirePage('crm', 'happiness');

  const [ordersRes, chatsRes, triRes] = await Promise.all([
    fetchWacommerceOrdersServer(),
    fetchChatsSummaryServer(),
    db().from('ops_settings').select('value').eq('key', TRI_KPI_KEY).maybeSingle(),
  ]);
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
        initialOrders={ordersRes.orders}
        initialChatsByDate={chatsRes.byDate}
        initialWahaStatus={chatsRes.wahaStatus}
        initialSource={ordersRes.source}
        initialSyncedAt={ordersRes.syncedAt}
        triMonths={triMonths}
        canEditTri={canEditModule(me, 'crm')}
      />
    </>
  );
}
