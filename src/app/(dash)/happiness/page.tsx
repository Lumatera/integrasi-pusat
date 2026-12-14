import { requirePage } from '@/lib/access';
import { PageHead } from '@/components/page-head';
import {
  fetchChatsSummaryServer,
  fetchWacommerceOrdersServer,
} from '@/lib/happiness/wacommerce';
import { HappinessShell } from './happiness-shell';

export default async function CustomerHappinessPage() {
  await requirePage('happiness', 'overview');

  const [ordersRes, chatsRes] = await Promise.all([
    fetchWacommerceOrdersServer(),
    fetchChatsSummaryServer(),
  ]);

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
      />
    </>
  );
}
