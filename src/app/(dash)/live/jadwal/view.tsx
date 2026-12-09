import Link from 'next/link';
import { canEditModule, type Me } from '@/lib/access';
import { ActionForm } from '@/components/action-form';
import { DataTable } from '@/components/data-table';
import { ErrorPanel } from '@/components/page-head';
import { rpc } from '@/lib/db';
import { parseFilters } from '@/lib/filters';

type SP = Record<string, string | string[] | undefined>;
import { analyze, daysOf, recap, slotLabel, suggestions, type Assign, type Leave, type SHost, type Slot } from '@/lib/live-schedule';
import { monthLabel, monthOf } from '../_lib/data';
import { addLeaveAction, applySuggestionAction, copyPrevMonthAction, deleteLeaveAction, saveHostScheduleAction } from './actions';
import { ScheduleGrid, type Cell } from './grid';
import { WeekSection } from './week-section';

interface Sched { slots: Slot[]; hosts: SHost[]; schedule: Assign[]; leaves: Leave[] }
const TABS = [['minggu', 'Editor mingguan'], ['jadwal', 'Grid bulanan'], ['host', 'Per Host'], ['libur', 'Libur'], ['rekap', 'Rekap Host'], ['usulan', 'Usulan Perbaikan'], ['export', 'Export Zoom Shift']] as const;
const WD = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
const PASTEL = ['#fde2e4', '#e2ece9', '#dfe7fd', '#fff1e6', '#e8e8ff', '#f0efeb', '#e4f1ee', '#fbe7c6', '#d8f3dc', '#f3d5ff', '#ffe5d9', '#cddafd', '#e9f5db', '#fae1dd'];
const hlabel = (h: string | null) => (h === 'PART_TIME' ? 'PART TIME' : h ?? '—');

