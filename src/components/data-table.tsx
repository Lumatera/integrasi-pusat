'use client';

import {
  flexRender, getCoreRowModel, getFilteredRowModel, getSortedRowModel, useReactTable, type ColumnDef, type SortingState,
} from '@tanstack/react-table';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { dateOnly, dateTime, int, pct, platformLabel, ratio, rp } from '@/lib/format';

export type ColFmt = 'text' | 'clip' | 'rp' | 'int' | 'pct' | 'ratio' | 'date' | 'datetime' | 'platform' | 'tag' | 'bool';
export interface Col { key: string; label: string; fmt?: ColFmt; title?: string; link?: string }  // link: nama field berisi URL; sel jadi tautan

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
    case 'tag': return <span className="tag">{String(v)}</span>;
    case 'bool': return v ? 'Ya' : 'Tidak';
    case 'clip': return <span className="clip" title={String(v)}>{String(v)}</span>;
    default: return String(v);
  }
}
const isNum = (f?: ColFmt) => f === 'rp' || f === 'int' || f === 'pct' || f === 'ratio';

export function DataTable({ rows, cols, search = true, empty = 'Belum ada data pada rentang ini.', initialSort }: {
  rows: Record<string, unknown>[]; cols: Col[]; search?: boolean; empty?: string; initialSort?: { key: string; desc?: boolean };
}) {
  const [sorting, setSorting] = useState<SortingState>(initialSort ? [{ id: initialSort.key, desc: initialSort.desc ?? true }] : []);
  const [q, setQ] = useState('');
  const columns = useMemo<ColumnDef<Record<string, unknown>>[]>(() => cols.map((c) => ({
    id: c.key,
    accessorFn: (r) => {
      const v = r[c.key];
      return isNum(c.fmt) && v != null ? Number(v) : v;
    },
    header: c.label,
    cell: (info) => {
      const href = c.link ? info.row.original[c.link] : null;
      const out = render(info.getValue(), c.fmt);
      return typeof href === 'string' && href ? <Link href={href} className="cell-link">{out}</Link> : out;
    },
    sortUndefined: 'last',
    meta: { fmt: c.fmt, title: c.title },
  })), [cols]);
  const table = useReactTable({
    data: rows, columns, state: { sorting, globalFilter: q }, onSortingChange: setSorting, onGlobalFilterChange: setQ,
    getCoreRowModel: getCoreRowModel(), getSortedRowModel: getSortedRowModel(), getFilteredRowModel: getFilteredRowModel(),
    globalFilterFn: 'includesString',
  });
  const shown = table.getRowModel().rows;
  return (
    <div className="stack">
      {search && rows.length > 8 ? (
        <div className="row">
          <input className="input" placeholder="Cari di tabel…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Cari di tabel" />
          <span className="muted small">{int(shown.length)} dari {int(rows.length)} baris</span>
        </div>
      ) : null}
      <div className="table-wrap">
        <table className="t">
          <thead>
            {table.getHeaderGroups().map((hg) => (
              <tr key={hg.id}>
                {hg.headers.map((h) => {
                  const meta = h.column.columnDef.meta as { fmt?: ColFmt; title?: string } | undefined;
                  const s = h.column.getIsSorted();
                  return (
                    <th key={h.id} className={isNum(meta?.fmt) ? 'num' : undefined} title={meta?.title}
                      aria-sort={s === 'asc' ? 'ascending' : s === 'desc' ? 'descending' : 'none'}>
                      <button type="button" onClick={h.column.getToggleSortingHandler()}>
                        {flexRender(h.column.columnDef.header, h.getContext())}
                        <span aria-hidden>{s === 'asc' ? '↑' : s === 'desc' ? '↓' : ''}</span>
                      </button>
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody>
            {shown.length ? shown.map((r) => (
              <tr key={r.id}>
                {r.getVisibleCells().map((c) => {
                  const meta = c.column.columnDef.meta as { fmt?: ColFmt } | undefined;
                  return <td key={c.id} className={isNum(meta?.fmt) ? 'num' : undefined}>{flexRender(c.column.columnDef.cell, c.getContext())}</td>;
                })}
              </tr>
            )) : (
              <tr><td colSpan={cols.length}><div className="empty">{empty}</div></td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
