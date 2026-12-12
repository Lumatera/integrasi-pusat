import { canEditModule, requirePage } from '@/lib/access';
import { DataTable } from '@/components/data-table';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { db } from '@/lib/db';
import { todayWib } from '@/lib/filters';
import { TargetForm } from './form';

const CH: Record<string, string> = { shopee: 'Shopee', tiktok: 'TikTok', meta: 'Meta' };

export default async function AdsTargetPage() {
  const me = await requirePage('ads', 'target');
  const canEdit = canEditModule(me, 'ads');
  // Load data + susun tampilan di luar try: try di bawah hanya menangkap error saat memuat data.
  const renderPage = async () => {
    const { data: manual } = await db().from('ads_targets').select('*').order('month', { ascending: false }).order('channel').limit(60);
    const { data: imported } = await db().from('ext_ads_daily_target').select('date, channel, ad_type, target_spend, target_gmv, target_orders, pic')
      .not('target_spend', 'is', null).order('date', { ascending: false }).limit(400);
    // Ringkas target impor per bulan & kanal
    const agg = new Map<string, { month: string; channel: string; budget: number; gmv: number; orders: number; days: Set<string>; pic: string }>();
    for (const r of imported ?? []) {
      const k = `${String(r.date).slice(0, 7)}|${r.channel}`;
      const a = agg.get(k) ?? { month: String(r.date).slice(0, 7), channel: r.channel, budget: 0, gmv: 0, orders: 0, days: new Set(), pic: r.pic ?? '' };
      a.budget += Number(r.target_spend ?? 0); a.gmv += Number(r.target_gmv ?? 0); a.orders += Number(r.target_orders ?? 0); a.days.add(String(r.date));
      agg.set(k, a);
    }
    const impRows = [...agg.values()].map((a) => ({ month: a.month, kanal: CH[a.channel] ?? a.channel, budget: a.budget, gmv: a.gmv, roas: a.budget ? a.gmv / a.budget : null, orders: a.orders, hari: a.days.size, pic: a.pic }));
    const manRows = (manual ?? []).map((m) => ({ ...m, month: String(m.month).slice(0, 7), kanal: CH[m.channel] ?? m.channel, roas: m.target_roas ?? (m.budget ? Number(m.target_gmv) / Number(m.budget) : null) }));
    return (
      <>
        <PageHead title="Target Ads" desc="Target iklan bulanan per kanal. Target yang diisi di sini dipakai di Performa Ads (diprorata per hari) dan mengalahkan target impor dari Performance Ads untuk bulan dan kanal yang sama." />
        <section className="panel stack">
          <h2>Target bulanan (Integrasi)</h2>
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
        <section className="panel stack">
          <h2>Target impor dari Performance Ads</h2>
          <p className="small muted">Target harian yang diisi di database Performance Ads (db_ads), diringkas per bulan. Hanya dibaca, tidak bisa diubah dari sini.</p>
          <DataTable search={false} rows={impRows} cols={[
            { key: 'month', label: 'Bulan' },
            { key: 'kanal', label: 'Kanal' },
            { key: 'budget', label: 'Target spend', fmt: 'rp' },
            { key: 'gmv', label: 'Target GMV', fmt: 'rp' },
            { key: 'roas', label: 'ROAS', fmt: 'ratio' },
            { key: 'orders', label: 'Target order', fmt: 'int' },
            { key: 'hari', label: 'Hari bertarget', fmt: 'int' },
            { key: 'pic', label: 'PIC' },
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
