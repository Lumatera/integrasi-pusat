import { requirePage } from '@/lib/access';
import { PageHead } from '@/components/page-head';
import { CdpShell } from './cdp-shell';

export default async function CustomerHappinessCdpPage() {
  await requirePage('happiness', 'cdp');

  return (
    <>
      <PageHead
        title="Customer Happiness — CDP"
        desc="Customer Data Platform (348K+ profil pelanggan, OneID 360°, Refill Radar, dan Order Marketplace)."
        source="NocoDB CDP + WACommerce"
      />

      <CdpShell />
    </>
  );
}
