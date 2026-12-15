'use client';

import React from 'react';
import { CreativeGapItem, EnrichedVideo, ProductMetrics } from '../types/dashboard';
import { ActionBadge, ConfidenceBadge } from './Badges';

interface CreativeGapSectionProps {
  gaps: CreativeGapItem[];
  videos: EnrichedVideo[];
  products: ProductMetrics[];
  onSelectVideo: (video: EnrichedVideo) => void;
  onSelectProduct: (product: ProductMetrics) => void;
}

export const CreativeGapSection: React.FC<CreativeGapSectionProps> = ({
  gaps,
  videos,
  products,
  onSelectVideo,
  onSelectProduct,
}) => {
  return (
    <section aria-labelledby="gap-heading" className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
        <div>
          <h2 id="gap-heading" className="text-xl font-bold tracking-tight text-zinc-900">
            Creative Gap & Opportunity
          </h2>
          <p className="text-xs text-zinc-500 mt-0.5">
            Pillar dan produk kurang produksi, hook belum diuji, views tinggi tanpa sales, dan winning creative yang belum direplikasi
          </p>
        </div>
        <span className="text-xs font-medium text-zinc-600 bg-zinc-100 border border-zinc-200 rounded-md px-2.5 py-0.5 tabular-nums-mono self-start sm:self-auto">
          {gaps.length} temuan aktif
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
        {gaps.map((gap) => {
          const linkedVideo = gap.relatedVideoId
            ? videos.find((v) => v.id === gap.relatedVideoId)
            : undefined;
          const linkedProduct = gap.relatedProductId
            ? products.find((p) => p.productId === gap.relatedProductId)
            : undefined;

          return (
            <div
              key={gap.id}
              className="bg-white border border-zinc-200 hover:border-zinc-300 rounded-xl p-5 shadow-xs flex flex-col justify-between gap-3 transition-colors"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                    {gap.category}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <ConfidenceBadge level={gap.confidence} />
                    <ActionBadge priority={gap.priority} />
                  </div>
                </div>
                <h3 className="text-sm font-bold tracking-tight text-zinc-900 leading-snug">
                  {gap.title}
                </h3>
                <p className="text-xs text-zinc-600 leading-relaxed">{gap.detail}</p>
              </div>

              {(linkedVideo || linkedProduct) && (
                <div className="pt-3 border-t border-zinc-100">
                  {linkedVideo && (
                    <button
                      type="button"
                      onClick={() => onSelectVideo(linkedVideo)}
                      className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 transition-colors"
                    >
                      Buka video {linkedVideo.id.slice(-6)}
                    </button>
                  )}
                  {!linkedVideo && linkedProduct && (
                    <button
                      type="button"
                      onClick={() => onSelectProduct(linkedProduct)}
                      className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 transition-colors"
                    >
                      Lihat produk {linkedProduct.productName}
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
};
