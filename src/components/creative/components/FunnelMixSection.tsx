'use client';

import React, { useMemo, useState } from 'react';
import type { VideoRecord } from '../types/dashboard';
import { formatIdr, formatNumber } from '../utils/analyticsEngine';
import {
  CORE_STAGES,
  CoreStage,
  DEFAULT_TARGETS,
  MixTargets,
  buildFollowUps,
  computeFlow,
  computeMix,
  videosPublishedWithin,
} from '../utils/funnelMix';

interface FunnelMixSectionProps {
  videos: VideoRecord[];
  asOfDate: string;
  onOpenVideo: (videoId: string) => void;
}

const TARGET_KEY = 'scentplus_funnel_target_v1';
const WINDOW_OPTIONS = [7, 14, 30] as const;

const BAR_COLOR: Record<CoreStage, string> = {
  TOFU: 'bg-zinc-700',
  MOFU: 'bg-zinc-400',
  BOFU: 'bg-emerald-600',
};

function loadTargets(): MixTargets {
  try {
    const raw = JSON.parse(localStorage.getItem(TARGET_KEY) || 'null') as Partial<MixTargets> | null;
    if (raw && CORE_STAGES.every((s) => typeof raw[s] === 'number')) return raw as MixTargets;
  } catch {
    // abaikan data rusak
  }
  return DEFAULT_TARGETS;
}

function shortName(name: string, max = 48): string {
  return name.length > max ? `${name.slice(0, max - 1)}…` : name;
}

