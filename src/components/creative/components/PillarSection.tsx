'use client';

import React from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ContentPillar, PillarMetrics } from '../types/dashboard';
import { formatIdr, formatNumber, formatPct } from '../utils/analyticsEngine';
import { ActionBadge } from './Badges';

interface PillarSectionProps {
  pillars: PillarMetrics[];
  selectedPillar: ContentPillar | 'ALL';
  onSelectPillar: (pillar: ContentPillar | 'ALL') => void;
}

export const PillarSection: React.FC<PillarSectionProps> = ({
  pillars,
  selectedPillar,
  onSelectPillar,
}) => {
  const bestEfficiency = [...pillars].sort((a, b) => b.gmvPerContent - a.gmvPerContent)[0];
  const chartData = pillars.map((p) => ({
    name: p.pillar,
    gmvPerContent: Math.round(p.gmvPerContent),
    gmv: p.gmv,
    isBest: bestEfficiency && p.pillar === bestEfficiency.pillar,
  }));

  return (
    <section aria-labelledby="pillar-heading" className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
        <div>
          <h2 id="pillar-heading" className="text-xl font-bold tracking-tight text-zinc-900">
            Content Pillar Performance
          </h2>
          <p className="text-xs text-zinc-500 mt-0.5">
            Perbandingan 6 pillar wajib @scentplus — klik baris pillar untuk memfilter reels terkait
          </p>
        </div>
        {selectedPillar !== 'ALL' && (
          <button
            type="button"
            onClick={() => onSelectPillar('ALL')}
            className="text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-1 transition-colors self-start sm:self-auto"
          >
            Reset filter pillar: {selectedPillar}
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className="xl:col-span-8 bg-white border border-zinc-200 rounded-xl shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-zinc-50 border-b border-zinc-200">
                  <th className="py-2.5 px-3.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">Pillar</th>
                  <th className="py-2.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 text-right">Konten</th>
                  <th className="py-2.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 text-right">Views</th>
                  <th className="py-2.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 text-right">GMV (Share)</th>
                  <th className="py-2.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 text-right">Orders</th>
                  <th className="py-2.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 text-right">CTR / CVR</th>
                  <th className="py-2.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 text-right">GMV / Video</th>
                  <th className="py-2.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 text-right">Sales Rate</th>
                  <th className="py-2.5 px-3.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 text-xs">
                {pillars.map((p) => {
                  const isActive = selectedPillar === p.pillar;
                  return (
                    <tr
                      key={p.pillar}
                      className={`transition-colors ${
                        isActive ? 'bg-emerald-50/60' : 'hover:bg-zinc-50'
                      }`}
                    >
                      <td className="py-3 px-3.5 font-semibold text-zinc-900 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onSelectPillar(isActive ? 'ALL' : p.pillar)}
                          className="text-left hover:text-emerald-700 transition-colors"
                        >
                          {p.pillar}
                        </button>
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums-mono text-zinc-600">
                        {p.totalContent}
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums-mono text-zinc-600">
                        {formatNumber(p.views, true)}
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums-mono whitespace-nowrap">
                        <div className="font-semibold text-zinc-900">{formatIdr(p.gmv, true)}</div>
                        <div className="text-[10px] text-zinc-400 font-medium">
                          {formatPct(p.gmvContributionPct, 1)}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums-mono text-zinc-600">
                        {formatNumber(p.paidOrders)}
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums-mono whitespace-nowrap">
                        <div className="text-zinc-800">{formatPct(p.productCtr)}</div>
                        <div className="text-[10px] text-zinc-400 font-medium">
                          {formatPct(p.clickToOrderCvr)}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums-mono font-bold text-emerald-700 whitespace-nowrap">
                        {formatIdr(p.gmvPerContent, true)}
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums-mono text-zinc-600">
                        {formatPct(p.salesGeneratingRate, 0)}
                      </td>
                      <td className="py-3 px-3.5 text-right whitespace-nowrap">
                        <ActionBadge priority={p.actionPriority} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="px-4 py-3 border-t border-zinc-100 bg-zinc-50/60 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-[11px] text-zinc-600">
            <div className="flex items-start gap-2">
              <ActionBadge priority="SCALE" />
              <span>GMV/video ≥ 1,15× rata-rata & Sales Rate ≥ 80% — perbanyak produksi.</span>
            </div>
            <div className="flex items-start gap-2">
              <ActionBadge priority="TEST" />
              <span>Belum ada video (0) atau baru ≤ 2 video dengan sinyal bagus (≥ 0,65× rata-rata) — tes 3–5 video lagi.</span>
            </div>
            <div className="flex items-start gap-2">
              <ActionBadge priority="OPTIMIZE" />
              <span>Sudah jalan tapi belum tembus Scale — perbaiki hook, jembatan produk (CTR), atau offer (CVR).</span>
            </div>
            <div className="flex items-start gap-2">
              <ActionBadge priority="STOP" />
              <span>Sudah ≥ 2 video namun GMV/video &lt; 0,35× rata-rata — hentikan atau ganti angle.</span>
            </div>
          </div>
        </div>

        <div className="xl:col-span-4 bg-white border border-zinc-200 rounded-xl p-5 shadow-xs flex flex-col justify-between">
          <div>
            <h3 className="text-base font-bold tracking-tight text-zinc-900">Efisiensi GMV per Video</h3>
            <p className="text-xs text-zinc-500 mt-0.5">
              Pillar dengan rata-rata monetisasi tertinggi disorot warna emerald
            </p>
          </div>
          <div className="h-60 w-full mt-4">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={chartData}
                layout="vertical"
                margin={{ top: 4, right: 16, left: 4, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#f4f4f5" horizontal={false} />
                <XAxis
                  type="number"
                  tick={{ fontSize: 11, fill: '#71717a' }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) => `${(v / 1_000_000).toFixed(1)}jt`}
                />
                <YAxis
                  type="category"
                  dataKey="name"
                  tick={{ fontSize: 11, fill: '#3f3f46' }}
                  axisLine={false}
                  tickLine={false}
                  width={118}
                />
                <Tooltip
                  formatter={(value: number) => [formatIdr(value), 'GMV / Video']}
                  contentStyle={{
                    borderRadius: '8px',
                    border: '1px solid #e4e4e7',
                    backgroundColor: '#ffffff',
                    fontSize: '12px',
                    boxShadow: '0 4px 12px rgb(0 0 0 / 0.08)',
                  }}
                />
                <Bar dataKey="gmvPerContent" radius={[0, 4, 4, 0]} barSize={16}>
                  {chartData.map((entry) => (
                    <Cell key={entry.name} fill={entry.isBest ? '#059669' : '#27272a'} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          {bestEfficiency && (
            <div className="mt-3 pt-3 border-t border-zinc-100 text-xs text-zinc-500">
              Pillar paling efisien:{' '}
              <span className="font-semibold text-emerald-700">{bestEfficiency.pillar}</span> (
              <span className="tabular-nums-mono font-bold text-zinc-900">
                {formatIdr(bestEfficiency.gmvPerContent, true)}
              </span>{' '}
              / video)
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
