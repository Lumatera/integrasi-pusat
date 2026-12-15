'use client';

import React, { useMemo, useState } from 'react';
import { ExternalLink, Play, Search, Trophy } from 'lucide-react';
import { ALL_HOOK_CATEGORIES, ALL_PILLARS, EnrichedVideo } from '../types/dashboard';
import { formatIdr, formatNumber, formatPct } from '../utils/analyticsEngine';
import { ActionBadge } from './Badges';

interface WinningLibrarySectionProps {
  videos: EnrichedVideo[];
  onSelectVideo: (video: EnrichedVideo) => void;
}

export const WinningLibrarySection: React.FC<WinningLibrarySectionProps> = ({
  videos,
  onSelectVideo,
}) => {
  const [query, setQuery] = useState('');
  const [pillarFilter, setPillarFilter] = useState<string>('ALL');
  const [hookFilter, setHookFilter] = useState<string>('ALL');

  const winners = useMemo(() => {
    return videos
      .filter(
        (v) =>
          v.gmv >= 1_500_000 ||
          v.funnelDiagnosis === 'winning_creative' ||
          v.funnelDiagnosis === 'remake_scale'
      )
      .filter((v) => (pillarFilter === 'ALL' ? true : v.pillar === pillarFilter))
      .filter((v) => (hookFilter === 'ALL' ? true : v.hookCategory === hookFilter))
      .filter((v) => {
        if (!query.trim()) return true;
        const q = query.toLowerCase();
        return (
          v.title.toLowerCase().includes(q) ||
          v.productName.toLowerCase().includes(q) ||
          v.hookOpening.toLowerCase().includes(q) ||
          v.id.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.gmv - a.gmv)
      .slice(0, 12);
  }, [videos, query, pillarFilter, hookFilter]);

  return (
    <section aria-labelledby="winning-lib-heading" className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
        <div>
          <h2 id="winning-lib-heading" className="text-xl font-bold tracking-tight text-zinc-900">
            Winning Creative Swipe File
          </h2>
          <p className="text-xs text-zinc-500 mt-0.5">
            Referensi konten terbukti menghasilkan sales untuk remake hook, variasi angle, dan scale produksi
          </p>
        </div>
        <span className="text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-md px-2.5 py-0.5 tabular-nums-mono self-start sm:self-auto">
          {winners.length} winning assets
        </span>
      </div>

      {/* Filters */}
      <div className="bg-white border border-zinc-200 rounded-xl p-4 shadow-xs grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label htmlFor="lib-search" className="block text-xs font-medium text-zinc-700 mb-1.5">
            Cari produk atau hook
          </label>
          <div className="relative">
            <Search
              className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              id="lib-search"
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Dominant, Pro Player, Membalas..."
              className="w-full pl-8 pr-3 py-2 text-xs bg-zinc-50 border border-zinc-200 rounded-lg focus:bg-white focus:border-zinc-900 outline-none transition-colors"
            />
          </div>
        </div>

        <div>
          <label htmlFor="lib-pillar" className="block text-xs font-medium text-zinc-700 mb-1.5">
            Pillar
          </label>
          <select
            id="lib-pillar"
            value={pillarFilter}
            onChange={(e) => setPillarFilter(e.target.value)}
            className="w-full px-3 py-2 text-xs bg-zinc-50 border border-zinc-200 rounded-lg focus:bg-white focus:border-zinc-900 outline-none transition-colors"
          >
            <option value="ALL">Semua Pillar</option>
            {ALL_PILLARS.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="lib-hook" className="block text-xs font-medium text-zinc-700 mb-1.5">
            Hook category
          </label>
          <select
            id="lib-hook"
            value={hookFilter}
            onChange={(e) => setHookFilter(e.target.value)}
            className="w-full px-3 py-2 text-xs bg-zinc-50 border border-zinc-200 rounded-lg focus:bg-white focus:border-zinc-900 outline-none transition-colors"
          >
            <option value="ALL">Semua Hook</option>
            {ALL_HOOK_CATEGORIES.map((h) => (
              <option key={h} value={h}>
                {h}
              </option>
            ))}
          </select>
        </div>
      </div>

      {winners.length === 0 ? (
        <div className="bg-white border border-zinc-200 rounded-xl p-8 text-center">
          <Trophy className="w-6 h-6 text-zinc-400 mx-auto mb-2" aria-hidden="true" />
          <p className="text-sm font-semibold text-zinc-900">Tidak ada winning creative yang cocok</p>
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setPillarFilter('ALL');
              setHookFilter('ALL');
            }}
            className="mt-3 px-3 py-1.5 text-xs font-medium text-zinc-800 bg-zinc-100 border border-zinc-200 rounded-lg hover:bg-zinc-200"
          >
            Reset filter
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
          {winners.map((v) => (
            <div
              key={v.id}
              className="bg-white border border-zinc-200 hover:border-zinc-300 rounded-xl p-4 shadow-xs hover:shadow-sm flex flex-col justify-between gap-3.5 transition-all"
            >
              <div className="flex items-start gap-3">
                <button
                  type="button"
                  onClick={() => onSelectVideo(v)}
                  aria-label={`Putar ${v.title}`}
                  className="relative w-18 h-26 rounded-lg overflow-hidden bg-zinc-900 border border-zinc-200 shrink-0 group"
                >
                  {v.coverUrl ? (
                    <>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={v.coverUrl}
                        alt={v.title}
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        className="w-full h-full object-cover"
                      />
                    </>
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-[11px] tabular-nums-mono text-zinc-400">
                      {v.id.slice(-4)}
                    </div>
                  )}
                  <div className="absolute inset-0 bg-black/25 flex items-center justify-center">
                    <span className="w-7 h-7 rounded-full bg-white/90 text-zinc-900 flex items-center justify-center shadow-xs">
                      <Play className="w-3 h-3 fill-current ml-0.5" aria-hidden="true" />
                    </span>
                  </div>
                </button>

                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-[11px] font-medium text-zinc-600 truncate">
                      {v.productName}
                    </span>
                    <ActionBadge priority={v.actionPriority} />
                  </div>
                  <button
                    type="button"
                    onClick={() => onSelectVideo(v)}
                    className="text-left text-xs font-semibold text-zinc-900 hover:text-emerald-700 line-clamp-2 leading-snug transition-colors"
                  >
                    {v.title}
                  </button>
                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-zinc-500">
                    <span className="font-medium text-zinc-700">{v.pillar}</span>
                    <span>•</span>
                    <span>{v.hookCategory}</span>
                    <span>•</span>
                    <span>{v.format}</span>
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-zinc-100 flex items-center justify-between gap-2">
                <div className="grid grid-cols-4 gap-2 text-[11px] flex-1">
                  <div>
                    <span className="text-zinc-400 text-[10px] uppercase font-medium block">
                      Views
                    </span>
                    <span className="font-semibold text-zinc-800 tabular-nums-mono">
                      {formatNumber(v.views, true)}
                    </span>
                  </div>
                  <div>
                    <span className="text-zinc-400 text-[10px] uppercase font-medium block">
                      CTR
                    </span>
                    <span className="font-semibold text-zinc-800 tabular-nums-mono">
                      {formatPct(v.productCtr, 1)}
                    </span>
                  </div>
                  <div>
                    <span className="text-zinc-400 text-[10px] uppercase font-medium block">
                      Orders
                    </span>
                    <span className="font-semibold text-zinc-800 tabular-nums-mono">
                      {v.paidOrders}
                    </span>
                  </div>
                  <div>
                    <span className="text-zinc-400 text-[10px] uppercase font-medium block">
                      GMV
                    </span>
                    <span className="font-bold text-emerald-700 tabular-nums-mono">
                      {formatIdr(v.gmv, true)}
                    </span>
                  </div>
                </div>

                <a
                  href={v.videoUrl}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={`Buka video ${v.id}`}
                  className="p-1.5 rounded-lg border border-zinc-200 text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 shrink-0 transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                </a>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
};
