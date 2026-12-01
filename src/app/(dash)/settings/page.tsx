import { requireSession } from '@/lib/auth';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { db } from '@/lib/db';
import { SettingsForm } from './form';

export default async function SettingsPage() {
  await requireSession();
  try {
    const { data } = await db().from('ops_settings').select('key, value, updated_at');
    const get = (k: string) => (data ?? []).find((r) => r.key === k)?.value ?? {};
    return (
      <>
        <PageHead title="Settings" desc="Bobot health score, threshold alert, dan zona waktu. HPP dan harga dikelola di SKU & Bundling."
          updated={(data ?? []).reduce((m, r) => (r.updated_at > m ? r.updated_at : m), '')} />
        <section className="panel stack">
          <SettingsForm weights={get('health_weights') as Record<string, number>} thresholds={get('alert_thresholds') as Record<string, number>} />
        </section>
        <section className="panel stack">
          <h2>Koneksi toko</h2>
          <p className="small muted">
            Status koneksi ada di Sync &amp; Data Health. Connect dan otorisasi ulang (OAuth) untuk Shopee, TikTok Shop, TikTok Ads, dan WhatsApp
            masih memakai alur yang sudah berjalan di <a href="/admin/">dashboard lama</a> supaya token yang aktif tidak terputus.
            Setelah otorisasi ulang TikTok, cek bahwa scope affiliate, video, dan live sudah ikut diberikan.
          </p>
          <p className="small muted">Zona waktu: Asia/Jakarta (WIB) untuk semua tanggal bisnis. Mata uang: IDR saja, data selain IDR ditolak dan dicatat.</p>
          <p className="small muted">Push stok ke marketplace: <b>nonaktif</b>. Diaktifkan hanya atas permintaan.</p>
        </section>
      </>
    );
  } catch (e) {
    return <><PageHead title="Settings" /><ErrorPanel error={e} /></>;
  }
}
