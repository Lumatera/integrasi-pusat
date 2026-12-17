import { canEditModule, requirePage } from '@/lib/access';
import { DataTable } from '@/components/data-table';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { db } from '@/lib/db';
import { todayWib } from '@/lib/filters';
import { TargetForm } from './form';

const CH: Record<string, string> = { shopee: 'Shopee', tiktok: 'TikTok', meta_cpas: 'Meta CPAS', meta_wa: 'Meta WhatsApp', meta: 'Meta (lama)' };

export default async function AdsTargetPage() {
  const me = await requirePage('ads', 'target');
  const canEdit = canEditModule(me, 'ads');
  // Load data + susun tampilan di luar try: try di bawah hanya menangkap error saat memuat data.
  const renderPage = async () => {
    const { data: manual } = await db().from('ads_targets').select('*').order('month', { ascending: false }).order('channel').limit(60);
    const manRows = (manual ?? []).map((m) => ({ ...m, month: String(m.month).slice(0, 7), kanal: CH[m.channel] ?? m.channel, roas: m.target_roas ?? (m.budget ? Number(m.target_gmv) / Number(m.budget) : null) }));
    return (
      <>
        <PageHead title="Target Ads" desc="Target iklan bulanan per kanal. Target yang diisi di sini satu-satunya sumber target di Performa Ads (dibagi rata per hari dalam bulan)." />
        <section className="panel stack">
          <h2>Target bulanan</h2>
          {canEdit ? <TargetForm defaultMonth={todayWib().slice(0, 7)} /> : <div className="notice" role="status">Mode lihat saja. Target hanya bisa diubah leader divisi yang memegang modul Ads.</div>}
          <DataTable search={false} rows={manRows} cols={[
            { key: 'month', label: 'Bulan' },
            { key: 'kanal', label: 'Kanal' },
            { key: 'budget', label: 'Budget', fmt: 'rp' },
            { key: 'target_gmv', label: 'Target GMV', fmt: 'rp' },
            { key: 'roas', label: 'Target ROAS', fmt: 'ratio' },
            { key: 'target_orders', label: 'Target order', fmt: 'int' },
            { key: 'note', label: 'Catatan' },
            { key: 'updated_by', label: 'Diubah oleh' },
            { key: 'updated_at', label: 'Waktu', fmt: 'datetime' },
          ]} />
        </section>
      </>
    );
  };
  try {
    return await renderPage();
  } catch (e) {
    return <><PageHead title="Target Ads" /><ErrorPanel error={e} /></>;
  }
}
