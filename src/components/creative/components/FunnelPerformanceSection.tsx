'use client';

import React, { useMemo, useState } from 'react';
import { EnrichedVideo, VideoRecord } from '../types/dashboard';
import { FunnelMixSection } from './FunnelMixSection';
import { FUNNEL_STAGES, FunnelSource, FunnelStage, classifyFunnel } from '../utils/funnelClassifier';
import { formatIdr, formatNumber, formatPct } from '../utils/analyticsEngine';
import { roundedTrapezoidPath } from './FunnelSection';
import { TikTokThumbnail } from './TikTokPreview';

interface FunnelPerformanceSectionProps {
  videos: EnrichedVideo[];
  onSelectVideo: (video: EnrichedVideo) => void;
  onSelectVideoById?: (videoId: string) => void;
  onChangeStage: (videoId: string, stage: string) => void;
  // Semua video (metrik bulan berjalan) dan tanggal data terakhir, untuk analisis komposisi.
  allVideos: VideoRecord[];
  asOfDate: string;
}

interface StageSummary {
  stage: FunnelStage;
  count: number;
  gmv: number;
  views: number;
  clicks: number;
  orders: number;
}

const STAGE_HINT: Record<FunnelStage, string> = {
  TOFU: 'Kenal dan ingat brand',
  MOFU: 'Bantu memilih produk',
  BOFU: 'Dorong pembelian',
  'Perlu Review': 'Sinyal bertentangan, cek manual',
};

const LIST_LIMIT = 15;

const SOURCE_LABEL: Record<FunnelSource, string> = {
  manual: 'Dikoreksi tim',
  ai: 'Analisis AI',
  otomatis: 'Kata kunci',
};

const SOURCE_STYLE: Record<FunnelSource, string> = {
  manual: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  ai: 'bg-zinc-900 text-white border-zinc-900',
  otomatis: 'bg-zinc-50 text-zinc-600 border-zinc-200',
};

