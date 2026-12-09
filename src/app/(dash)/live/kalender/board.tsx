'use client';

import { useEffect, useRef, useState } from 'react';
import { useDialogFocus } from '@/components/use-dialog-focus';

export interface BPromo { platform: string; kind: string; promo_id: string; name: string | null; start_at: string; end_at: string; status: string | null; is_live: boolean }
export interface BManual { id: number | string; name: string; marketplace: string; kind: string | null; start_date: string; end_date: string; status: string; note: string | null }
export interface BSlot { slot_no: number; platform: string; start: string; end: string }
export interface BSession { date: string; slot: number; host: string }
export interface BLeave { date: string; host_code: string; kind: string; note: string | null }
export interface BProblem { date: string; slot: number; kind: string; text: string }

const KIND: Record<string, string> = { discount: 'Diskon', flash_sale: 'Flash sale', voucher: 'Voucher', bundle: 'Bundle', add_on: 'Add-on', activity: 'Promosi', coupon: 'Kupon' };
const MP: Record<string, string> = { tiktok: 'TikTok', shopee: 'Shopee', semua: 'Semua' };
const WD = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const PROB: Record<string, string> = { libur: 'Host libur', bentrok: 'Bentrok jam', nonstop: '8 jam nonstop' };
const wib = (iso: string) => new Date(new Date(iso).getTime() + 7 * 3600e3).toISOString().slice(0, 10);
const wibTime = (iso: string) => new Date(new Date(iso).getTime() + 7 * 3600e3).toISOString().slice(11, 16);
const hl = (h: string | null | undefined) => (h === 'PART_TIME' ? 'PART TIME' : h ?? '');
const fmtDay = (d: string) => {
  const dt = new Date(`${d}T00:00:00Z`);
  return `${['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'][dt.getUTCDay()]}, ${dt.getUTCDate()} ${BULAN[dt.getUTCMonth()]} ${dt.getUTCFullYear()}`;
};
const promoRange = (p: BPromo) => {
  const s = wib(p.start_at); const e = wib(p.end_at);
  const d = (x: string) => `${Number(x.slice(8))}/${Number(x.slice(5, 7))}`;
  return s === e ? `${d(s)} ${wibTime(p.start_at)}–${wibTime(p.end_at)}` : `${d(s)} ${wibTime(p.start_at)} – ${d(e)} ${wibTime(p.end_at)}`;
};

