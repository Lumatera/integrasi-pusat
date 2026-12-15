'use client';

import React, { useState } from 'react';
import { ChevronRight, Package } from 'lucide-react';
import { ProductMetrics } from '../types/dashboard';
import { formatIdr, formatNumber, formatPct } from '../utils/analyticsEngine';

interface TopProductsSectionProps {
  products: ProductMetrics[];
  onSelectProduct: (product: ProductMetrics) => void;
}

export const TopProductsSection: React.FC<TopProductsSectionProps> = ({
  products,
  onSelectProduct,
}) => {
  const [sortBy, setSortBy] = useState<'gmv' | 'units'>('gmv');

  const topFive = [...products]
    .sort((a, b) => (sortBy === 'gmv' ? b.gmv - a.gmv : b.unitsSold - a.unitsSold))
    .slice(0, 5);

  return (
    <section aria-labelledby="products-heading" className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h2 id="products-heading" className="text-xl font-bold tracking-tight text-zinc-900">
            Top 5 Product Sold from Video
          </h2>
          <p className="text-xs text-zinc-500 mt-0.5">
            Klik Lihat Video untuk drill-down dari produk ke daftar video, hook, pillar, dan angle pendorong sales
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Ranking Produk"
          className="inline-flex items-center gap-1 bg-zinc-100 p-0.5 rounded-lg border border-zinc-200 self-start sm:self-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={sortBy === 'gmv'}
            onClick={() => setSortBy('gmv')}
            className={`px-3 py-1 text-xs font-medium rounded-md transition-all ${
              sortBy === 'gmv'
                ? 'bg-white text-zinc-900 font-semibold shadow-2xs'
                : 'text-zinc-600 hover:text-zinc-900'
            }`}
          >
            Top 5 by GMV
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={sortBy === 'units'}
            onClick={() => setSortBy('units')}
            className={`px-3 py-1 text-xs font-medium rounded-md transition-all ${
              sortBy === 'units'
                ? 'bg-white text-zinc-900 font-semibold shadow-2xs'
                : 'text-zinc-600 hover:text-zinc-900'
            }`}
          >
            Top 5 by Units Sold
          </button>
        </div>
      </div>

      <div className="bg-white border border-zinc-200 rounded-xl shadow-xs overflow-hidden">
        {topFive.length === 0 ? (
          <div className="p-8 text-center">
            <Package className="w-6 h-6 text-zinc-400 mx-auto mb-2" aria-hidden="true" />
            <p className="text-sm font-semibold text-zinc-900">Belum ada penjualan produk</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-zinc-50 border-b border-zinc-200">
                  <th className="py-2.5 px-3.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">Produk</th>
                  <th className="py-2.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 text-right">Units Sold</th>
                  <th className="py-2.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 text-right">Orders</th>
                  <th className="py-2.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 text-right">GMV</th>
                  <th className="py-2.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 text-right">Kontribusi</th>
                  <th className="py-2.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 text-right">Video Sales</th>
                  <th className="py-2.5 px-3.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 text-right">Drill-Down</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 text-xs">
                {topFive.map((prod, idx) => (
                  <tr key={prod.productId} className="hover:bg-zinc-50 transition-colors">
                    <td className="py-3 px-3.5">
                      <div className="flex items-center gap-3">
                        <span className="tabular-nums-mono text-[11px] font-bold text-zinc-400 w-4">
                          {idx + 1}
                        </span>
                        <div
                          className="w-8 h-8 rounded-lg flex items-center justify-center font-bold text-xs shrink-0 bg-zinc-100 text-zinc-900 border border-zinc-200"
                          aria-hidden="true"
                        >
                          {prod.code}
                        </div>
                        <div className="min-w-0 max-w-xs">
                          <div className="font-semibold text-zinc-900 truncate">
                            {prod.productName}
                          </div>
                          <div className="text-[11px] text-zinc-500 truncate">{prod.variant}</div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums-mono font-bold text-zinc-900">
                      {formatNumber(prod.unitsSold)}
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums-mono text-zinc-600">
                      {formatNumber(prod.paidOrders)}
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums-mono font-bold text-emerald-700 whitespace-nowrap">
                      {formatIdr(prod.gmv, true)}
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums-mono text-zinc-600">
                      <div className="inline-flex items-center gap-2 justify-end">
                        <div className="w-16 h-1.5 bg-zinc-100 rounded-full overflow-hidden hidden sm:block">
                          <div
                            className="h-full bg-emerald-600 rounded-full"
                            style={{ width: `${Math.min(100, prod.gmvContributionPct)}%` }}
                          />
                        </div>
                        <span className="font-medium text-zinc-800">{formatPct(prod.gmvContributionPct, 1)}</span>
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums-mono text-zinc-600">
                      {prod.salesGeneratingVideos} / {prod.totalVideos}
                    </td>
                    <td className="py-3 px-3.5 text-right">
                      <button
                        type="button"
                        onClick={() => onSelectProduct(prod)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-zinc-800 hover:text-zinc-950 hover:bg-zinc-100 bg-zinc-50 border border-zinc-200 rounded-lg transition-colors"
                      >
                        Lihat Video
                        <ChevronRight className="w-3.5 h-3.5 text-zinc-400" aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
};
