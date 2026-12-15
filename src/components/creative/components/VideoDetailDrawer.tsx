'use client';

import React, { useEffect, useState } from 'react';
import { ExternalLink, Save, X } from 'lucide-react';
import {
  ALL_CTAS,
  ALL_FORMATS,
  ALL_HOOK_CATEGORIES,
  ALL_PILLARS,
  ContentFormat,
  ContentPillar,
  CtaType,
  EnrichedVideo,
  HookCategory,
  UNTAGGED,
  VideoRecord,
} from '../types/dashboard';
import { formatIdr, formatNumber, formatPct } from '../utils/analyticsEngine';
import { FUNNEL_STAGES, FunnelStage, classifyFunnel } from '../utils/funnelClassifier';
import { ActionBadge, AgeCohortBadge, ConfidenceBadge, DiagnosisPill } from './Badges';
import { TikTokEmbedPlayer } from './TikTokPreview';

interface VideoDetailDrawerProps {
  video: EnrichedVideo | null;
  onClose: () => void;
  onSaveTagging: (
    videoId: string,
    updates: Pick<
      VideoRecord,
      'videoUrl' | 'pillar' | 'hookCategory' | 'format' | 'cta' | 'replicatedCount'
    >
  ) => void;
  onChangeFunnelStage?: (videoId: string, stage: string) => void;
}

