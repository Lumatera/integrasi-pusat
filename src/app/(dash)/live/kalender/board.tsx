'use client';

import { useEffect, useState } from 'react';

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
  const slotSet = new Set(slots.map((s) => s.slot_no));
  const tt = [...slots].filter((s) => s.platform === 'tiktok').sort((a, b) => a.start.localeCompare(b.start));
  const sp = [...slots].filter((s) => s.platform === 'shopee').sort((a, b) => a.start.localeCompare(b.start));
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

  const hostLine = (d: string, list: BSlot[], ses: BSession[], prob: BProblem[]) => list.map((s) => {
    const a = ses.find((x) => x.slot === s.slot_no); const bad = prob.some((x) => x.slot === s.slot_no);
    return <span key={s.slot_no} className={`cal-h1 ${s.platform}${bad ? ' bad' : ''}${a ? '' : ' none'}`}><i>{s.start.slice(0, 2)}</i>{a ? (a.host === 'PART_TIME' ? 'PT' : a.host) : '—'}</span>;
  });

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
            <div key={month} className="stack" style={{ gap: 6 }}>
              <h3>{BULAN[m - 1]} {y}</h3>
              <div className="cal cal-big">
                {WD.map((w) => <div key={w} className="cal-h">{w}</div>)}
                {cells.map((d, i) => {
                  if (!d) return <div key={i} className="cal-d empty" />;
                  const pr = promosOn(d); const man = manualOn(d);
                  const shown = [...pr.filter((p) => p.is_live), ...pr.filter((p) => !p.is_live && wib(p.start_at) === d)].slice(0, 2);
                  const ses = sessOn(d); const prob = probOn(d); const lv = leavesOn(d);
                  return (
                    <button key={d} type="button" className={`cal-d pick${d === today ? ' today' : ''}${d === day ? ' sel' : ''}`} onClick={() => setDay(d)} aria-haspopup="dialog">
                      <span className="cal-n">{Number(d.slice(8))}{prob.length ? <b className="cal-warn"> ⚠ {prob.length}</b> : null}</span>
                      {sched ? (
                        <span className="cal-hosts">
                          <span className="cal-col">{hostLine(d, tt, ses, prob)}</span>
                          <span className="cal-col">{hostLine(d, sp, ses, prob)}</span>
                        </span>
                      ) : <span className="cal-more">Jadwal belum diisi</span>}
                      {lv.length ? <span className="cal-lv">Libur: {lv.map((l) => hl(l.host_code)).join(', ')}</span> : null}
                      <span className="cal-promos">
                        {man.slice(0, 2).map((c) => <span key={`m${c.id}`} className="cal-e manual">{c.name}</span>)}
                        {shown.map((p) => <span key={`${p.platform}${p.kind}${p.promo_id}`} className={`cal-e ${p.platform}${p.is_live ? ' live' : ''}`}>{p.is_live ? 'LIVE · ' : ''}{p.name ?? KIND[p.kind]}</span>)}
                        {pr.length > shown.length ? <span className="cal-more">+{pr.length - shown.length} promo</span> : null}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
        <p className="small muted">Atas: jadwal host per jam (kiri TikTok, kanan Shopee; PT = part time, merah = bermasalah, — = kosong). Bawah: campaign manual (ungu), promo terkait live (garis tebal), dan promo yang mulai hari itu (oranye = Shopee, hijau tosca = TikTok). Klik tanggal untuk detail lengkap.</p>
      </div>

      {day ? (() => {
        const dPromos = [...promosOn(day)].sort((a, b) => Number(b.is_live) - Number(a.is_live) || a.start_at.localeCompare(b.start_at));
        const dManual = manualOn(day); const dSess = sessOn(day); const dLeaves = leavesOn(day); const dProb = probOn(day);
        const hasSched = scheduleMonths.includes(day.slice(0, 7));
        return (
          <div className="cal-pop-bg" onClick={() => setDay(null)}>
            <div className="cal-pop panel" role="dialog" aria-modal="true" aria-label={`Detail ${fmtDay(day)}`} onClick={(e) => e.stopPropagation()}>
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
                  {!hasSched ? <p className="small muted">Jadwal bulan ini belum diisi. Isi lewat bagian Jadwal host di bawah kalender.</p> : (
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