export const FunnelPerformanceSection: React.FC<FunnelPerformanceSectionProps> = ({
  videos,
  onSelectVideo,
  onSelectVideoById,
  onChangeStage,
  allVideos,
  asOfDate,
}) => {
  const [listStage, setListStage] = useState<FunnelStage>('TOFU');
  const [showAll, setShowAll] = useState<boolean>(false);

  const classified = useMemo(
    () => videos.map((video) => ({ video, result: classifyFunnel(video) })),
    [videos]
  );

  const summaries = useMemo<StageSummary[]>(() => {
    const base = FUNNEL_STAGES.map((stage) => ({
      stage,
      count: 0,
      gmv: 0,
      views: 0,
      clicks: 0,
      orders: 0,
    }));
    for (const { video, result } of classified) {
      const row = base.find((r) => r.stage === result.stage);
      if (!row) continue;
      row.count += 1;
      row.gmv += video.gmv;
      row.views += video.views;
      row.clicks += video.productClicks;
      row.orders += video.paidOrders;
    }
    return base;
  }, [classified]);

  // Daftar per tahap, diurutkan dari views terbanyak.
  const stageLists = useMemo(() => {
    const lists: Record<FunnelStage, { video: EnrichedVideo; reason: string; source: FunnelSource }[]> = {
      TOFU: [],
      MOFU: [],
      BOFU: [],
      'Perlu Review': [],
    };
    for (const { video, result } of classified) {
      lists[result.stage].push({ video, reason: result.reason, source: result.source });
    }
    for (const key of FUNNEL_STAGES) {
      lists[key].sort((a, b) => b.video.views - a.video.views);
    }
    return lists;
  }, [classified]);

  const total = videos.length;

  // Tiga tahap utama untuk visual funnel (Perlu Review tidak ikut dihitung).
  const core = summaries.filter((s) => s.stage !== 'Perlu Review');
  const coreGmv = core.reduce((a, s) => a + s.gmv, 0);
  const clicksPer1000Of = (s: StageSummary) => (s.views > 0 ? (s.clicks / s.views) * 1000 : 0);
  const topGmv = [...core].sort((a, b) => b.gmv - a.gmv)[0];
  const topClicks = [...core].sort((a, b) => clicksPer1000Of(b) - clicksPer1000Of(a))[0];

  // Geometri sama dengan 3 tahap pertama di Studio Overview.
  const GEOMETRY: Record<
    string,
    { topL: number; topR: number; botL: number; botR: number; yTop: number; yBot: number; fill: string; stroke: string; titleColor: string; valueColor: string; subColor: string; title: string }
  > = {
    TOFU: {
      topL: 84, topR: 436, botL: 108, botR: 412, yTop: 12, yBot: 82,
      fill: 'perf-grad-tofu', stroke: '#27272a', titleColor: '#d4d4d8', valueColor: '#ffffff', subColor: '#a1a1aa',
      title: 'Kenal dan ingat brand',
    },
    MOFU: {
      topL: 112, topR: 408, botL: 136, botR: 384, yTop: 94, yBot: 164,
      fill: 'perf-grad-mofu', stroke: '#d4d4d8', titleColor: '#52525b', valueColor: '#09090b', subColor: '#71717a',
      title: 'Bantu memilih produk',
    },
    BOFU: {
      topL: 140, topR: 380, botL: 164, botR: 356, yTop: 176, yBot: 246,
      fill: 'perf-grad-bofu', stroke: '#059669', titleColor: '#d1fae5', valueColor: '#ffffff', subColor: '#ecfdf5',
      title: 'Dorong pembelian',
    },
  };

  const activeList = stageLists[listStage];
  const visibleList = showAll ? activeList : activeList.slice(0, LIST_LIMIT);

  return (
    <section aria-labelledby="funnel-perf-heading" className="space-y-4">
      <div>
        <h2 id="funnel-perf-heading" className="text-xl font-bold tracking-tight text-zinc-900">
          Performa Funnel
        </h2>
        <p className="text-xs text-zinc-500 mt-0.5">
          Tag TOFU, MOFU, BOFU berasal dari tiga sumber: koreksi tim, analisis AI, atau kata kunci caption dan CTA. Tahap dari AI dan kata kunci masih perlu direview. Ubah tahap lewat menu di tiap video.
        </p>
      </div>

      <div className="bg-white border border-zinc-200 rounded-xl p-5 shadow-xs grid grid-cols-1 sm:grid-cols-12 gap-5 items-center">
        <div className="sm:col-span-7">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
            Alur funnel konten
          </span>
          <p className="text-xs text-zinc-500 mt-0.5 mb-2">
            Dari kenal brand sampai pesanan, gabungan koreksi tim, analisis AI, dan aturan kata kunci
          </p>
          <svg
            viewBox="0 0 460 260"
            className="w-full h-auto select-none"
            role="img"
            aria-label="Funnel konten TOFU, MOFU, BOFU"
          >
            <defs>
              <linearGradient id="perf-grad-tofu" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#27272a" />
                <stop offset="100%" stopColor="#09090b" />
              </linearGradient>
              <linearGradient id="perf-grad-mofu" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#f4f4f5" />
                <stop offset="100%" stopColor="#e4e4e7" />
              </linearGradient>
              <linearGradient id="perf-grad-bofu" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#10b981" />
                <stop offset="100%" stopColor="#059669" />
              </linearGradient>
              <filter id="perf-shadow" x="-10%" y="-10%" width="120%" height="130%">
                <feDropShadow dx="0" dy="6" stdDeviation="6" floodColor="#09090b" floodOpacity="0.08" />
              </filter>
            </defs>

            {core.map((s, idx) => {
              const g = GEOMETRY[s.stage];
              if (!g) return null;
              const midY = (g.yTop + g.yBot) / 2;
              const share = coreGmv > 0 ? (s.gmv / coreGmv) * 100 : 0;
              return (
                <g key={s.stage}>
                  <text
                    x={20 + idx * 26}
                    y={midY + 4}
                    fontSize="11"
                    fontWeight="600"
                    fill="#71717a"
                    fontFamily="Plus Jakarta Sans, sans-serif"
                  >
                    {s.stage}
                  </text>
                  <path
                    d={roundedTrapezoidPath(g.topL, g.topR, g.botL, g.botR, g.yTop, g.yBot, 11)}
                    fill={`url(#${g.fill})`}
                    stroke={g.stroke}
                    strokeWidth="1"
                    filter="url(#perf-shadow)"
                  />
                  <text
                    x="260"
                    y={g.yTop + 21}
                    textAnchor="middle"
                    fontSize="11.5"
                    fontWeight="600"
                    fill={g.titleColor}
                    fontFamily="Plus Jakarta Sans, sans-serif"
                  >
                    {s.stage} · {g.title}
                  </text>
                  <text
                    x="260"
                    y={g.yTop + 44}
                    textAnchor="middle"
                    fontSize="18"
                    fontWeight="800"
                    fill={g.valueColor}
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {formatNumber(s.count)} video
                  </text>
                  <text
                    x="260"
                    y={g.yTop + 60}
                    textAnchor="middle"
                    fontSize="10.5"
                    fontWeight="500"
                    fill={g.subColor}
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {formatIdr(s.gmv, true)} GMV · {formatPct(share, 1)}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        <div className="sm:col-span-5 flex flex-col gap-3">
          <div className="bg-zinc-50 border border-zinc-200 rounded-xl p-3">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-emerald-700">
              GMV terbesar
            </div>
            <div className="text-sm font-bold text-zinc-900 mt-0.5">
              {topGmv?.stage ?? '-'} · {topGmv ? formatIdr(topGmv.gmv, true) : '-'}
            </div>
            <p className="text-[11px] text-zinc-500 mt-1 leading-snug">
              Tahap yang paling banyak menyumbang omzet dari video yang sudah ditag.
            </p>
          </div>
          <div className="bg-zinc-50 border border-zinc-200 rounded-xl p-3">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              Klik tertinggi per 1.000 views
            </div>
            <div className="text-sm font-bold text-zinc-900 mt-0.5 tabular-nums-mono">
              {topClicks?.stage ?? '-'} · {topClicks ? clicksPer1000Of(topClicks).toFixed(1) : '-'}
            </div>
            <p className="text-[11px] text-zinc-500 mt-1 leading-snug">
              Seberapa sering penonton tahap ini menekan produk.
            </p>
          </div>
          <div className="bg-zinc-50 border border-zinc-200 rounded-xl p-3">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-amber-700">
              Perlu review
            </div>
            <div className="text-sm font-bold text-zinc-900 mt-0.5 tabular-nums-mono">
              {summaries.find((s) => s.stage === 'Perlu Review')?.count ?? 0} video
            </div>
            <p className="text-[11px] text-zinc-500 mt-1 leading-snug">
              Sinyal teks dan CTA bertentangan. Perlu dicek tim sebelum tagnya dipakai.
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        {summaries.map((s) => {
          const clicksPer1000 = s.views > 0 ? (s.clicks / s.views) * 1000 : 0;
          const share = total > 0 ? (s.count / total) * 100 : 0;
          return (
            <div key={s.stage} className="bg-white border border-zinc-200 rounded-xl p-4 shadow-xs">
              <div className="flex items-baseline justify-between gap-2">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                  {s.stage}
                </div>
                <div className="text-[11px] text-zinc-400 tabular-nums-mono">
                  {share.toFixed(1)}%
                </div>
              </div>
              <div className="text-2xl font-bold tracking-tight text-zinc-900 tabular-nums-mono mt-1">
                {s.count}
                <span className="text-xs font-medium text-zinc-500 ml-1.5">video</span>
              </div>
              <div className="text-xs text-zinc-500 mt-0.5">{STAGE_HINT[s.stage]}</div>

              <dl className="mt-3 pt-3 border-t border-zinc-100 grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
                <dt className="text-zinc-500">GMV</dt>
                <dd className="text-right font-semibold text-zinc-900 tabular-nums-mono">
                  {formatIdr(s.gmv, true)}
                </dd>
                <dt className="text-zinc-500">Views</dt>
                <dd className="text-right text-zinc-900 tabular-nums-mono">
                  {formatNumber(s.views, true)}
                </dd>
                <dt className="text-zinc-500">Klik per 1.000 views</dt>
                <dd className="text-right text-zinc-900 tabular-nums-mono">
                  {clicksPer1000.toFixed(1)}
                </dd>
                <dt className="text-zinc-500">Pesanan dibayar</dt>
                <dd className="text-right text-zinc-900 tabular-nums-mono">
                  {formatNumber(s.orders)}
                </dd>
              </dl>
            </div>
          );
        })}
      </div>

      <FunnelMixSection
        videos={allVideos}
        asOfDate={asOfDate}
        onOpenVideo={(id) => {
          const target = videos.find((v) => v.id === id);
          if (target) {
            onSelectVideo(target);
          } else if (onSelectVideoById) {
            onSelectVideoById(id);
          }
        }}
      />

      <div className="bg-white border border-zinc-200 rounded-xl shadow-xs">
        <div className="px-4 py-3 border-b border-zinc-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-zinc-900">Daftar video per tahap</h3>
            <p className="text-xs text-zinc-500 mt-0.5">Diurutkan dari views terbanyak. Klik video untuk melihat detailnya.</p>
          </div>
          <div role="tablist" aria-label="Pilih tahap funnel" className="inline-flex flex-wrap items-center bg-zinc-100 p-0.5 rounded-lg border border-zinc-200">
            {FUNNEL_STAGES.map((stage) => {
              const active = listStage === stage;
              return (
                <button
                  key={stage}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setListStage(stage);
                    setShowAll(false);
                  }}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-all ${
                    active ? 'bg-white text-zinc-900 font-semibold shadow-2xs' : 'text-zinc-600 hover:text-zinc-900'
                  }`}
                >
                  {stage}
                  <span className="ml-1.5 tabular-nums-mono text-zinc-400">{stageLists[stage].length}</span>
                </button>
              );
            })}
          </div>
        </div>

        {visibleList.length === 0 ? (
          <p className="px-4 py-6 text-xs text-zinc-500">Belum ada video di tahap ini.</p>
        ) : (
          <ul className="divide-y divide-zinc-100">
            {visibleList.map(({ video, reason, source }) => (
              <li key={video.id} className="flex items-center gap-4 px-4 py-3 hover:bg-zinc-50 transition-colors">
                <TikTokThumbnail
                  videoUrl={video.videoUrl}
                  videoCode={video.id}
                  title={video.title || 'Tanpa judul'}
                  coverUrl={video.coverUrl || `/covers/${video.id}.jpg`}
                  onClick={() => onSelectVideo(video)}
                />
                <button
                  type="button"
                  onClick={() => onSelectVideo(video)}
                  className="min-w-0 flex-1 flex items-start justify-between gap-4 text-left"
                >
                  <div className="min-w-0">
                    <div className="text-sm text-zinc-900 truncate">{video.title || 'Tanpa judul'}</div>
                    <div className="text-xs text-zinc-500 mt-0.5 truncate">
                      {reason} · CTA {video.cta} · {video.productName}
                    </div>
                    <div className="mt-1">
                      <span className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-medium border ${SOURCE_STYLE[source]}`}>
                        {SOURCE_LABEL[source]}
                      </span>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-sm font-semibold text-zinc-900 tabular-nums-mono">
                      {formatIdr(video.gmv, true)}
                    </div>
                    <div className="text-xs text-zinc-500 tabular-nums-mono">
                      {formatNumber(video.views, true)} views
                    </div>
                  </div>
                </button>
                <label className="shrink-0">
                  <span className="sr-only">Ubah tahap funnel</span>
                  <select
                    value={listStage}
                    onChange={(e) => onChangeStage(video.id, e.target.value)}
                    className="text-xs border border-zinc-200 rounded-md bg-white px-2 py-1 text-zinc-700 hover:border-zinc-300"
                  >
                    {FUNNEL_STAGES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </label>
              </li>
            ))}
          </ul>
        )}

        {activeList.length > LIST_LIMIT && (
          <div className="px-4 py-3 border-t border-zinc-100 flex items-center justify-between gap-2 text-xs text-zinc-500">
            <span>
              Menampilkan {visibleList.length} dari {activeList.length} video.
            </span>
            <button
              type="button"
              onClick={() => setShowAll((prev) => !prev)}
              className="font-semibold text-emerald-700 hover:text-emerald-900"
            >
              {showAll ? `Ringkas (${LIST_LIMIT})` : `Tampilkan semua (${activeList.length})`}
            </button>
          </div>
        )}
      </div>
    </section>
  );
};
