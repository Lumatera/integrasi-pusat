import type { CSSProperties } from 'react';
import Link from 'next/link';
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

type RosterUser = { id: string; username: string; full_name: string | null; email: string | null; phone: string | null; role: string; division: string | null; division_role: string | null; host_code: string | null; created_at: string };

const FULL_ROLES = ['developer', 'superadmin', 'ceo'];

// Hue stabil per divisi supaya avatar satu divisi selalu sewarna.
function hueOf(key: string) {
  let h = 0;
  for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}

function rosterGroups<T extends RosterUser>(users: T[], divName: (k: string | null) => string) {
  const groups = new Map<string, { key: string; label: string; hue: number; users: T[] }>();
  for (const u of users) {
    const full = FULL_ROLES.includes(u.role);
    const key = full ? '__full' : u.division ?? '__none';
    if (!groups.has(key)) groups.set(key, { key, label: full ? 'Akses penuh' : u.division ? divName(u.division) : 'Tanpa divisi', hue: full ? 228 : u.division ? hueOf(u.division) : 0, users: [] });
    groups.get(key)!.users.push(u);
  }
  const rank = (k: string) => (k === '__full' ? 0 : k === '__none' ? 2 : 1);
  return [...groups.values()].sort((a, b) => rank(a.key) - rank(b.key) || a.label.localeCompare(b.label, 'id'));
}

// Warna & huruf tanda per platform koneksi (pakai variabel warna brand di globals.css).
const PLATFORM_MARK: Record<string, { c: string; t: string }> = {
  shopee: { c: 'var(--shopee)', t: 'S' },
  tiktok_shop: { c: 'var(--tiktok)', t: 'T' },
  tiktok_ads: { c: 'var(--tiktok)', t: 'TA' },
  wacommerce: { c: 'var(--whatsapp)', t: 'WA' },
  meta_ads: { c: 'var(--lazada)', t: 'M' },
};
function markOf(mp: string) {
  return PLATFORM_MARK[mp] ?? { c: 'var(--accent)', t: mp.slice(0, 2).toUpperCase() };
}

// Sisa umur token → teks singkat + nada (bad: habis, warn: ≤ 3 hari).
function tokenHint(iso: string | null): { text: string; tone: '' | 'warn' | 'bad' } | null {
  if (!iso) return null;
  const days = (Date.parse(iso) - Date.now()) / 86_400_000;
  if (Number.isNaN(days)) return null;
  if (days < 0) return { text: 'token habis', tone: 'bad' };
  if (days < 1) return { text: `habis ${Math.max(1, Math.round(days * 24))} jam lagi`, tone: 'warn' };
  return { text: `${Math.floor(days)} hari lagi`, tone: days <= 3 ? 'warn' : '' };
}

function initials(name: string) {
  const parts = name.trim().split(/[\s._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? parts[0]?.[1] ?? '')).toUpperCase() || '?';
}

