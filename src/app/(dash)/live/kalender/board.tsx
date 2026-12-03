'use client';

import { useState } from 'react';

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

// Satu kalender untuk promo dan sesi live. Klik tanggal untuk melihat detailnya.
export function CalendarBoard({ months, promos, manual, slots, sessions, leaves, problems, initialDay, today, scheduleMonths }: {
  months: string[]; promos: BPromo[]; manual: BManual[]; slots: BSlot[]; sessions: BSession[]; leaves: BLeave[]; problems: BProblem[];
  initialDay: string; today: string; scheduleMonths: string[];
}) {
  const [day, setDay] = useState(initialDay);
  const [tab, setTab] = useState<'promo' | 'sesi'>('promo');
  const slotSet = new Set(slots.map((s) => s.slot_no));
  const promosOn = (d: string) => promos.filter((p) => wib(p.start_at) <= d && wib(p.end_at) >= d);
  const manualOn = (d: string) => manual.filter((c) => c.start_date <= d && c.end_date >= d && c.status !== 'batal');
  const sessOn = (d: string) => sessions.filter((s) => s.date === d && slotSet.has(s.slot));
  const leavesOn = (d: string) => leaves.filter((l) => l.date === d);
  const probOn = (d: string) => problems.filter((p) => p.date === d && slotSet.has(p.slot));

  const dPromos = promosOn(day); const dManual = manualOn(day); const dSess = sessOn(day); const dLeaves = leavesOn(day); const dProb = probOn(day);
  const hasSched = scheduleMonths.includes(day.slice(0, 7));
  const timeline = [...slots].sort((a, b) => a.start.localeCompare(b.start) || a.platform.localeCompare(b.platform));

  return (
    <div className="cal-board">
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
              <div className="cal">
                {WD.map((w) => <div key={w} className="cal-h">{w}</div>)}
                {cells.map((d, i) => {
                  if (!d) return <div key={i} className="cal-d empty" />;
                  const pr = promosOn(d); const man = manualOn(d);
                  const live = pr.filter((p) => p.is_live);
                  const shown = [...live, ...pr.filter((p) => !p.is_live && wib(p.start_at) === d)].slice(0, 3);
                  const ns = sessOn(d).length; const np = probOn(d).length; const lv = leavesOn(d);
                  return (
                    <button key={d} type="button" className={`cal-d pick${d === day ? ' sel' : ''}${d === today ? ' today' : ''}`} aria-pressed={d === day} onClick={() => setDay(d)}>
                      <span className="cal-n">{Number(d.slice(8))}</span>
                      {man.slice(0, 2).map((c) => <span key={`m${c.id}`} className="cal-e manual">{c.name}</span>)}
                      {shown.map((p) => <span key={`${p.platform}${p.kind}${p.promo_id}`} className={`cal-e ${p.platform}${p.is_live ? ' live' : ''}`}>{p.is_live ? 'LIVE · ' : ''}{p.name ?? KIND[p.kind]}</span>)}
                      {pr.length > shown.length ? <span className="cal-more">+{pr.length - shown.length} promo</span> : null}
                      {sched ? (
                        <span className={`cal-s${np ? ' warn' : ns < slotSet.size ? ' gap' : ''}`}>
                          {ns}/{slotSet.size} sesi{np ? ` · ⚠ ${np}` : ''}{lv.length ? ` · libur ${lv.map((l) => hl(l.host_code)).join(', ')}` : ''}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
        <p className="small muted">Ungu = campaign manual · garis tebal = promo terkait live · oranye = Shopee · hijau tosca = TikTok. Baris bawah tiap tanggal = sesi live terisi dari total slot (⚠ = ada masalah jadwal). Klik tanggal untuk melihat detail.</p>
      </div>

      <aside className="panel stack cal-detail" aria-live="polite">
        <div className="stack" style={{ gap: 2 }}>
          <h2>{fmtDay(day)}</h2>
          <p className="small muted">{dManual.length + dPromos.length} promo/campaign · {hasSched ? `${dSess.length}/${slotSet.size} sesi live` : 'jadwal sesi belum diisi'}</p>
        </div>
        <div className="seg" role="tablist" aria-label="Detail tanggal">
          <button type="button" role="tab" aria-pressed={tab === 'promo'} aria-selected={tab === 'promo'} onClick={() => setTab('promo')}>Promo ({dManual.length + dPromos.length})</button>
          <button type="button" role="tab" aria-pressed={tab === 'sesi'} aria-selected={tab === 'sesi'} onClick={() => setTab('sesi')}>Sesi ({dSess.length}){dProb.length ? ` ⚠ ${dProb.length}` : ''}</button>
        </div>
        {tab === 'promo' ? (
          <div className="stack" style={{ gap: 8 }}>
            {dManual.length === 0 && dPromos.length === 0 ? <p className="small muted">Tidak ada promo atau campaign di tanggal ini.</p> : null}
            {dManual.map((c) => (
              <div key={`m${c.id}`} className="cal-item manual">
                <b>{c.name}</b>
                <span className="small muted">Campaign manual · {MP[c.marketplace] ?? c.marketplace}{c.kind ? ` · ${c.kind}` : ''} · {c.status}</span>
                {c.note ? <span className="small">{c.note}</span> : null}
              </div>
            ))}
            {[...dPromos].sort((a, b) => Number(b.is_live) - Number(a.is_live) || a.start_at.localeCompare(b.start_at)).map((p) => (
              <div key={`${p.platform}${p.kind}${p.promo_id}`} className={`cal-item ${p.platform}`}>
                <b>{p.is_live ? <span className="tag">LIVE</span> : null} {p.name ?? KIND[p.kind] ?? p.kind}</b>
                <span className="small muted">{p.platform === 'tiktok' ? 'TikTok' : 'Shopee'} · {KIND[p.kind] ?? p.kind}{p.status ? ` · ${p.status}` : ''}</span>
                <span className="small">{promoRange(p)}</span>
              </div>
            ))}
          </div>
        ) : !hasSched ? (
          <p className="small muted">Jadwal sesi bulan ini belum diisi. Isi lewat bagian Jadwal host di bawah.</p>
        ) : (
          <div className="stack" style={{ gap: 8 }}>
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
                          {pb.map((x) => <span key={x.kind} className="small" style={{ display: 'block', color: 'var(--neg)' }}>⚠ {PROB[x.kind] ?? x.kind}</span>)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {dLeaves.length ? (
              <div className="stack" style={{ gap: 2 }}>
                <h3>Libur / cuti</h3>
                {dLeaves.map((l) => <span key={l.host_code} className="small"><b>{hl(l.host_code)}</b> · {l.kind}{l.note ? ` · ${l.note}` : ''}</span>)}
              </div>
            ) : null}
            {dProb.length ? (
              <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>{dProb.map((p) => <li key={`${p.slot}${p.kind}`}>{p.text}</li>)}</ul>
            ) : null}
          </div>
        )}
      </aside>
    </div>
  );
}
