'use client';

import React, { useMemo, useState } from 'react';
import { ExternalLink, Film, Info, LayoutGrid, List, Play, SlidersHorizontal } from 'lucide-react';
import { ContentPillar, EnrichedVideo } from '../types/dashboard';
import { formatIdr, formatNumber, formatPct } from '../utils/analyticsEngine';
import { ActionBadge, AgeCohortBadge, DiagnosisPill } from './Badges';

function cleanCaption(title: string): string {
  const stripped = title.replace(/#[^\s#]+/g, '').replace(/\s{2,}/g, ' ').trim();
  return stripped.length > 0 ? stripped : title;
}

const MONTHS_ID = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
function formatShortDate(iso: string): string {
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  const day = parseInt(parts[2], 10);
  const monthIdx = parseInt(parts[1], 10) - 1;
  const year = parts[0];
  if (Number.isNaN(day) || monthIdx < 0 || monthIdx > 11) return iso;
  return `${day} ${MONTHS_ID[monthIdx]} ${year}`;
}

type RankingTab = 'gmv' | 'views' | 'interaction' | 'clicks' | 'cvr' | 'weak';
type PublishScope = 'all' | 'nov2026' | 'des2026';
type DisplayMode = 'reels' | 'list';

interface ContentRankingSectionProps {
  videos: EnrichedVideo[];
  totalActiveVideos?: number;
  selectedPillar?: ContentPillar | 'ALL';
  onResetPillar?: () => void;
  onSelectVideo: (video: EnrichedVideo) => void;
}

const TABS: { id: RankingTab; label: string }[] = [
  { id: 'gmv', label: 'Top 5 GMV' },
  { id: 'views', label: 'Top 5 Views' },
  { id: 'interaction', label: 'Top 5 Interact' },
  { id: 'clicks', label: 'Top 5 Clicks' },
  { id: 'cvr', label: 'Top 5 CVR' },
  { id: 'weak', label: 'Bottom 5 Weak' },
];

export const ContentRankingSection: React.FC<ContentRankingSectionProps> = ({
  videos,
  totalActiveVideos,
  selectedPillar = 'ALL',
  onResetPillar,
  onSelectVideo,
}) => {
  const [activeTab, setActiveTab] = useState<RankingTab>('gmv');
  const [publishScope, setPublishScope] = useState<PublishScope>('all');
  const [displayMode, setDisplayMode] = useState<DisplayMode>('reels');
  const [failedCovers, setFailedCovers] = useState<Record<string, boolean>>({});

  const markCoverFailed = (id: string) =>
    setFailedCovers((prev) => (prev[id] ? prev : { ...prev, [id]: true }));

  const novCount = useMemo(
    () => videos.filter((v) => v.publishDate.startsWith('2026-11')).length,
    [videos]
  );
  const desCount = useMemo(
    () => videos.filter((v) => v.publishDate.startsWith('2026-12')).length,
    [videos]
  );

  const salesCount = useMemo(
    () => videos.filter((v) => v.gmv > 0).length,
    [videos]
  );
  const nonSalesCount = Math.max(0, videos.length - salesCount);

  const scopedVideos = useMemo(() => {
    if (publishScope === 'nov2026') {
      return videos.filter((v) => v.publishDate.startsWith('2026-11'));
    }
    if (publishScope === 'des2026') {
      return videos.filter((v) => v.publishDate.startsWith('2026-12'));
    }
    return videos;
  }, [videos, publishScope]);

  const rankedVideos = useMemo(() => {
    const copy = [...scopedVideos];
    switch (activeTab) {
      case 'gmv':
        return copy.sort((a, b) => b.gmv - a.gmv || b.views - a.views).slice(0, 5);
      case 'views':
        return copy.sort((a, b) => b.views - a.views).slice(0, 5);
      case 'interaction':
        return copy.sort((a, b) => b.interactions - a.interactions).slice(0, 5);
      case 'clicks':
        return copy.sort((a, b) => b.productClicks - a.productClicks).slice(0, 5);
      case 'cvr':
        return copy
          .filter((v) => v.productClicks >= 50)
          .sort((a, b) => b.clickToOrderCvr - a.clickToOrderCvr)
          .slice(0, 5);
      case 'weak':
        return copy.sort((a, b) => b.weakCompositeScore - a.weakCompositeScore).slice(0, 5);
    }
  }, [scopedVideos, activeTab]);

  return (
    <section aria-labelledby="ranking-heading" className="space-y-4">
      {/* Header & Controls */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h2 id="ranking-heading" className="text-xl font-bold tracking-tight text-zinc-900">
              Katalog Video Resmi
            </h2>
            {selectedPillar !== 'ALL' && onResetPillar && (
              <button
                type="button"
                onClick={onResetPillar}
                className="text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-md px-2.5 py-0.5 hover:bg-emerald-100 transition-colors"
              >
                Pillar: {selectedPillar} ×
              </button>
            )}
          </div>
          <p className="text-xs text-zinc-500 mt-1">
            {activeTab === 'weak'
              ? 'Bottom 5 Weak Content dihitung dari kombinasi CTR, CVR, GMV/1K views, dan 0 sales dengan perlindungan video baru'
              : 'Klik video untuk memutar TikTok player, cek diagnosis funnel, atau update live tagging'}
          </p>
          <p className="inline-flex items-start gap-1.5 text-[11px] text-zinc-500 mt-2 bg-zinc-100/80 border border-zinc-200/80 rounded-lg px-2.5 py-1.5">
            <Info className="w-3.5 h-3.5 text-zinc-400 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              <strong className="font-semibold text-zinc-700">{videos.length} video terindeks</strong> mencakup{' '}
              <strong className="font-semibold text-zinc-700">100% video penghasil sales ({salesCount} video)</strong> +{' '}
              {nonSalesCount} video ber-views tertinggi &amp; rilisan periode ini
              {totalActiveVideos && totalActiveVideos > videos.length
                ? ` dari total ${totalActiveVideos.toLocaleString('id-ID')} video aktif (sisanya 0 sales & views rendah).`
                : '.'}
            </span>
          </p>
        </div>

        {/* Publish Scope + Display Mode Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Filter tanggal publish"
            className="inline-flex items-center bg-zinc-100 p-0.5 rounded-lg border border-zinc-200"
          >
            <button
              type="button"
              onClick={() => setPublishScope('all')}
              title="Mencakup 100% video penghasil sales + video ber-views tertinggi periode 1 Nov–4 Des 2026"
              className={`px-3 py-1 text-xs font-medium rounded-md transition-all ${
                publishScope === 'all'
                  ? 'bg-white text-zinc-900 font-semibold shadow-xs'
                  : 'text-zinc-600 hover:text-zinc-900'
              }`}
            >
              Terindeks ({videos.length})
            </button>
            <button
              type="button"
              onClick={() => setPublishScope('nov2026')}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-all ${
                publishScope === 'nov2026'
                  ? 'bg-white text-zinc-900 font-semibold shadow-xs'
                  : 'text-zinc-600 hover:text-zinc-900'
              }`}
            >
              Publish Nov ({novCount})
            </button>
            <button
              type="button"
              onClick={() => setPublishScope('des2026')}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-all ${
                publishScope === 'des2026'
                  ? 'bg-white text-zinc-900 font-semibold shadow-xs'
                  : 'text-zinc-600 hover:text-zinc-900'
              }`}
            >
              Publish Des ({desCount})
            </button>
          </div>

          <div
            role="group"
            aria-label="Mode tampilan"
            className="inline-flex items-center bg-zinc-100 p-0.5 rounded-lg border border-zinc-200"
          >
            <button
              type="button"
              onClick={() => setDisplayMode('reels')}
              aria-label="Tampilan Visual Reel Grid"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-all ${
                displayMode === 'reels'
                  ? 'bg-white text-zinc-900 font-semibold shadow-xs'
                  : 'text-zinc-600 hover:text-zinc-900'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />
              Reels 9:16
            </button>
            <button
              type="button"
              onClick={() => setDisplayMode('list')}
              aria-label="Tampilan List Detail"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-all ${
                displayMode === 'list'
                  ? 'bg-white text-zinc-900 font-semibold shadow-xs'
                  : 'text-zinc-600 hover:text-zinc-900'
              }`}
            >
              <List className="w-3.5 h-3.5" aria-hidden="true" />
              List
            </button>
          </div>
        </div>
      </div>

      {/* Ranking Category Tabs */}
      <div
        role="tablist"
        aria-label="Kategori ranking konten"
        className="flex flex-wrap items-center gap-1.5 border-b border-zinc-200 pb-2.5"
      >
        {TABS.map((tab) => {
          const active = activeTab === tab.id;
          const isWeak = tab.id === 'weak';
          return (
            <button
              key={tab.id}
              role="tab"
              type="button"
              aria-selected={active}
              onClick={() => setActiveTab(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-all ${
                active
                  ? isWeak
                    ? 'bg-rose-600 text-white border-rose-600 shadow-xs'
                    : 'bg-zinc-900 text-white border-zinc-900 shadow-xs'
                  : 'bg-white text-zinc-600 border-zinc-200 hover:text-zinc-900 hover:bg-zinc-50'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {rankedVideos.length === 0 ? (
        <div className="bg-white border border-zinc-200 rounded-xl p-10 text-center">
          <SlidersHorizontal className="w-6 h-6 text-zinc-400 mx-auto mb-2" aria-hidden="true" />
          <p className="text-sm font-semibold text-zinc-900">Tidak ada video di filter ini</p>
          <p className="text-xs text-zinc-500 mt-1">
            Coba ubah filter ke Semua Video Aktif atau ganti kategori ranking
          </p>
        </div>
      ) : displayMode === 'reels' ? (
        /* Clean Editorial Reels Grid — Zero Overlay Clutter */
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
          {rankedVideos.map((video, idx) => {
            const hasValidCover = Boolean(video.coverUrl) && !failedCovers[video.id];
            const headline = cleanCaption(video.title);
            const isWeakTab = activeTab === 'weak';

            return (
              <article
                key={video.id}
                onClick={() => onSelectVideo(video)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectVideo(video);
                  }
                }}
                className="bg-white border border-zinc-200 hover:border-zinc-300 rounded-xl overflow-hidden shadow-xs hover:shadow-md flex flex-col transition-all group cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-600"
              >
                {/* Clean 3:4 Visual Poster (Zero bottom text clutter, hover-only play) */}
                <div className="relative w-full aspect-[3/4] bg-zinc-900 overflow-hidden">
                  {hasValidCover ? (
                    <>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={video.coverUrl}
                        alt=""
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        onError={() => markCoverFailed(video.id)}
                        className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                      />
                    </>
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center p-4 text-center bg-gradient-to-b from-zinc-800 to-zinc-950 text-zinc-400">
                      <Film className="w-6 h-6 text-zinc-500 mb-2" aria-hidden="true" />
                      <span className="text-[11px] font-medium text-zinc-300">
                        Klik untuk putar video
                      </span>
                      <span className="text-[10px] text-zinc-500 mt-0.5">
                        {formatShortDate(video.publishDate)}
                      </span>
                    </div>
                  )}

                  {/* Subtle top vignette only for rank legibility */}
                  <div className="absolute inset-x-0 top-0 h-14 bg-gradient-to-b from-black/45 to-transparent pointer-events-none" />

                  {/* Minimal Rank Chip */}
                  <span
                    className={`absolute top-2.5 left-2.5 px-2 py-0.5 rounded-md text-[11px] font-bold tabular-nums-mono ${
                      isWeakTab
                        ? 'bg-rose-600 text-white'
                        : idx === 0
                          ? 'bg-white text-zinc-950 shadow-xs'
                          : 'bg-zinc-950/70 text-white/95 backdrop-blur-xs'
                    }`}
                  >
                    #{idx + 1}
                  </span>

                  {/* Hover-only Play Trigger (never blocks bottle or hook text at rest) */}
                  <div className="absolute inset-0 bg-black/0 group-hover:bg-black/25 transition-colors flex items-center justify-center">
                    <span className="w-10 h-10 rounded-full bg-white/95 text-zinc-950 flex items-center justify-center shadow-md opacity-0 scale-90 group-hover:opacity-100 group-hover:scale-100 transition-all duration-200">
                      <Play className="w-4 h-4 fill-current ml-0.5" aria-hidden="true" />
                    </span>
                  </div>
                </div>

                {/* Structured White Content Body */}
                <div className="p-3.5 flex-1 flex flex-col justify-between gap-3">
                  <div className="space-y-1.5">
                    {/* Hero Metric + Quiet Status */}
                    <div className="flex items-baseline justify-between gap-2">
                      <span
                        className={`text-base font-bold tabular-nums-mono tracking-tight ${
                          isWeakTab ? 'text-rose-700' : 'text-zinc-950'
                        }`}
                      >
                        {formatIdr(video.gmv, true)}
                      </span>
                      <span
                        className={`text-[10px] font-semibold uppercase tracking-wider ${
                          video.actionPriority === 'SCALE'
                            ? 'text-emerald-700'
                            : video.actionPriority === 'STOP'
                              ? 'text-rose-600'
                              : 'text-zinc-500'
                        }`}
                      >
                        {video.actionPriority}
                      </span>
                    </div>

                    {/* Clean Headline (Hashtags Stripped) */}
                    <h3
                      className="text-[13px] font-semibold text-zinc-900 group-hover:text-emerald-700 transition-colors leading-snug line-clamp-2 min-h-[2.35rem]"
                      title={headline}
                    >
                      {headline}
                    </h3>

                    {/* Product Name */}
                    <p
                      className="text-[11px] text-zinc-500 truncate"
                      title={video.productName}
                    >
                      {video.productName}
                    </p>
                  </div>

                  {/* Metrics + Quiet Footer */}
                  <div className="space-y-2.5 pt-2.5 border-t border-zinc-100">
                    <dl className="grid grid-cols-3 gap-1 text-[11px]">
                      <div>
                        <dt className="text-[10px] text-zinc-400">Views</dt>
                        <dd className="font-semibold text-zinc-800 tabular-nums-mono">
                          {formatNumber(video.views, true)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[10px] text-zinc-400">CTR</dt>
                        <dd className="font-semibold text-zinc-800 tabular-nums-mono">
                          {formatPct(video.productCtr, 1)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[10px] text-zinc-400">Orders</dt>
                        <dd className="font-semibold text-zinc-800 tabular-nums-mono">
                          {video.paidOrders}
                        </dd>
                      </div>
                    </dl>

                    <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-400">
                      <span className="truncate">
                        {video.pillar} · {formatShortDate(video.publishDate)}
                      </span>
                      <a
                        href={video.videoUrl}
                        target="_blank"
                        rel="noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        aria-label={`Buka video di TikTok`}
                        title="Buka di TikTok"
                        className="p-1 -mr-1 rounded-md text-zinc-400 hover:text-zinc-900 hover:bg-zinc-100 transition-colors shrink-0"
                      >
                        <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                      </a>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        /* TypeUI High-Density Linear-Style List Rows */
        <div className="space-y-2">
          {rankedVideos.map((video, idx) => (
            <article
              key={video.id}
              className="bg-white border border-zinc-200 hover:border-zinc-300 rounded-xl p-3.5 shadow-xs hover:shadow-sm transition-all group"
            >
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3.5">
                {/* Left Block: Rank, Thumbnail, Title, and Clean Metadata */}
                <div className="flex items-center gap-3.5 min-w-0 flex-1">
                  <span
                    className={`w-7 h-7 rounded-lg flex items-center justify-center text-xs font-bold tabular-nums-mono shrink-0 ${
                      activeTab === 'weak'
                        ? 'bg-rose-50 text-rose-700 border border-rose-200'
                        : idx === 0
                          ? 'bg-emerald-600 text-white font-extrabold'
                          : 'bg-zinc-100 text-zinc-700 border border-zinc-200'
                    }`}
                  >
                    #{idx + 1}
                  </span>

                  {/* Compact 9:14 Poster Thumbnail */}
                  <button
                    type="button"
                    onClick={() => onSelectVideo(video)}
                    className="relative w-11 h-15 rounded-lg bg-zinc-900 overflow-hidden shrink-0 border border-zinc-200 group-hover:border-zinc-400 transition-colors"
                  >
                    {video.coverUrl && !failedCovers[video.id] ? (
                      <>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={video.coverUrl}
                          alt=""
                          referrerPolicy="no-referrer"
                          onError={() => markCoverFailed(video.id)}
                          className="w-full h-full object-cover"
                          loading="lazy"
                        />
                      </>
                    ) : (
                      <div className="w-full h-full flex items-center justify-center bg-zinc-900 text-zinc-500">
                        <Film className="w-3.5 h-3.5" aria-hidden="true" />
                      </div>
                    )}
                    <div className="absolute inset-0 bg-black/30 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                      <Play className="w-3.5 h-3.5 text-white fill-current" />
                    </div>
                  </button>

                  {/* Content Details */}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() => onSelectVideo(video)}
                        className="text-left text-sm font-semibold text-zinc-900 hover:text-emerald-700 transition-colors line-clamp-1"
                      >
                        {cleanCaption(video.title)}
                      </button>
                      <DiagnosisPill type={video.funnelDiagnosis} label={video.diagnosisTitle} />
                    </div>

                    {/* Single-Line Clean Metadata */}
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-zinc-500">
                      <span className="font-medium text-zinc-800">{video.productName}</span>
                      <span>•</span>
                      <span className="tabular-nums-mono text-zinc-400">{video.publishDate}</span>
                      <span>•</span>
                      <AgeCohortBadge cohort={video.ageCohort} ageDays={video.ageDays} />
                      <span>•</span>
                      <span className="text-zinc-600">{video.pillar}</span>
                      <span>•</span>
                      <span className="text-zinc-600">{video.hookCategory}</span>
                    </div>
                  </div>
                </div>

                {/* Right Block: Deciding Metrics & Quick Actions */}
                <div className="flex items-center justify-between lg:justify-end gap-5 shrink-0 pt-2 lg:pt-0 border-t lg:border-t-0 border-zinc-100">
                  {/* Metric Columns */}
                  <div className="flex items-center gap-4 text-right">
                    {/* GMV (Deciding Metric) */}
                    <div>
                      <div className="text-[10px] uppercase font-semibold text-zinc-400">GMV</div>
                      <div className="text-sm font-bold text-zinc-900 tabular-nums-mono">
                        {formatIdr(video.gmv, true)}
                      </div>
                    </div>

                    {/* Views & CTR */}
                    <div className="hidden sm:block">
                      <div className="text-[10px] uppercase font-semibold text-zinc-400">Views / CTR</div>
                      <div className="text-xs font-medium text-zinc-700 tabular-nums-mono">
                        {formatNumber(video.views, true)} <span className="text-zinc-400">({formatPct(video.productCtr, 1)})</span>
                      </div>
                    </div>

                    {/* Orders & CVR */}
                    <div className="hidden sm:block">
                      <div className="text-[10px] uppercase font-semibold text-zinc-400">Orders / CVR</div>
                      <div className="text-xs font-medium text-zinc-700 tabular-nums-mono">
                        {video.paidOrders} <span className="text-zinc-400">({formatPct(video.clickToOrderCvr, 1)})</span>
                      </div>
                    </div>

                    <ActionBadge priority={video.actionPriority} />
                  </div>

                  {/* Actions */}
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onSelectVideo(video)}
                      className="px-3 py-1.5 text-xs font-medium text-zinc-800 hover:text-zinc-950 bg-zinc-50 hover:bg-zinc-100 border border-zinc-200 rounded-lg transition-colors"
                    >
                      Bedah
                    </button>
                    <a
                      href={video.videoUrl}
                      target="_blank"
                      rel="noreferrer"
                      aria-label={`Buka video ${video.id} di TikTok`}
                      className="p-1.5 rounded-lg border border-zinc-200 text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 transition-colors"
                    >
                      <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                    </a>
                  </div>
                </div>
              </div>

              {activeTab === 'weak' && (
                <div className="mt-2.5 pt-2 border-t border-rose-100 text-xs text-rose-700 bg-rose-50/70 -mx-3.5 -mb-3.5 px-3.5 py-2 rounded-b-xl flex items-center justify-between">
                  <div>
                    <span className="font-semibold">Diagnosis: </span>
                    {video.diagnosisReason}
                  </div>
                  <span className="text-[11px] font-mono text-rose-600">
                    Skor Kelemahan: {Math.round(video.weakCompositeScore)}
                  </span>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
};
