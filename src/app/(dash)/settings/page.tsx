import { requireSession } from '@/lib/auth';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { db } from '@/lib/db';
import { SettingsForm } from './form';
import { AuthorizeButton } from './connections';
import { dateTime } from '@/lib/format';

export default async function SettingsPage({ searchParams }: PageProps<'/settings'>) {
  await requireSession();
  const sp = await searchParams;
  try {
    const { data } = await db().from('ops_settings').select('key, value, updated_at');
    const { data: conns } = await db().from('marketplace_connections')
      .select('id, marketplace, label, status, token_expires_at, granted_scopes, scopes_checked_at, authorized_at, last_error').order('marketplace');
    const required = ((data ?? []).find((r) => r.key === 'required_scopes')?.value ?? {}) as Record<string, string[]>;
    const get = (k: string) => (data ?? []).find((r) => r.key === k)?.value ?? {};
    return (
      <>
        <PageHead title="Settings" desc="Bobot health score, threshold alert, dan zona waktu. HPP dan harga dikelola di SKU & Bundling."
          updated={(data ?? []).reduce((m, r) => (r.updated_at > m ? r.updated_at : m), '')} />
        <section className="panel stack">
          <SettingsForm weights={get('health_weights') as Record<string, number>} thresholds={get('alert_thresholds') as Record<string, number>}
            labels={(conns ?? []).filter((c) => c.marketplace !== 'wacommerce').map((c) => c.label)} required={required} />
        </section>
        {sp.connected ? <div className="notice" role="status">Otorisasi berhasil. Scope yang diberikan tampil di tabel di bawah setelah token tersimpan.</div> : null}
        <section className="panel stack">
          <h2>Koneksi toko</h2>
          <p className="small muted">
            Hubungkan atau otorisasi ulang tiap aplikasi API. Koneksi yang sedang aktif tetap aktif selama proses. Setelah scope TikTok ditambah,
            otorisasi ulang supaya scope baru ikut diberikan. WhatsApp Commerce memakai API key (diatur di <a href="/admin/">dashboard lama</a>).
          </p>
          <div className="table-wrap">
            <table className="t">
              <thead><tr><th>Marketplace</th><th>Aplikasi</th><th>Status</th><th>Token sampai</th><th>Scope diberikan</th><th>Scope wajib belum ada</th><th>Otorisasi terakhir</th><th /></tr></thead>
              <tbody>
                {(conns ?? []).map((c) => {
                  const granted: string[] = Array.isArray(c.granted_scopes) ? c.granted_scopes.map(String) : [];
                  const missing = (required[c.label] ?? []).filter((x) => !granted.includes(x));
                  const oauth = c.marketplace !== 'wacommerce';
                  return (
                    <tr key={c.id}>
                      <td>{c.marketplace}</td>
                      <td>{c.label}</td>
                      <td><span className={`tag ${c.status === 'aktif' ? 'ok' : 'bad'}`}>{c.status}</span></td>
                      <td className="nowrap small">{dateTime(c.token_expires_at)}</td>
                      <td className="small">{c.granted_scopes == null ? <span className="muted">{c.marketplace === 'shopee' ? 'tidak disediakan API Shopee' : 'belum tercatat (terisi saat refresh token berikutnya)'}</span> : <span title={granted.join(', ')}>{granted.length} scope</span>}</td>
                      <td className="small">{missing.length ? <span className="neg">{missing.join(', ')}</span> : <span className="muted">–</span>}</td>
                      <td className="nowrap small">{dateTime(c.authorized_at)}</td>
                      <td>{oauth ? <AuthorizeButton id={c.id} label={c.status === 'aktif' ? 'Otorisasi ulang' : 'Hubungkan'} /> : null}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="small muted">Zona waktu: Asia/Jakarta (WIB). Mata uang: IDR saja, data selain IDR ditolak dan dicatat. Push stok ke marketplace: <b>nonaktif</b>, hanya diaktifkan atas permintaan.</p>
        </section>
      </>
    );
  } catch (e) {
    return <><PageHead title="Settings" /><ErrorPanel error={e} /></>;
  }
}
