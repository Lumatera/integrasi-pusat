'use client';

import React, { useState } from 'react';
import { EnrichedVideo, ExecutiveSummary, FunnelDiagnosisType } from '../types/dashboard';
import { formatIdr, formatNumber, formatPct } from '../utils/analyticsEngine';

interface FunnelSectionProps {
  summary: ExecutiveSummary;
  videos: EnrichedVideo[];
  onSelectVideo: (video: EnrichedVideo) => void;
}

/** Generates a smooth SVG path for an inverted trapezoid with rounded corners */
export function roundedTrapezoidPath(
  topL: number,
  topR: number,
  botL: number,
  botR: number,
  yTop: number,
  yBot: number,
  r = 10
): string {
  const h = yBot - yTop;
  const dxL = botL - topL;
  const dxR = botR - topR;
  const lenL = Math.hypot(dxL, h);
  const lenR = Math.hypot(dxR, h);

  const uxL = dxL / lenL;
  const uyL = h / lenL;
  const uxR = dxR / lenR;
  const uyR = h / lenR;

  return [
    `M ${topL + r} ${yTop}`,
    `L ${topR - r} ${yTop}`,
    `Q ${topR} ${yTop} ${topR + uxR * r} ${yTop + uyR * r}`,
    `L ${botR - uxR * r} ${yBot - uyR * r}`,
    `Q ${botR} ${yBot} ${botR - r} ${yBot}`,
    `L ${botL + r} ${yBot}`,
    `Q ${botL} ${yBot} ${botL - uxL * r} ${yBot - uyL * r}`,
    `L ${topL + uxL * r} ${yTop + uyL * r}`,
    `Q ${topL} ${yTop} ${topL + r} ${yTop}`,
    'Z',
  ].join(' ');
}

