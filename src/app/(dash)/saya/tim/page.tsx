import Link from 'next/link';
import { requireHost } from '@/lib/access';
import { ErrorPanel } from '@/components/page-head';
import { rpc } from '@/lib/db';
import { todayWib, validIso } from '@/lib/filters';
import type { Assign, Leave, SHost, Slot } from '@/lib/live-schedule';
import { addDays, publishedWeeks, weekStartOf } from '@/lib/live-week';
import { hariTanggal, platformName } from '../_lib';
import { PreviewBanner } from '../preview';

// Jadwal semua host dalam satu minggu (permintaan Tommy 14 Des 2026): saat ada yang sakit atau mau tukar shift,
// host bisa melihat siapa yang sedang renggang. Hanya minggu yang sudah diterbitkan leader yang terlihat.
// Alasan libur (sakit/cuti/libur) tidak ditampilkan ke host lain; cukup "libur/cuti".

type Sched = { slots: Slot[]; hosts: SHost[]; schedule: Assign[]; leaves: Leave[] };
const PLACEHOLDER = 'PART_TIME';
const ISO = { test: (v: string) => validIso(v) };
const HARI = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
const shortDay = (d: string) => `${HARI[new Date(`${d}T00:00:00Z`).getUTCDay()]} ${Number(d.slice(8))}`;
const hours = (s: Slot) => { const a = Number(s.start_time.slice(0, 2)); const b = Number(s.end_time.slice(0, 2)); return ((b - a + 24) % 24) || 24; };

