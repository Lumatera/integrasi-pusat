'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { useDialogFocus } from '@/components/use-dialog-focus';
import { useRouter } from 'next/navigation';
import { applyPatternAction, changeSlotAction, clearWeekAction, deleteTemplateAction, publishWeekAction, restoreShiftsAction, saveTemplateAction, setLeaveAction, setShiftNoteAction, setSlot } from './actions';

export interface WSlot { slot_no: number; platform: string; start: string; end: string }
export interface WHost { group: string; code: string; label: string; target: number | null; monthCount: number; color: string }
export interface WeekProps {
  weekStart: string; days: string[]; prevHref: string; nextHref: string; todayHref: string; slots: WSlot[]; hosts: WHost[];
  assign: Record<string, string>; notes: Record<string, string>; leaves: Record<string, string>; published: boolean; publishedInfo: string | null;
  templates: { id: number; name: string; n: number }[]; canEdit: boolean; today: string;
}
type Pop = { kind: 'add' | 'chip' | 'empty' | 'leave'; date: string; host?: string; slot?: number; pos: React.CSSProperties } | null;

const HARI = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
const LEAVE_KINDS = ['Libur', 'Cuti', 'Izin', 'Sakit'];
const plat = (p: string) => (p === 'shopee' ? 'SP' : 'TT');
const addDays = (d: string, k: number) => new Date(Date.parse(`${d}T00:00:00Z`) + k * 86400e3).toISOString().slice(0, 10);
const mins = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };

// Posisi popover (fixed) yang selalu muat di layar: buka ke bawah tombol bila ruangnya cukup, kalau tidak buka ke atas.
// Tinggi maksimal mengikuti ruang yang tersisa, jadi seluruh pilihan bisa di-scroll di dalam popover.
const POP_W = 290, POP_GAP = 4, POP_MARGIN = 8, POP_IDEAL_H = 360;
function popPosition(r: DOMRect): React.CSSProperties {
  const vh = window.innerHeight, vw = window.innerWidth;
  const left = Math.max(POP_MARGIN, Math.min(r.left, vw - POP_W - POP_MARGIN));
  const below = vh - r.bottom - POP_GAP - POP_MARGIN;
  const above = r.top - POP_GAP - POP_MARGIN;
  if (below >= POP_IDEAL_H || below >= above) return { left, top: r.bottom + POP_GAP, maxHeight: Math.max(below, 120) };
  return { left, bottom: vh - r.top + POP_GAP, maxHeight: above };
}

// Kolom catatan shift (mis. "Backup SASAA"); tidak dikendalikan React supaya mengetik tidak memicu render ulang grid.
function NoteField({ inputRef, defaultValue = '' }: { inputRef: React.RefObject<HTMLInputElement | null>; defaultValue?: string }) {
  return (
    <label className="wk-note-field">
      <span className="small muted">Catatan (opsional)</span>
      <input ref={inputRef} defaultValue={defaultValue} maxLength={200} placeholder="mis. Backup SASAA" />
    </label>
  );
}

