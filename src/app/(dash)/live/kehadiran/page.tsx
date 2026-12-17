import Link from 'next/link';
import { canEditModule, requirePage } from '@/lib/access';
import { ActionForm } from '@/components/action-form';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { db } from '@/lib/db';
import { todayWib, validIso } from '@/lib/filters';
import { ABSEN_MULAI, isLate, jamWib, liveSessionsBetween, sessionFor, STATUS_LABEL, windowOf, type TimeEntry } from '@/lib/live-time';
import { addEntryAction, approveEntriesAction, editEntryAction, rejectEntryAction } from './actions';

const DATE = { test: (v: string) => validIso(v) };
const HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const addDays = (d: string, k: number) => new Date(Date.parse(`${d}T00:00:00Z`) + k * 86400e3).toISOString().slice(0, 10);
const label = (d: string) => `${HARI[new Date(`${d}T00:00:00Z`).getUTCDay()]}, ${d.slice(8)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

export default async function KehadiranHostPage({ searchParams }: PageProps<'/live/kehadiran'>) {
  const me = await requirePage('live', 'kehadiran');
  const canEdit = canEditModule(me, 'live');
  const sp = await searchParams;
  const date = typeof sp.tgl === 'string' && DATE.test(sp.tgl) ? sp.tgl : todayWib();
  const month = date.slice(0, 7);
  // Load data + susun tampilan di luar try: try di bawah hanya menangkap error saat memuat data.
  const renderPage = async () => {
    const sb = db();
    const [{ data: sched }, { data: slots }, { data: ents }, { data: lvs }, { data: pend }, { data: rekap }, { data: monthEnts }, sessions] = await Promise.all([
      sb.from('live_schedule').select('date, slot_no, host_code').eq('date', date),
      sb.from('live_schedule_slots').select('slot_no, platform, start_time, end_time'),
      sb.from('live_time_entries').select('*').eq('date', date),
      sb.from('live_leaves').select('host_code, kind').eq('date', date),
      sb.from('live_time_entries').select('*').eq('status', 'pending').order('sched_start').limit(200),
      sb.from('live_attendance').select('host_code, hadir, izin, sakit, cuti, alpa, updated_by').eq('month', `${month}-01`).order('host_code'),
      sb.from('live_time_entries').select('host_code, late_min, status').gte('date', `${month}-01`).lte('date', `${month}-31`),
      liveSessionsBetween(addDays(date, -1), date),
    ]);
    const slotMap = new Map((slots ?? []).map((s) => [s.slot_no, s]));
    const entries = (ents ?? []) as TimeEntry[];
    const pending = (pend ?? []) as TimeEntry[];
    const now = Date.now();
    const board = (sched ?? []).filter((r) => r.host_code !== 'PART_TIME').map((r) => {
      const w = windowOf(r.date, slotMap.get(r.slot_no)!);
      const e = entries.find((x) => x.host_code === r.host_code && x.slot_no === r.slot_no);
      const off = (lvs ?? []).find((l) => l.host_code === r.host_code);
      const live = sessionFor(sessions, r.host_code, w.platform, w.start, w.end);
      const past = w.end.getTime() < now; const started = w.start.getTime() < now;
      const flags: string[] = [];
      if (e && isLate(e.late_min)) flags.push(`telat ${e.late_min}m`);
      if (e?.out_source === 'auto') flags.push('lupa clock out');
      const tracked = r.date >= ABSEN_MULAI;
      if (e && past && !live) flags.push('absen tanpa data live');
      if (!e && live && tracked) flags.push('live tanpa absen');
      if (!e && past && !off && tracked) flags.push('tidak absen');
      if (!e && started && !past && !off) flags.push('belum clock in');
      return { r, w, e, off, live, flags, past };
    }).sort((a, b) => a.w.start.getTime() - b.w.start.getTime());
    const pendSessions = pending.length ? await liveSessionsBetween(pending[0].date, pending[pending.length - 1].date) : [];
    const pendRows = pending.map((e) => {
      const sl = slotMap.get(e.slot_no);
      const live = sl ? sessionFor(pendSessions, e.host_code, sl.platform, new Date(e.sched_start), new Date(e.sched_end)) : null;
      const clean = !isLate(e.late_min) && e.out_source !== 'auto' && !!live;
      return { e, sl, live, clean };
    });
    const cleanIds = pendRows.filter((p) => p.clean).map((p) => p.e.id).join(',');
    const telat = new Map<string, number>();
    for (const x of monthEnts ?? []) if (isLate(x.late_min) && x.status !== 'rejected') telat.set(x.host_code, (telat.get(x.host_code) ?? 0) + 1);
    const qs = (d: string) => `/live/kehadiran?tgl=${d}`;
    return (
      <>
        <PageHead title="Kehadiran Host" desc="Absen masuk/keluar host per shift dari portal Saya, dicocokkan dengan sesi live sungguhan di TikTok & Shopee. Telat bila lebih dari 5 menit setelah jadwal mulai; lupa clock out ditutup otomatis di jam selesai." bare />
        <div className="row" style={{ gap: 8 }}>
          <Link className="btn ghost" href={qs(addDays(date, -1))}>‹ Kemarin</Link>
          <b style={{ minWidth: 190, textAlign: 'center' }}>{label(date)}</b>
          <Link className="btn ghost" href={qs(addDays(date, 1))}>Besok ›</Link>
          {date !== todayWib() ? <Link className="small" href="/live/kehadiran">Hari ini</Link> : null}
        </div>

        <section className="kpis">
          <div className="kpi lead"><span className="label">Shift hari ini</span><span className="value">{board.length}</span></div>
          <div className="kpi"><span className="label">Sudah absen</span><span className="value">{board.filter((b) => b.e).length}</span></div>
          <div className="kpi"><span className="label">Telat</span><span className="value">{board.filter((b) => b.e && isLate(b.e.late_min)).length}</span></div>
          <div className="kpi"><span className="label">Perlu perhatian</span><span className="value">{board.filter((b) => b.flags.some((f) => !f.startsWith('telat'))).length}</span><span className="sub">tidak absen, lupa clock out, tidak cocok data live</span></div>
          <div className="kpi"><span className="label">Menunggu persetujuan</span><span className="value">{pending.length}</span><span className="sub">semua tanggal</span></div>
        </section>

        <section className="panel stack">
          <h2>Papan kehadiran {label(date)}</h2>
          <div className="table-wrap">
            <table className="t">
              <thead><tr><th>Shift</th><th>Host</th><th>Masuk</th><th>Keluar</th><th>Status</th><th>Data live</th><th>Catatan</th>{canEdit ? <th>Aksi</th> : null}</tr></thead>
              <tbody>
                {board.length === 0 ? <tr><td colSpan={8} className="muted">Tidak ada jadwal di tanggal ini.</td></tr> : null}
                {board.map(({ r, w, e, off, live, flags }) => (
                  <tr key={`${r.slot_no}`}>
                    <td className="nowrap">{w.startLabel}–{w.endLabel} <span className="small muted">{w.platform === 'shopee' ? 'Shopee' : 'TikTok'}</span></td>
                    <td><b>{r.host_code}</b></td>
                    <td className="nowrap">{e ? jamWib(e.clock_in) : '–'}</td>
                    <td className="nowrap">{e?.clock_out ? `${jamWib(e.clock_out)}${e.out_source === 'auto' ? ' (otomatis)' : e.out_source === 'leader' ? ' (leader)' : ''}` : '–'}</td>
                    <td>{e ? <span className={`tag ${e.status === 'approved' ? 'ok' : e.status === 'rejected' ? 'bad' : 'warn'}`}>{STATUS_LABEL[e.status]}</span> : off ? <span className="tag">{off.kind}</span> : <span className="small muted">belum absen</span>}</td>
                    <td className="small nowrap">{live ? `Live ${jamWib(live.start_time)}` : '–'}</td>
                    <td className="small">{flags.map((f) => <span key={f} className={`tag ${f.startsWith('telat') ? 'warn' : 'bad'}`} style={{ marginRight: 4 }}>{f}</span>)}{e?.note ? <span style={{ display: 'block' }}>Host: {e.note}</span> : null}</td>
                    {canEdit ? (
                      <td>
                        {e && e.status !== 'open' ? (
                          <details><summary className="small">Koreksi</summary>
                            <ActionForm action={editEntryAction} submit="Simpan & setujui" inline>
                              <input type="hidden" name="id" value={e.id} />
                              <input name="clock_in" defaultValue={jamWib(e.clock_in)} aria-label="Jam masuk" style={{ width: 70 }} />
                              <input name="clock_out" defaultValue={jamWib(e.clock_out)} aria-label="Jam keluar" style={{ width: 70 }} />
                              <input aria-label="Catatan" name="note" placeholder="Catatan" />
                            </ActionForm>
                          </details>
                        ) : !e && !off ? (
                          <details><summary className="small">Catat absen</summary>
                            <ActionForm action={addEntryAction} submit="Catat" inline>
                              <input type="hidden" name="host" value={r.host_code} /><input type="hidden" name="date" value={r.date} /><input type="hidden" name="slot" value={r.slot_no} />
                              <input name="clock_in" defaultValue={w.startLabel} aria-label="Jam masuk" style={{ width: 70 }} />
                              <input name="clock_out" defaultValue={w.endLabel} aria-label="Jam keluar" style={{ width: 70 }} />
                              <input aria-label="Alasan, mis. HP mati" name="note" placeholder="Alasan, mis. HP mati" />
                            </ActionForm>
                          </details>
                        ) : null}
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="panel stack">
          <div className="panel-head">
            <h2>Menunggu persetujuan ({pending.length})</h2>
            {canEdit && cleanIds ? (
              <ActionForm action={approveEntriesAction} submit={`Setujui ${cleanIds.split(',').length} yang tanpa masalah`} inline>
                <input type="hidden" name="ids" value={cleanIds} />
              </ActionForm>
            ) : null}
          </div>
          <p className="small muted">Tanpa masalah = tidak telat, clock out sendiri, dan ada sesi live yang cocok. Sisanya dicek satu per satu.</p>
          <div className="table-wrap">
            <table className="t">
              <thead><tr><th>Tanggal</th><th>Shift</th><th>Host</th><th>Masuk</th><th>Keluar</th><th>Data live</th>{canEdit ? <th>Keputusan</th> : null}</tr></thead>
              <tbody>
                {pendRows.length === 0 ? <tr><td colSpan={7} className="muted">Tidak ada absen yang menunggu.</td></tr> : null}
                {pendRows.map(({ e, sl, live, clean }) => (
                  <tr key={e.id}>
                    <td className="nowrap"><Link href={qs(e.date)}>{e.date.slice(8)}/{e.date.slice(5, 7)}</Link></td>
                    <td className="nowrap">{jamWib(e.sched_start)}–{jamWib(e.sched_end)} <span className="small muted">{sl?.platform === 'shopee' ? 'Shopee' : 'TikTok'}</span></td>
                    <td><b>{e.host_code}</b></td>
                    <td className="nowrap">{jamWib(e.clock_in)}{isLate(e.late_min) ? <span className="small neg"> telat {e.late_min}m</span> : null}</td>
                    <td className="nowrap">{jamWib(e.clock_out)}{e.out_source === 'auto' ? <span className="small neg"> otomatis</span> : e.early_min > 5 ? <span className="small neg"> {e.early_min}m lebih awal</span> : null}</td>
                    <td className="small">{live ? `Live ${jamWib(live.start_time)}` : <span className="neg">belum ada</span>}</td>
                    {canEdit ? (
                      <td>
                        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                          <ActionForm action={approveEntriesAction} submit={clean ? 'Setujui' : 'Setujui tetap'} inline><input type="hidden" name="ids" value={e.id} /></ActionForm>
                          <details><summary className="small">Tolak</summary>
                            <ActionForm action={rejectEntryAction} submit="Tolak" inline danger><input type="hidden" name="id" value={e.id} /><input aria-label="Alasan" name="note" placeholder="Alasan" required /></ActionForm>
                          </details>
                        </div>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="panel stack">
          <div className="panel-head"><h2>Rekap kehadiran {month}</h2><p>Dipakai untuk bonus kehadiran di Komisi Live. Diperbarui otomatis tiap 5 menit dari absen yang disetujui; baris yang diedit manual di Pengaturan Live tidak ditimpa.</p></div>
          <div className="table-wrap">
            <table className="t">
              <thead><tr><th>Host</th><th className="num">Hadir (hari)</th><th className="num">Izin</th><th className="num">Sakit</th><th className="num">Cuti</th><th className="num">Alpa</th><th className="num">Telat (shift)</th><th>Sumber</th></tr></thead>
              <tbody>
                {(rekap ?? []).map((a) => (
                  <tr key={a.host_code}>
                    <td><b>{a.host_code}</b></td><td className="num">{a.hadir ?? '–'}</td><td className="num">{a.izin ?? '–'}</td><td className="num">{a.sakit ?? '–'}</td>
                    <td className="num">{a.cuti ?? '–'}</td><td className="num">{a.alpa ?? '–'}</td><td className="num">{telat.get(a.host_code) ?? 0}</td>
                    <td className="small">{a.updated_by === 'otomatis' ? 'otomatis' : `manual (${a.updated_by ?? '–'})`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </>
    );
  };
  try {
    return await renderPage();
  } catch (e) {
    return <><PageHead title="Kehadiran Host" /><ErrorPanel error={e} /></>;
  }
}
