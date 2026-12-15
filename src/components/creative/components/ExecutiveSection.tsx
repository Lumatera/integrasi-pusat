'use client';

import React, { useMemo, useState } from 'react';
import { Pencil, Check, X } from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  DailyPacingPoint,
  EnrichedVideo,
  ExecutiveSummary,
  TimeframeFilter,
} from '../types/dashboard';
import {
  buildDailyPacingSeries,
  formatIdr,
  formatNumber,
  formatPct,
} from '../utils/analyticsEngine';

interface ExecutiveSectionProps {
  summary: ExecutiveSummary;
  videos: EnrichedVideo[];
  timeframe: TimeframeFilter;
  dailyPacing?: DailyPacingPoint[];
  periodLabel?: string;
  monthlyTargets?: Record<string, number>;
  activeMonthKey?: string;
  onSaveMonthlyTarget?: (ym: string, amount: number) => void;
}

const DEFAULT_MONTHLY_TARGET = 300_000_000;

type PacingView = 'nov' | 'dec' | 'all';

const MONTH_NAMES_ID: Record<string, string> = {
  '2026-11': 'November 2026 (Final)',
  '2026-12': 'Desember 2026 (MTD)',
};

function formatMonthLabel(ym: string): string {
  if (MONTH_NAMES_ID[ym]) return MONTH_NAMES_ID[ym];
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m) return ym;
  return new Date(y, m - 1, 1).toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
}

function buildMonthlyStats(
  pacing: DailyPacingPoint[],
  monthlyTargets: Record<string, number> = {}
) {
  const byMonth = new Map<string, DailyPacingPoint[]>();
  for (const pt of pacing) {
    const ym = pt.date.slice(0, 7);
    const list = byMonth.get(ym) ?? [];
    list.push(pt);
    byMonth.set(ym, list);
  }
  return [...byMonth.entries()].map(([ym, pts]) => {
    const gmv = pts.reduce((a, p) => a + p.dailyGmv, 0);
    const views = pts.reduce((a, p) => a + p.views, 0);
    const orders = pts.reduce((a, p) => a + p.orders, 0);
    const [year, month] = ym.split('-').map(Number);
    const daysInMonth = year && month ? new Date(year, month, 0).getDate() : 30;
    const target = monthlyTargets[ym] ?? DEFAULT_MONTHLY_TARGET;
    const expectedToDate = (target / daysInMonth) * pts.length;
    return {
      ym,
      label: formatMonthLabel(ym),
      days: pts.length,
      daysInMonth,
      firstDay: pts[0]?.day ?? '',
      lastDay: pts[pts.length - 1]?.day ?? '',
      gmv,
      target,
      views,
      orders,
      avgDailyGmv: pts.length > 0 ? gmv / pts.length : 0,
      achievementPct: target > 0 ? (gmv / target) * 100 : 0,
      pacingPct: expectedToDate > 0 ? (gmv / expectedToDate) * 100 : 0,
    };
  });
}

function buildMonthPacing(
  pacing: DailyPacingPoint[],
  ym: string,
  monthlyTargets: Record<string, number> = {}
): DailyPacingPoint[] {
  const pts = pacing.filter((p) => p.date.startsWith(ym));
  if (pts.length === 0) return [];
  const [year, month] = ym.split('-').map(Number);
  const daysInMonth = year && month ? new Date(year, month, 0).getDate() : 30;
  const target = monthlyTargets[ym] ?? DEFAULT_MONTHLY_TARGET;
  const dailyTarget = target / daysInMonth;
  let cum = 0;
  return pts.map((p, i) => {
    cum += p.dailyGmv;
    return {
      ...p,
      cumulativeGmv: cum,
      targetPacing: Math.round(dailyTarget * (i + 1)),
    };
  });
}