export const FunnelMixSection: React.FC<FunnelMixSectionProps> = ({ videos, asOfDate, onOpenVideo }) => {
  const [windowDays, setWindowDays] = useState<number>(30);
  const [targets, setTargets] = useState<MixTargets>(loadTargets);

  const recent = useMemo(() => videosPublishedWithin(videos, asOfDate, windowDays), [videos, asOfDate, windowDays]);
  const mix = useMemo(() => computeMix(recent, targets), [recent, targets]);
  const flow = useMemo(() => computeFlow(videos), [videos]);
  const followUps = useMemo(
    () => buildFollowUps(videos, asOfDate, 30).filter((r) => r.advice !== 'Seimbang'),
    [videos, asOfDate]
  );

  const targetSum = CORE_STAGES.reduce((a, s) => a + targets[s], 0);

  const updateTarget = (stage: CoreStage, value: number) => {
    const next = { ...targets, [stage]: Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 0 };
    setTargets(next);
    try {
      localStorage.setItem(TARGET_KEY, JSON.stringify(next));
    } catch {
      // abaikan error storage
    }
  };

  return (
    <div className="space-y-4">
      {/* 1. Komposisi konten yang terbit */}
      <div className="bg-white border border-zinc-200 rounded-xl shadow-xs">
        <div className="px-4 py-3 border-b border-zinc-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-zinc-900">Komposisi konten yang terbit</h3>
            <p className="text-xs text-zinc-500 mt-0.5">
              {mix.total} video terbit dalam {windowDays} hari terakhir (sampai {asOfDate}), dibandingkan dengan target komposisi.
            </p>
          </div>
          <div role="tablist" aria-label="Jendela waktu" className="inline-flex items-center bg-zinc-100 p-0.5 rounded-lg border border-zinc-200">
            {WINDOW_OPTIONS.map((d) => (
              <button
                key={d}
                type="button"
                role="tab"
                aria-selected={windowDays === d}
                onClick={() => setWindowDays(d)}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-all ${
                  windowDays === d ? 'bg-white text-zinc-900 font-semibold shadow-2xs' : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                {d} hari
              </button>
            ))}
          </div>
        </div>

        <div className="px-4 py-4 space-y-3">
          <p className="text-sm font-medium text-zinc-900">{mix.headline}</p>

          <ul className="space-y-2.5">
            {mix.rows.map((r) => (
              <li key={r.stage} className="grid grid-cols-[3.5rem_1fr_auto] items-center gap-3 text-xs">
                <span className="font-semibold text-zinc-900">{r.stage}</span>
                <div className="relative h-5 rounded bg-zinc-100" aria-hidden="true">
                  <div className={`h-5 rounded ${BAR_COLOR[r.stage]}`} style={{ width: `${Math.min(100, r.share)}%` }} />
                  <div
                    className="absolute top-[-3px] bottom-[-3px] w-0.5 bg-zinc-900"
                    style={{ left: `${Math.min(100, r.target)}%` }}
                    title={`Target ${r.target}%`}
                  />
                </div>
                <span className="tabular-nums-mono text-zinc-700 text-right min-w-[11rem]">
                  {r.count} video · {r.share.toFixed(0)}% · target {r.target}%{' '}
                  <span className={r.gap >= 5 ? 'text-amber-700' : r.gap <= -5 ? 'text-red-700' : 'text-zinc-400'}>
                    ({r.gap >= 0 ? '+' : ''}
                    {r.gap.toFixed(0)})
                  </span>
                </span>
              </li>
            ))}
          </ul>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-3 border-t border-zinc-100 text-xs text-zinc-500">
            <span>Target (%):</span>
            {CORE_STAGES.map((s) => (
              <label key={s} className="inline-flex items-center gap-1.5">
                <span className="font-medium text-zinc-700">{s}</span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={targets[s]}
                  onChange={(e) => updateTarget(s, Number(e.target.value))}
                  className="w-14 border border-zinc-200 rounded-md px-2 py-1 text-xs text-zinc-900 tabular-nums-mono"
                />
              </label>
            ))}
            {targetSum !== 100 && <span className="text-amber-700">Total target {targetSum}%, idealnya 100%.</span>}
          </div>

          <p className="text-[11px] text-zinc-500 leading-relaxed">
            Target bawaan (40/35/25) hanya contoh awal, ubah sesuai strategi tim. {mix.unclear} video belum jelas tahapnya (Perlu Review) dan tidak ikut dihitung.
            Tahap yang sudah dikoreksi tim: {mix.validated} dari {mix.total} video. Sisanya dari AI atau kata kunci, jadi angka bisa bergeser setelah divalidasi.
          </p>
        </div>
      </div>

      {/* 2. Aliran traffic ke pembelian */}
      <div className="bg-white border border-zinc-200 rounded-xl shadow-xs">
        <div className="px-4 py-3 border-b border-zinc-200">
          <h3 className="text-sm font-semibold text-zinc-900">Traffic ke pembelian per tahap</h3>
          <p className="text-xs text-zinc-500 mt-0.5">Semua video dengan metrik bulan berjalan, termasuk video lama yang masih menghasilkan.</p>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full text-xs">
            <thead>
              <tr className="text-left text-zinc-500 border-b border-zinc-100">
                <th className="px-4 py-2 font-medium">Tahap</th>
                <th className="px-4 py-2 font-medium text-right">Views</th>
                <th className="px-4 py-2 font-medium text-right">% views</th>
                <th className="px-4 py-2 font-medium text-right">Klik per 1.000 views</th>
                <th className="px-4 py-2 font-medium text-right">Pesanan per 100 klik</th>
                <th className="px-4 py-2 font-medium text-right">GMV per 1.000 views</th>
                <th className="px-4 py-2 font-medium text-right">% GMV</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {flow.rows.map((r) => (
                <tr key={r.stage}>
                  <td className="px-4 py-2.5 font-semibold text-zinc-900">{r.stage}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums-mono">{formatNumber(r.views, true)}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums-mono">{r.viewShare.toFixed(0)}%</td>
                  <td className="px-4 py-2.5 text-right tabular-nums-mono">{r.clicksPer1000.toFixed(1)}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums-mono">{r.orderPerClick.toFixed(2)}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums-mono">{formatIdr(r.gmvPer1000, true)}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums-mono">{r.gmvShare.toFixed(0)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {flow.insight && <p className="px-4 py-3 border-t border-zinc-100 text-sm text-zinc-900">{flow.insight}</p>}
      </div>

      {/* 3. Antrean tindak lanjut */}
      <div className="bg-white border border-zinc-200 rounded-xl shadow-xs">
        <div className="px-4 py-3 border-b border-zinc-200">
          <h3 className="text-sm font-semibold text-zinc-900">Olah traffic TOFU: konten lanjutan per produk</h3>
          <p className="text-xs text-zinc-500 mt-0.5">
            Produk dengan views TOFU terbesar, dicek apakah sudah ada konten MOFU dan BOFU dalam 30 hari terakhir.
          </p>
        </div>
        {followUps.length === 0 ? (
          <p className="px-4 py-6 text-xs text-zinc-500">
            Semua produk dengan traffic TOFU terbesar sudah memiliki konten lanjutan MOFU dan BOFU dalam 30 hari terakhir.
          </p>
        ) : (
          <ul className="divide-y divide-zinc-100">
            {followUps.map((r) => (
              <li key={r.productName} className="px-4 py-3 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4">
                <div className="min-w-0 flex-1">
                  <div className="text-sm text-zinc-900 truncate" title={r.productName}>
                    {shortName(r.productName)}
                  </div>
                  <div className="text-xs text-zinc-500 mt-0.5">
                    {formatNumber(r.tofuViews, true)} views dari {r.tofuVideos} video TOFU · 30 hari: {r.recentMofu} MOFU, {r.recentBofu} BOFU
                  </div>
                  {r.topTofuVideoId && (
                    <button
                      type="button"
                      onClick={() => onOpenVideo(r.topTofuVideoId)}
                      className="mt-1 text-xs text-zinc-600 hover:text-zinc-900 underline underline-offset-2 text-left truncate max-w-full"
                    >
                      Video TOFU terbesar: {shortName(r.topTofuTitle.replace(/#\S+/g, '').trim() || r.topTofuVideoId, 70)}
                    </button>
                  )}
                </div>
                <span
                  className={`shrink-0 rounded px-2 py-1 text-xs font-medium border ${
                    r.advice === 'Seimbang'
                      ? 'bg-zinc-50 text-zinc-600 border-zinc-200'
                      : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  }`}
                >
                  {r.advice === 'Seimbang' ? 'Sudah ada MOFU dan BOFU' : `Saran: ${r.advice}`}
                </span>
              </li>
            ))}
          </ul>
        )}
        <div className="px-4 py-3 border-t border-zinc-100 bg-zinc-50/60 text-[11px] text-zinc-500 leading-relaxed space-y-1">
          <p>
            <strong className="text-zinc-700">Cara menyelesaikan daftar ini:</strong> Upload video lanjutan (<strong className="text-zinc-700">MOFU</strong> atau <strong className="text-zinc-700">BOFU</strong>) di <span className="font-medium text-zinc-700">@scentplus</span> dengan menautkan keranjang kuning produk terkait. Setelah sync harian jam <span className="font-medium text-zinc-700">08:00 WIB</span> dan video terdeteksi sebagai MOFU/BOFU (otomatis dari caption/CTA atau tag manual), produk ini akan otomatis hilang dari daftar.
          </p>
          <p>
            Data dashboard adalah agregat per video, jadi daftar ini menunjukkan celah konten lanjutan. Untuk menggiring penonton yang sama persis, gunakan retargeting iklan TikTok ke penonton video.
          </p>
        </div>
      </div>
    </div>
  );
};
