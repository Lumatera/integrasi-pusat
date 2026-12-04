import { canEditModule, requirePage } from '@/lib/access';
import { ActionForm } from '@/components/action-form';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { db } from '@/lib/db';
import { dateTime, int, rp } from '@/lib/format';
import { loadLiveMonth, monthLabel, monthOf } from '../_lib/data';
import { parseFilters } from '@/lib/filters';
import {
  addHostAction, createHostAccountAction, deleteAliasAction, deleteHostAccountAction, resetHostPasswordAction, saveAdsCostAction, saveAttendanceAction, saveParamsAction, saveTargetsAction, setSessionHostAction, updateHostAction,
} from '../_lib/actions';

const SRC: Record<string, string> = { manual: 'Manual', spreadsheet: 'Spreadsheet', judul: 'Judul live' };
const fmtNum = (v: unknown) => (v == null || v === '' ? '' : String(Math.round(Number(v))));

export default async function LiveSettingsPage({ searchParams }: PageProps<'/live/pengaturan'>) {
  const me = await requirePage('live', 'pengaturan');
  const canEdit = canEditModule(me, 'live');
  const sp = await searchParams;
  const month = monthOf(parseFilters(sp).to);
  const onlyUnmapped = sp.sesi !== 'semua';
  try {
    const d = await loadLiveMonth(month);
    const hosts = d.hosts.filter((h) => h.code !== 'PART_TIME'); const active = hosts.filter((h) => h.active);
    const [y, m] = month.split('-').map(Number);
    const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
    let q = db().from('live_sessions_host').select('platform, session_id, title, start_time, gmv, host_code, host_source, host_detected')
      .gte('session_date', `${month}-01`).lt('session_date', `${next}-01`).order('start_time', { ascending: false }).limit(400);
    if (onlyUnmapped) q = q.is('host_code', null);
    const [{ data: sessions }, { data: accounts }] = await Promise.all([
      q, db().from('admin_users').select('username, host_code, created_at').not('host_code', 'is', null),
    ]);
    const acc = new Map((accounts ?? []).map((a) => [a.host_code as string, a]));
    const ads = d.history[0].ads; const p = d.params;
    const tgt = (h: string, pf: string) => d.targets.find((t) => t.host_code === h && t.platform === pf)?.target;
    const att = (h: string) => d.attendance.find((a) => a.host_code === h);
    const disabled = !canEdit;
    return (
      <>
        <PageHead title="Pengaturan Live" desc="Kebutuhan Live yang tidak tersedia dari API: host, mapping host ke sesi, target, kehadiran, biaya iklan live, dan parameter komisi." bare />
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
              <input name="code" placeholder="Kode host seperti di judul live, mis. TYASS" required />
              <input name="name" placeholder="Nama lengkap (opsional)" />
            </ActionForm>
          ) : null}
          <div className="table-wrap">
            <table className="t">
              <thead><tr><th>Kode</th><th>Nama lengkap</th><th>Aktif</th>{canEdit ? <th /> : null}</tr></thead>
              <tbody>
                {hosts.map((h) => (
                  <tr key={h.code}>
                    <td><b>{h.code}</b></td>
                    {canEdit ? (
                      <td colSpan={3}>
                        <ActionForm action={updateHostAction} submit="Simpan" inline>
                          <input type="hidden" name="code" value={h.code} />
                          <input name="name" defaultValue={h.name ?? ''} placeholder="Nama lengkap" />
                          <label className="row small" style={{ gap: 4 }}><input type="checkbox" name="active" defaultChecked={h.active} /> Aktif</label>
                        </ActionForm>
                      </td>
                    ) : (<><td>{h.name ?? '–'}</td><td>{h.active ? 'Ya' : 'Tidak'}</td></>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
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
                                <input type="password" name="password" placeholder="Password baru (min. 8)" autoComplete="new-password" minLength={8} required />
                              </ActionForm>
                              <ActionForm action={deleteHostAccountAction} submit="Hapus akun" inline danger confirmText={`Hapus akun host ${h.code}? Host tidak bisa login lagi.`}>
                                <input type="hidden" name="host" value={h.code} />
                              </ActionForm>
                            </div>
                          ) : (
                            <ActionForm action={createHostAccountAction} submit="Buat akun" inline>
                              <input type="hidden" name="host" value={h.code} />
                              <input name="username" placeholder="Username" defaultValue={h.code.toLowerCase()} autoComplete="off" required />
                              <input type="password" name="password" placeholder="Password awal (min. 8)" autoComplete="new-password" minLength={8} required />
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
          <h2>Target {monthLabel(month)}</h2>
          <p className="small muted">Target divisi wajib diisi untuk komisi. Target per host boleh kosong: sisanya dibagi otomatis menurut rata-rata porsi omzet organik 3 bulan sebelumnya.</p>
          <ActionForm action={saveTargetsAction} submit="Simpan target">
            <input type="hidden" name="month" value={month} />
            <fieldset disabled={disabled} className="stack" style={{ border: 0, padding: 0, margin: 0, gap: 8 }}>
              <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                <b style={{ minWidth: 120 }}>Divisi</b>
                <input name="t::tiktok" defaultValue={fmtNum(tgt('', 'tiktok'))} placeholder="Target TikTok (Rp)" inputMode="numeric" />
                <input name="t::shopee" defaultValue={fmtNum(tgt('', 'shopee'))} placeholder="Target Shopee (Rp)" inputMode="numeric" />
              </div>
              {active.map((h) => (
                <div key={h.code} className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                  <span style={{ minWidth: 120 }}>{h.code}</span>
                  <input name={`t:${h.code}:tiktok`} defaultValue={fmtNum(tgt(h.code, 'tiktok'))} placeholder="TikTok (otomatis)" inputMode="numeric" />
                  <input name={`t:${h.code}:shopee`} defaultValue={fmtNum(tgt(h.code, 'shopee'))} placeholder="Shopee (otomatis)" inputMode="numeric" />
                </div>
              ))}
            </fieldset>
          </ActionForm>
        </section>

        <section className="panel stack">
          <h2>Kehadiran {monthLabel(month)}</h2>
          <p className="small muted">Shift wajib {p.shift_wajib}. Bonus kehadiran: hadir/shift ≥ 80% → 0,1%; ≥ 90% → 0,15%; 100% → 0,2% dari dasar organik.</p>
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
                <input name="c:tiktok:" defaultValue={ads?.tt_source === 'manual' ? fmtNum(ads.tt_total) : ''} placeholder={ads?.tt_source === 'otomatis' ? `TikTok total (otomatis ${rp(ads.tt_total ?? 0, true)})` : 'TikTok total (Rp)'} inputMode="numeric" />
                <input name="c:shopee:" defaultValue={ads?.sp_source === 'manual' ? fmtNum(ads.sp_total) : ''} placeholder={ads?.sp_source === 'otomatis' ? `Shopee total (otomatis ${rp(ads.sp_total ?? 0, true)})` : 'Shopee total (Rp)'} inputMode="numeric" />
              </div>
              <details>
                <summary className="small">Biaya iklan TikTok per host (opsional)</summary>
                <div className="stack" style={{ gap: 6, marginTop: 8 }}>
                  {active.map((h) => (
                    <div key={h.code} className="row" style={{ gap: 8 }}>
                      <span style={{ minWidth: 120 }}>{h.code}</span>
                      <input name={`c:tiktok:${h.code}`} defaultValue={fmtNum(ads?.tt_host?.[h.code])} placeholder="otomatis" inputMode="numeric" />
                    </div>
                  ))}
                </div>
              </details>
            </fieldset>
          </ActionForm>
        </section>

        <section className="panel stack">
          <h2>Parameter komisi</h2>
          <p className="small muted">Berlaku untuk semua bulan. Nilai awal sama dengan Dashboard Live Host (brief v5).</p>
          <ActionForm action={saveParamsAction} submit="Simpan parameter">
            <fieldset disabled={disabled} className="row" style={{ border: 0, padding: 0, margin: 0, gap: 12, flexWrap: 'wrap' }}>
              <label className="stack small" style={{ gap: 4 }}>Tarif utama (%)<input name="tarif_utama" defaultValue={String(+(p.tarif_utama * 100).toFixed(3))} /></label>
              <label className="stack small" style={{ gap: 4 }}>Faktor divisi di bawah target<input name="faktor_divisi_bawah" defaultValue={String(p.faktor_divisi_bawah)} /></label>
              <label className="stack small" style={{ gap: 4 }}>Plafon total (%)<input name="plafon_total" defaultValue={String(+(p.plafon_total * 100).toFixed(3))} /></label>
              <label className="stack small" style={{ gap: 4 }}>Plafon bonus (%)<input name="plafon_bonus" defaultValue={String(+(p.plafon_bonus * 100).toFixed(3))} /></label>
              <label className="stack small" style={{ gap: 4 }}>Shift wajib / bulan<input name="shift_wajib" defaultValue={String(p.shift_wajib)} /></label>
            </fieldset>
          </ActionForm>
        </section>
      </>
    );
  } catch (e) {
    return <><PageHead title="Pengaturan Live" /><ErrorPanel error={e} /></>;
  }
}
