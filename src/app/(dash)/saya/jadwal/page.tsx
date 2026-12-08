import Link from 'next/link';
import { requireHost } from '@/lib/access';
import { ErrorPanel } from '@/components/page-head';
import { todayWib } from '@/lib/filters';
import { bulanLabel, hariTanggal, loadMyMonth, monthParam, platformName, shiftMonth } from '../_lib';
import { PreviewBanner } from '../preview';

const WD = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];

export default async function SayaJadwal({ searchParams }: PageProps<'/saya/jadwal'>) {
  const sp = await searchParams;
  const { host, preview } = await requireHost(sp);
  const month = monthParam(sp);
  let d;
  try { d = await loadMyMonth(host, month); } catch (e) { return <ErrorPanel error={e} />; }
  const href = (m: string) => `/saya/jadwal?${new URLSearchParams({ ...(preview ? { sebagai: host } : {}), bulan: m })}`;
  const [y, mo] = month.split('-').map(Number);
  const n = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  const lead = (new Date(Date.UTC(y, mo - 1, 1)).getUTCDay() + 6) % 7;
  const cells: (string | null)[] = [...Array(lead).fill(null), ...Array.from({ length: n }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)];
  while (cells.length % 7) cells.push(null);
  const today = todayWib();
  const hours = d.shifts.reduce((s, x) => s + (x.endAt.getTime() - x.startAt.getTime()) / 3600e3, 0);
  return (
    <>
      {preview ? <PreviewBanner host={host} /> : null}
      <div className="page-head"><div className="stack" style={{ gap: 4 }}>
        <h1>Jadwal Saya</h1>
        <p className="muted">{d.shifts.length} shift · {Math.round(hours)} jam live · {d.leaves.length} hari libur/cuti{d.target ? ` · target ${d.target} sesi` : ''}</p>
      </div></div>
      <div className="row" style={{ gap: 8 }}>
        <Link className="btn ghost" href={href(shiftMonth(month, -1))}>‹ Bulan lalu</Link>
        <b style={{ minWidth: 140, textAlign: 'center' }}>{bulanLabel(month)}</b>
        <Link className="btn ghost" href={href(shiftMonth(month, 1))}>Bulan depan ›</Link>
      </div>
      <div className="dcal">
        <div className="dcal-grid">
          {WD.map((w, i) => <div key={w} className={`dcal-wd${i >= 5 ? ' we' : ''}`}>{w}</div>)}
          {cells.map((day, i) => {
            if (!day) return <div key={i} className={`dcal-d out${i % 7 >= 5 ? ' we' : ''}`} />;
            const mine = d.shifts.filter((s) => s.date === day);
            const off = d.leaves.find((l) => l.date === day);
            return (
              <div key={day} className={`dcal-d${i % 7 >= 5 ? ' we' : ''}${day === today ? ' today' : ''}`} style={{ minHeight: 96 }}>
                <span className="dcal-top"><span className="dcal-n">{Number(day.slice(8))}</span></span>
                {off ? <span className="dcal-p manual">{off.kind}</span> : null}
                <span className="dcal-sec">
                  {mine.map((s) => <span key={s.slot} className={`dcal-s ${s.platform}`} title={s.note ?? undefined}><i>{s.start}</i>{platformName(s.platform)}{s.note ? ' ✎' : ''}</span>)}
                </span>
              </div>
            );
          })}
        </div>
      </div>
      <section className="panel stack">
        <h2>Daftar shift {bulanLabel(month)}</h2>
        {d.shifts.length ? (
          <ul className="portal-list">
            {d.shifts.map((s) => <li key={`${s.date}${s.slot}`}><b>{hariTanggal(s.date)}</b><span className={`tag ${s.platform === 'shopee' ? 'shopee' : 'tiktok_shop'}`}>{platformName(s.platform)}</span><span>{s.start}–{s.end}</span>{s.note ? <span className="small muted">✎ {s.note}</span> : null}</li>)}
          </ul>
        ) : <p className="small muted">Belum ada shift di bulan ini.</p>}
        {d.leaves.length ? <p className="small"><b>Libur/cuti:</b> {d.leaves.map((l) => `${hariTanggal(l.date)} (${l.kind})`).join(' · ')}</p> : null}
      </section>
    </>
  );
}