export function WeekEditor(p: WeekProps) {
  const router = useRouter();
  const [assign, setAssign] = useState(p.assign);
  const [pop, setPop] = useState<Pop>(null);
  const [msg, setMsg] = useState<{ ok?: string; error?: string } | null>(null);
  const [pending, start] = useTransition();
  const [tplName, setTplName] = useState('');
  const [undo, setUndo] = useState<{ week: string; id: number; n: number } | null>(null);
  const [drag, setDrag] = useState<{ date: string; slot: number } | null>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const noteRef = useRef<HTMLInputElement>(null);
  useDialogFocus(!!pop, popRef);
  // Sinkronkan saat props berubah (mis. setelah router.refresh) tanpa effect: diset saat render.
  const [prevAssign, setPrevAssign] = useState(p.assign);
  if (prevAssign !== p.assign) { setPrevAssign(p.assign); setAssign(p.assign); }
  useEffect(() => {
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : popRef.current && !popRef.current.contains(e.target as Node)) setPop(null);
    };
    const onScroll = (e: Event) => { if (!(popRef.current && popRef.current.contains(e.target as Node))) setPop(null); };
    window.addEventListener('mousedown', close); window.addEventListener('keydown', close);
    window.addEventListener('scroll', onScroll, true); window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('mousedown', close); window.removeEventListener('keydown', close);
      window.removeEventListener('scroll', onScroll, true); window.removeEventListener('resize', onScroll);
    };
  }, []);

  const slotBy = useMemo(() => new Map(p.slots.map((s) => [s.slot_no, s])), [p.slots]);
  const sortedSlots = useMemo(() => [...p.slots].sort((a, b) => mins(a.start) - mins(b.start)), [p.slots]);
  const allDates = useMemo(() => [addDays(p.days[0], -1), ...p.days, addDays(p.days[6], 1)], [p.days]);
  const hostShifts = (host: string, date: string) => sortedSlots.filter((s) => assign[`${date}|${s.slot_no}`] === host);
  const emptySlots = (date: string) => sortedSlots.filter((s) => !assign[`${date}|${s.slot_no}`]);

  // Masalah bila host menjalankan slot di tanggal itu (abaikan slot `ignore` milik host di tanggal yang sama)
  const problems = (host: string, date: string, slot: number, ignore?: number): string[] => {
    const out: string[] = [];
    if (host === 'PART_TIME') return out;
    if (p.leaves[`${date}|${host}`]) out.push(p.leaves[`${date}|${host}`].toLowerCase());
    const t = slotBy.get(slot)!; const di = allDates.indexOf(date);
    const ts = di * 1440 + mins(t.start); const te = ts + ((mins(t.end) - mins(t.start) + 1440) % 1440 || 1440);
    let same = 0;
    allDates.forEach((d, i) => {
      for (const s of sortedSlots) {
        if (assign[`${d}|${s.slot_no}`] !== host || (d === date && (s.slot_no === slot || s.slot_no === ignore))) continue;
        if (d === date) same += 1;
        const a = i * 1440 + mins(s.start); const b = a + ((mins(s.end) - mins(s.start) + 1440) % 1440 || 1440);
        if (a < te && ts < b) out.push(`bentrok ${s.start.slice(0, 2)}–${s.end.slice(0, 2)} ${plat(s.platform)}`);
        else if (s.platform === t.platform && (b === ts || te === a)) out.push('8 jam nonstop');
      }
    });
    if (same >= 2) out.push(`sudah ${same} shift`);
    return out;
  };

  const run = (fn: () => Promise<{ ok?: string; error?: string }>, optimistic?: () => void) => {
    const before = assign;
    optimistic?.(); setPop(null);
    start(async () => {
      const r = await fn();
      setMsg(r);
      if (r.error) setAssign(before);
      router.refresh();
    });
  };
  const setLeave = (date: string, host: string, kind: string | null) => {
    const n = hostShifts(host, date).length;
    if (kind && n && !confirm(`${host} masih punya ${n} shift tanggal ${Number(date.slice(8))}. Shift tetap ada dan ditandai bermasalah sampai dipindah atau dihapus. Lanjut catat ${kind.toLowerCase()}?`)) return;
    run(() => setLeaveAction(date, host, kind));
  };
  // note: undefined = catatan lama dipertahankan; teks dari kolom catatan popover bila diisi.
  const assignTo = (date: string, slot: number, host: string, note?: string) => {
    const pr = host ? problems(host, date, slot) : [];
    if (pr.length && !confirm(`${host} pada slot ini: ${pr.join(', ')}. Tetap simpan?`)) return;
    const n = note?.trim() ? note : undefined;
    run(() => setSlot(date, slot, host, n), () => setAssign((a) => { const n = { ...a }; if (host) n[`${date}|${slot}`] = host; else delete n[`${date}|${slot}`]; return n; }));
  };
  const changeTime = (date: string, from: number, to: number, host: string) => {
    const pr = problems(host, date, to, from);
    if (pr.length && !confirm(`${host} pada jam ini: ${pr.join(', ')}. Tetap simpan?`)) return;
    run(() => changeSlotAction(date, from, to), () => setAssign((a) => { const n = { ...a }; delete n[`${date}|${from}`]; n[`${date}|${to}`] = host; return n; }));
  };
  const onDrop = (date: string, host: string) => {
    if (!drag || !p.canEdit) return;
    const src = drag; setDrag(null);
    const owner = assign[`${src.date}|${src.slot}`];
    if (!owner) return;
    if (src.date === date) { if (owner !== host) assignTo(date, src.slot, host); return; }
    if (assign[`${date}|${src.slot}`]) { setMsg({ error: 'Slot yang sama di tanggal tujuan sudah terisi.' }); return; }
    const pr = problems(host, date, src.slot);
    if (pr.length && !confirm(`${host}: ${pr.join(', ')}. Tetap pindahkan?`)) return;
    const srcNote = p.notes[`${src.date}|${src.slot}`] ?? null;
    run(async () => { const a = await setSlot(date, src.slot, host, srcNote); return a.error ? a : setSlot(src.date, src.slot, ''); },
      () => setAssign((a) => { const n = { ...a }; delete n[`${src.date}|${src.slot}`]; n[`${date}|${src.slot}`] = host; return n; }));
  };
  const openPop = (e: React.MouseEvent, v: Omit<NonNullable<Pop>, 'pos'>) => {
    if (!p.canEdit) return;
    e.stopPropagation();
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setPop({ ...v, pos: popPosition(r) });
  };

  const weekShifts = p.days.reduce((n, d) => n + sortedSlots.filter((s) => assign[`${d}|${s.slot_no}`]).length, 0);
  const totalSlots = p.days.length * sortedSlots.length;

  return (
    <div className="stack" style={{ gap: 10 }}>
      <div className="wk-bar">
        <div className="row" style={{ gap: 6 }}>
          <Link className="btn ghost" href={p.prevHref} aria-label="Minggu sebelumnya">‹</Link>
          <b className="wk-range">{Number(p.days[0].slice(8))}/{Number(p.days[0].slice(5, 7))} – {Number(p.days[6].slice(8))}/{Number(p.days[6].slice(5, 7))}/{p.days[6].slice(0, 4)}</b>
          <Link className="btn ghost" href={p.nextHref} aria-label="Minggu berikutnya">›</Link>
          <Link className="small" href={p.todayHref}>Minggu ini</Link>
        </div>
        <span className={`tag ${p.published ? 'ok' : 'warn'}`} title={p.publishedInfo ?? undefined}>{p.published ? 'Terbit' : 'Draft · belum terlihat host'}</span>
        <span className="small muted">{weekShifts}/{totalSlots} slot terisi</span>
        {p.canEdit ? (
          <div className="row" style={{ gap: 6, marginLeft: 'auto', flexWrap: 'wrap' }}>
            <button className="btn ghost" disabled={pending} onClick={() => run(() => applyPatternAction('prev', p.weekStart, 'fill'))}>Salin minggu lalu</button>
            <details className="wk-menu">
              <summary className="btn ghost">Template ▾</summary>
              <div className="wk-menu-body">
                {p.templates.length ? p.templates.map((t) => (
                  <div key={t.id} className="wk-tpl">
                    <b>{t.name}</b><span className="small muted">{t.n} shift</span>
                    <div className="row" style={{ gap: 4 }}>
                      <button className="btn ghost" disabled={pending} onClick={() => run(() => applyPatternAction(String(t.id), p.weekStart, 'fill'))}>Isi kosong</button>
                      <button className="btn ghost" disabled={pending} onClick={() => { if (confirm(`Ganti seluruh jadwal minggu ini dengan template "${t.name}"?`)) run(() => applyPatternAction(String(t.id), p.weekStart, 'overwrite')); }}>Timpa minggu</button>
                      <button className="btn ghost neg" disabled={pending} onClick={() => { if (confirm(`Hapus template "${t.name}"?`)) run(() => deleteTemplateAction(t.id)); }}>Hapus</button>
                    </div>
                  </div>
                )) : <p className="small muted">Belum ada template.</p>}
                <div className="row" style={{ gap: 6, borderTop: '1px solid var(--line)', paddingTop: 8 }}>
                  <input aria-label="Nama template baru" value={tplName} onChange={(e) => setTplName(e.target.value)} placeholder="Nama template baru" maxLength={60} />
                  <button className="btn" disabled={pending || !tplName.trim()} onClick={() => run(() => saveTemplateAction(tplName, p.weekStart).then((r) => { if (r.ok) setTplName(''); return r; }))}>Simpan minggu ini</button>
                </div>
              </div>
            </details>
            <button className="btn ghost neg" disabled={pending || weekShifts === 0} onClick={() => {
              const q = p.published
                ? 'Kosongkan minggu ini untuk disusun ulang?\n\nShift yang belum berjalan akan dihapus, minggu kembali ke draft (host tidak melihatnya sampai diterbitkan lagi), dan host yang terdampak diberi tahu. Shift yang sudah berjalan tetap disimpan.'
                : 'Kosongkan minggu ini? Semua shift yang belum berjalan dihapus. Shift yang sudah berjalan tetap disimpan.';
              if (confirm(q)) run(async () => {
                const r = await clearWeekAction(p.weekStart);
                if (r.clearId) setUndo({ week: p.weekStart, id: r.clearId, n: r.n ?? 0 });
                return r;
              });
            }}>Kosongkan minggu</button>
            <button className="btn" disabled={pending} onClick={() => { if (confirm(p.published ? 'Kirim ulang ringkasan jadwal minggu ini ke host?' : 'Terbitkan jadwal minggu ini? Host akan melihatnya dan mendapat notifikasi.')) run(() => publishWeekAction(p.weekStart)); }}>{p.published ? 'Kirim ulang ringkasan' : 'Terbitkan'}</button>
          </div>
        ) : null}
      </div>
      {msg ? <p className={`small ${msg.error ? 'neg' : ''}`} role="status">{pending ? 'Menyimpan… ' : ''}{msg.error ?? msg.ok}</p> : pending ? <p className="small muted">Menyimpan…</p> : null}
      {undo && undo.week === p.weekStart && p.canEdit ? (
        <p className="small row" style={{ gap: 8, alignItems: 'center' }}>
          <span>{undo.n} shift baru saja dikosongkan.</span>
          <button className="btn ghost" disabled={pending} onClick={() => { const u = undo; setUndo(null); run(() => restoreShiftsAction(u.id)); }}>Urungkan</button>
          <button className="btn ghost" disabled={pending} onClick={() => setUndo(null)} aria-label="Tutup">Tutup</button>
        </p>
      ) : null}

      <div className="wk-wrap">
        <div className="wk-grid" style={{ gridTemplateColumns: `150px repeat(7, minmax(120px, 1fr)) 110px` }}>
          <div className="wk-h" />
          {p.days.map((d, i) => <div key={d} className={`wk-h${d === p.today ? ' today' : ''}${i >= 5 ? ' we' : ''}`}><b>{HARI[i]}</b> {Number(d.slice(8))}</div>)}
          <div className="wk-h">Minggu ini</div>

          <div className="wk-name wk-empty-row">Slot kosong</div>
          {p.days.map((d) => {
            const em = emptySlots(d);
            return (
              <div key={d} className="wk-cell wk-empty-row">
                {em.length === 0 ? <span className="small muted">✓ penuh</span> : em.map((s) => (
                  <button key={s.slot_no} type="button" className={`wk-chip empty ${s.platform}`} onClick={(e) => openPop(e, { kind: 'empty', date: d, slot: s.slot_no })} disabled={!p.canEdit}>
                    {s.start.slice(0, 2)}–{s.end.slice(0, 2)} {plat(s.platform)}
                  </button>
                ))}
              </div>
            );
          })}
          <div className="wk-cell wk-empty-row small">{totalSlots - weekShifts} kosong</div>

          {p.hosts.map((h, hi) => {
            const n = p.days.reduce((c, d) => c + hostShifts(h.code, d).length, 0);
            const header = hi === 0 || p.hosts[hi - 1].group !== h.group
              ? [<div key={`${h.group}-g`} className="wk-group" style={{ gridColumn: '1 / -1' }}>{h.group} · {p.hosts.filter((x) => x.group === h.group).length}</div>] : [];
            return [...header,
              <div key={`${h.code}-n`} className="wk-name"><span className="wk-dot" style={{ background: h.color }} />{h.label}</div>,
              ...p.days.map((d) => {
                const off = p.leaves[`${d}|${h.code}`];
                const mine = hostShifts(h.code, d);
                return (
                  <div key={`${h.code}-${d}`} className={`wk-cell${off ? ' off' : ''}${drag ? ' droppable' : ''}`}
                    onDragOver={(e) => { if (drag) e.preventDefault(); }} onDrop={() => onDrop(d, h.code)}>
                    {off ? (p.canEdit
                      ? <button type="button" className="wk-off wk-off-btn" title="Ubah atau hapus" onClick={(e) => openPop(e, { kind: 'leave', date: d, host: h.code })}>{off}</button>
                      : <span className="wk-off">{off}</span>) : null}
                    {mine.map((s) => {
                      const pr = problems(h.code, d, s.slot_no);
                      return (
                        <button key={s.slot_no} type="button" draggable={p.canEdit} onDragStart={() => setDrag({ date: d, slot: s.slot_no })} onDragEnd={() => setDrag(null)}
                          className={`wk-chip ${s.platform}${pr.length ? ' bad' : ''}`} title={[pr.join(', '), p.notes[`${d}|${s.slot_no}`]].filter(Boolean).join(' · ') || undefined}
                          onClick={(e) => openPop(e, { kind: 'chip', date: d, host: h.code, slot: s.slot_no })}>
                          {s.start.slice(0, 5)}–{s.end.slice(0, 5)} <i>{plat(s.platform)}</i>
                          {p.notes[`${d}|${s.slot_no}`] ? <span className="wk-note">{p.notes[`${d}|${s.slot_no}`]}</span> : null}
                        </button>
                      );
                    })}
                    {p.canEdit ? <button type="button" className="wk-add" onClick={(e) => openPop(e, { kind: 'add', date: d, host: h.code })} aria-label={`Tambah shift ${h.code} ${d}`}>+</button> : null}
                  </div>
                );
              }),
              <div key={`${h.code}-t`} className="wk-cell wk-total">
                <b>{n} shift</b><span className="small muted">{n * 4} jam</span>
                {h.target ? <span className={`small ${h.monthCount > h.target ? 'neg' : 'muted'}`}>bln {h.monthCount}/{h.target}</span> : null}
              </div>,
            ];
          })}
        </div>
      </div>
      <p className="small muted">Klik + untuk memilih jam atau menandai libur, klik label libur untuk mengganti/menghapusnya, klik kartu untuk ganti jam / pindah host / hapus, atau geser kartu ke kotak host lain. Kartu bergaris merah = bermasalah (libur, bentrok, 8 jam nonstop, lebih dari 2 shift sehari).</p>

      {pop ? (
        <div ref={popRef} className="wk-pop" role="dialog" aria-label="Ubah shift" style={pop.pos} onMouseDown={(e) => e.stopPropagation()}>
          {pop.kind === 'add' && pop.host ? (
            <>
              <b className="small">Tambah shift {pop.host} · {HARI[p.days.indexOf(pop.date)]} {Number(pop.date.slice(8))}</b>
              {emptySlots(pop.date).length ? <NoteField key={`add|${pop.date}|${pop.host}`} inputRef={noteRef} /> : null}
              {emptySlots(pop.date).length === 0 ? <span className="small muted">Semua slot hari ini sudah terisi.</span> : emptySlots(pop.date).map((s) => {
                const pr = problems(pop.host!, pop.date, s.slot_no);
                return (
                  <button key={s.slot_no} type="button" className={`wk-opt${pr.length ? ' bad' : ''}`} onClick={() => assignTo(pop.date, s.slot_no, pop.host!, noteRef.current?.value)}>
                    <span>{s.start.slice(0, 5)}–{s.end.slice(0, 5)} {s.platform === 'shopee' ? 'Shopee' : 'TikTok'}</span>
                    {pr.length ? <span className="small neg">{pr.join(', ')}</span> : null}
                  </button>
                );
              })}
              {pop.host !== 'PART_TIME' ? (
                <>
                  <span className="small muted">Tandai tidak masuk</span>
                  <div className="row" style={{ gap: 4, flexWrap: 'wrap' }}>
                    {LEAVE_KINDS.map((k) => <button key={k} type="button" className="btn ghost" onClick={() => setLeave(pop.date, pop.host!, k)}>{k}</button>)}
                  </div>
                </>
              ) : null}
            </>
          ) : pop.kind === 'leave' && pop.host ? (
            <>
              <b className="small">{pop.host} · {p.leaves[`${pop.date}|${pop.host}`] ?? 'Libur'} · {HARI[p.days.indexOf(pop.date)]} {Number(pop.date.slice(8))}</b>
              <span className="small muted">Ganti jenis</span>
              <div className="row" style={{ gap: 4, flexWrap: 'wrap' }}>
                {LEAVE_KINDS.filter((k) => k !== p.leaves[`${pop.date}|${pop.host}`]).map((k) => <button key={k} type="button" className="btn ghost" onClick={() => setLeave(pop.date, pop.host!, k)}>{k}</button>)}
              </div>
              <button type="button" className="btn ghost neg" onClick={() => { if (confirm(`Hapus libur ${pop.host} tanggal ${pop.date}? Host akan diberi tahu.`)) setLeave(pop.date, pop.host!, null); }}>Hapus libur (host masuk)</button>
              <span className="small muted">Host diberi tahu lewat notifikasi.</span>
            </>
          ) : pop.kind === 'empty' && pop.slot ? (
            <>
              <b className="small">Isi {slotBy.get(pop.slot)!.start.slice(0, 5)}–{slotBy.get(pop.slot)!.end.slice(0, 5)} {slotBy.get(pop.slot)!.platform === 'shopee' ? 'Shopee' : 'TikTok'} · {HARI[p.days.indexOf(pop.date)]} {Number(pop.date.slice(8))}</b>
              <NoteField key={`empty|${pop.date}|${pop.slot}`} inputRef={noteRef} />
              {p.hosts.map((h) => {
                const pr = problems(h.code, pop.date, pop.slot!);
                return (
                  <button key={h.code} type="button" className={`wk-opt${pr.length ? ' bad' : ''}`} onClick={() => assignTo(pop.date, pop.slot!, h.code, noteRef.current?.value)}>
                    <span><span className="wk-dot" style={{ background: h.color }} />{h.label}</span>
                    {pr.length ? <span className="small neg">{pr.join(', ')}</span> : null}
                  </button>
                );
              })}
            </>
          ) : pop.kind === 'chip' && pop.slot && pop.host ? (
            <>
              <b className="small">{pop.host} · {slotBy.get(pop.slot)!.start.slice(0, 5)}–{slotBy.get(pop.slot)!.end.slice(0, 5)} {slotBy.get(pop.slot)!.platform === 'shopee' ? 'Shopee' : 'TikTok'}</b>
              {problems(pop.host, pop.date, pop.slot).length ? <span className="small neg">{problems(pop.host, pop.date, pop.slot).join(', ')}</span> : null}
              <form className="wk-note-form" onSubmit={(e) => { e.preventDefault(); const v = noteRef.current?.value ?? ''; const d0 = pop.date, s0 = pop.slot!; run(() => setShiftNoteAction(d0, s0, v)); }}>
                <NoteField key={`chip|${pop.date}|${pop.slot}|${p.notes[`${pop.date}|${pop.slot}`] ?? ''}`} inputRef={noteRef} defaultValue={p.notes[`${pop.date}|${pop.slot}`] ?? ''} />
                <button type="submit" className="btn ghost">Simpan catatan</button>
              </form>
              <span className="small muted">Ganti jam</span>
              {emptySlots(pop.date).length === 0 ? <span className="small muted">Tidak ada slot kosong hari ini.</span> : emptySlots(pop.date).map((s) => {
                const pr = problems(pop.host!, pop.date, s.slot_no, pop.slot);
                return (
                  <button key={s.slot_no} type="button" className={`wk-opt${pr.length ? ' bad' : ''}`} onClick={() => changeTime(pop.date, pop.slot!, s.slot_no, pop.host!)}>
                    <span>{s.start.slice(0, 5)}–{s.end.slice(0, 5)} {s.platform === 'shopee' ? 'Shopee' : 'TikTok'}</span>
                    {pr.length ? <span className="small neg">{pr.join(', ')}</span> : null}
                  </button>
                );
              })}
              <span className="small muted">Pindah ke host</span>
              <select aria-label="Pindah ke host" defaultValue="" onChange={(e) => { if (e.target.value) assignTo(pop.date, pop.slot!, e.target.value); }}>
                <option value="" disabled>Pilih host</option>
                {p.hosts.filter((h) => h.code !== pop.host).map((h) => { const pr = problems(h.code, pop.date, pop.slot!); return <option key={h.code} value={h.code}>{h.label}{pr.length ? ` ⚠ ${pr.join(', ')}` : ''}</option>; })}
              </select>
              <button type="button" className="btn ghost neg" onClick={() => { if (confirm('Hapus shift ini? Slot menjadi kosong.')) assignTo(pop.date, pop.slot!, ''); }}>Hapus shift</button>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