function roleLabel(u: RosterUser) {
  if (u.host_code) return `Host ${u.host_code}`;
  if (u.role === 'developer') return 'Developer';
  if (u.role === 'superadmin') return 'Superadmin';
  if (u.role === 'ceo') return 'CEO';
  return u.division_role === 'leader' ? 'Leader' : u.division_role === 'staff' ? 'Staff' : 'Anggota';
}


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
    const badConns = (conns ?? []).filter((c) => c.status !== 'aktif' || !c.app_secret_vault_name).length;
    const tabs = [
      { key: 'umum', label: 'Umum' },
      { key: 'koneksi', label: 'Koneksi', count: badConns || null, warn: badConns > 0 },
      { key: 'akun', label: 'Akun', count: pending.length || null, warn: pending.length > 0 },
      { key: 'divisi', label: 'Divisi & modul' },
      { key: 'sumber', label: 'Sumber data' },
      { key: 'api', label: 'Kunci API' },
    ];
    // Hasil OAuth kembali ke /settings?connected=… atau ?oauth_error=…: langsung buka tab Koneksi
    const tabKey = typeof sp.tab === 'string' && tabs.some((t) => t.key === sp.tab) ? sp.tab : sp.oauth_error || sp.connected ? 'koneksi' : 'umum';
    const tabHref = (k: string) => `/settings?tab=${k}`;
    return (
      <>
        <PageHead title="Settings" desc="Pengaturan sistem: health score dan alert, koneksi toko, akun dan akses, modul per divisi, sumber data luar, dan kunci API."
          updated={(data ?? []).reduce((m, r) => (r.updated_at > m ? r.updated_at : m), '')} />
        <nav className="tabs set-tabs" aria-label="Bagian Settings">
          {tabs.map((t) => (
            <Link key={t.key} href={tabHref(t.key)} aria-current={t.key === tabKey ? 'page' : undefined}>
              {t.label}{t.count ? <span className={`set-count${t.warn ? ' warn' : ''}`}>{t.count}</span> : null}
            </Link>
          ))}
        </nav>

        {tabKey === 'umum' ? (
          <section className="panel stack">
            <div className="panel-head"><h2>Health score &amp; alert</h2><p>Bobot health score, threshold alert, dan scope wajib per aplikasi. HPP dan harga dikelola di SKU &amp; Bundling.</p></div>
            <SettingsForm weights={get('health_weights') as Record<string, number>} thresholds={get('alert_thresholds') as Record<string, number>}
              labels={(conns ?? []).filter((c) => c.marketplace !== 'wacommerce').map((c) => c.label)} required={required} />
            <div className="set-kpis">
              <div><span>Zona waktu</span><b>Asia/Jakarta (WIB)</b></div>
              <div><span>Mata uang</span><b>IDR saja</b></div>
              <div><span>Push stok ke marketplace</span><b>Nonaktif</b></div>
            </div>
            <p className="small muted">Data selain IDR ditolak dan dicatat. Push stok hanya diaktifkan atas permintaan.</p>
          </section>
        ) : null}

        {tabKey === 'koneksi' ? (<>
          {sp.oauth_error ? <div className="notice" role="alert">Otorisasi gagal: {String(sp.oauth_error)}</div> : null}
          {sp.connected ? <div className="notice" role="status">Otorisasi berhasil. Scope yang diberikan tampil di kartu koneksi setelah token tersimpan.</div> : null}
          <section className="panel stack">
            <div className="panel-head">
              <h2>Koneksi toko</h2>
              <p>{(conns ?? []).length} koneksi</p>
            </div>
            <p className="small muted">
              Hubungkan atau otorisasi ulang tiap aplikasi API; koneksi aktif tetap jalan selama proses. Setelah scope TikTok ditambah, otorisasi ulang supaya scope baru ikut.
              WhatsApp Commerce dan Meta Ads memakai kunci: simpan di Kunci rahasia, lalu tes.
            </p>
            <div className="set-grid wide">
              {(conns ?? []).map((c) => {
                const granted: string[] = Array.isArray(c.granted_scopes) ? c.granted_scopes.map(String) : [];
                const missing = (required[c.label] ?? []).filter((x) => !granted.includes(x));
                const oauth = c.marketplace !== 'wacommerce' && c.marketplace !== 'meta_ads';
                const mark = markOf(c.marketplace);
                const hint = oauth ? tokenHint(c.token_expires_at) : null;
                const tone = c.status !== 'aktif' || c.last_error || hint?.tone === 'bad' ? 'is-bad' : missing.length || hint?.tone === 'warn' || !c.app_secret_vault_name ? 'is-warn' : 'is-ok';
                return (
                  <article key={c.id} className={`set-card ${tone}`}>
                    <div className="set-card-head">
                      <span className="set-mark" style={{ '--c': mark.c } as CSSProperties} aria-hidden>{mark.t}</span>
                      <div className="set-head-main"><b className="set-code">{c.label || c.marketplace}</b><div className="small muted">{c.marketplace} · {c.environment}</div></div>
                      <span className={`tag ${c.status === 'aktif' ? 'ok' : 'bad'}`}>{c.status}</span>
                    </div>
                    <dl className="set-dl">
                      <dt>Token sampai</dt><dd>{dateTime(c.token_expires_at)}{hint ? <span className={`set-hint ${hint.tone}`}>{hint.text}</span> : null}</dd>
                      <dt>Otorisasi</dt><dd>{dateTime(c.authorized_at)}</dd>
                      <dt>Scope</dt><dd>{c.granted_scopes == null ? <span className="muted">{c.marketplace === 'shopee' ? 'tidak disediakan API Shopee' : 'tercatat saat refresh berikutnya'}</span> : <span title={granted.join(', ')}>{granted.length} scope</span>}</dd>
                      <dt>Kunci</dt><dd>{c.app_secret_vault_name ? 'tersimpan' : <span className="neg">belum ada</span>}</dd>
                    </dl>
                    {missing.length ? <div className="set-alert">Scope wajib belum ada: {missing.join(', ')}</div> : null}
                    {c.last_error ? <div className="set-alert" title={c.last_error}>Error terakhir: {String(c.last_error).slice(0, 140)}</div> : null}
                    <div className="set-card-foot row" style={{ gap: 6, flexWrap: 'wrap' }}>
                      {oauth ? <AuthorizeButton id={c.id} label={c.status === 'aktif' ? 'Otorisasi ulang' : 'Hubungkan'} /> : c.marketplace === 'meta_ads' ? <MetaTestButton id={c.id} /> : <WaTestButton id={c.id} />}
                      <DeleteButton kind="connection" id={c.id} name={c.label || c.marketplace} />
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
          <div className="grid grid-2">
            <section className="panel stack">
              <div className="panel-head"><h2>Tambah koneksi</h2></div>
              <AddConnectionForm />
            </section>
            <section className="panel stack">
              <div className="panel-head"><h2>Kunci rahasia</h2></div>
              <p className="small muted">Partner Key, App Secret, atau API key disimpan di Vault dan tidak pernah ditampilkan lagi. Service ID khusus TikTok.</p>
              <SecretForm conns={(conns ?? []).map((c) => ({ id: c.id, name: `${c.label || c.marketplace} (${c.marketplace}, ${c.environment})` }))} />
            </section>
          </div>
          <section className="panel stack">
            <div className="panel-head"><h2>Push Key webhook Shopee</h2><p>URL webhook: <code>https://integrasi-pusat.vercel.app/webhooks/shopee</code></p></div>
            <PushKeyForm />
          </section>
        </>) : null}

        {tabKey === 'akun' ? (<>
          <section className="panel stack" id="permintaan-akun">
            <div className="panel-head">
              <h2>Permintaan akun{pending.length ? ` (${pending.length})` : ''}</h2>
              <p>Terhapus otomatis bila tidak diproses dalam {PENDING_DAYS} hari</p>
            </div>
            <p className="small muted">Pendaftaran dari halaman /daftar. Akun belum bisa masuk sampai disetujui. Pilih divisi dan peran, atau tautkan ke host untuk akun portal Saya.</p>
            {pending.length ? (
              <div className="set-grid wide">
                {pending.map((u) => (
                  <article key={u.id} className="set-card is-warn" style={{ '--h': u.signup_division ? hueOf(u.signup_division) : 0 } as CSSProperties}>
                    <div className="set-card-head">
                      <span className="acc-avatar" aria-hidden>{initials(u.full_name || u.username)}</span>
                      <div className="set-head-main"><b className="set-code">{u.full_name ?? u.username}</b><div className="small muted">{u.username}</div></div>
                      <span className="small muted">{dateTime(u.created_at)}</span>
                    </div>
                    <dl className="set-dl">
                      <dt>Kontak</dt><dd>{[u.email, u.phone ? `+${u.phone}` : null].filter(Boolean).join(' · ') || '–'}</dd>
                      <dt>Minta divisi</dt><dd>{u.signup_division ? divName(u.signup_division) : 'Belum tahu'}</dd>
                      {u.signup_note ? <><dt>Catatan</dt><dd>{u.signup_note}</dd></> : null}
                    </dl>
                    <ApproveForm id={u.id} division={u.signup_division} divisions={divisions ?? []} hosts={freeHosts} canDev={canDev} />
                    <div className="set-card-foot"><RejectForm id={u.id} name={u.username} /></div>
                  </article>
                ))}
              </div>
            ) : <div className="empty">Tidak ada permintaan yang menunggu.</div>}
          </section>

          <section className="panel stack">
            <div className="panel-head"><h2>Akun &amp; akses</h2><p>{users.length} akun aktif</p></div>
            <p className="small muted">Developer dan Superadmin membuka semua modul. Anggota divisi hanya membuka modul divisinya: Leader melihat dan mengubah, Staff hanya melihat. Modul Sistem hanya untuk Developer dan Superadmin.</p>
            {rosterGroups(users, divName).map((g) => (
              <div key={g.key} className="acc-group" style={{ '--h': g.hue } as CSSProperties}>
                <div className="acc-group-head"><span className="acc-swatch" aria-hidden />{g.label}<span className="set-count">{g.users.length}</span></div>
                <div className="acc-list">
                  {g.users.map((u) => (
                    <details key={u.id} className="acc-row">
                      <summary>
                        <span className="acc-avatar" aria-hidden>{initials(u.full_name || u.username)}</span>
                        <span className="acc-name"><b>{u.username}</b>{u.id === session.adminId ? <span className="acc-you">kamu</span> : null}<span className="small muted">{u.full_name ?? ''}</span></span>
                        <span className="acc-role">{roleLabel(u)}</span>
                        <span className="acc-contact" aria-label={`WhatsApp ${u.phone ? 'ada' : 'kosong'}, email ${u.email ? 'ada' : 'kosong'}`}>
                          <span className={u.phone ? 'on' : ''} title={u.phone ? 'WhatsApp terisi' : 'WhatsApp belum diisi'}>WA</span>
                          <span className={u.email ? 'on' : ''} title={u.email ? 'Email terisi' : 'Email belum diisi'}>@</span>
                        </span>
                        <span className="acc-date small muted">{dateTime(u.created_at)}</span>
                        <span className="acc-toggle">Ubah</span>
                      </summary>
                      <div className="acc-edit">
                        <div className="acc-sec"><span className="acc-sec-label">Akses</span><UserAccessForm id={u.id} role={u.role} division={u.division} divisionRole={u.division_role} divisions={divisions ?? []} canDev={canDev} /></div>
                        <div className="acc-sec"><span className="acc-sec-label">Kontak</span><ContactForm id={u.id} phone={u.phone} email={u.email} compact /></div>
                        <div className="acc-foot">
                          {u.id === session.adminId ? <span className="small muted">Ini akun yang sedang kamu pakai.</span> : <><ResetLinkButton id={u.id} /><DeleteButton kind="user" id={u.id} name={u.username} /></>}
                        </div>
                      </div>
                    </details>
                  ))}
                </div>
              </div>
            ))}
          </section>

          <div className="grid grid-2">
            <section className="panel stack">
              <div className="panel-head"><h2>Tambah akun</h2></div>
              <AddUserForm divisions={divisions ?? []} canDev={canDev} />
            </section>
            <section className="panel stack">
              <div className="panel-head"><h2>Link undangan</h2></div>
              <p className="small muted">Pendaftar lewat link undangan langsung aktif dengan divisi dan peran dari undangan. Satu link untuk satu orang.</p>
              <InviteForm divisions={divisions ?? []} hosts={freeHosts} />
              {invites?.length ? (
                <ul className="set-list">
                  {invites.map((i) => (
                    <li key={i.id}>
                      <span className="small"><b>{i.host_code ? `Host ${i.host_code}` : `${divName(i.division)} · ${i.division_role === 'leader' ? 'Leader' : 'Staff'}`}</b>{i.note ? ` · ${i.note}` : ''}<br /><span className="muted">berlaku sampai {dateTime(i.expires_at)}</span></span>
                      <RevokeInviteButton id={i.id} />
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>
          </div>

          <section className="panel stack">
            <div className="panel-head"><h2>Ganti password akun kamu</h2></div>
            <ChangePasswordForm />
          </section>
        </>) : null}

        {tabKey === 'divisi' ? (
          <section className="panel stack">
            <div className="panel-head"><h2>Modul per divisi</h2><p>Sub-modul Keuangan hanya untuk Leader</p></div>
            <p className="small muted">Centang modul yang boleh dibuka tiap divisi.</p>
            <DivisionModulesForm divisions={divisions ?? []} modules={ACCESS_MODULES} current={(dm ?? []).map((r) => `${r.division}:${r.module}`)} />
          </section>
        ) : null}

        {tabKey === 'sumber' ? (
          <section className="panel stack">
            <div className="panel-head"><h2>Sumber data luar</h2><p>Sinkron terakhir {dateTime(extRun?.started_at)}</p></div>
            <p className="small muted">Disalin satu arah tiap jam (menit ke-17) ke Integrasi; Integrasi tidak pernah menulis ke sumber.</p>
            <div className="set-grid wide">
              <article className="set-card off">
                <div className="set-card-head"><b className="set-code">Performance Ads</b><span className="tag">diputus</span></div>
                <p className="small muted">Diputus 16 Des 2026: target iklan dari Target Ads, realisasi dari API sendiri. Data lama disimpan sebagai arsip.</p>
              </article>
              <article className={`set-card ${extStatus?.ext_kol_service_key ? 'is-ok' : 'is-bad'}`}>
                <div className="set-card-head"><b className="set-code">wacommerce-kol</b>{extStatus?.ext_kol_service_key ? <span className="tag ok">kunci tersimpan</span> : <span className="tag bad">kunci belum ada</span>}</div>
                <p className="small muted">CRM KOL: KOL, akun sosial, kampanye, konten, seeding, pembayaran.</p>
                <ActionForm action={saveExtSecretAction} submit="Simpan kunci & sinkron">
                  <input type="hidden" name="name" value="ext_kol_service_key" />
                  <label className="lf">Service role key<input name="value" type="password" placeholder="Supabase wacommerce-kol → Project Settings → API Keys" autoComplete="off" required /></label>
                </ActionForm>
                <div className="set-card-foot"><ActionForm action={extSyncNowAction} submit="Sinkron sekarang" inline /></div>
              </article>
            </div>
          </section>
        ) : null}

        {tabKey === 'api' ? (
          <section className="panel stack">
            <div className="panel-head"><h2>Kunci API untuk sistem lain</h2><p><a href="/docs/api/">Dokumentasi API</a></p></div>
            <p className="small muted">Scope tersedia: connections, overview, sync, fx, seller, orders, products, returns, ads, ams, video, live, affiliate, finance, chats (akhiran :read, mis. orders:read).</p>
            {(clients ?? []).length ? (
              <div className="set-grid wide">
                {(clients ?? []).map((c) => (
                  <article key={c.id} className={`set-card ${c.active ? 'is-ok' : 'off'}`}>
                    <div className="set-card-head"><span className="set-mark" aria-hidden>API</span><div className="set-head-main"><b className="set-code">{c.name}</b><div className="small muted"><code>{c.key_prefix}…</code></div></div><span className={`tag ${c.active ? 'ok' : 'bad'}`}>{c.active ? 'aktif' : 'dicabut'}</span></div>
                    <div className="row" style={{ gap: 4, flexWrap: 'wrap' }}>{(c.scopes ?? []).map((x: string) => <span key={x} className="set-scope">{x}</span>)}</div>
                    <dl className="set-dl"><dt>Dibuat</dt><dd>{dateTime(c.created_at)}</dd><dt>Terakhir dipakai</dt><dd>{dateTime(c.last_used_at)}</dd></dl>
                  </article>
                ))}
              </div>
            ) : <div className="empty">Belum ada kunci API.</div>}
            <h3 className="set-group">Buat kunci baru</h3>
            <ApiClientForm />
          </section>
        ) : null}
      </>
    );
  };
  try {
    return await renderPage();
  } catch (e) {
    return <><PageHead title="Settings" /><ErrorPanel error={e} /></>;
  }
}