export const FunnelSection: React.FC<FunnelSectionProps> = ({
  summary,
  videos,
  onSelectVideo,
}) => {
  const [hoveredStep, setHoveredStep] = useState<number | null>(null);

  const winningVideos = videos.filter((v) => v.funnelDiagnosis === 'winning_creative');
  const remakeVideos = videos.filter((v) => v.funnelDiagnosis === 'remake_scale');
  const ctrBottlenecks = videos.filter((v) => v.funnelDiagnosis === 'ctr_bottleneck');
  const cvrBottlenecks = videos.filter((v) => v.funnelDiagnosis === 'cvr_bottleneck');

  // Identify biggest drop stage dynamically
  const ctrDropPct = Math.max(0, 100 - summary.avgProductCtr);
  const cvrDropPct = Math.max(0, 100 - summary.avgClickToOrderCvr);
  const biggestDropLabel =
    ctrDropPct >= cvrDropPct ? 'Product Clicks (CTR)' : 'Paid Orders (CVR)';
  const biggestDropDetail =
    ctrDropPct >= cvrDropPct
      ? `${ctrBottlenecks.length} video views tinggi tapi CTR masih rendah`
      : `${cvrBottlenecks.length} video klik tinggi tapi konversi order rendah`;

  const stages = [
    {
      step: 1,
      stepLabel: 'Step 1',
      label: 'Total Views',
      value: formatNumber(summary.totalViews),
      sub: '100% organic reach',
      topL: 84,
      topR: 436,
      botL: 108,
      botR: 412,
      yTop: 12,
      yBot: 82,
      fillId: 'funnel-grad-1',
      stroke: '#27272a',
      titleColor: '#d4d4d8',
      valueColor: '#ffffff',
      subColor: '#a1a1aa',
    },
    {
      step: 2,
      stepLabel: 'Step 2',
      label: 'Product Clicks (est)',
      value: formatNumber(summary.totalProductClicks),
      sub: `(${formatPct(summary.avgProductCtr)} CTR)`,
      topL: 112,
      topR: 408,
      botL: 136,
      botR: 384,
      yTop: 94,
      yBot: 164,
      fillId: 'funnel-grad-2',
      stroke: '#d4d4d8',
      titleColor: '#52525b',
      valueColor: '#09090b',
      subColor: '#71717a',
    },
    {
      step: 3,
      stepLabel: 'Step 3',
      label: 'Paid SKU Orders',
      value: formatNumber(summary.paidOrders),
      sub: `(${formatPct(summary.avgClickToOrderCvr)} CVR)`,
      topL: 140,
      topR: 380,
      botL: 164,
      botR: 356,
      yTop: 176,
      yBot: 246,
      fillId: 'funnel-grad-3',
      stroke: '#e4e4e7',
      titleColor: '#52525b',
      valueColor: '#09090b',
      subColor: '#71717a',
    },
    {
      step: 4,
      stepLabel: 'Step 4',
      label: 'Attributed GMV',
      value: formatIdr(summary.gmvActual, true),
      sub: `${formatIdr(summary.gmvPer1000Views, true)} / 1K views`,
      topL: 168,
      topR: 352,
      botL: 192,
      botR: 328,
      yTop: 258,
      yBot: 328,
      fillId: 'funnel-grad-4',
      stroke: '#059669',
      titleColor: '#d1fae5',
      valueColor: '#ffffff',
      subColor: '#ecfdf5',
    },
  ];

  const buckets: {
    key: FunnelDiagnosisType;
    title: string;
    rule: string;
    action: string;
    tone: string;
    items: EnrichedVideo[];
  }[] = [
    {
      key: 'winning_creative',
      title: 'Winning Creative',
      rule: 'Views tinggi + GMV tinggi',
      action: 'Scale dan buat variasi hook baru',
      tone: 'border-zinc-200 bg-white',
      items: winningVideos,
    },
    {
      key: 'remake_scale',
      title: 'Hidden Gem (Remake)',
      rule: 'Views rendah + GMV / 1K views tinggi',
      action: 'Perkuat 3 detik awal lalu produksi ulang',
      tone: 'border-amber-200/80 bg-amber-50/30',
      items: remakeVideos,
    },
    {
      key: 'ctr_bottleneck',
      title: 'Bottleneck CTR',
      rule: 'Views tinggi + Product CTR rendah',
      action: 'Perbaiki bridge produk dan CTA',
      tone: 'border-zinc-200 bg-white',
      items: ctrBottlenecks,
    },
    {
      key: 'cvr_bottleneck',
      title: 'Bottleneck CVR',
      rule: 'CTR tinggi + Order CVR rendah',
      action: 'Evaluasi benefit, offer, atau halaman produk',
      tone: 'border-rose-200/80 bg-rose-50/30',
      items: cvrBottlenecks,
    },
  ];

  return (
    <section aria-labelledby="funnel-heading" className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
        <div>
          <h2 id="funnel-heading" className="text-xl font-bold tracking-tight text-zinc-900">
            Content Funnel & Diagnosis
          </h2>
          <p className="text-xs text-zinc-500 mt-0.5">
            Alur konversi Views → Product Clicks → Paid Orders → GMV (khusus CTR organik, tanpa Ads CTR)
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Tapered 4-Stage Visual Funnel Card */}
        <div className="xl:col-span-6 bg-white border border-zinc-200 rounded-xl p-5 shadow-xs flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                Views to GMV Funnel
              </span>
              <p className="text-xs text-zinc-500 mt-0.5">
                Direct attribution video resmi @scentplus
              </p>
            </div>
            <span className="text-[11px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200/80 px-2 py-0.5 rounded-md tabular-nums-mono">
              {formatPct(summary.salesGeneratingRate, 1)} video closing
            </span>
          </div>

          {/* Interactive Tapered Funnel SVG + Callout Bubbles */}
          <div className="relative grid grid-cols-1 sm:grid-cols-12 items-center gap-3 py-1">
            {/* SVG Trapezoid Stack with Left Diagonal Step Rail */}
            <div className="sm:col-span-8">
              <svg
                viewBox="0 0 460 342"
                className="w-full h-auto overflow-visible select-none"
                role="img"
                aria-label="Corong konversi Views ke GMV 4 tahap"
              >
                <defs>
                  {/* Step 1: Deep Obsidian */}
                  <linearGradient id="funnel-grad-1" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#27272a" />
                    <stop offset="100%" stopColor="#09090b" />
                  </linearGradient>
                  {/* Step 2: Crisp Silver-Zinc */}
                  <linearGradient id="funnel-grad-2" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#f4f4f5" />
                    <stop offset="100%" stopColor="#e4e4e7" />
                  </linearGradient>
                  {/* Step 3: Soft Pearl */}
                  <linearGradient id="funnel-grad-3" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#ffffff" />
                    <stop offset="100%" stopColor="#f4f4f5" />
                  </linearGradient>
                  {/* Step 4: Crisp Emerald Conversion */}
                  <linearGradient id="funnel-grad-4" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#10b981" />
                    <stop offset="100%" stopColor="#059669" />
                  </linearGradient>
                  {/* Soft tactile elevation shadow */}
                  <filter id="funnel-shadow" x="-10%" y="-10%" width="120%" height="130%">
                    <feDropShadow dx="0" dy="6" stdDeviation="6" floodColor="#09090b" floodOpacity="0.08" />
                  </filter>
                </defs>

                {/* Diagonal Step Connector Line on the Left */}
                <line
                  x1="54"
                  y1="56"
                  x2="132"
                  y2="292"
                  stroke="#d4d4d8"
                  strokeWidth="1.25"
                  strokeDasharray="2 3"
                />

                {stages.map((st, idx) => {
                  const isHovered = hoveredStep === st.step;
                  const midY = (st.yTop + st.yBot) / 2;
                  const stepLabelX = 20 + idx * 26;
                  const pathD = roundedTrapezoidPath(
                    st.topL,
                    st.topR,
                    st.botL,
                    st.botR,
                    st.yTop,
                    st.yBot,
                    11
                  );

                  return (
                    <g
                      key={st.step}
                      onMouseEnter={() => setHoveredStep(st.step)}
                      onMouseLeave={() => setHoveredStep(null)}
                      className="cursor-pointer transition-opacity duration-150"
                      style={{
                        opacity: hoveredStep !== null && !isHovered ? 0.72 : 1,
                      }}
                    >
                      {/* Step Label on Diagonal Rail */}
                      <text
                        x={stepLabelX}
                        y={midY + 4}
                        fontSize="11"
                        fontWeight="600"
                        fill={isHovered ? '#09090b' : '#71717a'}
                        fontFamily="Plus Jakarta Sans, sans-serif"
                      >
                        {st.stepLabel}
                      </text>

                      {/* Trapezoid Block */}
                      <path
                        d={pathD}
                        fill={`url(#${st.fillId})`}
                        stroke={st.stroke}
                        strokeWidth={isHovered ? 1.5 : 1}
                        filter="url(#funnel-shadow)"
                      />

                      {/* Subtle top inner specular highlight */}
                      <line
                        x1={st.topL + 14}
                        y1={st.yTop + 1.5}
                        x2={st.topR - 14}
                        y2={st.yTop + 1.5}
                        stroke="#ffffff"
                        strokeOpacity={st.step === 1 || st.step === 4 ? 0.25 : 0.8}
                        strokeWidth="1.25"
                        strokeLinecap="round"
                      />

                      {/* Stage Title */}
                      <text
                        x="260"
                        y={st.yTop + 21}
                        textAnchor="middle"
                        fontSize="11.5"
                        fontWeight="600"
                        fill={st.titleColor}
                        fontFamily="Plus Jakarta Sans, sans-serif"
                      >
                        {st.label}
                      </text>

                      {/* Stage Value */}
                      <text
                        x="260"
                        y={st.yTop + 44}
                        textAnchor="middle"
                        fontSize="18"
                        fontWeight="800"
                        fill={st.valueColor}
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {st.value}
                      </text>

                      {/* Stage Conversion Sub-metric */}
                      <text
                        x="260"
                        y={st.yTop + 60}
                        textAnchor="middle"
                        fontSize="10.5"
                        fontWeight="500"
                        fill={st.subColor}
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {st.sub}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>

            {/* Right-Side Callout Bubbles (Like Reference) */}
            <div className="sm:col-span-4 flex flex-col justify-center gap-4">
              {/* Callout 1: Biggest Drop */}
              <div className="relative bg-zinc-50 border border-zinc-200 rounded-xl p-3 shadow-2xs">
                {/* Pointer triangle on desktop */}
                <span
                  aria-hidden="true"
                  className="hidden sm:block absolute -left-1.5 top-1/2 -translate-y-1/2 w-3 h-3 bg-zinc-50 border-l border-b border-zinc-200 rotate-45"
                />
                <div className="text-[10px] font-semibold uppercase tracking-wider text-rose-600">
                  Biggest drop
                </div>
                <div className="text-xs font-bold text-zinc-900 mt-0.5 leading-snug">
                  {biggestDropLabel}
                </div>
                <p className="text-[11px] text-zinc-500 mt-1 leading-snug">
                  {biggestDropDetail}
                </p>
              </div>

              {/* Callout 2: Winning Signal */}
              <div className="relative bg-zinc-50 border border-zinc-200 rounded-xl p-3 shadow-2xs">
                <span
                  aria-hidden="true"
                  className="hidden sm:block absolute -left-1.5 top-1/2 -translate-y-1/2 w-3 h-3 bg-zinc-50 border-l border-b border-zinc-200 rotate-45"
                />
                <div className="text-[10px] font-semibold uppercase tracking-wider text-emerald-700">
                  Winning signal
                </div>
                <div className="text-xs font-bold text-zinc-900 mt-0.5 leading-snug">
                  {winningVideos.length} Winning · {remakeVideos.length} Hidden Gem
                </div>
                <p className="text-[11px] text-zinc-500 mt-1 leading-snug">
                  Siap scale & remake hook untuk dorong GMV/1K views
                </p>
              </div>
            </div>
          </div>

          {/* Bottom Summary Strip */}
          <div className="pt-3.5 border-t border-zinc-100 grid grid-cols-3 gap-2 text-center">
            <div className="bg-zinc-50 border border-zinc-200/80 rounded-lg p-2.5">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                Product CTR
              </div>
              <div className="text-sm font-bold text-zinc-900 tabular-nums-mono mt-0.5">
                {formatPct(summary.avgProductCtr)}
              </div>
            </div>
            <div className="bg-zinc-50 border border-zinc-200/80 rounded-lg p-2.5">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                Order CVR
              </div>
              <div className="text-sm font-bold text-zinc-900 tabular-nums-mono mt-0.5">
                {formatPct(summary.avgClickToOrderCvr)}
              </div>
            </div>
            <div className="bg-zinc-50 border border-zinc-200/80 rounded-lg p-2.5">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                GMV / 1K Views
              </div>
              <div className="text-sm font-bold text-emerald-700 tabular-nums-mono mt-0.5">
                {formatIdr(summary.gmvPer1000Views, true)}
              </div>
            </div>
          </div>
        </div>

        {/* Right Column: 4 Interactive Diagnosis Buckets */}
        <div className="xl:col-span-6 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {buckets.map((bucket) => (
            <div
              key={bucket.key}
              className={`border rounded-xl p-4 shadow-xs flex flex-col justify-between ${bucket.tone}`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-sm tracking-tight text-zinc-900">
                    {bucket.title}
                  </span>
                  <span className="tabular-nums-mono text-xs font-semibold text-zinc-700 bg-zinc-100 border border-zinc-200 px-2 py-0.5 rounded-md">
                    {bucket.items.length}
                  </span>
                </div>
                <p className="text-xs text-zinc-500 mt-1">{bucket.rule}</p>
                <p className="text-xs font-medium text-zinc-700 mt-0.5">{bucket.action}</p>
              </div>

              <div className="mt-3 pt-3 border-t border-zinc-200/70 space-y-1.5">
                {bucket.items.length === 0 ? (
                  <p className="text-xs text-zinc-400">Tidak ada video di kategori ini</p>
                ) : (
                  bucket.items.slice(0, 2).map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => onSelectVideo(v)}
                      className="w-full text-left bg-zinc-50 hover:bg-zinc-100 transition-colors border border-zinc-200 rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2 text-xs text-zinc-900"
                    >
                      <span className="truncate font-medium">
                        <span className="tabular-nums-mono text-[11px] text-zinc-400 mr-1.5">
                          {v.id.slice(-6)}
                        </span>
                        {v.productName}
                      </span>
                      <span className="tabular-nums-mono font-bold text-emerald-700 shrink-0">
                        {formatIdr(v.gmv, true)}
                      </span>
                    </button>
                  ))
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};