export const ExecutiveSection: React.FC<ExecutiveSectionProps> = ({
  summary,
  videos,
  timeframe,
  dailyPacing,
  periodLabel,
  monthlyTargets = {},
  activeMonthKey = '2026-12',
  onSaveMonthlyTarget,
}) => {
  const [pacingView, setPacingView] = useState<PacingView>('dec');
  const [editingTarget, setEditingTarget] = useState(false);
  const [editMonth, setEditMonth] = useState(activeMonthKey);
  const [targetInput, setTargetInput] = useState(
    String(monthlyTargets[activeMonthKey] ?? DEFAULT_MONTHLY_TARGET)
  );

  const availableMonths = useMemo(() => {
    const set = new Set<string>([activeMonthKey, '2026-11', '2026-12']);
    for (const pt of dailyPacing ?? []) {
      set.add(pt.date.slice(0, 7));
    }
    return [...set].sort();
  }, [dailyPacing, activeMonthKey]);

  const rawPacing =
    dailyPacing && dailyPacing.length > 0 ? dailyPacing : buildDailyPacingSeries(videos);
  const monthlyStats = useMemo(
    () =>
      dailyPacing && dailyPacing.length > 0
        ? buildMonthlyStats(dailyPacing, monthlyTargets)
        : [],
    [dailyPacing, monthlyTargets]
  );
  const hasMultipleMonths = monthlyStats.length > 1;
  const pacingData = useMemo(() => {
    if (!hasMultipleMonths || !dailyPacing) return rawPacing;
    if (pacingView === 'nov') return buildMonthPacing(dailyPacing, '2026-11', monthlyTargets);
    if (pacingView === 'dec') return buildMonthPacing(dailyPacing, '2026-12', monthlyTargets);
    return rawPacing;
  }, [hasMultipleMonths, dailyPacing, rawPacing, pacingView, monthlyTargets]);
  const progressClamped = Math.min(100, Math.max(0, summary.achievementPct));

  const openTargetEditor = () => {
    setEditMonth(activeMonthKey);
    setTargetInput(String(monthlyTargets[activeMonthKey] ?? DEFAULT_MONTHLY_TARGET));
    setEditingTarget(true);
  };

  const handleSaveTargetSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const numeric = Number(targetInput.replace(/[^\d]/g, ''));
    if (numeric >= 1_000_000 && onSaveMonthlyTarget) {
      onSaveMonthlyTarget(editMonth, numeric);
      setEditingTarget(false);
    }
  };

  return (
    <section aria-labelledby="exec-heading" className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
        <div>
          <h2 id="exec-heading" className="text-xl font-bold tracking-tight text-zinc-900">
            Executive Performance
          </h2>
          <p className="text-xs text-zinc-500 mt-0.5">
            Direct attribution TikTok Shop Open API untuk video resmi @scentplus (tanpa Affiliate dan LIVE)
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs text-zinc-500 tabular-nums-mono">
          <span>
            Target periode:{' '}
            <span className="font-semibold text-zinc-900">{formatIdr(summary.gmvTarget)}</span>
          </span>
          {onSaveMonthlyTarget && (
            <button
              type="button"
              onClick={openTargetEditor}
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50"
            >
              <Pencil className="h-3 w-3" /> Atur Target
            </button>
          )}
        </div>
      </div>

      {editingTarget && (
        <form
          onSubmit={handleSaveTargetSubmit}
          className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 shadow-xs"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className="block text-[11px] font-medium text-zinc-600 mb-1">
                  Bulan Target
                </label>
                <select
                  value={editMonth}
                  onChange={(e) => {
                    const ym = e.target.value;
                    setEditMonth(ym);
                    setTargetInput(String(monthlyTargets[ym] ?? DEFAULT_MONTHLY_TARGET));
                  }}
                  className="rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-800 focus:border-emerald-500 focus:outline-none"
                >
                  {availableMonths.map((ym) => (
                    <option key={ym} value={ym}>
                      {formatMonthLabel(ym)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-zinc-600 mb-1">
                  Nominal Target GMV Bulanan (Rp)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={targetInput}
                  onChange={(e) => setTargetInput(e.target.value.replace(/[^\d]/g, ''))}
                  placeholder="300000000"
                  className="w-48 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-semibold tabular-nums-mono text-zinc-900 focus:border-emerald-500 focus:outline-none"
                />
                <span className="ml-2 text-[11px] text-emerald-800 font-medium tabular-nums-mono">
                  {formatIdr(Number(targetInput || 0))}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <div className="hidden md:flex items-center gap-1">
                {[250_000_000, 300_000_000, 400_000_000, 500_000_000].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setTargetInput(String(preset))}
                    className="rounded-md border border-zinc-200 bg-white px-2 py-1 text-[11px] text-zinc-600 hover:bg-zinc-50"
                  >
                    {preset / 1_000_000} jt
                  </button>
                ))}
              </div>
              <button
                type="submit"
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                <Check className="h-3.5 w-3.5" /> Simpan
              </button>
              <button
                type="button"
                onClick={() => setEditingTarget(false)}
                className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-600 hover:bg-zinc-50"
              >
                <X className="h-3.5 w-3.5" /> Batal
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Modern High-Contrast Studio Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Hero GMV Card */}
        <div className="lg:col-span-5 bg-white border border-zinc-200 rounded-xl p-6 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                GMV Actual vs Target
              </span>
              <span className="px-2 py-0.5 text-[11px] font-medium bg-zinc-100 text-zinc-600 border border-zinc-200 rounded-md">
                Direct Attribution API
              </span>
            </div>

            <div className="mt-4 flex items-baseline gap-3 flex-wrap">
              <span className="text-3xl sm:text-4xl 2xl:text-5xl font-extrabold tracking-tight text-zinc-900 leading-none tabular-nums-mono whitespace-nowrap">
                {formatIdr(summary.gmvActual)}
              </span>
              <span className="text-xs font-bold text-emerald-700 tabular-nums-mono bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md">
                {formatPct(summary.achievementPct, 1)}
              </span>
            </div>

            <div className="mt-5">
              <div className="flex items-center justify-between text-xs text-zinc-500 mb-1.5">
                <span>Progres pencapaian target</span>
                <span className="tabular-nums-mono font-medium text-zinc-900">
                  Sisa {formatIdr(summary.remainingTarget)}
                </span>
              </div>
              <div
                className="w-full h-2 bg-zinc-100 rounded-full overflow-hidden"
                role="progressbar"
                aria-valuenow={Math.round(progressClamped)}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="GMV target achievement"
              >
                <div
                  className="h-full bg-emerald-600 rounded-full transition-all duration-300"
                  style={{ width: `${progressClamped}%` }}
                />
              </div>
            </div>
          </div>

          <div className="mt-6 pt-4 border-t border-zinc-100 grid grid-cols-2 gap-4 text-xs">
            <div>
              <span className="text-zinc-400 block text-[11px]">GMV per video aktif</span>
              <span className="font-bold text-zinc-900 tabular-nums-mono text-sm mt-0.5 block">
                {formatIdr(summary.gmvPerContent, true)}
              </span>
            </div>
            <div>
              <span className="text-zinc-400 block text-[11px]">GMV per 1.000 views</span>
              <span className="font-bold text-emerald-700 tabular-nums-mono text-sm mt-0.5 block">
                {formatIdr(summary.gmvPer1000Views, true)}
              </span>
            </div>
          </div>
        </div>

        {/* 4 Clean Stat Cards */}
        <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="bg-white border border-zinc-200 rounded-xl p-5 shadow-xs flex flex-col justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Paid SKU Orders
            </span>
            <div className="my-2.5">
              <div className="text-3xl font-extrabold text-zinc-900 tabular-nums-mono tracking-tight">
                {formatNumber(summary.paidOrders)}
              </div>
              <div className="text-xs text-zinc-500 mt-1 tabular-nums-mono">
                {formatNumber(summary.unitsSold)} units terjual
              </div>
            </div>
            <div className="text-xs text-zinc-500 pt-3 border-t border-zinc-100 flex items-center justify-between">
              <span>Rata-rata per order</span>
              <span className="font-semibold text-zinc-900 tabular-nums-mono">
                {formatIdr(summary.paidOrders > 0 ? summary.gmvActual / summary.paidOrders : 0)}
              </span>
            </div>
          </div>

          <div className="bg-white border border-zinc-200 rounded-xl p-5 shadow-xs flex flex-col justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Sales-Generating Rate
            </span>
            <div className="my-2.5">
              <div className="text-3xl font-extrabold text-zinc-900 tabular-nums-mono tracking-tight">
                {formatPct(summary.salesGeneratingRate, 1)}
              </div>
              <div className="text-xs text-zinc-500 mt-1 tabular-nums-mono">
                {formatNumber(summary.salesGeneratingCount)} dari{' '}
                {formatNumber(summary.activeVideosCount ?? summary.contentPublished)} video aktif
              </div>
            </div>
            <div className="text-xs text-zinc-500 pt-3 border-t border-zinc-100 flex items-center justify-between">
              <span>Video publish periode ini</span>
              <span className="font-semibold text-zinc-900 tabular-nums-mono">
                {formatNumber(summary.contentPublished)} video
              </span>
            </div>
          </div>

          <div className="bg-white border border-zinc-200 rounded-xl p-5 shadow-xs flex flex-col justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Total Views & Clicks (est)
            </span>
            <div className="my-2.5">
              <div className="text-3xl font-extrabold text-zinc-900 tabular-nums-mono tracking-tight">
                {formatNumber(summary.totalViews, true)}
              </div>
              <div className="text-xs text-zinc-500 mt-1 tabular-nums-mono">
                {formatNumber(summary.totalProductClicks)} product clicks (est)
              </div>
            </div>
            <div className="text-xs text-zinc-500 pt-3 border-t border-zinc-100 flex items-center justify-between">
              <span>Product CTR organik</span>
              <span className="font-semibold text-zinc-900 tabular-nums-mono">
                {formatPct(summary.avgProductCtr)}
              </span>
            </div>
          </div>

          <div className="bg-white border border-zinc-200 rounded-xl p-5 shadow-xs flex flex-col justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Content Published
            </span>
            <div className="my-2.5">
              <div className="text-3xl font-extrabold text-zinc-900 tabular-nums-mono tracking-tight">
                {formatNumber(summary.contentPublished)}
              </div>
              <div className="text-xs text-zinc-500 mt-1 tabular-nums-mono">
                {formatNumber(summary.activeVideosCount ?? summary.contentPublished)} video aktif (incl. evergreen)
              </div>
            </div>
            <div className="text-xs text-zinc-500 pt-3 border-t border-zinc-100 flex items-center justify-between">
              <span>Click-to-Order CVR (est)</span>
              <span className="font-semibold text-zinc-900 tabular-nums-mono">
                {formatPct(summary.avgClickToOrderCvr)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Ringkasan Terpisah per Bulan (Nov vs Des) */}
      {timeframe === 'monthly' && hasMultipleMonths && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {monthlyStats.map((m) => (
            <div
              key={m.ym}
              className="bg-white border border-zinc-200 rounded-xl p-4 shadow-xs flex flex-col justify-between gap-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-bold text-zinc-900">{m.label}</div>
                  <div className="text-[11px] text-zinc-500">
                    {m.firstDay} – {m.lastDay} ({m.days} hari dari {m.daysInMonth} hari)
                  </div>
                </div>
                <span className="px-2 py-0.5 text-[11px] font-bold tabular-nums-mono rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200">
                  {formatPct(m.achievementPct, 1)} target {formatIdr(m.target, true)}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-3 pt-2 border-t border-zinc-100 text-xs">
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-zinc-400">GMV</div>
                  <div className="font-bold text-zinc-900 tabular-nums-mono mt-0.5">
                    {formatIdr(m.gmv, true)}
                  </div>
                  <div className="text-[10px] text-zinc-500 tabular-nums-mono">
                    {formatIdr(m.avgDailyGmv, true)}/hari
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-zinc-400">Orders</div>
                  <div className="font-bold text-zinc-900 tabular-nums-mono mt-0.5">
                    {formatNumber(m.orders)}
                  </div>
                  <div className="text-[10px] text-zinc-500 tabular-nums-mono">
                    Pacing {formatPct(m.pacingPct, 0)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-zinc-400">Views</div>
                  <div className="font-bold text-zinc-900 tabular-nums-mono mt-0.5">
                    {formatNumber(m.views, true)}
                  </div>
                  <div className="text-[10px] text-zinc-500">Official video</div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Main Hero Chart: Cumulative GMV Pacing */}
      {pacingData.length > 0 && (() => {
        const latestPt = pacingData[pacingData.length - 1];
        const actualCum = latestPt?.cumulativeGmv ?? 0;
        const expectedCum = latestPt?.targetPacing ?? 0;
        const gap = actualCum - expectedCum;
        const avgDaily = pacingData.length > 0 ? actualCum / pacingData.length : 0;
        const latestDate =
          latestPt && 'date' in latestPt && typeof latestPt.date === 'string'
            ? latestPt.date
            : '';
        const ptYm = latestDate.slice(0, 7) || activeMonthKey;
        const [yNum, mNum] = ptYm.split('-').map(Number);
        const daysInMonth = yNum && mNum ? new Date(yNum, mNum, 0).getDate() : 30;
        const lastDayNum = Number(latestDate.slice(8, 10) || pacingData.length);
        const remainingDays = Math.max(0, daysInMonth - lastDayNum);
        const monthTargetVal = monthlyTargets[ptYm] ?? summary.gmvTarget;
        const remainingTarget = Math.max(0, monthTargetVal - actualCum);
        const neededPerDay = remainingDays > 0 ? remainingTarget / remainingDays : remainingTarget;

        return (
        <div className="bg-white border border-zinc-200 rounded-xl p-6 shadow-xs">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-4">
            <div>
              <h3 className="text-base font-bold tracking-tight text-zinc-900">
                Progres Omzet Terkumpul vs Jalur Target ({formatIdr(summary.gmvTarget, true)})
              </h3>
              <p className="text-xs text-zinc-500 mt-0.5">
                {periodLabel ? `${periodLabel} • ` : ''}Garis hijau = omzet yang sudah masuk • Garis putus-putus = target yang seharusnya tercapai per hari
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-500">
              {hasMultipleMonths && (
                <div
                  role="tablist"
                  aria-label="Pilih bulan pacing"
                  className="inline-flex items-center bg-zinc-100 p-0.5 rounded-lg border border-zinc-200"
                >
                  {(
                    [
                      { id: 'dec', label: 'Des 2026 (MTD)' },
                      { id: 'nov', label: 'Nov 2026' },
                      { id: 'all', label: 'Gabungan' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={pacingView === tab.id}
                      onClick={() => setPacingView(tab.id)}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md transition-all ${
                        pacingView === tab.id
                          ? 'bg-white text-zinc-900 font-semibold shadow-2xs'
                          : 'text-zinc-600 hover:text-zinc-900'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              )}
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-600" />
                Omzet Terkumpul
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-4 border-t-2 border-dashed border-zinc-400" />
                Jalur Target Ideal
              </span>
            </div>
          </div>

          <div className="mb-4 grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div className="rounded-lg border border-zinc-200/80 bg-zinc-50/70 px-3.5 py-2.5">
              <div className="text-[11px] text-zinc-500">
                Omzet Masuk (s.d. {latestPt?.day || 'akhir periode'})
              </div>
              <div className="mt-0.5 flex items-baseline gap-2">
                <span className="text-sm font-bold tabular-nums-mono text-zinc-900">
                  {formatIdr(actualCum, true)}
                </span>
                <span className="text-[11px] text-zinc-500 tabular-nums-mono">
                  ({formatIdr(avgDaily, true)}/hari)
                </span>
              </div>
            </div>

            <div className="rounded-lg border border-zinc-200/80 bg-zinc-50/70 px-3.5 py-2.5">
              <div className="text-[11px] text-zinc-500">
                Seharusnya per {latestPt?.day || 'hari ini'}
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-2">
                <span className="text-sm font-bold tabular-nums-mono text-zinc-900">
                  {formatIdr(expectedCum, true)}
                </span>
                <span
                  className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold tabular-nums-mono ${
                    gap >= 0
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {gap >= 0
                    ? `+${formatIdr(gap, true)} di atas jadwal`
                    : `Tertinggal ${formatIdr(Math.abs(gap), true)}`}
                </span>
              </div>
            </div>

            <div className="rounded-lg border border-zinc-200/80 bg-zinc-50/70 px-3.5 py-2.5">
              <div className="text-[11px] text-zinc-500">
                {remainingDays > 0 ? `Kejaran Harian (${remainingDays} hari sisa)` : 'Status Akhir Bulan'}
              </div>
              <div className="mt-0.5 flex items-baseline gap-2">
                <span className="text-sm font-bold tabular-nums-mono text-emerald-700">
                  {remainingTarget > 0 ? `${formatIdr(neededPerDay, true)} / hari` : 'Target Tercapai'}
                </span>
                {remainingTarget > 0 && remainingDays > 0 && (
                  <span className="text-[11px] text-zinc-500 tabular-nums-mono">
                    (sisa {formatIdr(remainingTarget, true)})
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={pacingData} margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
                <defs>
                  <linearGradient id="gmvFillGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#059669" stopOpacity={0.18} />
                    <stop offset="95%" stopColor="#059669" stopOpacity={0.01} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#f4f4f5" vertical={false} />
                <XAxis
                  dataKey="day"
                  tick={{ fontSize: 11, fill: '#71717a' }}
                  axisLine={false}
                  tickLine={false}
                  interval={pacingData.length <= 10 ? 0 : 3}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: '#71717a' }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) => `${Math.round(v / 1_000_000)}jt`}
                  width={44}
                />
                <Tooltip
                  formatter={(value: number, name: string) => [
                    formatIdr(value),
                    name === 'cumulativeGmv' ? 'Omzet Terkumpul' : 'Jalur Target Ideal',
                  ]}
                  contentStyle={{
                    borderRadius: '8px',
                    border: '1px solid #e4e4e7',
                    backgroundColor: '#ffffff',
                    fontSize: '12px',
                    boxShadow: '0 4px 12px rgb(0 0 0 / 0.08)',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="targetPacing"
                  stroke="#a1a1aa"
                  strokeWidth={1.5}
                  strokeDasharray="4 4"
                  fill="none"
                />
                <Area
                  type="monotone"
                  dataKey="cumulativeGmv"
                  stroke="#059669"
                  strokeWidth={2}
                  fill="url(#gmvFillGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
        );
      })()}
    </section>
  );
};
