import { requirePage } from '@/lib/access';
import { PageHead } from '@/components/page-head';
import { CreativeShell } from './creative-shell';

export default async function CreativeStudioPage() {
  await requirePage('creative', 'studio');

  return (
    <>
      <PageHead
        title="Creative Studio"
        desc="Dashboard Creative — Studio Overview, Performa Konten & Funnel, Pillar & Hook, Referensi Market, dan Radar Kompetitor."
        source="NocoDB Creative + Treg Radar + TikTok"
      />

      <CreativeShell />
    </>
  );
}
