import { requirePage } from '@/lib/access';
import { PageHead } from '@/components/page-head';
import { BroadcastShell } from './broadcast-shell';

export default async function CustomerHappinessBroadcastPage() {
  await requirePage('happiness', 'broadcast');

  return (
    <>
      <PageHead
        title="Customer Happiness — Broadcast Center"
        desc="Segmentasi audiens CDP, penjadwalan broadcast WhatsApp, dan riwayat campaign."
        source="NocoDB + WAHA Broadcast"
      />

      <BroadcastShell />
    </>
  );
}
