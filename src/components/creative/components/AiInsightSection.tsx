'use client';

import React, { useState } from 'react';
import { Check, ClipboardCopy, Play, RefreshCw } from 'lucide-react';
import { ActionPriority, DailyAiInsight, EnrichedVideo } from '../types/dashboard';
import { formatIdr, formatNumber, formatPct } from '../utils/analyticsEngine';
import { ActionBadge, ConfidenceBadge } from './Badges';

/** Strip trailing hashtags so the caption reads like a headline */
function cleanCaption(title: string): string {
  const stripped = title.replace(/#[^\s#]+/g, '').replace(/\s{2,}/g, ' ').trim();
  return stripped.length > 0 ? stripped : title;
}

interface ContentSpotlightProps {
  variant: 'best' | 'weak';
  heading: string;
  reasonsLabel: string;
  video: EnrichedVideo | null | undefined;
  reasons: string[];
  emptyText: string;
  onSelectVideo: (video: EnrichedVideo) => void;
}

const ContentSpotlight: React.FC<ContentSpotlightProps> = ({
  variant,
  heading,
  reasonsLabel,
  video,
  reasons,
  emptyText,
  onSelectVideo,
}) => {
  const isBest = variant === 'best';
  const gmvTone = isBest ? 'text-emerald-700' : 'text-rose-700';
  const markerTone = isBest ? 'bg-emerald-600' : 'bg-rose-600';

  return (
    <div className="bg-white border border-zinc-200 rounded-xl p-5 shadow-xs flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-bold tracking-tight text-zinc-900">{heading}</h3>
        {video && <ActionBadge priority={video.actionPriority} />}
      </div>

      {!video ? (
        <p className="text-xs text-zinc-400">{emptyText}</p>
      ) : (
        <>
          <div className="flex gap-4">
            {/* 9:16 Thumbnail — opens player drawer */}
            <button
              type="button"
              onClick={() => onSelectVideo(video)}
              aria-label={`Putar video ${cleanCaption(video.title)}`}
              className="group relative w-24 shrink-0 aspect-[9/16] rounded-lg overflow-hidden bg-zinc-900 border border-zinc-200"
            >
              {video.coverUrl ? (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={video.coverUrl}
                    alt=""
                    referrerPolicy="no-referrer"
                    loading="lazy"
                    className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                  />
                </>
              ) : (
                <div className="w-full h-full bg-zinc-900" />
              )}
              <div className="absolute inset-0 bg-black/20 group-hover:bg-black/35 transition-colors flex items-center justify-center">
                <span className="w-8 h-8 rounded-full bg-white/95 text-zinc-900 flex items-center justify-center shadow-sm">
                  <Play className="w-3.5 h-3.5 fill-current ml-0.5" aria-hidden="true" />
                </span>
              </div>
            </button>

            {/* Caption, product, metrics */}
            <div className="min-w-0 flex-1 flex flex-col justify-between gap-2.5">
              <div className="space-y-1">
                <div className="text-[11px] font-medium text-zinc-500 truncate">
                  {video.productName}
                </div>
                <button
                  type="button"
                  onClick={() => onSelectVideo(video)}
                  className="text-left text-sm font-semibold text-zinc-900 leading-snug line-clamp-2 hover:text-emerald-700 transition-colors"
                >
                  {cleanCaption(video.title)}
                </button>
                <div className="flex flex-wrap items-center gap-x-1.5 text-[11px] text-zinc-500">
                  <span className="font-medium text-zinc-700">{video.pillar}</span>
                  <span>•</span>
                  <span>{video.hookCategory}</span>
                  <span>•</span>
                  <span className="tabular-nums-mono">{video.publishDate}</span>
                </div>
              </div>

              <dl className="grid grid-cols-4 gap-2 pt-2.5 border-t border-zinc-100">
                <div>
                  <dt className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">GMV</dt>
                  <dd className={`text-sm font-bold tabular-nums-mono ${gmvTone}`}>
                    {formatIdr(video.gmv, true)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">Views</dt>
                  <dd className="text-sm font-semibold text-zinc-900 tabular-nums-mono">
                    {formatNumber(video.views, true)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">CTR</dt>
                  <dd className="text-sm font-semibold text-zinc-900 tabular-nums-mono">
                    {formatPct(video.productCtr, 1)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">Orders</dt>
                  <dd className="text-sm font-semibold text-zinc-900 tabular-nums-mono">
                    {video.paidOrders}
                  </dd>
                </div>
              </dl>
            </div>
          </div>

          {/* Diagnosis reasons */}
          <div className="pt-3 border-t border-zinc-100 space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
              {reasonsLabel}
            </div>
            <ul className="space-y-1.5">
              {reasons.map((r, i) => (
                <li key={i} className="flex items-start gap-2 text-xs text-zinc-600 leading-relaxed">
                  <span className={`mt-1.5 w-1.5 h-1.5 rounded-full shrink-0 ${markerTone}`} aria-hidden="true" />
                  <span>{r}</span>
                </li>
              ))}
            </ul>
          </div>
        </>
      )}
    </div>
  );
};

interface AiInsightSectionProps {
  insight: DailyAiInsight;
  onSelectVideo: (video: EnrichedVideo) => void;
  onRefreshInsight: () => void;
}

export const AiInsightSection: React.FC<AiInsightSectionProps> = ({
  insight,
  onSelectVideo,
  onRefreshInsight,
}) => {
  const [priorityFilter, setPriorityFilter] = useState<ActionPriority | 'ALL'>('ALL');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const filteredRecs =
    priorityFilter === 'ALL'
      ? insight.recommendations
      : insight.recommendations.filter((r) => r.priority === priorityFilter);

  const copyBrief = (recId: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedId(recId);
    setTimeout(() => setCopiedId(null), 1800);
  };

  return (
    <section aria-labelledby="ai-insight-heading" className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h2 id="ai-insight-heading" className="text-xl font-bold tracking-tight text-zinc-900">
            AI Daily Creative Brief
          </h2>
          <p className="text-xs text-zinc-500 mt-0.5">
            Diagnosis performa harian dan arahan produksi besok dengan pemisahan Data Kuat, Indikasi Awal, dan Hipotesis
          </p>
        </div>

        <div className="flex items-center gap-2.5 self-start sm:self-auto">
          <span className="text-xs text-zinc-400 tabular-nums-mono">
            Update {insight.generatedAt}
          </span>
          <button
            type="button"
            onClick={onRefreshInsight}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-800 bg-white hover:bg-zinc-50 border border-zinc-200 rounded-lg transition-colors active:scale-[0.99]"
          >
            <RefreshCw className="w-3.5 h-3.5 text-zinc-500" aria-hidden="true" />
            Refresh
          </button>
        </div>
      </div>

      {/* Daily Summary + Clean TypeUI Winning Formula Card */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-8 bg-white border border-zinc-200 rounded-xl p-5 shadow-xs space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-2 pb-3.5 border-b border-zinc-100">
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                Ringkasan periode {insight.periodLabel}
              </span>
              <h3 className="text-base font-bold tracking-tight text-zinc-900 mt-1">
                {insight.summaryHeadline}
              </h3>
            </div>
            <ConfidenceBadge level="Data Kuat" />
          </div>

          <ul className="space-y-3">
            {insight.summaryBullets.map((item, idx) => (
              <li
                key={idx}
                className="flex items-start justify-between gap-4 text-xs text-zinc-600 leading-relaxed"
              >
                <span className="flex-1">{item.text}</span>
                <span className="shrink-0">
                  <ConfidenceBadge level={item.confidence} />
                </span>
              </li>
            ))}
          </ul>
        </div>

        {/* Clean TypeUI Winning Formula Card (Outcome-First, Light Surface, Zero Slop) */}
        <div className="lg:col-span-4 bg-white border border-zinc-200 rounded-xl p-5 shadow-xs flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                Winning Formula
              </span>
              <span className="text-[11px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200/80 px-2 py-0.5 rounded-md">
                Efisiensi Tertinggi
              </span>
            </div>

            <div className="flex items-baseline gap-1.5 pb-3.5 border-b border-zinc-100">
              <span className="text-3xl font-extrabold tracking-tight text-zinc-900 tabular-nums-mono leading-none">
                {formatIdr(insight.winningFormula.gmvPerContent, true)}
              </span>
              <span className="text-xs font-medium text-zinc-500">/ video rata-rata</span>
            </div>

            <dl className="grid grid-cols-2 gap-2 text-xs">
              <div className="bg-zinc-50 border border-zinc-200/70 rounded-lg p-2.5">
                <dt className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                  Pillar
                </dt>
                <dd className="font-semibold text-zinc-900 mt-0.5">
                  {insight.winningFormula.pillar}
                </dd>
              </div>
              <div className="bg-zinc-50 border border-zinc-200/70 rounded-lg p-2.5">
                <dt className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                  Hook
                </dt>
                <dd className="font-semibold text-zinc-900 mt-0.5">
                  {insight.winningFormula.hook}
                </dd>
              </div>
              <div className="bg-zinc-50 border border-zinc-200/70 rounded-lg p-2.5">
                <dt className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                  Format
                </dt>
                <dd className="font-semibold text-zinc-900 mt-0.5">
                  {insight.winningFormula.format}
                </dd>
              </div>
              <div className="bg-zinc-50 border border-zinc-200/70 rounded-lg p-2.5">
                <dt className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                  Produk Fokus
                </dt>
                <dd
                  className="font-semibold text-emerald-700 mt-0.5 line-clamp-2 leading-snug"
                  title={insight.winningFormula.product}
                >
                  {insight.winningFormula.product}
                </dd>
              </div>
            </dl>
          </div>

          <p className="text-[11px] text-zinc-500 leading-relaxed">
            Kombinasi pillar, hook, dan format dengan rata-rata GMV per video tertinggi pada periode aktif.
          </p>
        </div>
      </div>

      {/* Best vs Weakest Content Diagnosis */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <ContentSpotlight
          variant="best"
          heading="Konten terbaik"
          reasonsLabel="Kenapa video ini jalan"
          video={insight.bestContent}
          reasons={insight.bestContentDrivers}
          emptyText="Belum ada konten pada periode ini"
          onSelectVideo={onSelectVideo}
        />
        <ContentSpotlight
          variant="weak"
          heading="Konten terlemah"
          reasonsLabel="Kenapa video ini lemah"
          video={insight.weakestContent}
          reasons={insight.weakestContentDiagnosis}
          emptyText="Belum ada konten lemah terdeteksi"
          onSelectVideo={onSelectVideo}
        />
      </div>

      {/* Production Brief Cards for Tomorrow */}
      <div className="bg-white border border-zinc-200 rounded-xl p-5 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold tracking-tight text-zinc-900">
              Rekomendasi Produksi Besok
            </h3>
            <p className="text-xs text-zinc-500 mt-0.5">
              Kartu brief siap pakai untuk tim shooting dan editor
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(['ALL', 'SCALE', 'OPTIMIZE', 'TEST', 'STOP'] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPriorityFilter(p)}
                className={`px-3 py-1 text-xs font-medium rounded-lg border transition-all ${
                  priorityFilter === p
                    ? 'bg-zinc-900 text-white border-zinc-900 shadow-2xs'
                    : 'bg-white text-zinc-600 border-zinc-200 hover:bg-zinc-50 hover:text-zinc-900'
                }`}
              >
                {p === 'ALL' ? 'Semua' : p}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {filteredRecs.map((rec) => {
            const briefText = [
              `[${rec.priority}] ${rec.title}`,
              `Produk: ${rec.productName}`,
              `Pillar: ${rec.pillar} | Format: ${rec.format}`,
              `Hook (${rec.hookCategory}): ${rec.hookScript}`,
              `Angle: ${rec.angle}`,
              `CTA: ${rec.cta}`,
              `Alasan: ${rec.rationale}`,
            ].join('\n');
            const isCopied = copiedId === rec.id;
            const ref = rec.referenceVideo;

            return (
              <article
                key={rec.id}
                className="border border-zinc-200 rounded-xl bg-white flex flex-col overflow-hidden"
              >
                {/* Header: priority + confidence, then action title */}
                <div className="p-4 pb-3 space-y-2">
                  <div className="flex items-center gap-2 text-[11px] text-zinc-500">
                    <ActionBadge priority={rec.priority} />
                    <span>{rec.confidence}</span>
                  </div>
                  <h4 className="text-sm font-bold tracking-tight text-zinc-900 leading-snug line-clamp-2 min-h-[2.5rem]">
                    {rec.title}
                  </h4>
                  <p className="text-xs text-zinc-600 leading-relaxed line-clamp-2 min-h-[2.25rem]">
                    {rec.rationale}
                  </p>
                </div>

                {/* Brief rows */}
                <dl className="mx-4 border-t border-zinc-100 divide-y divide-zinc-100 text-xs">
                  <div className="grid grid-cols-[72px_1fr] gap-3 py-2">
                    <dt className="text-zinc-400">Produk</dt>
                    <dd className="font-medium text-zinc-900 leading-snug">{rec.productName}</dd>
                  </div>
                  <div className="grid grid-cols-[72px_1fr] gap-3 py-2">
                    <dt className="text-zinc-400">Hook</dt>
                    <dd className="text-zinc-900 leading-snug">
                      <span className="text-[11px] font-medium text-zinc-500 block">
                        {rec.hookCategory}
                      </span>
                      <span className="font-semibold">{rec.hookScript}</span>
                    </dd>
                  </div>
                  <div className="grid grid-cols-[72px_1fr] gap-3 py-2">
                    <dt className="text-zinc-400">Angle</dt>
                    <dd className="text-zinc-700 leading-snug">{rec.angle}</dd>
                  </div>
                  <div className="grid grid-cols-[72px_1fr] gap-3 py-2">
                    <dt className="text-zinc-400">Eksekusi</dt>
                    <dd className="text-zinc-700 leading-snug">
                      {rec.pillar} · {rec.format} ·{' '}
                      <span className="font-medium text-emerald-700">{rec.cta}</span>
                    </dd>
                  </div>
                </dl>

                {/* Footer: reference video + copy */}
                <div className="mt-auto px-4 py-3 border-t border-zinc-100 bg-zinc-50/60 flex items-center justify-between gap-3">
                  {ref ? (
                    <button
                      type="button"
                      onClick={() => onSelectVideo(ref)}
                      className="group flex items-center gap-2.5 min-w-0 text-left"
                    >
                      <span className="relative w-8 aspect-[9/16] rounded overflow-hidden bg-zinc-900 shrink-0 border border-zinc-200">
                        {ref.coverUrl && (
                          <>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={ref.coverUrl}
                              alt=""
                              referrerPolicy="no-referrer"
                              loading="lazy"
                              className="w-full h-full object-cover"
                            />
                          </>
                        )}
                        <span className="absolute inset-0 flex items-center justify-center bg-black/25 group-hover:bg-black/40 transition-colors">
                          <Play className="w-2.5 h-2.5 text-white fill-current" aria-hidden="true" />
                        </span>
                      </span>
                      <span className="min-w-0">
                        <span className="block text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                          Video referensi
                        </span>
                        <span className="block text-[11px] text-zinc-700 group-hover:text-emerald-700 transition-colors tabular-nums-mono">
                          {formatIdr(ref.gmv, true)} · {formatNumber(ref.views, true)} views
                        </span>
                      </span>
                    </button>
                  ) : (
                    <span className="text-[11px] text-zinc-400">Belum ada referensi, ide baru</span>
                  )}

                  <button
                    type="button"
                    onClick={() => copyBrief(rec.id, briefText)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-800 bg-white border border-zinc-200 hover:bg-zinc-100 rounded-lg transition-colors shrink-0"
                  >
                    {isCopied ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                        Tersalin
                      </>
                    ) : (
                      <>
                        <ClipboardCopy className="w-3.5 h-3.5 text-zinc-400" aria-hidden="true" />
                        Salin brief
                      </>
                    )}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
};