// Kalender promo + jadwal host. Tiap tanggal: jadwal host (atas) dan promo (bawah). Klik tanggal untuk kartu detail.
export function CalendarBoard({ months, promos, manual, slots, sessions, leaves, problems, today, scheduleMonths }: {
  months: string[]; promos: BPromo[]; manual: BManual[]; slots: BSlot[]; sessions: BSession[]; leaves: BLeave[]; problems: BProblem[];
  initialDay?: string; today: string; scheduleMonths: string[];
}) {
  const [day, setDay] = useState<string | null>(null);
  const dlg = useRef<HTMLDivElement>(null);
  useDialogFocus(day != null, dlg, true);
  const slotSet = new Set(slots.map((s) => s.slot_no));
  const timeline = [...slots].sort((a, b) => a.start.localeCompare(b.start) || a.platform.localeCompare(b.platform));
  const promosOn = (d: string) => promos.filter((p) => wib(p.start_at) <= d && wib(p.end_at) >= d);
  const manualOn = (d: string) => manual.filter((c) => c.start_date <= d && c.end_date >= d && c.status !== 'batal');
  const sessOn = (d: string) => sessions.filter((s) => s.date === d && slotSet.has(s.slot));
  const leavesOn = (d: string) => leaves.filter((l) => l.date === d);
  const probOn = (d: string) => problems.filter((p) => p.date === d && slotSet.has(p.slot));

  useEffect(() => {
    if (!day) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setDay(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [day]);

  const timeOf = (slot: number) => slots.find((x) => x.slot_no === slot)?.start ?? '99';
  const platOf = (slot: number) => slots.find((x) => x.slot_no === slot)?.platform ?? '';

  return (
    <>
      <div className="stack">
        {months.map((month) => {
          const [y, m] = month.split('-').map(Number);
          const n = new Date(Date.UTC(y, m, 0)).getUTCDate();
          const lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
          const cells: (string | null)[] = [...Array(lead).fill(null), ...Array.from({ length: n }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)];
          while (cells.length % 7) cells.push(null);
          const sched = scheduleMonths.includes(month);
          return (
            <div key={month} className="dcal">
              <div className="dcal-title"><h3>{BULAN[m - 1]} {y}</h3>{!sched ? <span className="small muted">Jadwal host bulan ini belum diisi</span> : null}</div>
              <div className="dcal-grid">
                {WD.map((w, i) => <div key={w} className={`dcal-wd${i >= 5 ? ' we' : ''}`}>{w}</div>)}
                {cells.map((d, i) => {
                  if (!d) return <div key={i} className={`dcal-d out${i % 7 >= 5 ? ' we' : ''}`} />;
                  // 2 sesi paling awal (urut jam mulai). Promo: campaign manual, promo LIVE, promo yang mulai hari itu, lalu promo terbaru
                  const ses = [...sessOn(d)].sort((a, b) => timeOf(a.slot).localeCompare(timeOf(b.slot)));
                  const items = [
                    ...manualOn(d).map((c) => ({ key: `m${c.id}`, cls: 'manual', label: c.name, rank: 0, t: 0 })),
                    ...promosOn(d).map((p) => {
                      const startsToday = wib(p.start_at) === d;
                      return { key: `${p.platform}${p.kind}${p.promo_id}`, cls: `${p.platform}${p.is_live ? ' live' : ''}`, label: `${p.is_live ? 'LIVE · ' : ''}${p.name ?? KIND[p.kind] ?? p.kind}`,
                        rank: p.is_live ? 1 : startsToday ? 2 : 3, t: startsToday || p.is_live ? Date.parse(p.start_at) : -Date.parse(p.start_at) };
                    }),
                  ].sort((a, b) => a.rank - b.rank || a.t - b.t);
                  const prob = probOn(d);
                  return (
                    <button key={d} type="button" className={`dcal-d${i % 7 >= 5 ? ' we' : ''}${d === today ? ' today' : ''}${d === day ? ' sel' : ''}`} onClick={() => setDay(d)} aria-haspopup="dialog" aria-label={`${fmtDay(d)}: ${ses.length} sesi, ${items.length} promo${prob.length ? `, ${prob.length} masalah jadwal` : ''}`}>
                      <span className="dcal-top">
                        <span className="dcal-n">{Number(d.slice(8))}</span>
                        {prob.length ? <span className="dcal-warn" title={`${prob.length} masalah jadwal`}>⚠ {prob.length}</span> : null}
                      </span>
                      <span className="dcal-sec">
                        {ses.slice(0, 2).map((a) => (
                          <span key={a.slot} className={`dcal-s ${platOf(a.slot)}${prob.some((x) => x.slot === a.slot) ? ' bad' : ''}`}><i>{timeOf(a.slot).slice(0, 5)}</i>{hl(a.host)}</span>
                        ))}
                        {ses.length > 2 ? <span className="dcal-more">+{ses.length - 2} sesi</span> : null}
                      </span>
                      <span className="dcal-sec">
                        {items.slice(0, 2).map((it) => <span key={it.key} className={`dcal-p ${it.cls}`}>{it.label}</span>)}
                        {items.length > 2 ? <span className="dcal-more">+{items.length - 2} promo</span> : null}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
        <p className="small muted">Tiap tanggal: 2 sesi host paling awal (titik hijau tosca = TikTok, oranye = Shopee, merah = bermasalah) dan 2 promo teratas: campaign manual (ungu), promo LIVE, promo yang mulai hari itu, lalu promo terbaru. Klik tanggal untuk melihat semua sesi dan promo.</p>
      </div>

      {day ? (() => {
        const dPromos = [...promosOn(day)].sort((a, b) => Number(b.is_live) - Number(a.is_live) || a.start_at.localeCompare(b.start_at));
        const dManual = manualOn(day); const dSess = sessOn(day); const dLeaves = leavesOn(day); const dProb = probOn(day);
        const hasSched = scheduleMonths.includes(day.slice(0, 7));
        return (
          <div className="cal-pop-bg" onClick={() => setDay(null)}>
            <div ref={dlg} className="cal-pop panel" role="dialog" aria-modal="true" aria-label={`Detail ${fmtDay(day)}`} onClick={(e) => e.stopPropagation()}>
              <div className="cal-pop-head">
                <div>
                  <h2>{fmtDay(day)}</h2>
                  <p className="small muted">{hasSched ? `${dSess.length}/${slotSet.size} sesi live` : 'Jadwal sesi belum diisi'} · {dManual.length + dPromos.length} promo/campaign{dProb.length ? ` · ⚠ ${dProb.length} masalah jadwal` : ''}</p>
                </div>
                <button type="button" className="btn" onClick={() => setDay(null)} autoFocus aria-label="Tutup">Tutup</button>
              </div>
              <div className="cal-pop-body">
                <section className="stack" style={{ gap: 8 }}>
                  <h3>Sesi host</h3>
                  {!hasSched ? <p className="small muted">Jadwal bulan ini belum diisi. Isi lewat tab Jadwal host.</p> : (
                    <div className="table-wrap">
                      <table className="t">
                        <thead><tr><th>Jam</th><th>Akun</th><th>Host</th></tr></thead>
                        <tbody>
                          {timeline.map((s) => {
                            const a = dSess.find((x) => x.slot === s.slot_no);
                            const pb = dProb.filter((x) => x.slot === s.slot_no);
                            return (
                              <tr key={s.slot_no}>
                                <td className="nowrap">{s.start.slice(0, 5)}–{s.end.slice(0, 5)}</td>
                                <td>{s.platform === 'tiktok' ? 'TikTok' : 'Shopee'}</td>
                                <td>{a ? <b>{hl(a.host)}</b> : <span className="muted">kosong</span>}
                                  {pb.map((x) => <span key={x.kind} className="small" style={{ display: 'block', color: 'var(--neg)' }}>⚠ {PROB[x.kind] ?? x.kind}</span>)}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                  {dLeaves.length ? <p className="small"><b>Libur/cuti:</b> {dLeaves.map((l) => `${hl(l.host_code)} (${l.kind}${l.note ? `, ${l.note}` : ''})`).join(' · ')}</p> : null}
                  {dProb.length ? <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>{dProb.map((p) => <li key={`${p.slot}${p.kind}`}>{p.text}</li>)}</ul> : null}
                </section>
                <section className="stack" style={{ gap: 8 }}>
                  <h3>Promo ({dManual.length + dPromos.length})</h3>
                  {dManual.length === 0 && dPromos.length === 0 ? <p className="small muted">Tidak ada promo atau campaign di tanggal ini.</p> : null}
                  {dManual.map((c) => (
                    <div key={`m${c.id}`} className="cal-item manual">
                      <b>{c.name}</b>
                      <span className="small muted">Campaign manual · {MP[c.marketplace] ?? c.marketplace}{c.kind ? ` · ${c.kind}` : ''} · {c.status}</span>
                      {c.note ? <span className="small">{c.note}</span> : null}
                    </div>
                  ))}
                  {dPromos.map((p) => (
                    <div key={`${p.platform}${p.kind}${p.promo_id}`} className={`cal-item ${p.platform}`}>
                      <b>{p.is_live ? <span className="tag">LIVE</span> : null} {p.name ?? KIND[p.kind] ?? p.kind}</b>
                      <span className="small muted">{p.platform === 'tiktok' ? 'TikTok' : 'Shopee'} · {KIND[p.kind] ?? p.kind}{p.status ? ` · ${p.status}` : ''} · {promoRange(p)}</span>
                    </div>
                  ))}
                </section>
              </div>
            </div>
          </div>
        );
      })() : null}
    </>
  );
}
