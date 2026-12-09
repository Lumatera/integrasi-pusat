'use client';

import {
  getCoreRowModel, getFilteredRowModel, getPaginationRowModel, getSortedRowModel, useReactTable, type ColumnDef, type PaginationState, type Row, type SortingState,
} from '@tanstack/react-table';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { dateOnly, dateTime, int, pct, platformLabel, ratio, rp, statusLabel, statusTone } from '@/lib/format';

export type ColFmt = 'text' | 'clip' | 'rp' | 'int' | 'pct' | 'ratio' | 'date' | 'datetime' | 'platform' | 'tag' | 'bool';
export interface Col { key: string; label: string; fmt?: ColFmt; title?: string; link?: string }  // link: nama field berisi URL (tampil di detail)

type R = Record<string, unknown>;

function render(v: unknown, f: ColFmt = 'text') {
  if (v == null || v === '') return <span className="muted">–</span>;
  switch (f) {
    case 'rp': return rp(v);
    case 'int': return int(v);
    case 'pct': return pct(v);
    case 'ratio': return ratio(v);
    case 'date': return dateOnly(v);
    case 'datetime': return dateTime(v);
    case 'platform': return <span className={`tag ${String(v)}`}>{platformLabel(v)}</span>;
    case 'tag': return <span className={`tag ${statusTone(v)}`.trim()}>{statusLabel(v)}</span>;
    case 'bool': return v ? 'Ya' : 'Tidak';
    default: return String(v);
  }
}
// Teks polos untuk label aksesibel kartu
function plain(v: unknown, f: ColFmt = 'text'): string {
  if (v == null || v === '') return '–';
  if (f === 'platform') return platformLabel(v);
  if (f === 'tag') return statusLabel(v);
  if (f === 'bool') return v ? 'Ya' : 'Tidak';
  const out = render(v, f);
  return typeof out === 'string' ? out : String(v);
}
const isNum = (f?: ColFmt) => f === 'rp' || f === 'int' || f === 'pct' || f === 'ratio';
const isChip = (f?: ColFmt) => f === 'platform' || f === 'tag';
const isDate = (f?: ColFmt) => f === 'date' || f === 'datetime';
const isText = (f?: ColFmt) => !f || f === 'text' || f === 'clip';

