'use client';

import { useState, useTransition } from 'react';
import { setSlot } from './actions';

export interface Cell { date: string; slot: number; host: string | null; flags: string[]; note: string }

// Grid jadwal: 1 baris = 1 hari, 1 kotak = 1 sesi 4 jam. Leader bisa memilih host langsung dari dropdown.
export function ScheduleGrid({ days, slots, cells, hosts, canEdit, colors }: {
  days: { date: string; label: string; weekday: string; status: string; issues: string }[];
  slots: { slot_no: number; label: string; platform: string }[];
  cells: Record<string, Cell>; hosts: string[]; canEdit: boolean; colors: Record<string, string>;
}) {
  const [local, setLocal] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const change = (date: string, slot: number, host: string) => {
    setLocal((x) => ({ ...x, [`${date}|${slot}`]: host }));
    start(async () => {
      const r = await setSlot(date, slot, host);
      setMsg(r.error ?? null);
      // Gagal simpan: kembalikan sel ke nilai server supaya tidak menampilkan host yang tidak tersimpan
      if (r.error) setLocal((x) => { const n = { ...x }; delete n[`${date}|${slot}`]; return n; });
    });
  };
  return (
    <div className="stack" style={{ gap: 6 }}>
      {msg ? <span className="small neg" role="alert">{msg}</span> : null}
      <span className="small muted" role="status">{pending ? 'Menyimpan…' : ''}</span>
      <div className="table-wrap">
        <table className="t sched">
          <thead>
            <tr><th>Tanggal</th>{slots.map((s) => <th key={s.slot_no} className={s.platform}>{s.platform === 'tiktok' ? 'TikTok' : 'Shopee'}<br />{s.label}</th>)}<th>Status</th></tr>
          </thead>
          <tbody>
            {days.map((d) => (
              <tr key={d.date}>
                <td className="nowrap"><b>{d.label}</b> <span className="muted small">{d.weekday}</span></td>
                {slots.map((s) => {
                  const c = cells[`${d.date}|${s.slot_no}`];
                  const val = local[`${d.date}|${s.slot_no}`] ?? c?.host ?? '';
                  const flag = c?.flags.includes('libur') ? 'libur' : c?.flags.includes('bentrok') ? 'bentrok' : c?.flags.includes('nonstop') ? 'nonstop' : !val ? 'kosong' : '';
                  return (
                    <td key={s.slot_no} className={`cell ${flag}`} title={c?.note || undefined} style={!flag && val ? { background: colors[val] } : undefined}>
                      {canEdit ? (
                        <select value={val} onChange={(e) => change(d.date, s.slot_no, e.target.value)} aria-label={`${d.label} ${s.label}${flag && flag !== 'kosong' ? `, ${flag}` : ''}`}>
                          <option value="">—</option>
                          {hosts.map((h) => <option key={h} value={h}>{h === 'PART_TIME' ? 'PART TIME' : h}</option>)}
                        </select>
                      ) : (val === 'PART_TIME' ? 'PART TIME' : val || '—')}
                      {flag && flag !== 'kosong' ? <span className="cell-flag">⚠ {flag}</span> : null}
                    </td>
                  );
                })}
                <td className="nowrap small" title={d.issues || undefined}>{d.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
