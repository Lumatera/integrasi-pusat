'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, Check, ChevronDown, ChevronLeft, ChevronRight, RotateCcw, X } from 'lucide-react';

export type DatePresetId =
  | 'last_30'
  | 'last_7'
  | 'this_month'
  | 'last_month'
  | 'all'
  | 'custom';

export interface DateRangeValue {
  preset: DatePresetId;
  from: string; // YYYY-MM-DD
  to: string; // YYYY-MM-DD
  label: string;
}

interface DateRangePickerProps {
  value: DateRangeValue;
  onChange: (next: DateRangeValue) => void;
  minDate: string; // YYYY-MM-DD
  maxDate: string; // YYYY-MM-DD
  availableDates: Set<string>;
}

const MONTHS_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

const MONTHS_SHORT_ID = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const WEEKDAYS_ID = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];

function addDays(iso: string, delta: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return dt.toISOString().slice(0, 10);
}

function daysBetweenInclusive(from: string, to: string): number {
  const [y1, m1, d1] = from.split('-').map(Number);
  const [y2, m2, d2] = to.split('-').map(Number);
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t2 = Date.UTC(y2, m2 - 1, d2);
  return Math.max(1, Math.round((t2 - t1) / 86_400_000) + 1);
}

function formatShortDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  return `${d} ${MONTHS_SHORT_ID[m - 1] ?? ''} ${y}`;
}

export function buildPresetRange(
  preset: Exclude<DatePresetId, 'custom'>,
  minDate: string,
  maxDate: string
): DateRangeValue {
  const totalDays = daysBetweenInclusive(minDate, maxDate);
  if (preset === 'last_7') {
    const from = addDays(maxDate, -6);
    return {
      preset,
      from: from < minDate ? minDate : from,
      to: maxDate,
      label: '7 Hari Terakhir',
    };
  }
  if (preset === 'last_30') {
    const from = addDays(maxDate, -29);
    return {
      preset,
      from: from < minDate ? minDate : from,
      to: maxDate,
      label: '30 Hari Terakhir',
    };
  }
  if (preset === 'this_month') {
    const monthStart = `${maxDate.slice(0, 7)}-01`;
    return {
      preset,
      from: monthStart < minDate ? minDate : monthStart,
      to: maxDate,
      label: 'Bulan Ini (MTD)',
    };
  }
  if (preset === 'last_month') {
    const [y, m] = maxDate.split('-').map(Number);
    const prevYear = m === 1 ? y - 1 : y;
    const prevMonth = m === 1 ? 12 : m - 1;
    const ym = `${prevYear}-${String(prevMonth).padStart(2, '0')}`;
    const lastDay = new Date(Date.UTC(prevYear, prevMonth, 0)).getUTCDate();
    const from = `${ym}-01`;
    const to = `${ym}-${String(lastDay).padStart(2, '0')}`;
    return {
      preset,
      from: from < minDate ? minDate : from,
      to: to > maxDate ? maxDate : to,
      label: `Bulan Lalu (${MONTHS_ID[prevMonth - 1]})`,
    };
  }
  return {
    preset: 'all',
    from: minDate,
    to: maxDate,
    label: `Semua (${totalDays} Hari)`,
  };
}