export default async function SayaTim({ searchParams }: PageProps<'/saya/tim'>) {
  const sp = await searchParams;
  const { host, preview } = await requireHost(sp);
  const today = todayWib();
  const week = weekStartOf(typeof sp.minggu === 'string' && ISO.test(sp.minggu) ? sp.minggu : today);
  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i));
  const href = (w: string) => `/saya/tim?${new URLSearchParams({ ...(preview ? { sebagai: host } : {}), minggu: w })}`;
  let data: Sched; let published: boolean;
  try {
    // Satu minggu bisa melewati dua bulan; jadwal dimuat per bulan
    const months = [...new Set(days.map((d) => d.slice(0, 7)))];
    const [res, pub] = await Promise.all([
      Promise.all(months.map((m) => rpc<Sched>('dash_live_schedule', { p_month: `${m}-01` }))),
      publishedWeeks(week, week),
    ]);
    data = { slots: res[0].slots, hosts: res[0].hosts, schedule: res.flatMap((r) => r.schedule), leaves: res.flatMap((r) => r.leaves) };
    published = pub.has(week);
  } catch (e) { return <ErrorPanel error={e} />; }

  const slots = [...data.slots].sort((a, b) => a.start_time.localeCompare(b.start_time) || a.platform.localeCompare(b.platform));
  const slotBy = new Map(slots.map((s) => [s.slot_no, s]));
  const name = new Map(data.hosts.map((h) => [h.code, h.zoom_name || h.code]));
  const inWeek = new Set(days);
  const sched = published ? data.schedule.filter((a) => inWeek.has(a.date)) : [];
  const leaves = published ? data.leaves.filter((l) => inWeek.has(l.date)) : [];
  const cell = new Map<string, string[]>();
  for (const a of sched) { const k = `${a.date}|${a.slot}`; cell.set(k, [...(cell.get(k) ?? []), a.host]); }
  const active = data.hosts.filter((h) => h.active && h.code !== PLACEHOLDER);
  // Beban per host minggu ini: jumlah shift & jam, urut dari yang paling renggang
  const load = active.map((h) => {
    const mine = sched.filter((a) => a.host === h.code);
    return { code: h.code, shifts: mine.length, jam: mine.reduce((s, a) => s + (slotBy.get(a.slot) ? hours(slotBy.get(a.slot)!) : 0), 0), off: leaves.filter((l) => l.host_code === h.code).length };
  }).sort((a, b) => a.jam - b.jam || a.shifts - b.shifts || a.code.localeCompare(b.code));
  const label = (code: string) => (code === PLACEHOLDER ? 'Part time' : name.get(code) ?? code);

  return (
    <>
      {preview ? <PreviewBanner host={host} /> : null}
      <div className="page-head"><div className="stack" style={{ gap: 4 }}>
        <h1>Jadwal Tim</h1>
        <p className="muted">Jadwal semua host minggu ini. Pakai untuk mencari teman yang renggang saat mau minta digantikan atau tukar shift, lalu ajukan lewat <Link href={preview ? `/saya/tukar?sebagai=${host}` : '/saya/tukar'}>Tukar Shift</Link>.</p>
      </div></div>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <Link className="btn ghost" href={href(addDays(week, -7))}>‹ Minggu lalu</Link>
        <b style={{ minWidth: 200, textAlign: 'center' }}>{hariTanggal(days[0])} – {hariTanggal(days[6])}</b>
        <Link className="btn ghost" href={href(addDays(week, 7))}>Minggu depan ›</Link>
        {week !== weekStartOf(today) ? <Link className="btn ghost" href={href(today)}>Minggu ini</Link> : null}
      </div>

      {!published ? (
        <div className="notice" role="status">Jadwal minggu ini belum diterbitkan leader. Coba lagi nanti atau lihat minggu lain.</div>
      ) : (
        <>
          <section className="panel stack">
            <h2>Shift per hari</h2>
            <p className="small muted">Nama kamu ditebalkan. Geser ke samping di layar kecil.</p>
            <div style={{ overflowX: 'auto' }}>
              <table className="t">
                <caption className="sr-only">Jadwal host per slot dan hari</caption>
                <thead><tr><th scope="col">Slot</th>{days.map((d) => <th key={d} scope="col" className={d === today ? 'pos' : undefined}>{shortDay(d)}</th>)}</tr></thead>
                <tbody>
                  {slots.map((s) => (
                    <tr key={s.slot_no}>
                      <th scope="row" style={{ whiteSpace: 'nowrap' }}><span className={`tag ${s.platform === 'shopee' ? 'shopee' : 'tiktok_shop'}`}>{platformName(s.platform)}</span> {s.start_time.slice(0, 5)}–{s.end_time.slice(0, 5)}</th>
                      {days.map((d) => {
                        const hs = cell.get(`${d}|${s.slot_no}`) ?? [];
                        return (
                          <td key={d} className="small">
                            {hs.length ? hs.map((h, i) => <span key={h}>{i ? ', ' : ''}{h === host ? <b>{label(h)}</b> : label(h)}</span>) : <span className="muted">–</span>}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="panel stack">
            <h2>Siapa yang kosong</h2>
            <p className="small muted">Host aktif tanpa shift dan tidak sedang libur/cuti di hari itu: kandidat untuk menggantikan.</p>
            <ul className="portal-list">
              {days.map((d) => {
                const busy = new Set(sched.filter((a) => a.date === d).map((a) => a.host));
                const off = leaves.filter((l) => l.date === d).map((l) => l.host_code);
                const free = active.filter((h) => !busy.has(h.code) && !off.includes(h.code)).map((h) => h.code);
                return (
                  <li key={d}>
                    <b>{hariTanggal(d)}</b>
                    <span className="small">{free.length ? free.map(label).join(', ') : 'semua host terjadwal atau libur'}</span>
                    {off.length ? <span className="small muted">Libur/cuti: {off.map(label).join(', ')}</span> : null}
                  </li>
                );
              })}
            </ul>
          </section>

          <section className="panel stack">
            <h2>Beban minggu ini</h2>
            <p className="small muted">Diurutkan dari jam live paling sedikit, jadi yang paling atas paling renggang.</p>
            <div style={{ overflowX: 'auto' }}>
              <table className="t">
                <thead><tr><th scope="col">Host</th><th scope="col" className="num">Shift</th><th scope="col" className="num">Jam live</th><th scope="col" className="num">Hari libur/cuti</th></tr></thead>
                <tbody>
                  {load.map((r) => (
                    <tr key={r.code}>
                      <td>{r.code === host ? <b>{label(r.code)} (kamu)</b> : label(r.code)}</td>
                      <td className="num">{r.shifts}</td><td className="num">{r.jam}</td><td className="num">{r.off}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </>
  );
}
