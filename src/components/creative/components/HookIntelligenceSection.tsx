'use client';

import React from 'react';
import { HookMetrics } from '../types/dashboard';
import { formatIdr, formatNumber, formatPct } from '../utils/analyticsEngine';
import { ActionBadge } from './Badges';

interface HookIntelligenceSectionProps {
  hooks: HookMetrics[];
}

export const HookIntelligenceSection: React.FC<HookIntelligenceSectionProps> = ({ hooks }) => {
  const activeHooks = hooks.filter((h) => h.totalVideos > 0);
  const highestGmv = [...activeHooks].sort((a, b) => b.gmv - a.gmv)[0];
  const highestCtr = [...activeHooks].sort((a, b) => b.productCtr - a.productCtr)[0];
  const viewsDriver = [...activeHooks].sort((a, b) => b.avgViews - a.avgViews)[0];
  const needsRetest = hooks.filter((h) => h.role === 'Needs Retest');

  const roleStyle: Record<HookMetrics['role'], string> = {
    'Sales Driver': 'bg-emerald-50 text-emerald-700 border-emerald-200/80',
    Balanced: 'bg-zinc-900 text-white border-zinc-900',
    'Views Driver': 'bg-zinc-100 text-zinc-700 border-zinc-200',
    'Needs Retest': 'bg-zinc-50 text-zinc-500 border-zinc-200',
  };

  return (
    <section aria-labelledby="hook-intel-heading" className="space-y-4">
      <div>
        <h2 id="hook-intel-heading" className="text-xl font-bold tracking-tight text-zinc-900">
          Hook & Creative Intelligence
        </h2>
        <p className="text-xs text-zinc-500 mt-0.5">
          Klasifikasi 7 kategori hook untuk membedakan secara tegas hook penghasil views dan hook penghasil sales
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white border border-zinc-200 rounded-xl p-4 shadow-xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
            Hook GMV tertinggi
          </div>
          <div className="text-lg font-bold tracking-tight text-emerald-700 mt-1.5">
            {highestGmv?.hookCategory ?? '-'}
          </div>
          <div className="text-xs text-zinc-500 tabular-nums-mono mt-1">
            {highestGmv ? `${formatIdr(highestGmv.gmv, true)} (${highestGmv.totalVideos} video)` : '-'}
          </div>
        </div>

        <div className="bg-white border border-zinc-200 rounded-xl p-4 shadow-xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
            Hook CTR tertinggi
          </div>
          <div className="text-lg font-bold tracking-tight text-zinc-900 mt-1.5">
            {highestCtr?.hookCategory ?? '-'}
          </div>
          <div className="text-xs text-zinc-500 tabular-nums-mono mt-1">
            {highestCtr ? `CTR ${formatPct(highestCtr.productCtr)} • CVR ${formatPct(highestCtr.clickToOrderCvr)}` : '-'}
          </div>
        </div>

        <div className="bg-white border border-zinc-200 rounded-xl p-4 shadow-xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
            Penghasil views tertinggi
          </div>
          <div className="text-lg font-bold tracking-tight text-zinc-900 mt-1.5">
            {viewsDriver?.hookCategory ?? '-'}
          </div>
          <div className="text-xs text-zinc-500 tabular-nums-mono mt-1">
            {viewsDriver ? `Avg ${formatNumber(viewsDriver.avgViews, true)} views/video` : '-'}
          </div>
        </div>

        <div className="bg-white border border-zinc-200 rounded-xl p-4 shadow-xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
            Hook untuk diuji ulang
          </div>
          <div className="text-lg font-bold tracking-tight text-zinc-900 mt-1.5 truncate">
            {needsRetest.length > 0
              ? needsRetest
                  .map((h) => h.hookCategory)
                  .slice(0, 2)
                  .join(', ')
              : 'Semua tervalidasi'}
          </div>
          <div className="text-xs text-zinc-500 mt-1">
            {needsRetest.length} kategori butuh variasi uji
          </div>
        </div>
      </div>

      <div className="bg-white border border-zinc-200 rounded-xl shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-zinc-50 border-b border-zinc-200">
                <th className="py-2.5 px-4 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                  Kategori Hook
                </th>
                <th className="py-2.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                  Peran Utama
                </th>
                <th className="py-2.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 text-right">
                  Video
                </th>
                <th className="py-2.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 text-right">
                  Avg Views
                </th>
                <th className="py-2.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 text-right">
                  CTR
                </th>
                <th className="py-2.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 text-right">
                  CVR
                </th>
                <th className="py-2.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 text-right">
                  GMV / 1K
                </th>
                <th className="py-2.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 text-right">
                  Total GMV
                </th>
                <th className="py-2.5 px-4 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 text-right">
                  Aksi
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 text-xs">
              {hooks.map((h) => (
                <tr key={h.hookCategory} className="hover:bg-zinc-50 transition-colors">
                  <td className="py-3 px-4 font-semibold text-zinc-900 whitespace-nowrap">
                    {h.hookCategory}
                  </td>
                  <td className="py-3 px-3 whitespace-nowrap">
                    <span
                      className={`inline-flex items-center px-2 py-0.5 text-[11px] font-medium border rounded-md ${roleStyle[h.role]}`}
                    >
                      {h.role}
                    </span>
                  </td>
                  <td className="py-3 px-3 text-right tabular-nums-mono text-zinc-600">
                    {h.totalVideos}
                  </td>
                  <td className="py-3 px-3 text-right tabular-nums-mono text-zinc-600">
                    {formatNumber(h.avgViews, true)}
                  </td>
                  <td className="py-3 px-3 text-right tabular-nums-mono font-medium text-zinc-900">
                    {formatPct(h.productCtr)}
                  </td>
                  <td className="py-3 px-3 text-right tabular-nums-mono text-zinc-600">
                    {formatPct(h.clickToOrderCvr)}
                  </td>
                  <td className="py-3 px-3 text-right tabular-nums-mono text-zinc-600">
                    {formatIdr(h.gmvPer1000Views, true)}
                  </td>
                  <td className="py-3 px-3 text-right tabular-nums-mono font-bold text-emerald-700 whitespace-nowrap">
                    {formatIdr(h.gmv, true)}
                  </td>
                  <td className="py-3 px-4 text-right">
                    <ActionBadge priority={h.actionPriority} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
};