export const DateRangePicker: React.FC<DateRangePickerProps> = ({
  value,
  onChange,
  minDate,
  maxDate,
  availableDates,
}) => {
  const [open, setOpen] = useState(false);
  const [draftPreset, setDraftPreset] = useState<DatePresetId>(value.preset);
  const [draftFrom, setDraftFrom] = useState<string>(value.from);
  const [draftTo, setDraftTo] = useState<string>(value.to);
  const [viewYear, setViewYear] = useState<number>(() => Number(value.to.slice(0, 4)) || 2026);
  const [viewMonth, setViewMonth] = useState<number>(() => Number(value.to.slice(5, 7)) || 12);
  const [pickingEnd, setPickingEnd] = useState<boolean>(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const [prevOpen, setPrevOpen] = useState<boolean>(open);
  if (prevOpen !== open) {
    setPrevOpen(open);
    if (open) {
      setDraftPreset(value.preset);
      setDraftFrom(value.from);
      setDraftTo(value.to);
      setViewYear(Number(value.to.slice(0, 4)) || 2026);
      setViewMonth(Number(value.to.slice(5, 7)) || 12);
      setPickingEnd(false);
    }
  }

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onClickOutside);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onClickOutside);
    };
  }, [open]);

  const totalDays = daysBetweenInclusive(minDate, maxDate);
  const prevMonthNum = Number(maxDate.slice(5, 7)) === 1 ? 12 : Number(maxDate.slice(5, 7)) - 1;
  const presets: { id: DatePresetId; label: string }[] = [
    { id: 'last_30', label: '30 Hari Terakhir' },
    { id: 'last_7', label: '7 Hari Terakhir' },
    { id: 'this_month', label: 'Bulan Ini (MTD)' },
    { id: 'last_month', label: `Bulan Lalu (${MONTHS_ID[prevMonthNum - 1]})` },
    { id: 'all', label: `Semua (${totalDays} Hari)` },
    { id: 'custom', label: 'Kustom Tanggal' },
  ];

  const calendarCells = useMemo(() => {
    const firstDayJs = new Date(Date.UTC(viewYear, viewMonth - 1, 1)).getUTCDay();
    const mondayOffset = (firstDayJs + 6) % 7;
    const daysInMonth = new Date(Date.UTC(viewYear, viewMonth, 0)).getUTCDate();
    const cells: ({ iso: string; day: number } | null)[] = [];
    for (let i = 0; i < mondayOffset; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${viewYear}-${String(viewMonth).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      cells.push({ iso, day: d });
    }
    return cells;
  }, [viewYear, viewMonth]);

  const handleSelectPreset = (id: DatePresetId) => {
    setDraftPreset(id);
    if (id === 'custom') {
      setPickingEnd(false);
      return;
    }
    const built = buildPresetRange(id, minDate, maxDate);
    setDraftFrom(built.from);
    setDraftTo(built.to);
    setViewYear(Number(built.to.slice(0, 4)));
    setViewMonth(Number(built.to.slice(5, 7)));
    setPickingEnd(false);
  };

  const handleDayClick = (iso: string) => {
    setDraftPreset('custom');
    if (!pickingEnd) {
      setDraftFrom(iso);
      setDraftTo(iso);
      setPickingEnd(true);
    } else {
      if (iso < draftFrom) {
        setDraftTo(draftFrom);
        setDraftFrom(iso);
      } else {
        setDraftTo(iso);
      }
      setPickingEnd(false);
    }
  };

  const handleApply = () => {
    const from = draftFrom <= draftTo ? draftFrom : draftTo;
    const to = draftFrom <= draftTo ? draftTo : draftFrom;
    if (draftPreset !== 'custom') {
      onChange(buildPresetRange(draftPreset, minDate, maxDate));
    } else {
      onChange({
        preset: 'custom',
        from,
        to,
        label: from === to ? formatShortDate(from) : `${formatShortDate(from)} – ${formatShortDate(to)}`,
      });
    }
    setOpen(false);
  };

  const handleReset = () => {
    const def = buildPresetRange('all', minDate, maxDate);
    setDraftPreset(def.preset);
    setDraftFrom(def.from);
    setDraftTo(def.to);
    onChange(def);
    setOpen(false);
  };

  const goPrevMonth = () => {
    if (viewMonth === 1) {
      setViewYear((y) => y - 1);
      setViewMonth(12);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const goNextMonth = () => {
    if (viewMonth === 12) {
      setViewYear((y) => y + 1);
      setViewMonth(1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <div className="flex items-center gap-2">
        <span className="hidden sm:inline text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
          Periode:
        </span>
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          aria-expanded={open}
          aria-haspopup="dialog"
          className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-semibold text-zinc-900 bg-white border border-emerald-700/40 hover:border-emerald-700 rounded-lg shadow-2xs transition-colors"
        >
          <Calendar className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
          <span>{value.label}</span>
          <ChevronDown
            className={`w-3.5 h-3.5 text-zinc-500 transition-transform ${open ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
        </button>
      </div>

      {open && (
        <div
          role="dialog"
          aria-label="Pilih Rentang Periode"
          className="absolute right-0 mt-2 z-50 w-[min(92vw,560px)] bg-white border border-zinc-200 rounded-xl shadow-xl overflow-hidden"
        >
          {/* Header */}
          <div className="px-4 py-3 border-b border-zinc-200 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-emerald-50 border border-emerald-200/70 flex items-center justify-center text-emerald-700">
                <Calendar className="w-4 h-4" aria-hidden="true" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-zinc-900">Pilih Rentang Periode</h3>
                <p className="text-[11px] text-zinc-500">
                  Pilih preset instan atau tentukan tanggal kalender
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Tutup pemilih periode"
              className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-900 hover:bg-zinc-100"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {/* Body: Preset Sidebar + Calendar */}
          <div className="grid grid-cols-1 sm:grid-cols-12">
            {/* Presets */}
            <div className="sm:col-span-5 bg-zinc-50/70 border-b sm:border-b-0 sm:border-r border-zinc-200 p-3 space-y-1">
              <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                Preset Cepat
              </div>
              {presets.map((p) => {
                const active = draftPreset === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleSelectPreset(p.id)}
                    className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs transition-colors text-left ${
                      active
                        ? 'bg-emerald-950 text-white font-semibold'
                        : 'text-zinc-700 hover:bg-zinc-100'
                    }`}
                  >
                    <span>{p.label}</span>
                    {active && <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>

            {/* Calendar + Inputs */}
            <div className="sm:col-span-7 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={goPrevMonth}
                  aria-label="Bulan sebelumnya"
                  className="p-1 rounded-md text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100"
                >
                  <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                </button>
                <span className="text-xs font-bold text-zinc-900">
                  {MONTHS_ID[viewMonth - 1]} {viewYear}
                </span>
                <button
                  type="button"
                  onClick={goNextMonth}
                  aria-label="Bulan berikutnya"
                  className="p-1 rounded-md text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100"
                >
                  <ChevronRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>

              <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-medium text-zinc-400">
                {WEEKDAYS_ID.map((w) => (
                  <div key={w} className="py-1">
                    {w}
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-7 gap-1 text-center text-xs">
                {calendarCells.map((cell, idx) => {
                  if (!cell) return <div key={`empty-${idx}`} />;
                  const { iso, day } = cell;
                  const hasData = availableDates.has(iso);
                  const isEdge = iso === draftFrom || iso === draftTo;
                  const inRange = iso > draftFrom && iso < draftTo;
                  const disabled = iso < minDate || iso > maxDate;
                  return (
                    <button
                      key={iso}
                      type="button"
                      disabled={disabled}
                      onClick={() => handleDayClick(iso)}
                      className={`relative h-8 rounded-lg flex flex-col items-center justify-center tabular-nums-mono transition-colors ${
                        disabled
                          ? 'text-zinc-300 cursor-not-allowed'
                          : isEdge
                            ? 'bg-emerald-900 text-white font-bold'
                            : inRange
                              ? 'bg-emerald-50 text-emerald-900 font-semibold'
                              : 'text-zinc-700 hover:bg-zinc-100'
                      }`}
                    >
                      <span className="leading-none">{day}</span>
                      {hasData && (
                        <span
                          className={`w-1 h-1 rounded-full mt-0.5 ${
                            isEdge ? 'bg-emerald-300' : 'bg-emerald-600'
                          }`}
                        />
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-zinc-100">
                <label className="block">
                  <span className="block text-[10px] font-semibold uppercase tracking-wider text-zinc-400 mb-1">
                    Dari:
                  </span>
                  <input
                    type="date"
                    value={draftFrom}
                    min={minDate}
                    max={maxDate}
                    onChange={(e) => {
                      if (!e.target.value) return;
                      setDraftPreset('custom');
                      setDraftFrom(e.target.value);
                    }}
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-zinc-200 rounded-lg text-zinc-900 tabular-nums-mono focus:border-emerald-600 outline-none"
                  />
                </label>
                <label className="block">
                  <span className="block text-[10px] font-semibold uppercase tracking-wider text-zinc-400 mb-1">
                    Sampai:
                  </span>
                  <input
                    type="date"
                    value={draftTo}
                    min={minDate}
                    max={maxDate}
                    onChange={(e) => {
                      if (!e.target.value) return;
                      setDraftPreset('custom');
                      setDraftTo(e.target.value);
                    }}
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-zinc-200 rounded-lg text-zinc-900 tabular-nums-mono focus:border-emerald-600 outline-none"
                  />
                </label>
              </div>
            </div>
          </div>

          {/* Footer */}
          <div className="px-4 py-3 bg-zinc-50 border-t border-zinc-200 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500 hover:text-zinc-900"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              Reset ({totalDays} Hari)
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="px-3 py-1.5 text-xs font-medium text-zinc-700 bg-white border border-zinc-200 hover:bg-zinc-100 rounded-lg"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleApply}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-950 hover:bg-emerald-900 rounded-lg"
              >
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                Terapkan Rentang
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
