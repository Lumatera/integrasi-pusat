import { canEditModule, requirePage } from '@/lib/access';
import { ActionForm } from '@/components/action-form';
import { TargetFill } from './target-fill';
import { MonthYearPicker } from './month-year';
import { LEADERS_DEFAULT, hostTargets, shiftWajib } from '@/lib/live-commission';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { db } from '@/lib/db';
import { dateTime, int, rp } from '@/lib/format';
import { loadLiveMonth, monthLabel } from '../_lib/data';
import { todayWib } from '@/lib/filters';
import Link from 'next/link';
import {
  addHostAction, createHostAccountAction, purgeHostAction, removeHostAction, restoreHostAction, deleteAliasAction, deleteHostAccountAction, resetHostPasswordAction, saveAdsCostAction, saveAttendanceAction, saveParamsAction, saveTargetsAction, setSessionHostAction, updateHostAction,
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
    const [{ data: sessions }, { data: accounts }, { data: ov }] = await Promise.all([
      q, db().from('admin_users').select('username, host_code, created_at').not('host_code', 'is', null),
      db().rpc('live_hosts_overview'),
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
    return (
      <>
        <PageHead title="Pengaturan Live" desc="Kebutuhan Live yang tidak tersedia dari API: host, mapping host ke sesi, target, kehadiran, biaya iklan live, dan parameter komisi." bare />
        <div className="row month-pick" style={{ gap: 8, flexWrap: 'wrap' }}>
          <span className="small muted">Bulan yang diatur (target, kehadiran, biaya iklan, mapping sesi):</span>
          <Link className="btn ghost" href={monthHref(shiftM(-1))} aria-label="Bulan sebelumnya">‹</Link>
          <b style={{ minWidth: 130, textAlign: 'center' }}>{monthLabel(month)}</b>
          <Link className="btn ghost" href={monthHref(shiftM(1))} aria-label="Bulan berikutnya">›</Link>
          {month !== todayWib().slice(0, 7) ? <Link className="small" href={monthHref(todayWib().slice(0, 7))}>Bulan ini</Link> : null}
        </div>
        <p className="small muted">Pengaturan bulanan (target, kehadiran, biaya iklan, mapping) untuk <b>{monthLabel(month)}</b>, mengikuti tanggal akhir filter atas.</p>
        {disabled ? <div className="notice" role="status">Mode lihat saja. Perubahan hanya untuk leader divisi Live.</div> : null}

        {d.unmapped.detected.length ? (
          <section className="panel stack">
            <h2>Nama host terdeteksi, belum terdaftar</h2>
            <p className="small muted">Dari judul live {monthLabel(month)}. Daftarkan sebagai host baru, atau catat sebagai nama lain dari host yang sudah ada (mis. salah ketik).</p>
            {d.unmapped.detected.map((x) => (
              <div key={x.name} className="row" style={{ gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
                <b>{x.name}</b><span className="small muted">{int(x.n)} sesi · {rp(x.gmv, true)}</span>
                {canEdit ? (
                  <ActionForm action={addHostAction} submit="Simpan" inline>
                    <input type="hidden" name="code" value={x.name} />
                    <select name="alias_of" defaultValue="" aria-label={`Status ${x.name}`}>
                      <option value="">Host baru</option>
                      {active.map((h) => <option key={h.code} value={h.code}>Nama lain dari {h.code}</option>)}
                    </select>
                  </ActionForm>
                ) : null}
              </div>
            ))}
          </section>
        ) : null}

        <section className="panel stack">
          <h2>Host</h2>
          {canEdit ? (
            <ActionForm action={addHostAction} submit="Tambah host" inline>
              <input aria-label="Kode host seperti di judul live, mis. TYASS" name="code" placeholder="Kode host seperti di judul live, mis. TYASS" required />
              <input aria-label="Nama lengkap (opsional)" name="name" placeholder="Nama lengkap (opsional)" />
            </ActionForm>
          ) : null}
          <p className="small muted">Atur tipe kerja tiap host: <b>Full-Time</b> dan <b>Freelance</b> masuk perhitungan komisi; <b>Part-Time</b> tidak mendapat komisi (omzetnya tetap dihitung ke capaian divisi). <b>Hapus host</b> untuk host yang sudah resign: host hilang dari pengaturan, jadwal, dan pilihan host; akun portalnya dihapus dan shift setelah hari ini dikosongkan. Histori sesi, performa, dan komisinya tetap tersimpan. Hapus permanen hanya tersedia untuk host tanpa histori sama sekali.</p>
          {groups.map(([label, list]) => list.length ? (
            <div key={label} className="stack" style={{ gap: 6 }}>
              <h3>{label} ({list.length})</h3>
              <div className="table-wrap">
                <table className="t">
                  <thead><tr><th>Kode</th><th>Detail</th><th className="num">Sesi</th><th className="num">Shift ke depan</th>{canEdit ? <th>Hapus</th> : null}</tr></thead>
                  <tbody>
                    {list.map((h) => {
                      const clean = !h.sesi && !h.jadwal_lalu && !h.absen && !h.kehadiran;
                      return (
                        <tr key={h.code}>
                          <td className="nowrap"><b>{h.code}</b>{h.akun ? <span className="small muted"> · akun</span> : null}</td>
                          <td>
                            {canEdit ? (
                              <ActionForm action={updateHostAction} submit="Simpan" inline>
                                <input type="hidden" name="code" value={h.code} />
                                <input aria-label="Nama lengkap" name="name" defaultValue={h.name ?? ''} placeholder="Nama lengkap" />
                                <select name="work_type" defaultValue={h.work_type ?? ''} aria-label="Tipe kerja"><option value="">Tipe kerja…</option><option value="full_time">Full-Time</option><option value="freelance">Freelance</option><option value="part_time">Part-Time</option></select>
                                <label className="row small" style={{ gap: 4 }}><input type="checkbox" name="active" defaultChecked={h.active} /> Aktif</label>
                              </ActionForm>
                            ) : <span className="small">{h.name ?? '–'} · {h.work_type === 'full_time' ? 'Full-Time' : h.work_type === 'freelance' ? 'Freelance' : h.work_type === 'part_time' ? 'Part-Time' : 'tipe belum diatur'}{h.active ? '' : ' · nonaktif'}</span>}
                          </td>
                          <td className="num">{h.sesi}</td>
                          <td className="num">{h.jadwal_depan}</td>
                          {canEdit ? (
                            <td>
                              {h.code === 'PART_TIME' ? <span className="small muted">slot terbuka</span> : clean ? (
                                <ActionForm action={purgeHostAction} submit="Hapus permanen" inline danger confirmText={`Hapus permanen ${h.code}? Host ini belum punya histori.`}><input type="hidden" name="code" value={h.code} /></ActionForm>
                              ) : (
                                <ActionForm action={removeHostAction} submit="Hapus host" inline danger confirmText={`Hapus host ${h.code}?${h.jadwal_depan ? ` ${h.jadwal_depan} shift ke depan akan dikosongkan.` : ''}${h.akun ? ' Akun portalnya dihapus.' : ''} Histori sesi tetap tersimpan dan host bisa dipulihkan.`}><input type="hidden" name="code" value={h.code} /></ActionForm>
                              )}
                            </td>
                          ) : null}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null)}
          {removed.length ? (
            <details>
              <summary className="small">Host yang sudah dihapus ({removed.length})</summary>
              <ul className="portal-list notif">
                {removed.map((h) => (
                  <li key={h.code}>
                    <span className="small"><b>{h.code}</b>{h.name ? ` · ${h.name}` : ''} · {h.sesi} sesi di histori · dihapus {dateTime(h.removed_at)} oleh {h.removed_by ?? '–'}</span>
                    {canEdit ? <ActionForm action={restoreHostAction} submit="Pulihkan" inline><input type="hidden" name="code" value={h.code} /></ActionForm> : null}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
          <h3>Nama lain (alias)</h3>
          <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
            {d.aliases.length === 0 ? <span className="small muted">Belum ada.</span> : null}
            {d.aliases.map((a) => (
              <span key={a.alias} className="row" style={{ gap: 6 }}>
                <span className="tag">{a.alias} → {a.host_code}</span>
                {canEdit ? <ActionForm action={deleteAliasAction} submit="Hapus" inline danger confirmText={`Hapus alias ${a.alias}?`}><input type="hidden" name="alias" value={a.alias} /></ActionForm> : null}
              </span>
            ))}
          </div>
        </section>

        <section className="panel stack" id="akun-host">
          <div className="panel-head">
            <h2>Akun host (portal Saya)</h2>
            <p>Host login di HP dan hanya melihat jadwal, performa, perkiraan komisi, dan notifikasinya sendiri.</p>
          </div>
          <div className="table-wrap">
            <table className="t">
              <thead><tr><th>Host</th><th>Akun</th><th>Portal</th>{canEdit ? <th>Kelola</th> : null}</tr></thead>
              <tbody>
                {active.map((h) => {
                  const a = acc.get(h.code);
                  return (
                    <tr key={h.code}>
                      <td><b>{h.code}</b>{h.name ? <span className="small muted"> · {h.name}</span> : null}</td>
                      <td>{a ? <><b>{a.username}</b><span className="small muted"> · dibuat {dateTime(a.created_at)}</span></> : <span className="muted">belum ada</span>}</td>
                      <td><a className="small" href={`/saya?sebagai=${h.code}`}>Lihat portal</a></td>
                      {canEdit ? (
                        <td>
                          {a ? (
                            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                              <ActionForm action={resetHostPasswordAction} submit="Ganti password" inline>
                                <input type="hidden" name="host" value={h.code} />
                                <input aria-label="Password baru (min. 8)" type="password" name="password" placeholder="Password baru (min. 8)" autoComplete="new-password" minLength={8} required />
                              </ActionForm>
                              <ActionForm action={deleteHostAccountAction} submit="Hapus akun" inline danger confirmText={`Hapus akun host ${h.code}? Host tidak bisa login lagi.`}>
                                <input type="hidden" name="host" value={h.code} />
                              </ActionForm>
                            </div>
                          ) : (
                            <ActionForm action={createHostAccountAction} submit="Buat akun" inline>
                              <input type="hidden" name="host" value={h.code} />
                              <input aria-label="Username" name="username" placeholder="Username" defaultValue={h.code.toLowerCase()} autoComplete="off" required />
                              <input aria-label="Password awal (min. 8)" type="password" name="password" placeholder="Password awal (min. 8)" autoComplete="new-password" minLength={8} required />
                            </ActionForm>
                          )}
                        </td>
                      ) : null}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        <section className="panel stack">
          <div className="panel-head">
            <h2>Mapping host ke sesi, {monthLabel(month)}</h2>
            <p><a href={`/live/pengaturan?${new URLSearchParams({ ...Object.fromEntries(Object.entries(sp).filter(([, v]) => typeof v === 'string')) as Record<string, string>, sesi: onlyUnmapped ? 'semua' : 'kosong' })}`}>{onlyUnmapped ? 'Tampilkan semua sesi' : 'Tampilkan sesi tanpa host saja'}</a></p>
          </div>
          <p className="small muted">Urutan: manual &gt; spreadsheet host &gt; nama di judul live. Pilih host untuk mengunci manual; pilih &quot;Otomatis&quot; untuk melepas.</p>
          <div className="table-wrap">
            <table className="t">
              <thead><tr><th>Mulai</th><th>Platform</th><th>Judul</th><th className="num">GMV</th><th>Host</th><th>Sumber</th></tr></thead>
              <tbody>
                {(sessions ?? []).length === 0 ? <tr><td colSpan={6} className="muted">{onlyUnmapped ? 'Semua sesi bulan ini sudah punya host.' : 'Tidak ada sesi.'}</td></tr> : null}
                {(sessions ?? []).map((s) => (
                  <tr key={`${s.platform}:${s.session_id}`}>
                    <td className="nowrap small">{dateTime(s.start_time)}</td>
                    <td><span className={`tag ${s.platform}`}>{s.platform === 'shopee' ? 'Shopee' : 'TikTok'}</span></td>
                    <td className="small">{s.title}</td>
                    <td className="num">{rp(s.gmv, true)}</td>
                    <td>{canEdit ? (
                      <ActionForm action={setSessionHostAction} submit="Simpan" inline>
                        <input type="hidden" name="platform" value={s.platform} /><input type="hidden" name="session_id" value={s.session_id} />
                        <select name="host_code" defaultValue={s.host_source === 'manual' ? s.host_code ?? '' : ''} aria-label="Host">
                          <option value="">Otomatis{s.host_code && s.host_source !== 'manual' ? ` (${s.host_code})` : ''}</option>
                          {active.map((h) => <option key={h.code} value={h.code}>{h.code}</option>)}
                        </select>
                      </ActionForm>
                    ) : (s.host_code ?? '–')}</td>
                    <td className="small">{s.host_source ? SRC[s.host_source] : s.host_detected ? `Terdeteksi: ${s.host_detected}` : '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="panel stack">
          <div className="panel-head" id="target">
            <h2>Target {monthLabel(month)}</h2>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <MonthYearPicker month={month} baseQuery={baseQuery} anchor="target" />
              {canEdit ? (editTarget
                ? <Link className="btn ghost" href={`${monthHref(month)}#target`}>Batal</Link>
                : <Link className="btn" href={`${monthHref(month)}&edit=target#target`}>Edit target</Link>) : null}
            </div>
          </div>
          {!editTarget ? (
            <div className="stack" style={{ gap: 8 }}>
              <div className="table-wrap">
                <table className="t">
                  <thead><tr><th>Host</th><th className="num">TikTok</th><th className="num">Shopee</th><th className="num">Total</th><th>Sumber</th></tr></thead>
                  <tbody>
                    <tr><td><b>Divisi</b></td><td className="num">{tgt('', 'tiktok') != null ? rp(tgt('', 'tiktok')) : '–'}</td><td className="num">{tgt('', 'shopee') != null ? rp(tgt('', 'shopee')) : '–'}</td>
                      <td className="num"><b>{tgView.division != null ? rp(tgView.division) : '–'}</b></td><td className="small">{tgView.division != null ? 'manual' : 'belum diisi'}</td></tr>
                    {([['full_time', 'Full-Time'], ['freelance', 'Freelance'], ['part_time', 'Part-Time'], ['', 'Tipe kerja belum diatur']] as const).flatMap(([wt, label]) => {
                      const list = active.filter((h) => wtOf(h.code) === wt);
                      return list.length ? [
                        <tr key={`g-${label}`}><td colSpan={5} className="small muted" style={{ fontWeight: 650 }}>{label}</td></tr>,
                        ...list.map((h) => {
                          const t = tgView.perHost[h.code];
                          const src = t ? [t.srcTT, t.srcSP].includes('manual') ? (t.srcTT === t.srcSP ? 'manual' : 'campuran') : t.srcTT === 'histori' || t.srcSP === 'histori' ? 'otomatis' : 'belum' : 'belum';
                          return (
                            <tr key={h.code}>
                              <td>{h.code}</td>
                              <td className="num">{t?.tiktok != null ? rp(t.tiktok) : '–'}</td><td className="num">{t?.shopee != null ? rp(t.shopee) : '–'}</td>
                              <td className="num">{t?.total != null ? rp(t.total) : '–'}</td>
                              <td className="small">{src === 'otomatis' ? 'otomatis (dibagi dari divisi)' : src}</td>
                            </tr>
                          );
                        }),
                      ] : [];
                    })}
                  </tbody>
                </table>
              </div>
              <p className="small muted">Target per host yang kosong dibagi otomatis dari target divisi menurut rata-rata porsi omzet organik 3 bulan sebelumnya. Klik <b>Edit target</b> untuk mengubah.</p>
            </div>
          ) : (<>
          <p className="small muted">Target divisi wajib diisi untuk komisi. Target per host boleh kosong: sisanya dibagi otomatis menurut rata-rata porsi omzet organik 3 bulan sebelumnya. Pakai isian per tipe kerja untuk mengisi target yang sama ke semua host dengan tipe kerja itu sekaligus.</p>
          <ActionForm action={saveTargetsAction} submit="Simpan target">
            <input type="hidden" name="month" value={month} />
            <fieldset disabled={disabled} className="stack" style={{ border: 0, padding: 0, margin: 0, gap: 8 }}>
              <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                <b style={{ minWidth: 120 }}>Divisi</b>
                <input aria-label="Target divisi TikTok (Rp)" name="t::tiktok" defaultValue={fmtNum(tgt('', 'tiktok'))} placeholder="Target TikTok (Rp)" inputMode="numeric" />
                <input aria-label="Target divisi Shopee (Rp)" name="t::shopee" defaultValue={fmtNum(tgt('', 'shopee'))} placeholder="Target Shopee (Rp)" inputMode="numeric" />
              </div>
              <TargetFill counts={{ full_time: active.filter((h) => wtOf(h.code) === 'full_time').length, freelance: active.filter((h) => wtOf(h.code) === 'freelance').length, part_time: active.filter((h) => wtOf(h.code) === 'part_time').length }} />
              {([['full_time', 'Full-Time'], ['freelance', 'Freelance'], ['part_time', 'Part-Time'], ['', 'Tipe kerja belum diatur']] as const).map(([wt, label]) => {
                const list = active.filter((h) => wtOf(h.code) === wt);
                return list.length ? (
                  <div key={label} className="stack" style={{ gap: 6 }}>
                    <span className="small muted" style={{ fontWeight: 650 }}>{label}</span>
                    {list.map((h) => (
                      <div key={h.code} className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                        <span style={{ minWidth: 120 }}>{h.code}</span>
                        <input aria-label={`Target TikTok ${h.code}`} name={`t:${h.code}:tiktok`} data-wt={wt || undefined} defaultValue={fmtNum(tgt(h.code, 'tiktok'))} placeholder="TikTok (otomatis)" inputMode="numeric" />
                        <input aria-label={`Target Shopee ${h.code}`} name={`t:${h.code}:shopee`} data-wt={wt || undefined} defaultValue={fmtNum(tgt(h.code, 'shopee'))} placeholder="Shopee (otomatis)" inputMode="numeric" />
                      </div>
                    ))}
                  </div>
                ) : null;
              })}
            </fieldset>
          </ActionForm>
          </>)}
        </section>

        <section className="panel stack">
          <h2>Kehadiran {monthLabel(month)}</h2>
          <p className="small muted">Shift wajib per bulan: Full-Time {shiftWajib(p, 'full_time')}, Freelance {shiftWajib(p, 'freelance')}, Part-Time minimal {shiftWajib(p, 'part_time')} (lebihnya lembur), tipe belum diatur {p.shift_wajib}. Bonus kehadiran: hadir/shift ≥ 80% → 0,1%; ≥ 90% → 0,15%; 100% → 0,2% dari dasar organik.</p>
          <ActionForm action={saveAttendanceAction} submit="Simpan kehadiran">
            <input type="hidden" name="month" value={month} />
            <fieldset disabled={disabled} className="table-wrap" style={{ border: 0, padding: 0, margin: 0 }}>
              <table className="t">
                <thead><tr><th>Host</th><th>Hadir</th><th>Izin</th><th>Sakit</th><th>Cuti</th><th>Alpa</th><th>Catatan</th></tr></thead>
                <tbody>
                  {active.map((h) => {
                    const a = att(h.code);
                    return (
                      <tr key={h.code}>
                        <td>{h.code}</td>
                        {(['hadir', 'izin', 'sakit', 'cuti', 'alpa'] as const).map((k) => (
                          <td key={k}><input name={`a:${h.code}:${k}`} defaultValue={a?.[k] ?? ''} inputMode="numeric" style={{ width: 64 }} aria-label={`${k} ${h.code}`} /></td>
                        ))}
                        <td><input name={`a:${h.code}:note`} defaultValue={a?.note ?? ''} aria-label={`catatan ${h.code}`} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </fieldset>
          </ActionForm>
        </section>

        <section className="panel stack">
          <h2>Biaya iklan live {monthLabel(month)}</h2>
          <p className="small muted">
            TikTok: otomatis dari &quot;TikTok LIVE Ads (GMV Max LIVE)&quot; Performance Ads{ads?.tt_source === 'otomatis' && ads.tt_total != null ? ` (${rp(ads.tt_total)})` : ''}; isi untuk mengganti.
            Biaya per host (opsional) dipakai langsung; sisanya dibagi menurut omzet. Shopee: otomatis memakai total Shopee Ads bulan itu (Shopee tidak menyediakan rincian iklan live){ads?.sp_source === 'otomatis' && ads.sp_total != null ? ` (${rp(ads.sp_total)})` : ''}, dibagi menurut porsi omzet Shopee; isi untuk mengganti.
          </p>
          <ActionForm action={saveAdsCostAction} submit="Simpan biaya iklan">
            <input type="hidden" name="month" value={month} />
            <fieldset disabled={disabled} className="stack" style={{ border: 0, padding: 0, margin: 0, gap: 8 }}>
              <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                <input aria-label="Biaya iklan TikTok total (Rp)" name="c:tiktok:" defaultValue={ads?.tt_source === 'manual' ? fmtNum(ads.tt_total) : ''} placeholder={ads?.tt_source === 'otomatis' ? `TikTok total (otomatis ${rp(ads.tt_total ?? 0, true)})` : 'TikTok total (Rp)'} inputMode="numeric" />
                <input aria-label="Biaya iklan Shopee total (Rp)" name="c:shopee:" defaultValue={ads?.sp_source === 'manual' ? fmtNum(ads.sp_total) : ''} placeholder={ads?.sp_source === 'otomatis' ? `Shopee total (otomatis ${rp(ads.sp_total ?? 0, true)})` : 'Shopee total (Rp)'} inputMode="numeric" />
              </div>
              <details>
                <summary className="small">Biaya iklan TikTok per host (opsional)</summary>
                <div className="stack" style={{ gap: 6, marginTop: 8 }}>
                  {active.map((h) => (
                    <div key={h.code} className="row" style={{ gap: 8 }}>
                      <span style={{ minWidth: 120 }}>{h.code}</span>
                      <input aria-label={`Biaya iklan TikTok ${h.code}`} name={`c:tiktok:${h.code}`} defaultValue={fmtNum(ads?.tt_host?.[h.code])} placeholder="otomatis" inputMode="numeric" />
                    </div>
                  ))}
                </div>
              </details>
            </fieldset>
          </ActionForm>
        </section>

        <section className="panel stack">
          <h2>Parameter komisi</h2>
          <p className="small muted">Berlaku untuk semua bulan. Persen boleh pakai koma (1,3); faktor divisi 0–1. Shift wajib = jumlah shift per bulan (1–93) menurut tipe kerja host; untuk Part-Time ini batas minimal, shift di atasnya dihitung lembur.</p>
          <ActionForm action={saveParamsAction} submit="Simpan parameter">
            <fieldset disabled={disabled} className="row" style={{ border: 0, padding: 0, margin: 0, gap: 12, flexWrap: 'wrap' }}>
              <label className="stack small" style={{ gap: 4 }}>Tarif utama (%)<input name="tarif_utama" defaultValue={String(+(p.tarif_utama * 100).toFixed(3))} /></label>
              <label className="stack small" style={{ gap: 4 }}>Faktor divisi di bawah target<input name="faktor_divisi_bawah" defaultValue={String(p.faktor_divisi_bawah)} /></label>
              <label className="stack small" style={{ gap: 4 }}>Plafon total (%)<input name="plafon_total" defaultValue={String(+(p.plafon_total * 100).toFixed(3))} /></label>
              <label className="stack small" style={{ gap: 4 }}>Plafon bonus (%)<input name="plafon_bonus" defaultValue={String(+(p.plafon_bonus * 100).toFixed(3))} /></label>
              <label className="stack small" style={{ gap: 4 }}>Shift wajib Full-Time<input name="shift_full_time" defaultValue={String(shiftWajib(p, 'full_time'))} inputMode="numeric" /></label>
              <label className="stack small" style={{ gap: 4 }}>Shift wajib Freelance<input name="shift_freelance" defaultValue={String(shiftWajib(p, 'freelance'))} inputMode="numeric" /></label>
              <label className="stack small" style={{ gap: 4 }}>Shift minimal Part-Time<input name="shift_part_time" defaultValue={String(shiftWajib(p, 'part_time'))} inputMode="numeric" /></label>
              <label className="stack small" style={{ gap: 4 }}>Shift wajib (tipe belum diatur)<input name="shift_wajib" defaultValue={String(p.shift_wajib)} inputMode="numeric" /></label>
              <label className="stack small" style={{ gap: 4 }}>Leader penerima komisi (pisahkan koma)<input name="leaders" defaultValue={(p.leaders?.length ? p.leaders : LEADERS_DEFAULT).join(', ')} /></label>
            </fieldset>
          </ActionForm>
        </section>
      </>
    );
  };
  try {
    return await renderPage();
  } catch (e) {
    return <><PageHead title="Pengaturan Live" /><ErrorPanel error={e} /></>;
  }
}
