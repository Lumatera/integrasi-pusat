import { canEditModule, requirePage } from '@/lib/access';
import { ActionForm } from '@/components/action-form';
import { TargetFill } from './target-fill';
import { MonthYearPicker } from './month-year';
import { LEADERS_DEFAULT, hostTargets, shiftWajib } from '@/lib/live-commission';
import { BANKS, loadPayees, payeeKey, payeeLine } from '@/lib/live-payees';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { db } from '@/lib/db';
import { dateTime, int, rp } from '@/lib/format';
import { loadLiveMonth, monthLabel } from '../_lib/data';
import { todayWib } from '@/lib/filters';
import Link from 'next/link';
import {
  addHostAction, createHostAccountAction, purgeHostAction, removeHostAction, restoreHostAction, deleteAliasAction, deleteHostAccountAction, resetHostPasswordAction, saveAdsCostAction, saveAttendanceAction, saveParamsAction, saveTargetsAction, setSessionHostAction, updateHostAction, savePayeeAction,
} from '../_lib/actions';

const SRC: Record<string, string> = { manual: 'Manual', spreadsheet: 'Spreadsheet', judul: 'Judul live' };
const fmtNum = (v: unknown) => (v == null || v === '' ? '' : String(Math.round(Number(v))));

export default async function LiveSettingsPage({ searchParams }: PageProps<'/live/pengaturan'>) {
  const me = await requirePage('live', 'pengaturan');
  const canEdit = canEditModule(me, 'live');
  const sp = await searchParams;
  // Bulan yang diatur dipilih sendiri di halaman ini (default bulan berjalan), tidak mengikuti filter tanggal
  const month = typeof sp.bulan === 'string' && /^\d{4}-\d{2}$/.test(sp.bulan) ? sp.bulan : todayWib().slice(0, 7);
  const shiftM = (k: number) => { const [yy, mm] = month.split('-').map(Number); return new Date(Date.UTC(yy, mm - 1 + k, 1)).toISOString().slice(0, 7); };
  const monthHref = (m: string) => `/live/pengaturan?${new URLSearchParams({ ...Object.fromEntries(Object.entries(sp).filter(([k, v]) => typeof v === 'string' && k !== 'bulan' && k !== 'edit')) as Record<string, string>, bulan: m })}`;
  const onlyUnmapped = sp.sesi !== 'semua';
  // Load data + susun tampilan di luar try: try di bawah hanya menangkap error saat memuat data.
  const renderPage = async () => {
    const d = await loadLiveMonth(month);
    const hosts = d.hosts.filter((h) => h.code !== 'PART_TIME'); const active = hosts.filter((h) => h.active);
    const [y, m] = month.split('-').map(Number);
    const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
    let q = db().from('live_sessions_host').select('platform, session_id, title, start_time, gmv, host_code, host_source, host_detected')
      .gte('session_date', `${month}-01`).lt('session_date', `${next}-01`).order('start_time', { ascending: false }).limit(400);
    if (onlyUnmapped) q = q.is('host_code', null);
    const [{ data: sessions }, { data: accounts }, { data: ov }, payees] = await Promise.all([
      q, db().from('admin_users').select('username, host_code, created_at').not('host_code', 'is', null),
      db().rpc('live_hosts_overview'), loadPayees(),
    ]);
    interface HostOv { code: string; name: string | null; active: boolean; work_type: string | null; employment: string | null; removed_at: string | null; removed_by: string | null; sesi: number; jadwal_lalu: number; jadwal_depan: number; absen: number; kehadiran: number; akun: boolean }
    const allHosts = ((ov ?? []) as HostOv[]);
    // PART_TIME adalah slot terbuka buatan sistem, bukan host: tidak ditampilkan di pengaturan.
    const liveHosts = allHosts.filter((h) => !h.removed_at && h.code !== 'PART_TIME');
    const removed = allHosts.filter((h) => h.removed_at);
    const wtOf = (code: string) => allHosts.find((h) => h.code === code)?.work_type ?? '';
    const groups: [string, HostOv[]][] = [
      ['Full-Time', liveHosts.filter((h) => h.work_type === 'full_time')],
      ['Freelance', liveHosts.filter((h) => h.work_type === 'freelance')],
      ['Part-Time · tanpa komisi', liveHosts.filter((h) => h.work_type === 'part_time')],
      ['Belum diatur', liveHosts.filter((h) => !h.work_type)],
    ];
    const acc = new Map((accounts ?? []).map((a) => [a.host_code as string, a]));
    const ads = d.history[0].ads; const p = d.params;
    const tgt = (h: string, pf: string) => d.targets.find((t) => t.host_code === h && t.platform === pf)?.target;
    const att = (h: string) => d.attendance.find((a) => a.host_code === h);
    const disabled = !canEdit;
    const editTarget = canEdit && sp.edit === 'target';
    const baseQuery = new URLSearchParams(Object.fromEntries(Object.entries(sp).filter(([k, v]) => typeof v === 'string' && k !== 'edit')) as Record<string, string>).toString();
    const tgView = hostTargets(active.map((h) => h.code), d.targets, d.history.slice(1));
    const WT_LABEL: Record<string, string> = { full_time: 'Full-Time', freelance: 'Freelance', part_time: 'Part-Time' };
    const payeeRows = [
      ...liveHosts.filter((h) => h.work_type !== 'part_time').map((h) => ({ kind: 'host' as const, ref: h.code, sub: WT_LABEL[h.work_type ?? ''] ?? 'Host', name: h.name })),
      ...(p.leaders?.length ? p.leaders : LEADERS_DEFAULT).map((l) => ({ kind: 'leader' as const, ref: l, sub: 'Leader', name: payees.get(payeeKey('leader', l))?.full_name ?? null })),
    ];
    const payeeMissing = payeeRows.filter((r) => !payees.get(payeeKey(r.kind, r.ref))?.account_no).length;
    const tabs = [
      { key: 'host', label: 'Host', count: liveHosts.length },
      { key: 'rekening', label: 'Staff & rekening', count: payeeMissing || null, warn: payeeMissing > 0 },
      { key: 'akun', label: 'Akun portal' },
      { key: 'mapping', label: 'Mapping sesi', count: d.unmapped.sessions || null, warn: d.unmapped.sessions > 0, monthly: true },
      { key: 'target', label: 'Target', monthly: true },
      { key: 'kehadiran', label: 'Kehadiran', monthly: true },
      { key: 'iklan', label: 'Biaya iklan', monthly: true },
      { key: 'parameter', label: 'Parameter' },
    ];
    const tabKey = typeof sp.tab === 'string' && tabs.some((t) => t.key === sp.tab) ? sp.tab : 'host';
    const tab = tabs.find((t) => t.key === tabKey)!;
    const tabHref = (k: string) => `/live/pengaturan?${new URLSearchParams({ bulan: month, tab: k })}`;
    const canEditPayee = canEdit && !me.ceo;
    return (
      <>
        <PageHead title="Pengaturan Live" desc="Kebutuhan Live yang tidak tersedia dari API: host, rekening, akun portal, mapping sesi, target, kehadiran, biaya iklan, dan parameter komisi." bare />
        <nav className="tabs set-tabs" aria-label="Bagian pengaturan Live">
          {tabs.map((t) => (
            <Link key={t.key} href={tabHref(t.key)} aria-current={t.key === tabKey ? 'page' : undefined}>
              {t.label}{t.count ? <span className={`set-count${t.warn ? ' warn' : ''}`}>{t.count}</span> : null}
            </Link>
          ))}
        </nav>
        {tab.monthly ? (
          <div className="row month-pick" style={{ gap: 8, flexWrap: 'wrap' }}>
            <span className="small muted">Bulan yang diatur:</span>
            <Link className="btn ghost" href={`${monthHref(shiftM(-1))}&tab=${tabKey}`} aria-label="Bulan sebelumnya">‹</Link>
            <b style={{ minWidth: 130, textAlign: 'center' }}>{monthLabel(month)}</b>
            <Link className="btn ghost" href={`${monthHref(shiftM(1))}&tab=${tabKey}`} aria-label="Bulan berikutnya">›</Link>
            {month !== todayWib().slice(0, 7) ? <Link className="small" href={`${monthHref(todayWib().slice(0, 7))}&tab=${tabKey}`}>Bulan ini</Link> : null}
          </div>
        ) : null}
        {disabled ? <div className="notice" role="status">Mode lihat saja. Perubahan hanya untuk leader divisi Live.</div> : null}

        {tabKey === 'host' ? (<>
          {d.unmapped.detected.length ? (
            <section className="panel stack">
              <div className="panel-head"><h2>Nama host terdeteksi, belum terdaftar</h2><p>Dari judul live {monthLabel(month)}. Daftarkan sebagai host baru, atau catat sebagai nama lain dari host yang sudah ada.</p></div>
              <div className="set-grid">
                {d.unmapped.detected.map((x) => (
                  <div key={x.name} className="set-card">
                    <div className="set-card-head"><b>{x.name}</b><span className="small muted">{int(x.n)} sesi · {rp(x.gmv, true)}</span></div>
                    {canEdit ? (
                      <ActionForm action={addHostAction} submit="Simpan">
                        <input type="hidden" name="code" value={x.name} />
                        <label className="lf">Status<select name="alias_of" defaultValue="">
                          <option value="">Host baru</option>
                          {active.map((h) => <option key={h.code} value={h.code}>Nama lain dari {h.code}</option>)}
                        </select></label>
                      </ActionForm>
                    ) : null}
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          <section className="panel stack">
            <div className="panel-head">
              <h2>Host</h2>
              <p>Full-Time dan Freelance masuk perhitungan komisi; Part-Time tidak (omzetnya tetap dihitung ke capaian divisi).</p>
            </div>
            {canEdit ? (
              <div className="set-card set-add">
                <ActionForm action={addHostAction} submit="Tambah host" inline>
                  <label className="lf">Kode host<input name="code" placeholder="seperti di judul live, mis. TYASS" required /></label>
                  <label className="lf">Nama lengkap<input name="name" placeholder="opsional" /></label>
                </ActionForm>
              </div>
            ) : null}
            {groups.map(([label, list]) => list.length ? (
              <div key={label} className="stack" style={{ gap: 8 }}>
                <h3 className="set-group">{label} <span className="muted">({list.length})</span></h3>
                <div className="set-grid">
                  {list.map((h) => {
                    const clean = !h.sesi && !h.jadwal_lalu && !h.absen && !h.kehadiran;
                    return (
                      <article key={h.code} className={`set-card${h.active ? '' : ' off'}`}>
                        <div className="set-card-head">
                          <div><b className="set-code">{h.code}</b><div className="small muted">{h.name ?? 'nama belum diisi'}</div></div>
                          <div className="row" style={{ gap: 4 }}>
                            {h.akun ? <span className="tag">akun</span> : null}
                            {!h.active ? <span className="tag">nonaktif</span> : null}
                          </div>
                        </div>
                        <div className="set-stats"><span><b>{int(h.sesi)}</b> sesi</span><span><b>{int(h.jadwal_depan)}</b> shift ke depan</span></div>
                        {canEdit ? (
                          <ActionForm action={updateHostAction} submit="Simpan">
                            <input type="hidden" name="code" value={h.code} />
                            <label className="lf">Nama lengkap<input name="name" defaultValue={h.name ?? ''} /></label>
                            <div className="set-fields">
                              <label className="lf">Tipe kerja<select name="work_type" defaultValue={h.work_type ?? ''}><option value="">Belum diatur</option><option value="full_time">Full-Time</option><option value="freelance">Freelance</option><option value="part_time">Part-Time</option></select></label>
                              <label className="lf-check"><input type="checkbox" name="active" defaultChecked={h.active} /> Aktif</label>
                            </div>
                          </ActionForm>
                        ) : null}
                        {canEdit && h.code !== 'PART_TIME' ? (
                          <div className="set-card-foot">
                            {clean ? (
                              <ActionForm action={purgeHostAction} submit="Hapus permanen" inline danger confirmText={`Hapus permanen ${h.code}? Host ini belum punya histori.`}><input type="hidden" name="code" value={h.code} /></ActionForm>
                            ) : (
                              <ActionForm action={removeHostAction} submit="Hapus host" inline danger confirmText={`Hapus host ${h.code}?${h.jadwal_depan ? ` ${h.jadwal_depan} shift ke depan akan dikosongkan.` : ''}${h.akun ? ' Akun portalnya dihapus.' : ''} Histori sesi tetap tersimpan dan host bisa dipulihkan.`}><input type="hidden" name="code" value={h.code} /></ActionForm>
                            )}
                          </div>
                        ) : null}
                      </article>
                    );
                  })}
                </div>
              </div>
            ) : null)}
            <p className="small muted"><b>Hapus host</b> untuk host yang resign: hilang dari pengaturan, jadwal, dan pilihan host; akun portal dihapus dan shift setelah hari ini dikosongkan. Histori sesi, performa, dan komisi tetap tersimpan. Hapus permanen hanya untuk host tanpa histori.</p>
          </section>

          <div className="grid grid-2">
            <section className="panel stack">
              <div className="panel-head"><h2>Nama lain (alias)</h2><p>Nama di judul live yang dipetakan ke host.</p></div>
              <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                {d.aliases.length === 0 ? <span className="small muted">Belum ada.</span> : null}
                {d.aliases.map((a) => (
                  <span key={a.alias} className="set-chip">
                    <span>{a.alias} → <b>{a.host_code}</b></span>
                    {canEdit ? <ActionForm action={deleteAliasAction} submit="×" inline danger label={`Hapus alias ${a.alias}`} confirmText={`Hapus alias ${a.alias}?`}><input type="hidden" name="alias" value={a.alias} /></ActionForm> : null}
                  </span>
                ))}
              </div>
            </section>
            <section className="panel stack">
              <div className="panel-head"><h2>Host yang sudah dihapus</h2><p>{removed.length} host</p></div>
              {removed.length ? (
                <ul className="set-list">
                  {removed.map((h) => (
                    <li key={h.code}>
                      <span className="small"><b>{h.code}</b>{h.name ? ` · ${h.name}` : ''}<br /><span className="muted">{h.sesi} sesi · dihapus {dateTime(h.removed_at)} oleh {h.removed_by ?? '–'}</span></span>
                      {canEdit ? <ActionForm action={restoreHostAction} submit="Pulihkan" inline><input type="hidden" name="code" value={h.code} /></ActionForm> : null}
                    </li>
                  ))}
                </ul>
              ) : <span className="small muted">Tidak ada.</span>}
            </section>
          </div>
        </>) : null}

        {tabKey === 'rekening' ? (
          <section className="panel stack">
            <div className="panel-head">
              <h2>Data staff &amp; rekening</h2>
              <p>Nama lengkap dan rekening tujuan pembayaran Komisi Live untuk host Full-Time, Freelance, dan leader. Nomor lengkap hanya tampil untuk leader divisi Live.</p>
            </div>
            {payeeMissing ? <div className="notice" role="status">{payeeMissing} penerima belum punya rekening.</div> : null}
            <datalist id="bank-list">{BANKS.map((b) => <option key={b} value={b} />)}</datalist>
            <div className="set-grid wide">
              {payeeRows.map((r) => {
                const py = payees.get(payeeKey(r.kind, r.ref));
                return (
                  <article key={`${r.kind}:${r.ref}`} className="set-card">
                    <div className="set-card-head">
                      <div><b className="set-code">{r.ref}</b><div className="small muted">{r.sub}</div></div>
                      {py?.account_no ? <span className="tag ok">lengkap</span> : <span className="tag warn">rekening kosong</span>}
                    </div>
                    {canEditPayee ? (
                      <ActionForm action={savePayeeAction} submit="Simpan">
                        <input type="hidden" name="kind" value={r.kind} />
                        <input type="hidden" name="ref" value={r.ref} />
                        <label className="lf">Nama lengkap<input name="full_name" defaultValue={r.name ?? ''} placeholder="sesuai KTP" /></label>
                        <div className="set-fields">
                          <label className="lf">Bank / e-wallet<input name="bank_name" list="bank-list" defaultValue={py?.bank_name ?? ''} placeholder="mis. BCA" /></label>
                          <label className="lf">No. rekening<input name="account_no" inputMode="numeric" data-format="plain" autoComplete="off" defaultValue={py?.account_no ?? ''} placeholder="angka saja" /></label>
                        </div>
                        <label className="lf">Atas nama<input name="account_name" defaultValue={py?.account_name ?? ''} placeholder="nama pemilik rekening" /></label>
                      </ActionForm>
                    ) : (
                      <dl className="set-dl">
                        <dt>Nama lengkap</dt><dd>{r.name ?? '–'}</dd>
                        <dt>Rekening</dt><dd>{payeeLine(py, true) ?? '–'}</dd>
                      </dl>
                    )}
                    <div className="small muted">{py ? `Diubah ${py.updated_by ?? '–'} · ${new Date(py.updated_at).toLocaleDateString('id-ID', { timeZone: 'Asia/Jakarta' })}` : 'Belum pernah diisi'}</div>
                  </article>
                );
              })}
            </div>
          </section>
        ) : null}

        {tabKey === 'akun' ? (
          <section className="panel stack" id="akun-host">
            <div className="panel-head"><h2>Akun host (portal Saya)</h2><p>Host login di HP dan hanya melihat jadwal, performa, perkiraan komisi, dan notifikasinya sendiri.</p></div>
            <div className="set-grid">
              {active.map((h) => {
                const a = acc.get(h.code);
                return (
                  <article key={h.code} className="set-card">
                    <div className="set-card-head">
                      <div><b className="set-code">{h.code}</b><div className="small muted">{h.name ?? '–'}</div></div>
                      {a ? <span className="tag ok">aktif</span> : <span className="tag">belum ada akun</span>}
                    </div>
                    {a ? <div className="small">Username <b>{a.username}</b><span className="muted"> · dibuat {dateTime(a.created_at)}</span></div> : null}
                    <a className="small" href={`/saya?sebagai=${h.code}`}>Lihat portal</a>
                    {canEdit ? (a ? (<>
                      <ActionForm action={resetHostPasswordAction} submit="Ganti password" inline>
                        <input type="hidden" name="host" value={h.code} />
                        <label className="lf">Password baru<input type="password" name="password" placeholder="min. 8 karakter" autoComplete="new-password" minLength={8} required /></label>
                      </ActionForm>
                      <div className="set-card-foot">
                        <ActionForm action={deleteHostAccountAction} submit="Hapus akun" inline danger confirmText={`Hapus akun host ${h.code}? Host tidak bisa login lagi.`}><input type="hidden" name="host" value={h.code} /></ActionForm>
                      </div>
                    </>) : (
                      <ActionForm action={createHostAccountAction} submit="Buat akun">
                        <input type="hidden" name="host" value={h.code} />
                        <div className="set-fields">
                          <label className="lf">Username<input name="username" defaultValue={h.code.toLowerCase()} autoComplete="off" required /></label>
                          <label className="lf">Password awal<input type="password" name="password" placeholder="min. 8" autoComplete="new-password" minLength={8} required /></label>
                        </div>
                      </ActionForm>
                    )) : null}
                  </article>
                );
              })}
            </div>
          </section>
        ) : null}

        {tabKey === 'mapping' ? (
          <section className="panel stack">
            <div className="panel-head">
              <h2>Mapping host ke sesi, {monthLabel(month)}</h2>
              <p><Link href={`/live/pengaturan?${new URLSearchParams({ bulan: month, tab: 'mapping', sesi: onlyUnmapped ? 'semua' : 'kosong' })}`}>{onlyUnmapped ? 'Tampilkan semua sesi' : 'Tampilkan sesi tanpa host saja'}</Link></p>
            </div>
            <p className="small muted">Urutan: manual &gt; spreadsheet host &gt; nama di judul live. Pilih host untuk mengunci manual; pilih &quot;Otomatis&quot; untuk melepas.</p>
            {(sessions ?? []).length === 0 ? <div className="empty">{onlyUnmapped ? 'Semua sesi bulan ini sudah punya host.' : 'Tidak ada sesi.'}</div> : (
              <ul className="set-sessions">
                {(sessions ?? []).map((s) => (
                  <li key={`${s.platform}:${s.session_id}`}>
                    <div className="set-sess-main">
                      <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                        <span className={`tag ${s.platform === 'shopee' ? 'shopee' : 'tiktok_shop'}`}>{s.platform === 'shopee' ? 'Shopee' : 'TikTok'}</span>
                        <span className="small muted">{dateTime(s.start_time)}</span>
                        <b className="small">{rp(s.gmv, true)}</b>
                      </div>
                      <div className="small set-sess-title">{s.title}</div>
                      <div className="small muted">{s.host_source ? SRC[s.host_source] : s.host_detected ? `Terdeteksi: ${s.host_detected}` : 'Belum ada host'}</div>
                    </div>
                    {canEdit ? (
                      <ActionForm action={setSessionHostAction} submit="Simpan" inline>
                        <input type="hidden" name="platform" value={s.platform} /><input type="hidden" name="session_id" value={s.session_id} />
                        <select name="host_code" defaultValue={s.host_source === 'manual' ? s.host_code ?? '' : ''} aria-label={`Host untuk sesi ${s.title}`}>
                          <option value="">Otomatis{s.host_code && s.host_source !== 'manual' ? ` (${s.host_code})` : ''}</option>
                          {active.map((h) => <option key={h.code} value={h.code}>{h.code}</option>)}
                        </select>
                      </ActionForm>
                    ) : <b>{s.host_code ?? '–'}</b>}
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : null}

        {tabKey === 'target' ? (
          <section className="panel stack">
            <div className="panel-head" id="target">
              <h2>Target {monthLabel(month)}</h2>
              <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                <MonthYearPicker month={month} baseQuery={`${baseQuery}${baseQuery ? '&' : ''}tab=target`} anchor="target" />
                {canEdit ? (editTarget
                  ? <Link className="btn ghost" href={`${tabHref('target')}#target`}>Batal</Link>
                  : <Link className="btn" href={`${tabHref('target')}&edit=target#target`}>Edit target</Link>) : null}
              </div>
            </div>
            {!editTarget ? (<>
              <div className="set-kpis">
                <div><span>Target divisi</span><b>{tgView.division != null ? rp(tgView.division) : 'belum diisi'}</b></div>
                <div><span>TikTok</span><b>{tgt('', 'tiktok') != null ? rp(tgt('', 'tiktok')) : '–'}</b></div>
                <div><span>Shopee</span><b>{tgt('', 'shopee') != null ? rp(tgt('', 'shopee')) : '–'}</b></div>
              </div>
              {([['full_time', 'Full-Time'], ['freelance', 'Freelance'], ['part_time', 'Part-Time'], ['', 'Tipe kerja belum diatur']] as const).map(([wt, label]) => {
                const list = active.filter((h) => wtOf(h.code) === wt);
                return list.length ? (
                  <div key={label} className="stack" style={{ gap: 8 }}>
                    <h3 className="set-group">{label}</h3>
                    <div className="set-grid">
                      {list.map((h) => {
                        const t = tgView.perHost[h.code];
                        const src = t ? [t.srcTT, t.srcSP].includes('manual') ? (t.srcTT === t.srcSP ? 'manual' : 'campuran') : t.srcTT === 'histori' || t.srcSP === 'histori' ? 'otomatis' : 'belum' : 'belum';
                        return (
                          <div key={h.code} className="set-card compact">
                            <div className="set-card-head"><b className="set-code">{h.code}</b><span className="small muted">{src === 'otomatis' ? 'dibagi dari divisi' : src}</span></div>
                            <div className="set-total">{t?.total != null ? rp(t.total) : '–'}</div>
                            <div className="set-stats"><span>TikTok <b>{t?.tiktok != null ? rp(t.tiktok, true) : '–'}</b></span><span>Shopee <b>{t?.shopee != null ? rp(t.shopee, true) : '–'}</b></span></div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : null;
              })}
              <p className="small muted">Target per host yang kosong dibagi otomatis dari target divisi menurut rata-rata porsi omzet organik 3 bulan sebelumnya.</p>
            </>) : (<>
              <p className="small muted">Target divisi wajib diisi untuk komisi. Target per host boleh kosong: sisanya dibagi otomatis. Pakai isian per tipe kerja untuk mengisi semua host dengan tipe itu sekaligus.</p>
              <ActionForm action={saveTargetsAction} submit="Simpan target">
                <input type="hidden" name="month" value={month} />
                <fieldset disabled={disabled} className="stack" style={{ border: 0, padding: 0, margin: 0, gap: 12 }}>
                  <div className="set-card set-add">
                    <b>Divisi</b>
                    <div className="set-fields">
                      <label className="lf">TikTok (Rp)<input name="t::tiktok" defaultValue={fmtNum(tgt('', 'tiktok'))} inputMode="numeric" /></label>
                      <label className="lf">Shopee (Rp)<input name="t::shopee" defaultValue={fmtNum(tgt('', 'shopee'))} inputMode="numeric" /></label>
                    </div>
                  </div>
                  <TargetFill counts={{ full_time: active.filter((h) => wtOf(h.code) === 'full_time').length, freelance: active.filter((h) => wtOf(h.code) === 'freelance').length, part_time: active.filter((h) => wtOf(h.code) === 'part_time').length }} />
                  {([['full_time', 'Full-Time'], ['freelance', 'Freelance'], ['part_time', 'Part-Time'], ['', 'Tipe kerja belum diatur']] as const).map(([wt, label]) => {
                    const list = active.filter((h) => wtOf(h.code) === wt);
                    return list.length ? (
                      <div key={label} className="stack" style={{ gap: 8 }}>
                        <h3 className="set-group">{label}</h3>
                        <div className="set-grid">
                          {list.map((h) => (
                            <div key={h.code} className="set-card compact">
                              <b className="set-code">{h.code}</b>
                              <div className="set-fields">
                                <label className="lf">TikTok<input name={`t:${h.code}:tiktok`} data-wt={wt || undefined} defaultValue={fmtNum(tgt(h.code, 'tiktok'))} placeholder="otomatis" inputMode="numeric" /></label>
                                <label className="lf">Shopee<input name={`t:${h.code}:shopee`} data-wt={wt || undefined} defaultValue={fmtNum(tgt(h.code, 'shopee'))} placeholder="otomatis" inputMode="numeric" /></label>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : null;
                  })}
                </fieldset>
              </ActionForm>
            </>)}
          </section>
        ) : null}

        {tabKey === 'kehadiran' ? (
          <section className="panel stack">
            <div className="panel-head"><h2>Kehadiran {monthLabel(month)}</h2><p>Shift wajib: Full-Time {shiftWajib(p, 'full_time')}, Freelance {shiftWajib(p, 'freelance')}, Part-Time minimal {shiftWajib(p, 'part_time')}</p></div>
            <p className="small muted">Bonus kehadiran: hadir/shift ≥ 80% → 0,1%; ≥ 90% → 0,15%; 100% → 0,2% dari dasar organik. Tipe belum diatur memakai {p.shift_wajib} shift.</p>
            <ActionForm action={saveAttendanceAction} submit="Simpan kehadiran">
              <input type="hidden" name="month" value={month} />
              <fieldset disabled={disabled} className="set-grid" style={{ border: 0, padding: 0, margin: 0 }}>
                {active.map((h) => {
                  const a = att(h.code);
                  const wajib = shiftWajib(p, (wtOf(h.code) || 'full_time') as 'full_time');
                  return (
                    <div key={h.code} className="set-card compact">
                      <div className="set-card-head"><b className="set-code">{h.code}</b><span className="small muted">{a?.hadir != null ? `${a.hadir} / ${wajib} shift` : `wajib ${wajib}`}</span></div>
                      <div className="set-att">
                        {(['hadir', 'izin', 'sakit', 'cuti', 'alpa'] as const).map((k) => (
                          <label key={k} className="lf">{k[0].toUpperCase() + k.slice(1)}<input name={`a:${h.code}:${k}`} defaultValue={a?.[k] ?? ''} inputMode="numeric" /></label>
                        ))}
                      </div>
                      <label className="lf">Catatan<input name={`a:${h.code}:note`} defaultValue={a?.note ?? ''} /></label>
                    </div>
                  );
                })}
              </fieldset>
            </ActionForm>
          </section>
        ) : null}

        {tabKey === 'iklan' ? (
          <section className="panel stack">
            <div className="panel-head"><h2>Biaya iklan live {monthLabel(month)}</h2><p>Kosongkan untuk memakai angka otomatis</p></div>
            <ActionForm action={saveAdsCostAction} submit="Simpan biaya iklan">
              <input type="hidden" name="month" value={month} />
              <fieldset disabled={disabled} className="stack" style={{ border: 0, padding: 0, margin: 0, gap: 12 }}>
                <div className="grid grid-2">
                  <div className="set-card">
                    <div className="set-card-head"><b>TikTok</b><span className="small muted">{ads?.tt_source === 'otomatis' && ads.tt_total != null ? `otomatis ${rp(ads.tt_total, true)}` : ads?.tt_source === 'manual' ? 'manual' : 'belum ada'}</span></div>
                    <label className="lf">Total sebulan (Rp)<input name="c:tiktok:" defaultValue={ads?.tt_source === 'manual' ? fmtNum(ads.tt_total) : ''} placeholder={ads?.tt_source === 'otomatis' ? `otomatis ${rp(ads.tt_total ?? 0, true)}` : 'Rp'} inputMode="numeric" /></label>
                    <p className="small muted">Otomatis dari kampanye GMV Max yang namanya mengandung &quot;LIVE&quot;. Biaya per host (di bawah) dipakai langsung; sisanya dibagi menurut omzet.</p>
                  </div>
                  <div className="set-card">
                    <div className="set-card-head"><b>Shopee</b><span className="small muted">{ads?.sp_source === 'otomatis' && ads.sp_total != null ? `otomatis ${rp(ads.sp_total, true)}` : ads?.sp_source === 'manual' ? 'manual' : 'belum ada'}</span></div>
                    <label className="lf">Total sebulan (Rp)<input name="c:shopee:" defaultValue={ads?.sp_source === 'manual' ? fmtNum(ads.sp_total) : ''} placeholder={ads?.sp_source === 'otomatis' ? `otomatis ${rp(ads.sp_total ?? 0, true)}` : 'Rp'} inputMode="numeric" /></label>
                    <p className="small muted">Otomatis memakai total Shopee Ads bulan itu (Shopee tidak menyediakan rincian iklan live), dibagi menurut porsi omzet Shopee.</p>
                  </div>
                </div>
                <h3 className="set-group">Biaya iklan TikTok per host <span className="muted">(opsional)</span></h3>
                <div className="set-grid narrow">
                  {active.map((h) => (
                    <label key={h.code} className="lf set-card compact"><b className="set-code">{h.code}</b><input name={`c:tiktok:${h.code}`} defaultValue={fmtNum(ads?.tt_host?.[h.code])} placeholder="otomatis" inputMode="numeric" /></label>
                  ))}
                </div>
              </fieldset>
            </ActionForm>
          </section>
        ) : null}

        {tabKey === 'parameter' ? (
          <section className="panel stack">
            <div className="panel-head"><h2>Parameter komisi</h2><p>Berlaku untuk semua bulan</p></div>
            <ActionForm action={saveParamsAction} submit="Simpan parameter">
              <fieldset disabled={disabled} className="stack" style={{ border: 0, padding: 0, margin: 0, gap: 12 }}>
                <div className="grid grid-2">
                  <div className="set-card">
                    <b>Tarif &amp; plafon</b>
                    <div className="set-fields">
                      <label className="lf">Tarif utama (%)<input name="tarif_utama" defaultValue={String(+(p.tarif_utama * 100).toFixed(3))} /></label>
                      <label className="lf">Faktor divisi di bawah target<input name="faktor_divisi_bawah" defaultValue={String(p.faktor_divisi_bawah)} /></label>
                      <label className="lf">Plafon total (%)<input name="plafon_total" defaultValue={String(+(p.plafon_total * 100).toFixed(3))} /></label>
                      <label className="lf">Plafon bonus (%)<input name="plafon_bonus" defaultValue={String(+(p.plafon_bonus * 100).toFixed(3))} /></label>
                    </div>
                    <p className="small muted">Persen boleh pakai koma (1,3); faktor divisi 0–1.</p>
                  </div>
                  <div className="set-card">
                    <b>Shift wajib per bulan</b>
                    <div className="set-fields">
                      <label className="lf">Full-Time<input name="shift_full_time" defaultValue={String(shiftWajib(p, 'full_time'))} inputMode="numeric" /></label>
                      <label className="lf">Freelance<input name="shift_freelance" defaultValue={String(shiftWajib(p, 'freelance'))} inputMode="numeric" /></label>
                      <label className="lf">Part-Time (minimal)<input name="shift_part_time" defaultValue={String(shiftWajib(p, 'part_time'))} inputMode="numeric" /></label>
                      <label className="lf">Tipe belum diatur<input name="shift_wajib" defaultValue={String(p.shift_wajib)} inputMode="numeric" /></label>
                    </div>
                    <p className="small muted">1–93 shift. Untuk Part-Time ini batas minimal; lebihnya dihitung lembur.</p>
                  </div>
                </div>
                <div className="set-card">
                  <label className="lf">Leader penerima komisi (pisahkan koma)<input name="leaders" defaultValue={(p.leaders?.length ? p.leaders : LEADERS_DEFAULT).join(', ')} /></label>
                  <p className="small muted">Rekening leader diatur di tab <Link href={tabHref('rekening')}>Staff &amp; rekening</Link>.</p>
                </div>
              </fieldset>
            </ActionForm>
          </section>
        ) : null}
      </>
    );
  };
  try {
    return await renderPage();
  } catch (e) {
    return <><PageHead title="Pengaturan Live" /><ErrorPanel error={e} /></>;
  }
}
