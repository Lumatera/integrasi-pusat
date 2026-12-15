import { requirePage } from '@/lib/access';
import { ACCESS_MODULES } from '@/lib/modules';
import { ActionForm } from '@/components/action-form';
import { extSyncNowAction, saveExtSecretAction } from './admin-actions';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { db } from '@/lib/db';
import { SettingsForm } from './form';
import { AuthorizeButton } from './connections';
import { AddConnectionForm, AddUserForm, ApiClientForm, ChangePasswordForm, DeleteButton, DivisionModulesForm, UserAccessForm, PushKeyForm, SecretForm, WaTestButton, MetaTestButton } from './admin-forms';
import { dateTime } from '@/lib/format';
import { ApproveForm, ContactForm, InviteForm, RejectForm, ResetLinkButton, RevokeInviteButton } from './account-forms';
import { PENDING_DAYS } from '@/lib/account';


export default async function SettingsPage({ searchParams }: PageProps<'/settings'>) {
  const me = await requirePage('sistem', 'settings');
  const session = { adminId: me.id };
  const sp = await searchParams;
  // Load data + susun tampilan di luar try: try di bawah hanya menangkap error saat memuat data.
  const renderPage = async () => {
    const { data } = await db().from('ops_settings').select('key, value, updated_at');
    const { data: conns } = await db().from('marketplace_connections')
      .select('id, marketplace, environment, label, status, token_expires_at, granted_scopes, scopes_checked_at, authorized_at, last_error, app_secret_vault_name').order('marketplace');
    const { data: divisions } = await db().from('divisions').select('key, name').order('sort');
    const { data: allUsers } = await db().from('admin_users').select('id, username, full_name, email, phone, role, division, division_role, host_code, status, signup_division, signup_note, signup_via, created_at').order('created_at');
    const users = (allUsers ?? []).filter((u) => u.status === 'aktif');
    const pendingSince = Date.now() - PENDING_DAYS * 86400e3;
    const pending = (allUsers ?? []).filter((u) => u.status === 'menunggu' && new Date(u.created_at).getTime() > pendingSince);
    const { data: hostRows } = await db().from('live_hosts').select('code, name').eq('active', true).is('removed_at', null).neq('code', 'PART_TIME').order('name');
    const hostsTaken = new Set(users.map((u) => u.host_code).filter(Boolean));
    const freeHosts = (hostRows ?? []).filter((h) => !hostsTaken.has(h.code));
    const { data: invites } = await db().from('account_invites').select('id, division, division_role, host_code, note, created_at, expires_at')
      .is('used_at', null).is('revoked_at', null).gt('expires_at', new Date().toISOString()).order('created_at', { ascending: false });
    const divName = (k: string | null) => (divisions ?? []).find((d) => d.key === k)?.name ?? k ?? '–';
    const { data: dm } = await db().from('division_modules').select('division, module');
    const canDev = me.role === 'developer';
    const { data: extStatus } = await db().rpc('ext_secret_status');
    const { data: extRun } = await db().from('ops_sync_runs').select('started_at, details').eq('job', 'ext-sync').order('id', { ascending: false }).limit(1).maybeSingle();
    const { data: clients } = await db().from('api_clients').select('id, name, key_prefix, scopes, active, created_at, last_used_at').order('created_at');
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
        {sp.oauth_error ? <div className="notice" role="alert">Otorisasi gagal: {String(sp.oauth_error)}</div> : null}
        {sp.connected ? <div className="notice" role="status">Otorisasi berhasil. Scope yang diberikan tampil di tabel di bawah setelah token tersimpan.</div> : null}
        <section className="panel stack">
          <h2>Koneksi toko</h2>
          <p className="small muted">
            Hubungkan atau otorisasi ulang tiap aplikasi API. Koneksi yang sedang aktif tetap aktif selama proses. Setelah scope TikTok ditambah,
            otorisasi ulang supaya scope baru ikut diberikan. WhatsApp Commerce memakai API key: simpan lewat form Kunci rahasia di bawah, lalu Tes koneksi. Meta Ads memakai access token (disarankan token System User dengan izin ads_read): tambah koneksi Meta Ads, simpan token lewat Kunci rahasia, lalu klik Tes token &amp; tarik data.
          </p>
          <div className="table-wrap">
            <table className="t">
              <thead><tr><th>Marketplace</th><th>Aplikasi</th><th>Status</th><th>Token sampai</th><th>Scope diberikan</th><th>Scope wajib belum ada</th><th>Otorisasi terakhir</th><th>Kunci</th><th><span className="sr-only">Aksi</span></th></tr></thead>
              <tbody>
                {(conns ?? []).map((c) => {
                  const granted: string[] = Array.isArray(c.granted_scopes) ? c.granted_scopes.map(String) : [];
                  const missing = (required[c.label] ?? []).filter((x) => !granted.includes(x));
                  const oauth = c.marketplace !== 'wacommerce' && c.marketplace !== 'meta_ads';
                  return (
                    <tr key={c.id}>
                      <td>{c.marketplace}</td>
                      <td>{c.label}</td>
                      <td><span className={`tag ${c.status === 'aktif' ? 'ok' : 'bad'}`}>{c.status}</span></td>
                      <td className="nowrap small">{dateTime(c.token_expires_at)}</td>
                      <td className="small">{c.granted_scopes == null ? <span className="muted">{c.marketplace === 'shopee' ? 'tidak disediakan API Shopee' : 'belum tercatat (terisi saat refresh token berikutnya)'}</span> : <span title={granted.join(', ')}>{granted.length} scope</span>}</td>
                      <td className="small">{missing.length ? <span className="neg">{missing.join(', ')}</span> : <span className="muted">–</span>}</td>
                      <td className="nowrap small">{dateTime(c.authorized_at)}</td>
                      <td className="small">{c.app_secret_vault_name ? 'tersimpan' : <span className="neg">belum ada</span>}</td>
                      <td>
                        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                          {oauth ? <AuthorizeButton id={c.id} label={c.status === 'aktif' ? 'Otorisasi ulang' : 'Hubungkan'} /> : c.marketplace === 'meta_ads' ? <MetaTestButton id={c.id} /> : <WaTestButton id={c.id} />}
                          <DeleteButton kind="connection" id={c.id} name={c.label || c.marketplace} />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <h3>Tambah koneksi</h3>
          <AddConnectionForm />
          <h3>Kunci rahasia</h3>
          <p className="small muted">Partner Key, App Secret, atau API key WhatsApp disimpan di Vault dan tidak pernah ditampilkan lagi. Service ID khusus TikTok.</p>
          <SecretForm conns={(conns ?? []).map((c) => ({ id: c.id, name: `${c.label || c.marketplace} (${c.marketplace}, ${c.environment})` }))} />
          <h3>Push Key webhook Shopee</h3>
          <p className="small muted">URL webhook: <code>https://integrasi-pusat.vercel.app/webhooks/shopee</code></p>
          <PushKeyForm />
          <p className="small muted">Zona waktu: Asia/Jakarta (WIB). Mata uang: IDR saja, data selain IDR ditolak dan dicatat. Push stok ke marketplace: <b>nonaktif</b>, hanya diaktifkan atas permintaan.</p>
        </section>
        <section className="panel stack" id="permintaan-akun">
          <h2>Permintaan akun{pending.length ? ` (${pending.length})` : ''}</h2>
          <p className="small muted">
            Pendaftaran dari halaman /daftar. Akun belum bisa masuk sampai disetujui. Pilih divisi dan peran, atau tautkan ke host untuk akun portal Saya.
            Permintaan yang tidak diproses dalam {PENDING_DAYS} hari terhapus otomatis.
          </p>
          {pending.length ? (
            <div className="table-wrap">
              <table className="t">
                <thead><tr><th>Pendaftar</th><th>Kontak</th><th>Diminta</th><th>Dikirim</th><th>Setujui sebagai</th><th><span className="sr-only">Tolak</span></th></tr></thead>
                <tbody>
                  {pending.map((u) => (
                    <tr key={u.id}>
                      <td><b>{u.full_name ?? u.username}</b><br /><span className="small muted">{u.username}</span></td>
                      <td className="small">{u.email ?? ''}{u.email && u.phone ? <br /> : null}{u.phone ? `+${u.phone}` : ''}</td>
                      <td className="small">{u.signup_division ? divName(u.signup_division) : 'Belum tahu'}{u.signup_note ? <><br /><span className="muted">{u.signup_note}</span></> : null}</td>
                      <td className="nowrap small">{dateTime(u.created_at)}</td>
                      <td><ApproveForm id={u.id} division={u.signup_division} divisions={divisions ?? []} hosts={freeHosts} canDev={canDev} /></td>
                      <td><RejectForm id={u.id} name={u.username} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="small muted">Tidak ada permintaan yang menunggu.</p>}
          <h3>Link undangan</h3>
          <p className="small muted">Orang yang mendaftar lewat link undangan langsung aktif dengan divisi dan peran dari undangan. Satu link untuk satu orang.</p>
          <InviteForm divisions={divisions ?? []} hosts={freeHosts} />
          {invites?.length ? (
            <div className="table-wrap">
              <table className="t">
                <thead><tr><th>Untuk</th><th>Catatan</th><th>Dibuat</th><th>Berlaku sampai</th><th><span className="sr-only">Aksi</span></th></tr></thead>
                <tbody>
                  {invites.map((i) => (
                    <tr key={i.id}>
                      <td>{i.host_code ? `Host ${i.host_code}` : `${divName(i.division)} · ${i.division_role === 'leader' ? 'Leader' : 'Staff'}`}</td>
                      <td className="small">{i.note ?? '–'}</td>
                      <td className="nowrap small">{dateTime(i.created_at)}</td>
                      <td className="nowrap small">{dateTime(i.expires_at)}</td>
                      <td><RevokeInviteButton id={i.id} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </section>
        <section className="panel stack">
          <h2>Akun & akses</h2>
          <p className="small muted">
            Developer dan Superadmin bisa membuka semua modul. Anggota divisi hanya membuka modul divisinya: Leader bisa melihat dan mengubah, Staff hanya melihat.
            Modul Sistem (Health, Decision Center, Settings) hanya untuk Developer dan Superadmin.
          </p>
          <div className="table-wrap">
            <table className="t">
              <thead><tr><th>Username</th><th>WhatsApp &amp; email (untuk link reset)</th><th>Akses</th><th>Dibuat</th><th><span className="sr-only">Aksi</span></th></tr></thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id}>
                    <td>{u.username}{u.id === session.adminId ? <span className="small muted"> (kamu)</span> : null}</td><td><ContactForm id={u.id} phone={u.phone} email={u.email} compact /></td><td><UserAccessForm id={u.id} role={u.role} division={u.division} divisionRole={u.division_role} divisions={divisions ?? []} canDev={canDev} /></td><td className="nowrap small">{dateTime(u.created_at)}</td>
                    <td>{u.id === session.adminId ? <span className="small muted">akun aktif</span> : <div className="row" style={{ gap: 6, alignItems: 'flex-start' }}><ResetLinkButton id={u.id} /><DeleteButton kind="user" id={u.id} name={u.username} /></div>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <AddUserForm divisions={divisions ?? []} canDev={canDev} />
          <h3>Ganti password akun kamu</h3>
          <ChangePasswordForm />
        </section>
        <section className="panel stack">
          <h2>Sumber data luar</h2>
          <p className="small muted">
            Disalin satu arah tiap jam (menit ke-17) ke Integrasi; Integrasi tidak pernah menulis ke sumber. Sinkron terakhir: {dateTime(extRun?.started_at)}.
          </p>
          <div className="table-wrap">
            <table className="t">
              <thead><tr><th>Sumber</th><th>Isi</th><th>Kunci</th></tr></thead>
              <tbody>
                <tr><td>Performance Ads</td><td className="small">Diputus 16 Des 2026: target iklan dari Target Ads, realisasi dari API sendiri. Data lama disimpan sebagai arsip.</td><td>{extStatus?.ext_perf_ads_key ? <span className="tag ok">tersimpan</span> : <span className="tag bad">belum</span>}</td></tr>
                <tr><td>wacommerce-kol</td><td className="small">CRM KOL: KOL, akun sosial, kampanye, konten, seeding, pembayaran</td><td>{extStatus?.ext_kol_service_key ? <span className="tag ok">tersimpan</span> : <span className="tag bad">belum</span>}</td></tr>
              </tbody>
            </table>
          </div>
          <h3>Kunci wacommerce-kol</h3>
          <p className="small muted">Isi dengan service role (secret) key proyek Supabase wacommerce-kol: Dashboard Supabase → proyek wacommerce-kol → Project Settings → API Keys. Kunci disimpan di Vault dan tidak ditampilkan lagi.</p>
          <ActionForm action={saveExtSecretAction} submit="Simpan kunci & sinkron" inline>
            <input type="hidden" name="name" value="ext_kol_service_key" />
            <input aria-label="Service role key wacommerce-kol" name="value" type="password" placeholder="Service role key wacommerce-kol" autoComplete="off" size={40} required />
          </ActionForm>
          <ActionForm action={extSyncNowAction} submit="Sinkron sekarang" inline />
        </section>
        <section className="panel stack">
          <h2>Modul per divisi</h2>
          <p className="small muted">Centang modul yang boleh dibuka tiap divisi. Sub-modul Keuangan hanya untuk Leader.</p>
          <DivisionModulesForm divisions={divisions ?? []} modules={ACCESS_MODULES} current={(dm ?? []).map((r) => `${r.division}:${r.module}`)} />
        </section>
        <section className="panel stack">
          <h2>Kunci API untuk sistem lain</h2>
          <p className="small muted">
            Untuk sistem yang membaca data lewat API data (lihat <a href="/docs/api/">dokumentasi</a>). Scope tersedia: connections, overview, sync, fx, seller,
            orders, products, returns, ads, ams, video, live, affiliate, finance, chats (tulis dengan akhiran :read, mis. orders:read).
          </p>
          <div className="table-wrap">
            <table className="t">
              <thead><tr><th>Nama</th><th>Awalan kunci</th><th>Scope</th><th>Dibuat</th><th>Terakhir dipakai</th><th>Status</th></tr></thead>
              <tbody>
                {(clients ?? []).map((c) => (
                  <tr key={c.id}>
                    <td>{c.name}</td><td><code>{c.key_prefix}…</code></td><td className="small">{(c.scopes ?? []).join(', ')}</td>
                    <td className="nowrap small">{dateTime(c.created_at)}</td><td className="nowrap small">{dateTime(c.last_used_at)}</td>
                    <td><span className={`tag ${c.active ? 'ok' : 'bad'}`}>{c.active ? 'aktif' : 'dicabut'}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ApiClientForm />
        </section>
      </>
    );
  };
  try {
    return await renderPage();
  } catch (e) {
    return <><PageHead title="Settings" /><ErrorPanel error={e} /></>;
  }
}