// Nilai mentah untuk CSV: angka tanpa format (bisa dihitung di spreadsheet), teks di-escape.
const csvCell = (v: unknown) => {
  if (v == null) return '';
  const s = String(v);
  return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

// Peran kolom di kartu, ditebak dari format kolom supaya semua pemanggil langsung tampil sebagai kartu:
//   judul = kolom teks panjang (clip) atau teks pertama · chip = platform/status · subjudul = teks lain + tanggal
//   angka = kolom angka; yang sedang dipakai untuk mengurutkan tampil besar di atas. Detail (klik) memuat semua kolom.
function roles(cols: Col[], sortKey: string | undefined) {
  const texts = cols.filter((c) => isText(c.fmt));
  const title = cols.find((c) => c.fmt === 'clip') ?? texts[0] ?? cols[0];
  const chips = cols.filter((c) => isChip(c.fmt));
  const subs = [...texts.filter((c) => c !== title), ...cols.filter((c) => isDate(c.fmt))].slice(0, 2);
  const nums = cols.filter((c) => isNum(c.fmt));
  const lead = nums.find((c) => c.key === sortKey) ?? nums.find((c) => c.fmt === 'rp') ?? nums[0];
  const rest = nums.filter((c) => c !== lead).slice(0, 5);
  const others = cols.filter((c) => c !== title && !chips.includes(c) && !subs.includes(c) && !nums.includes(c)).slice(0, Math.max(0, 6 - rest.length));
  return { title, chips, subs, lead, rest, others };
}

// Daftar data sebagai grid kartu. Klik kartu → dialog detail berisi semua kolom.
// Cari, urutkan, halaman (24 kartu), dan ekspor CSV tetap atas semua baris.
export function DataTable({ rows, cols, search = true, empty = 'Belum ada data untuk filter ini.', initialSort, csv, label }: {
  rows: R[]; cols: Col[]; search?: boolean; empty?: string; initialSort?: { key: string; desc?: boolean }; label?: string;
  csv?: string;   // nama file: tampilkan tombol Ekspor CSV (urutan & filter ikut)
}) {
  const [sorting, setSorting] = useState<SortingState>(initialSort ? [{ id: initialSort.key, desc: initialSort.desc ?? true }] : []);
  const [q, setQ] = useState('');
  const [pagination, setPagination] = useState<PaginationState>({ pageIndex: 0, pageSize: 24 });
  const [open, setOpen] = useState<Row<R> | null>(null);
  const dlg = useRef<HTMLDialogElement>(null);
  const columns = useMemo<ColumnDef<R>[]>(() => cols.map((c) => ({
    id: c.key,
    accessorFn: (r) => {
      const v = r[c.key];
      return isNum(c.fmt) && v != null ? Number(v) : v;
    },
    header: c.label,
    sortUndefined: 'last',
  })), [cols]);
  const table = useReactTable({
    data: rows, columns, state: { sorting, globalFilter: q, pagination }, onSortingChange: setSorting, onGlobalFilterChange: setQ, onPaginationChange: setPagination,
    getPaginationRowModel: getPaginationRowModel(), autoResetPageIndex: true,
    getCoreRowModel: getCoreRowModel(), getSortedRowModel: getSortedRowModel(), getFilteredRowModel: getFilteredRowModel(),
    globalFilterFn: 'includesString',
  });
  const shown = table.getRowModel().rows;
  const all = table.getPrePaginationRowModel().rows;
  const pages = table.getPageCount();
  const sortKey = sorting[0]?.id;
  const role = useMemo(() => roles(cols, sortKey), [cols, sortKey]);
  const exportCsv = () => {
    const lines = [cols.map((c) => csvCell(c.label)).join(','), ...all.map((r) => cols.map((c) => csvCell(r.original[c.key])).join(','))];
    const url = URL.createObjectURL(new Blob(['﻿' + lines.join('\n')], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a'); a.href = url; a.download = `${csv}.csv`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const show = (r: Row<R>) => setOpen(r);
  // Buka dialog setelah isinya dirender, supaya fokus awal jatuh ke tombol di dalamnya
  useEffect(() => { if (open && dlg.current && !dlg.current.open) dlg.current.showModal(); }, [open]);
  const showSearch = search && rows.length > 8;
  const sortable = cols.filter((c) => c.fmt !== 'bool');
  const detailLink = open ? cols.map((c) => (c.link ? open.original[c.link] : null)).find((h): h is string => typeof h === 'string' && !!h) : null;

  return (
    <div className="stack">
      {showSearch || csv || rows.length > 1 ? (
        <div className="row card-tools">
          {showSearch ? <>
            <input className="input" type="search" name="q" autoComplete="off" spellCheck={false} placeholder="Cari…" value={q} onChange={(e) => setQ(e.target.value)} aria-label={label ? `Cari di ${label}` : 'Cari'} />
            <span className="muted small" aria-live="polite">{int(all.length)} dari {int(rows.length)}</span>
          </> : null}
          {rows.length > 1 ? (
            <span className="row card-sort">
              <select className="input" aria-label="Urutkan menurut" value={sortKey ?? ''}
                onChange={(e) => setSorting(e.target.value ? [{ id: e.target.value, desc: sorting[0]?.desc ?? true }] : [])}>
                <option value="">Urutan asli</option>
                {sortable.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
              </select>
              {sortKey ? (
                <button type="button" className="btn ghost" onClick={() => setSorting([{ id: sortKey, desc: !sorting[0]?.desc }])}
                  aria-label={sorting[0]?.desc ? 'Urutan menurun, ubah ke menaik' : 'Urutan menaik, ubah ke menurun'}>
                  {sorting[0]?.desc ? '↓' : '↑'}
                </button>
              ) : null}
            </span>
          ) : null}
          {csv ? <button type="button" className="btn ghost" onClick={exportCsv} disabled={!all.length}>Ekspor CSV</button> : null}
        </div>
      ) : null}

      {shown.length ? (
        <ul className="dcards" aria-label={label ?? 'Daftar data'}>
          {shown.map((r) => {
            const o = r.original;
            const title = plain(o[role.title.key], role.title.fmt);
            return (
              <li key={r.id}>
                <button type="button" className="dcard" onClick={() => show(r)} aria-haspopup="dialog"
                  aria-label={`${title}${role.lead ? `, ${role.lead.label} ${plain(o[role.lead.key], role.lead.fmt)}` : ''}. Lihat detail`}>
                  {role.chips.length ? <span className="dcard-chips">{role.chips.map((c) => o[c.key] == null || o[c.key] === '' ? null : <span key={c.key}>{render(o[c.key], c.fmt)}</span>)}</span> : null}
                  <span className="dcard-title">{title}</span>
                  {role.subs.length ? <span className="dcard-sub">{role.subs.map((c) => o[c.key] == null || o[c.key] === '' ? null : <span key={c.key}>{plain(o[c.key], c.fmt)}</span>)}</span> : null}
                  {role.lead ? (
                    <span className="dcard-lead"><small>{role.lead.label}</small><b>{plain(o[role.lead.key], role.lead.fmt)}</b></span>
                  ) : null}
                  {role.rest.length || role.others.length ? (
                    <span className="dcard-stats">
                      {[...role.rest, ...role.others].map((c) => <span key={c.key}><small>{c.label}</small><b>{plain(o[c.key], c.fmt)}</b></span>)}
                    </span>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
      ) : <div className="empty">{empty}</div>}

      {pages > 1 ? (
        <nav className="row pager" aria-label={`Halaman ${label ?? 'daftar'}`}>
          <button type="button" className="btn ghost" onClick={() => table.previousPage()} disabled={!table.getCanPreviousPage()}>‹ Sebelumnya</button>
          <span className="small muted">Halaman {int(pagination.pageIndex + 1)} dari {int(pages)} · {int(all.length)} item</span>
          <button type="button" className="btn ghost" onClick={() => table.nextPage()} disabled={!table.getCanNextPage()}>Berikutnya ›</button>
        </nav>
      ) : null}

      {/* Dialog bawaan browser: Esc, latar, penahan fokus, dan kembali fokus ke kartu sudah ditangani */}
      <dialog ref={dlg} className="dcard-dialog" aria-labelledby="dcard-dialog-title" onClose={() => setOpen(null)}
        onClick={(e) => { if (e.target === e.currentTarget) dlg.current?.close(); }}>
        {open ? (
          <div className="dcard-dialog-body">
            <div className="dcard-dialog-head">
              <div className="stack" style={{ gap: 6, minWidth: 0 }}>
                {role.chips.length ? <span className="dcard-chips">{role.chips.map((c) => <span key={c.key}>{render(open.original[c.key], c.fmt)}</span>)}</span> : null}
                <h2 id="dcard-dialog-title">{plain(open.original[role.title.key], role.title.fmt)}</h2>
              </div>
              <button type="button" className="btn ghost" onClick={() => dlg.current?.close()} aria-label="Tutup detail">✕</button>
            </div>
            <dl className="dcard-facts">
              {cols.filter((c) => c !== role.title && !role.chips.includes(c)).map((c) => (
                <div key={c.key} className={isNum(c.fmt) ? 'is-num' : undefined}>
                  <dt title={c.title}>{c.label}</dt>
                  <dd>{render(open.original[c.key], c.fmt)}</dd>
                </div>
              ))}
            </dl>
            {detailLink ? <Link className="btn" href={detailLink}>Buka halaman detail</Link> : null}
          </div>
        ) : null}
      </dialog>
    </div>
  );
}