export const VideoDetailDrawer: React.FC<VideoDetailDrawerProps> = ({
  video,
  onClose,
  onSaveTagging,
  onChangeFunnelStage,
}) => {
  const [videoUrl, setVideoUrl] = useState<string>('');
  const [pillar, setPillar] = useState<ContentPillar>('Baca Testi');
  const [hookCategory, setHookCategory] = useState<HookCategory>('Social Proof');
  const [format, setFormat] = useState<ContentFormat>('Talking Head');
  const [cta, setCta] = useState<CtaType>('Product-Focused');
  const [replicatedCount, setReplicatedCount] = useState<number>(0);
  const [funnelStage, setFunnelStage] = useState<FunnelStage>('TOFU');
  const [prevVideo, setPrevVideo] = useState(video);
  if (prevVideo !== video) {
    setPrevVideo(video);
    if (video) {
      setVideoUrl(video.videoUrl);
      setPillar(video.pillar);
      setHookCategory(video.hookCategory);
      setFormat(video.format);
      setCta(video.cta);
      setReplicatedCount(video.replicatedCount);
      setFunnelStage(classifyFunnel(video).stage);
    }
  }

  useEffect(() => {
    if (!video) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [video, onClose]);

  if (!video) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveTagging(video.id, {
      videoUrl: videoUrl.trim() || video.videoUrl,
      pillar,
      hookCategory,
      format,
      cta,
      replicatedCount,
    });
    if (onChangeFunnelStage && funnelStage !== classifyFunnel(video).stage) {
      onChangeFunnelStage(video.id, funnelStage);
    }
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="drawer-video-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-white h-full shadow-xl border-l border-slate-200 flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span className="tabular-nums-mono font-bold text-slate-900">{video.id}</span>
              <span>•</span>
              <span className="tabular-nums-mono">{video.publishDate}</span>
              <AgeCohortBadge cohort={video.ageCohort} ageDays={video.ageDays} />
            </div>
            <h2 id="drawer-video-title" className="text-base font-bold text-slate-900 mt-1">
              {video.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {/* Live TikTok Video Embed */}
          <TikTokEmbedPlayer videoUrl={videoUrl} title={video.title} />

          {/* Funnel Diagnosis Box */}
          <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <DiagnosisPill type={video.funnelDiagnosis} label={video.diagnosisTitle} />
              <div className="flex items-center gap-1.5">
                <ConfidenceBadge level={video.confidence} />
                <ActionBadge priority={video.actionPriority} />
              </div>
            </div>
            <p className="text-xs text-slate-700 leading-relaxed">{video.diagnosisReason}</p>
          </div>

          {/* Performance Grid */}
          <div className="grid grid-cols-3 gap-2.5">
            {[
              { label: 'GMV', value: formatIdr(video.gmv, true), accent: true },
              { label: 'Paid Orders', value: `${video.paidOrders} (${video.unitsSold} unit)` },
              { label: 'GMV / 1K Views', value: formatIdr(video.gmvPer1000Views, true) },
              { label: 'Views', value: formatNumber(video.views) },
              { label: 'Product Clicks', value: formatNumber(video.productClicks) },
              { label: 'Interactions', value: formatNumber(video.interactions) },
              { label: 'Product CTR', value: formatPct(video.productCtr) },
              { label: 'Order CVR', value: formatPct(video.clickToOrderCvr) },
              { label: 'Eng. Rate', value: formatPct(video.engagementRate) },
            ].map((m) => (
              <div
                key={m.label}
                className="bg-white border border-slate-200/80 rounded-xl p-3"
              >
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  {m.label}
                </div>
                <div
                  className={`text-xs font-bold tabular-nums-mono mt-1 ${
                    m.accent ? 'text-emerald-700' : 'text-slate-900'
                  }`}
                >
                  {m.value}
                </div>
              </div>
            ))}
          </div>

          {/* Creative Hook & Angle */}
          <div className="space-y-2 text-xs">
            <div className="bg-white border border-slate-200/80 rounded-xl p-3.5">
              <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                Opening Hook
              </div>
              <p className="text-slate-900 font-medium mt-1">&ldquo;{video.hookOpening}&rdquo;</p>
              <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider mt-3">
                Creative Angle
              </div>
              <p className="text-slate-700 mt-1">{video.creativeAngle}</p>
              <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between">
                <span className="text-slate-500">Produk Terkait: <strong className="text-slate-900">{video.productName}</strong></span>
                <a
                  href={video.videoUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-emerald-700 hover:text-emerald-900"
                >
                  Link TikTok <ExternalLink className="w-3 h-3" aria-hidden="true" />
                </a>
              </div>
            </div>
          </div>

          {/* Inline Creative Tagging Editor */}
          <form id="tagging-form" onSubmit={handleSubmit} className="space-y-3 pt-2 border-t border-slate-200">
            <div>
              <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                Edit Tagging Kreatif (Live Recalculation)
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Perubahan pillar, hook, format, CTA, atau jumlah replikasi langsung memperbarui analisis dashboard.
              </p>
            </div>

            <div>
              <label htmlFor="tag-url" className="block text-xs font-semibold text-slate-700 mb-1">
                URL Video TikTok @scentplus
              </label>
              <input
                id="tag-url"
                type="url"
                value={videoUrl}
                onChange={(e) => setVideoUrl(e.target.value)}
                placeholder="https://www.tiktok.com/@scentplus/video/..."
                className="w-full px-3 py-2 text-xs tabular-nums-mono bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-emerald-600 outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="tag-pillar" className="block text-xs font-semibold text-slate-700 mb-1">
                  Content Pillar
                </label>
                <select
                  id="tag-pillar"
                  value={pillar}
                  onChange={(e) => setPillar(e.target.value as ContentPillar)}
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-emerald-600 outline-none"
                >
                  {pillar === (UNTAGGED as ContentPillar) && (
                    <option value={UNTAGGED}>{UNTAGGED}</option>
                  )}
                  {ALL_PILLARS.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="tag-hook" className="block text-xs font-semibold text-slate-700 mb-1">
                  Hook Category
                </label>
                <select
                  id="tag-hook"
                  value={hookCategory}
                  onChange={(e) => setHookCategory(e.target.value as HookCategory)}
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-emerald-600 outline-none"
                >
                  {hookCategory === (UNTAGGED as HookCategory) && (
                    <option value={UNTAGGED}>{UNTAGGED}</option>
                  )}
                  {ALL_HOOK_CATEGORIES.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="tag-format" className="block text-xs font-semibold text-slate-700 mb-1">
                  Format Video
                </label>
                <select
                  id="tag-format"
                  value={format}
                  onChange={(e) => setFormat(e.target.value as ContentFormat)}
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-emerald-600 outline-none"
                >
                  {format === (UNTAGGED as ContentFormat) && (
                    <option value={UNTAGGED}>{UNTAGGED}</option>
                  )}
                  {ALL_FORMATS.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="tag-cta" className="block text-xs font-semibold text-slate-700 mb-1">
                  CTA Type
                </label>
                <select
                  id="tag-cta"
                  value={cta}
                  onChange={(e) => setCta(e.target.value as CtaType)}
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-emerald-600 outline-none"
                >
                  {cta === (UNTAGGED as CtaType) && (
                    <option value={UNTAGGED}>{UNTAGGED}</option>
                  )}
                  {ALL_CTAS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="tag-rep" className="block text-xs font-semibold text-slate-700 mb-1">
                  Jumlah Replikasi / Remake
                </label>
                <input
                  id="tag-rep"
                  type="number"
                  min={0}
                  max={99}
                  value={replicatedCount}
                  onChange={(e) => setReplicatedCount(Math.max(0, Number(e.target.value)))}
                  className="w-32 px-3 py-2 text-xs tabular-nums-mono bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-emerald-600 outline-none"
                />
              </div>

              {onChangeFunnelStage && (
                <div>
                  <label htmlFor="tag-funnel" className="block text-xs font-semibold text-slate-700 mb-1">
                    Tahap Funnel
                  </label>
                  <select
                    id="tag-funnel"
                    value={funnelStage}
                    onChange={(e) => setFunnelStage(e.target.value as FunnelStage)}
                    className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-emerald-600 outline-none"
                  >
                    {FUNNEL_STAGES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          </form>
        </div>

        {/* Sticky Footer */}
        <div className="px-6 py-3.5 border-t border-zinc-200 bg-zinc-50 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-zinc-700 bg-white border border-zinc-200 hover:bg-zinc-100 rounded-lg transition-colors"
          >
            Batal
          </button>
          <button
            type="submit"
            form="tagging-form"
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-lg transition-colors active:scale-[0.99]"
          >
            <Save className="w-3.5 h-3.5" aria-hidden="true" />
            Simpan ke NocoDB
          </button>
        </div>
      </div>
    </div>
  );
};