// Tab "Sesi" di Kalender: jadwal host live per bulan
export async function JadwalView({ me, sp }: { me: Me; sp: SP }) {
  const canEdit = canEditModule(me, 'live');
  const f = parseFilters(sp);
  const month = monthOf(f.to);
  const tab = (TABS.find(([k]) => k === sp.tab)?.[0] ?? 'minggu') as (typeof TABS)[number][0];
  let d: Sched;
  try { d = await rpc<Sched>('dash_live_schedule', { p_month: `${month}-01` }); }
  catch (e) { return <ErrorPanel error={e} />; }
  const slots = [...d.slots].sort((a, b) => a.slot_no - b.slot_no);
  const problems = analyze(month, slots, d.schedule, d.leaves);
  const days = daysOf(month);
  const hostCodes = d.hosts.filter((h) => h.active).map((h) => h.code);
  const colors = Object.fromEntries(hostCodes.map((h, i) => [h, PASTEL[i % PASTEL.length]]));
  const qs = (t: string) => `/live/kalender?${new URLSearchParams({ bagian: 'jadwal', ...Object.fromEntries(Object.entries(sp).filter(([, v]) => typeof v === 'string')) as Record<string, string>, tab: t })}`;
  const real = problems.filter((p) => p.kind !== 'kosong').sort((a, b) => a.date.localeCompare(b.date) || a.slot - b.slot);
  const empty = problems.filter((p) => p.kind === 'kosong').length;

  let body: React.ReactNode = null;
  const hrefWith = (extra: Record<string, string>) => `/live/kalender?${new URLSearchParams({ ...Object.fromEntries(Object.entries(sp).filter(([, v]) => typeof v === 'string')) as Record<string, string>, bagian: 'jadwal', tab: 'minggu', ...extra })}`;
  if (tab === 'minggu') {
    body = <WeekSection sp={sp} canEdit={canEdit} hrefWith={hrefWith} />;
  } else if (tab === 'jadwal') {
    const cells: Record<string, Cell> = {};
    for (const a of d.schedule) if (a.date.startsWith(month)) cells[`${a.date}|${a.slot}`] = { date: a.date, slot: a.slot, host: a.host, flags: [], note: '' };
    for (const p of real) { const k = `${p.date}|${p.slot}`; const c = cells[k] ?? (cells[k] = { date: p.date, slot: p.slot, host: p.host, flags: [], note: '' }); c.flags.push(p.kind); c.note = [c.note, p.text].filter(Boolean).join(' · '); }
    const rows = days.map((dt) => {
      const iss = problems.filter((p) => p.date === dt);
      const n = iss.filter((p) => p.kind !== 'kosong').length; const k = iss.filter((p) => p.kind === 'kosong').length;
      return { date: dt, label: `${dt.slice(8)}/${dt.slice(5, 7)}`, weekday: WD[new Date(`${dt}T00:00:00Z`).getUTCDay()],
        status: n ? `⚠️ ${n}` : k ? `${12 - k}/12` : '✅', issues: iss.filter((p) => p.kind !== 'kosong').map((p) => p.text).join(' · ') };
    });
    body = (
      <section className="panel stack">
        <p className="small muted">Merah = host libur · oranye = bentrok jam (kotak bersebelahan tumpang-tindih 3 jam, termasuk 23:00 → 02:00 hari berikutnya) · kuning tua = 8 jam nonstop di akun yang sama · kuning muda = kosong. {canEdit ? 'Pilih host di kotak untuk mengubah; tersimpan otomatis.' : 'Mode lihat saja.'}</p>
        <ScheduleGrid days={rows} slots={slots.map((s) => ({ slot_no: s.slot_no, label: `${s.start_time.slice(0, 2)}–${s.end_time.slice(0, 2)}`, platform: s.platform }))}
          cells={cells} hosts={[...hostCodes]} canEdit={canEdit} colors={colors} />
        {real.length ? (
          <div className="stack" style={{ gap: 4 }}>
            <h3>Masalah {monthLabel(month)}</h3>
            <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
              {real.map((p) => <li key={`${p.date}${p.slot}${p.kind}${p.host}`}><b>{p.date.slice(8)}/{p.date.slice(5, 7)}</b> · {p.text}</li>)}
            </ul>
            <p className="small"><Link href={qs('usulan')}>Lihat usulan perbaikan</Link></p>
          </div>
        ) : null}
      </section>
    );
  } else if (tab === 'host') {
    const who = typeof sp.host === 'string' && hostCodes.includes(sp.host) ? sp.host : hostCodes[0];
    const mine = d.schedule.filter((a) => a.host === who && a.date.startsWith(month));
    const lv = d.leaves.filter((l) => l.host_code === who);
    const target = d.hosts.find((h) => h.code === who)?.target;
    body = (
      <section className="panel stack">
        <nav className="seg" aria-label="Pilih host">{hostCodes.map((h) => <Link key={h} href={`${qs('host')}&host=${h}`} aria-current={h === who ? 'true' : undefined}>{hlabel(h)}</Link>)}</nav>
        <p><b>{hlabel(who)}</b> · {mine.length} sesi{target ? ` · target ${target}` : ''} · libur {lv.filter((l) => l.date.startsWith(month)).length} hari</p>
        <div className="table-wrap">
          <table className="t sched">
            <thead><tr><th>Tanggal</th>{slots.map((s) => <th key={s.slot_no} className={s.platform}>{s.platform === 'tiktok' ? 'TikTok' : 'Shopee'}<br />{s.start_time.slice(0, 2)}–{s.end_time.slice(0, 2)}</th>)}<th>Keterangan</th></tr></thead>
            <tbody>
              {days.map((dt) => {
                const l = lv.find((x) => x.date === dt);
                return (
                  <tr key={dt}>
                    <td className="nowrap"><b>{dt.slice(8)}/{dt.slice(5, 7)}</b> <span className="muted small">{WD[new Date(`${dt}T00:00:00Z`).getUTCDay()]}</span></td>
                    {slots.map((s) => <td key={s.slot_no} className={`cell${mine.some((a) => a.date === dt && a.slot === s.slot_no) ? ' on' : ''}`}>{mine.some((a) => a.date === dt && a.slot === s.slot_no) ? 'LIVE' : ''}</td>)}
                    <td className={l ? 'cell libur' : ''}>{l ? `${l.kind.toUpperCase()}${l.note ? ` · ${l.note}` : ''}` : ''}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    );
  } else if (tab === 'libur') {
    const rows = d.leaves.filter((l) => l.date.startsWith(month)).map((l) => {
      const n = d.schedule.filter((a) => a.date === l.date && a.host === l.host_code).length;
      return { ...l, cek: n ? `⚠️ Masih dijadwalkan ${n} sesi` : '✅ Aman' };
    });
    body = (
      <section className="panel stack">
        {canEdit ? (
          <ActionForm action={addLeaveAction} submit="Catat libur" inline>
            <input type="date" name="date" min={`${month}-01`} max={days[days.length - 1]} aria-label="Tanggal" required />
            <select name="host" aria-label="Host" required>{hostCodes.filter((h) => h !== 'PART_TIME').map((h) => <option key={h} value={h}>{h}</option>)}</select>
            <select name="kind" aria-label="Jenis"><option>Libur</option><option>Cuti</option><option>Izin</option><option>Sakit</option></select>
            <input aria-label="Catatan (opsional)" name="note" placeholder="Catatan (opsional)" />
          </ActionForm>
        ) : null}
        <div className="table-wrap">
          <table className="t">
            <thead><tr><th>Tanggal</th><th>Host</th><th>Jenis</th><th>Catatan</th><th>Cek jadwal</th>{canEdit ? <th><span className="sr-only">Aksi</span></th> : null}</tr></thead>
            <tbody>
              {rows.length === 0 ? <tr><td colSpan={6} className="muted">Belum ada libur dicatat untuk {monthLabel(month)}.</td></tr> : null}
              {rows.map((l) => (
                <tr key={`${l.date}${l.host_code}`}>
                  <td className="nowrap">{l.date.slice(8)}/{l.date.slice(5, 7)} {WD[new Date(`${l.date}T00:00:00Z`).getUTCDay()]}</td><td>{l.host_code}</td><td>{l.kind}</td><td className="small">{l.note ?? ''}</td><td className="small">{l.cek}</td>
                  {canEdit ? <td><ActionForm action={deleteLeaveAction} submit="Hapus" inline danger label={`Hapus ${l.kind} ${l.host_code} ${l.date}`} confirmText={`Hapus ${l.kind} ${l.host_code} tanggal ${l.date}? Host akan dijadwalkan masuk.`}><input type="hidden" name="date" value={l.date} /><input type="hidden" name="host" value={l.host_code} /></ActionForm></td> : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    );
  } else if (tab === 'rekap') {
    const rows = recap(month, slots, d.schedule, d.leaves, d.hosts);
    body = (
      <section className="panel stack">
        <DataTable search={false} rows={rows.map((r) => ({ ...r, host: hlabel(r.host) }))} initialSort={{ key: 'total' }} cols={[
          { key: 'host', label: 'Host' }, { key: 'zoom_name', label: 'Nama di Zoom Shift' }, { key: 'target', label: 'Target sesi', fmt: 'int' },
          { key: 'tiktok', label: 'Sesi TikTok', fmt: 'int' }, { key: 'shopee', label: 'Sesi Shopee', fmt: 'int' }, { key: 'total', label: 'Total', fmt: 'int' }, { key: 'selisih', label: 'Selisih', fmt: 'int' },
          { key: 'jam', label: 'Jam live', fmt: 'int' }, { key: 'libur', label: 'Hari libur/cuti', fmt: 'int' }, { key: 'malam', label: 'Sesi malam (22–07)', fmt: 'int' },
          { key: 'pct_malam', label: '% malam', fmt: 'pct' }, { key: 'weekend', label: 'Sesi Sab/Min', fmt: 'int' },
        ]} />
        {canEdit ? (
          <details>
            <summary>Ubah nama Zoom Shift dan target sesi {monthLabel(month)}</summary>
            <div className="stack" style={{ gap: 6, marginTop: 8 }}>
              <ActionForm action={copyPrevMonthAction} submit="Salin target sesi bulan lalu" inline confirmText="Salin target sesi bulan lalu? Target sesi yang sudah diisi bulan ini akan ditimpa."><input type="hidden" name="month" value={month} /></ActionForm>
              {d.hosts.filter((h) => h.active).map((h) => (
                <ActionForm key={h.code} action={saveHostScheduleAction} submit="Simpan" inline>
                  <input type="hidden" name="month" value={month} /><input type="hidden" name="host" value={h.code} />
                  <span style={{ minWidth: 100 }}>{hlabel(h.code)}</span>
                  <input aria-label={`Nama Zoom ${h.code}`} name="zoom_name" defaultValue={h.zoom_name ?? ''} placeholder="Nama di Zoom Shift" />
                  <input aria-label={`Target sesi ${h.code}`} name="target" defaultValue={h.target ?? ''} placeholder="Target sesi" inputMode="numeric" style={{ width: 110 }} />
                </ActionForm>
              ))}
            </div>
          </details>
        ) : null}
      </section>
    );
  } else if (tab === 'usulan') {
    const sug = suggestions(month, slots, d.schedule, d.leaves, d.hosts, real);
    body = (
      <section className="panel stack">
        <p className="small muted">Dasar pemilihan: host tidak libur di tanggal itu, maksimal 2 sesi per hari, tidak bentrok atau nonstop dengan sesinya yang lain, dan diprioritaskan host yang total sesinya masih di bawah target. Usulan utama dihitung berurutan sehingga bila semuanya diterapkan tidak muncul masalah baru.</p>
        <div className="table-wrap">
          <table className="t">
            <thead><tr><th>Tanggal</th><th>Slot</th><th>Host awal</th><th>Masalah</th><th>Usulan utama</th><th>Alternatif</th>{canEdit ? <th><span className="sr-only">Aksi</span></th> : null}</tr></thead>
            <tbody>
              {sug.length === 0 ? <tr><td colSpan={7} className="muted">Tidak ada masalah jadwal di {monthLabel(month)}. {empty ? `${empty} slot masih kosong.` : ''}</td></tr> : null}
              {sug.map((s) => (
                <tr key={`${s.date}${s.slot_no}`}>
                  <td className="nowrap">{s.date.slice(8)}/{s.date.slice(5, 7)}</td><td className="nowrap">{s.slot}</td><td>{hlabel(s.awal)}</td><td className="small">{s.masalah}</td>
                  <td><b>{s.utama ?? 'tidak ada kandidat'}</b></td><td className="small">{s.alternatif ?? '–'}</td>
                  {canEdit ? <td>{s.utama ? <ActionForm action={applySuggestionAction} submit={`Pakai ${s.utama}`} inline><input type="hidden" name="date" value={s.date} /><input type="hidden" name="slot" value={s.slot_no} /><input type="hidden" name="host" value={s.utama} /></ActionForm> : null}</td> : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    );
  } else {
    const rows = days.flatMap((dt) => slots.map((s) => {
      const a = d.schedule.find((x) => x.date === dt && x.slot === s.slot_no);
      const h = d.hosts.find((x) => x.code === a?.host);
      const cross = s.end_time < s.start_time;
      return { tanggal: dt, mulai: s.start_time.slice(0, 5), selesai: s.end_time.slice(0, 5), akun: s.platform.toUpperCase(), posisi: s.zoom_position, host: hlabel(a?.host ?? null), zoom: h?.zoom_name ?? '', catatan: cross ? 'Lewat tengah malam — di Zoom Shift dipecah 2 sif' : '' };
    }));
    body = (
      <section className="panel stack">
        <p className="small"><a className="btn" href={`/live/jadwal/export?bulan=${month}`}>Unduh CSV Zoom Shift {monthLabel(month)}</a></p>
        <DataTable rows={rows} cols={[
          { key: 'tanggal', label: 'Tanggal', fmt: 'date' }, { key: 'mulai', label: 'Mulai' }, { key: 'selesai', label: 'Selesai' }, { key: 'akun', label: 'Akun' },
          { key: 'posisi', label: 'Posisi Zoom Shift' }, { key: 'host', label: 'Host' }, { key: 'zoom', label: 'Nama di Zoom Shift' }, { key: 'catatan', label: 'Catatan' },
        ]} />
      </section>
    );
  }

  return (
    <>
      <p className="small muted">Jadwal live TikTok &amp; Shopee {monthLabel(month)} (bulan dari tanggal akhir filter). 1 baris = 1 hari, 1 kotak = 1 sesi 4 jam. TikTok 02–06 · 06–10 · 10–14 · 14–18 · 18–22 · 22–02; Shopee mulai 1 jam setelahnya.</p>
      <section className="kpis">
        <div className="kpi lead"><span className="label">Masalah jadwal</span><span className="value">{real.length}</span><span className="sub">{real.filter((p) => p.kind === 'libur').length} libur · {real.filter((p) => p.kind === 'bentrok').length} bentrok · {real.filter((p) => p.kind === 'nonstop').length} nonstop</span></div>
        <div className="kpi"><span className="label">Slot terisi</span><span className="value">{days.length * 12 - empty} / {days.length * 12}</span></div>
        <div className="kpi"><span className="label">Host aktif</span><span className="value">{hostCodes.length}</span></div>
      </section>
      <nav className="seg" aria-label="Tampilan jadwal">{TABS.map(([k, l]) => <Link key={k} href={qs(k)} aria-current={tab === k ? 'true' : undefined}>{l}{k === 'usulan' && real.length ? ` (${real.length})` : ''}</Link>)}</nav>
      {body}
    </>
  );
}
