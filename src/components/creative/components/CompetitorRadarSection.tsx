'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  Radar,
  Plus,
  X,
  RefreshCw,
  ExternalLink,
  Play,
  Sparkles,
  Flame,
  AlertTriangle,
  CheckCircle2,
  Copy,
  Check,
  Eye,
  Heart,
  MessageCircle,
  Share2,
  Bookmark,
} from 'lucide-react';
import { TikTokEmbedPlayer } from './TikTokPreview';

export interface RemakeIdea {
  angle: string;
  hookSuggestion: string;
  structure: string;
  cta: string;
}

export interface RadarVideo {
  id: string;
  handle: string;
  brandName: string;
  createTime: number;
  publishedAt: string;
  views: number;
  likes: number;
  comments: number;
  shares: number;
  saves: number;
  durationSec: number;
  desc: string;
  coverUrl: string;
  tiktokUrl: string;
  avgAccountViews: number;
  spikeMultiplier: number;
  engagementRate: number;
  likelyBoosted: boolean;
  isAnomaly: boolean;
  remakeIdea: RemakeIdea;
}

export interface RadarCompetitorSummary {
  handle: string;
  brandName: string;
  followers: number;
  avatarUrl: string;
  totalFetched: number;
  inWindowCount: number;
  avgViews: number;
  avgLikes: number;
  anomalyCount: number;
  topVideo: RadarVideo | null;
  videos: RadarVideo[];
}

interface RadarScanState {
  scannedAt: string;
  days: number;
  minMultiplier: number;
  competitors: RadarCompetitorSummary[];
  errors: { handle: string; error: string }[];
}

const WATCHLIST_KEY = 'scentplus_radar_watchlist_v1';
const CACHE_KEY = 'scentplus_radar_scan_v1';

const DEFAULT_WATCHLIST = [
  'hmns.id',
  'saffnco',
  'mykonosofficial',
  'scarlett_whitening',
  'kahfeveryday',
];

const INITIAL_SCAN_SEED: RadarScanState = {
  scannedAt: '2026-12-09T04:13:46.000Z',
  days: 30,
  minMultiplier: 2.0,
  errors: [],
  competitors: [
    {
      handle: 'saffnco',
      brandName: 'SAFF & Co.',
      followers: 0,
      avatarUrl: '',
      totalFetched: 10,
      inWindowCount: 10,
      avgViews: 54601,
      avgLikes: 279,
      anomalyCount: 1,
      topVideo: null,
      videos: [
        {
          id: '7714272763480952071',
          handle: 'saffnco',
          brandName: 'SAFF & Co.',
          createTime: 1796126400,
          publishedAt: '2026-12-01',
          views: 282621,
          likes: 1924,
          comments: 0,
          shares: 20,
          saves: 155,
          durationSec: 41,
          desc: 'Meet the SAFF & Co. Hand Potion! Available in LOUI, S.O.T.B, and OSTARA. Which one will be your pick? #CaressSpell #HandPotion #Handcream',
          coverUrl: '',
          tiktokUrl: 'https://www.tiktok.com/@saffnco/video/7714272763480952071',
          avgAccountViews: 54601,
          spikeMultiplier: 5.18,
          engagementRate: 0.74,
          likelyBoosted: false,
          isAnomaly: true,
          remakeIdea: {
            angle: 'Lineup Showcase + Interactive Poll',
            hookSuggestion: '"Kalau cuma boleh pilih 1 varian Scentplus buat dipakai harian, kamu tim mana?" (41s)',
            structure: '0–3s: Jejerkan 3–4 botol best seller • 3–25s: Split-screen karakter tiap aroma • 25–35s: Pancing penonton vote di komentar.',
            cta: 'Tulis varian favoritmu di komentar, cek harga bundel di keranjang.',
          },
        },
      ],
    },
    {
      handle: 'hmns.id',
      brandName: 'HMNS Perfume',
      followers: 0,
      avatarUrl: '',
      totalFetched: 10,
      inWindowCount: 10,
      avgViews: 18054,
      avgLikes: 140,
      anomalyCount: 1,
      topVideo: null,
      videos: [
        {
          id: '7712113564353416466',
          handle: 'hmns.id',
          brandName: 'HMNS Perfume',
          createTime: 1795616371,
          publishedAt: '2026-11-25',
          views: 52780,
          likes: 659,
          comments: 21,
          shares: 89,
          saves: 82,
          durationSec: 0,
          desc: "Tomorrow, we'll officially introduce Alpha Series, presented by our 7th Human. Kamu juga udah bisa bawa pulang ketiga variannya di online store.",
          coverUrl: '',
          tiktokUrl: 'https://www.tiktok.com/@hmns.id/video/7712113564353416466',
          avgAccountViews: 18054,
          spikeMultiplier: 2.92,
          engagementRate: 1.61,
          likelyBoosted: false,
          isAnomaly: true,
          remakeIdea: {
            angle: 'Teaser & Countdown Launch',
            hookSuggestion: '"Besok resmi rilis—ini 3 varian Scentplus yang paling banyak diminta..."',
            structure: '0–3s: Siluet botol / macro spray • 3–18s: Reveal 3 varian + mood singkat • 18–30s: Tanggal rilis & ajakan komen varian incaran.',
            cta: 'Komen varian yang paling ditunggu + klik keranjang kuning saat live rilis.',
          },
        },
      ],
    },
    {
      handle: 'mykonosofficial',
      brandName: 'Mykonos',
      followers: 0,
      avatarUrl: '',
      totalFetched: 10,
      inWindowCount: 10,
      avgViews: 4811905,
      avgLikes: 18589,
      anomalyCount: 0,
      topVideo: null,
      videos: [
        {
          id: '7715309193359641864',
          handle: 'mykonosofficial',
          brandName: 'Mykonos',
          createTime: 1796360414,
          publishedAt: '2026-12-04',
          views: 8044786,
          likes: 5364,
          comments: 53,
          shares: 602,
          saves: 400,
          durationSec: 85,
          desc: 'A recap of a weekend worth remembering. From exploring every corner to enjoying in all the fun, you made the SOFT HOUR offline experience unforgettable.',
          coverUrl: '',
          tiktokUrl: 'https://www.tiktok.com/@mykonosofficial/video/7715309193359641864',
          avgAccountViews: 4811905,
          spikeMultiplier: 1.67,
          engagementRate: 0.08,
          likelyBoosted: true,
          isAnomaly: false,
          remakeIdea: {
            angle: 'Social Proof / Crowd Experience',
            hookSuggestion: '"Reaksi jujur orang-orang pas pertama kali nyium aroma best seller Scentplus..." (85s)',
            structure: '0–3s: Reaksi spontan/antrean • 3–22s: Klip cepat testimoni 3 orang beda • 22–35s: Varian yang paling sering dipilih.',
            cta: 'Belum sempat coba langsung? Mulai dari varian paling laris di keranjang.',
          },
        },
      ],
    },
  ],
};

function loadWatchlist(): string[] {
  try {
    const raw = localStorage.getItem(WATCHLIST_KEY);
    if (!raw) return DEFAULT_WATCHLIST;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_WATCHLIST;
  } catch {
    return DEFAULT_WATCHLIST;
  }
}

function loadCachedScan(): RadarScanState {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return INITIAL_SCAN_SEED;
    const parsed = JSON.parse(raw) as RadarScanState;
    return parsed?.competitors?.length ? parsed : INITIAL_SCAN_SEED;
  } catch {
    return INITIAL_SCAN_SEED;
  }
}

function formatCompact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toLocaleString('id-ID');
}

export const CompetitorRadarSection: React.FC = () => {
  const [watchlist, setWatchlist] = useState<string[]>(loadWatchlist);
  const [newHandle, setNewHandle] = useState('');
  const [days, setDays] = useState<number>(30);
  const [minMultiplier, setMinMultiplier] = useState<number>(2.0);
  const [scanData, setScanData] = useState<RadarScanState>(loadCachedScan);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);

  const [filterMode, setFilterMode] = useState<'all' | 'anomaly' | 'organic'>('all');
  const [selectedHandle, setSelectedHandle] = useState<string>('ALL');
  const [playingVideo, setPlayingVideo] = useState<RadarVideo | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`/data/competitor-radar.json?t=${Date.now()}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((remote: RadarScanState | null) => {
        if (cancelled || !remote?.competitors?.length || !remote.scannedAt) return;
        setScanData((current) => {
          const remoteTs = new Date(remote.scannedAt).getTime();
          const currentTs = new Date(current.scannedAt).getTime();
          if (Number.isFinite(remoteTs) && (!Number.isFinite(currentTs) || remoteTs > currentTs)) {
            try {
              localStorage.setItem(CACHE_KEY, JSON.stringify(remote));
            } catch {
              // ignore
            }
            return remote;
          }
          return current;
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const saveWatchlist = (next: string[]) => {
    setWatchlist(next);
    try {
      localStorage.setItem(WATCHLIST_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  };

  const handleAddHandle = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newHandle.trim().replace(/^@+/, '').toLowerCase();
    if (!cleaned || watchlist.includes(cleaned) || watchlist.length >= 10) {
      setNewHandle('');
      return;
    }
    saveWatchlist([...watchlist, cleaned]);
    setNewHandle('');
  };

  const handleRemoveHandle = (handle: string) => {
    if (watchlist.length <= 1) return;
    saveWatchlist(watchlist.filter((h) => h !== handle));
    if (selectedHandle === handle) setSelectedHandle('ALL');
  };

  const handleScanNow = async () => {
    setScanning(true);
    setScanError(null);
    try {
      const res = await fetch('/api/competitor-radar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          handles: watchlist,
          days,
          minMultiplier,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error || `HTTP ${res.status}`);
      }
      const next: RadarScanState = {
        scannedAt: json.scannedAt,
        days: json.days,
        minMultiplier: json.minMultiplier,
        competitors: json.competitors || [],
        errors: json.errors || [],
      };
      setScanData(next);
      try {
        localStorage.setItem(CACHE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
    } catch (err) {
      setScanError(
        err instanceof Error
          ? err.message
          : 'Gagal scan Radar Kompetitor. Pastikan TREG_TOKEN aktif di server.'
      );
    } finally {
      setScanning(false);
    }
  };

  const allVideos = useMemo(() => {
    return scanData.competitors
      .flatMap((c) => c.videos)
      .sort((a, b) => b.spikeMultiplier - a.spikeMultiplier || b.views - a.views);
  }, [scanData]);

  const filteredVideos = useMemo(() => {
    return allVideos.filter((v) => {
      if (selectedHandle !== 'ALL' && v.handle !== selectedHandle) return false;
      if (filterMode === 'anomaly' && v.spikeMultiplier < minMultiplier) return false;
      if (filterMode === 'organic' && v.likelyBoosted) return false;
      return true;
    });
  }, [allVideos, selectedHandle, filterMode, minMultiplier]);

  const stats = useMemo(() => {
    const totalVideos = allVideos.length;
    const anomalyCount = allVideos.filter((v) => v.spikeMultiplier >= minMultiplier).length;
    const organicAnomalyCount = allVideos.filter(
      (v) => v.spikeMultiplier >= minMultiplier && !v.likelyBoosted
    ).length;
    const topSpike = allVideos[0];
    return { totalVideos, anomalyCount, organicAnomalyCount, topSpike };
  }, [allVideos, minMultiplier]);

  const copyRemakeBrief = (v: RadarVideo) => {
    const text = [
      `REMAKE BRIEF SCENTPLUS (Referensi: @${v.handle})`,
      `Link Asli: ${v.tiktokUrl}`,
      `Performa Asli: ${formatCompact(v.views)} views (${v.spikeMultiplier}x rata-rata akun) | ER ${v.engagementRate}%`,
      `Angle: ${v.remakeIdea.angle}`,
      `Hook: ${v.remakeIdea.hookSuggestion}`,
      `Struktur: ${v.remakeIdea.structure}`,
      `CTA: ${v.remakeIdea.cta}`,
    ].join('\n');
    navigator.clipboard.writeText(text);
    setCopiedId(v.id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  return (
    <div className="space-y-6">
      {/* Header Control Panel */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
                <Radar className="h-4 w-4" />
              </span>
              <h2 className="text-lg font-semibold text-slate-900">
                Radar Kompetitor TikTok (treg.to Live)
              </h2>
              <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
                Deteksi Anomali {days} Hari
              </span>
            </div>
            <p className="mt-1.5 text-sm text-slate-500">
              Pantau hingga 10 akun kompetitor parfum Indonesia, deteksi video yang views-nya
              melonjak di atas rata-rata akun, dan ubah langsung jadi ide remake untuk{' '}
              <span className="font-medium text-slate-700">@scentplus</span>.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={days}
              onChange={(e) => setDays(Number(e.target.value))}
              className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 focus:border-emerald-500 focus:outline-none"
            >
              <option value={7}>Periode: 7 Hari</option>
              <option value={14}>Periode: 14 Hari</option>
              <option value={30}>Periode: 30 Hari</option>
            </select>

            <select
              value={minMultiplier}
              onChange={(e) => setMinMultiplier(Number(e.target.value))}
              className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 focus:border-emerald-500 focus:outline-none"
            >
              <option value={1.5}>Anomali ≥ 1.5x rata-rata</option>
              <option value={2.0}>Anomali ≥ 2.0x rata-rata</option>
              <option value={3.0}>Anomali ≥ 3.0x rata-rata</option>
            </select>

            <button
              onClick={handleScanNow}
              disabled={scanning}
              className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${scanning ? 'animate-spin' : ''}`} />
              {scanning ? 'Scanning treg.to...' : 'Scan Radar Sekarang'}
            </button>
          </div>
        </div>

        {/* Watchlist Editor */}
        <div className="mt-4 border-t border-slate-100 pt-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-slate-500">
              Watchlist ({watchlist.length}/10):
            </span>
            {watchlist.map((h) => (
              <span
                key={h}
                className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700"
              >
                @{h}
                {watchlist.length > 1 && (
                  <button
                    onClick={() => handleRemoveHandle(h)}
                    className="rounded-full p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
                    title={`Hapus @${h}`}
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </span>
            ))}

            {watchlist.length < 10 && (
              <form onSubmit={handleAddHandle} className="inline-flex items-center gap-1.5">
                <input
                  type="text"
                  value={newHandle}
                  onChange={(e) => setNewHandle(e.target.value)}
                  placeholder="+ tambah @username"
                  className="w-36 rounded-full border border-slate-200 bg-white px-3 py-1 text-xs text-slate-700 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none"
                />
                <button
                  type="submit"
                  className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-emerald-600 text-white hover:bg-emerald-700"
                  title="Tambah ke watchlist"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </form>
            )}
          </div>

          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
            <span>
              Terakhir di-scan:{' '}
              {new Date(scanData.scannedAt).toLocaleString('id-ID', {
                day: 'numeric',
                month: 'short',
                hour: '2-digit',
                minute: '2-digit',
              })}
            </span>
            <span>Sumber: treg.to TikTok Intelligence</span>
          </div>
        </div>

        {scanError && (
          <div className="mt-3 flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{scanError}</span>
          </div>
        )}

        {scanData.errors.length > 0 && (
          <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            Sebagian akun gagal ditarik:{' '}
            {scanData.errors.map((e) => `@${e.handle} (${e.error})`).join(' • ')}
          </div>
        )}
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">Kompetitor Dipantau</div>
          <div className="mt-1 text-2xl font-bold tabular-nums text-slate-900">
            {scanData.competitors.length}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">
            {stats.totalVideos} video dianalisis
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">
            Video Anomali (≥ {minMultiplier}x)
          </div>
          <div className="mt-1 text-2xl font-bold tabular-nums text-amber-600">
            {stats.anomalyCount}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">
            {stats.organicAnomalyCount} organik sehat (non-boost)
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">Top Spike Tertinggi</div>
          <div className="mt-1 text-2xl font-bold tabular-nums text-emerald-600">
            {stats.topSpike ? `${stats.topSpike.spikeMultiplier}x` : '—'}
          </div>
          <div className="mt-1 truncate text-[11px] text-slate-500">
            {stats.topSpike ? `@${stats.topSpike.handle}` : 'Belum ada data'}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">Top Views Anomali</div>
          <div className="mt-1 text-2xl font-bold tabular-nums text-slate-900">
            {stats.topSpike ? formatCompact(stats.topSpike.views) : '—'}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">
            {stats.topSpike ? `ER ${stats.topSpike.engagementRate}%` : ''}
          </div>
        </div>
      </div>

      {/* Competitor Baseline Table */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-800">
            Baseline Performa Kompetitor (Rata-rata Views Akun)
          </h3>
          <div className="flex flex-wrap gap-1.5">
            {(['all', 'anomaly', 'organic'] as const).map((mode) => (
              <button
                key={mode}
                onClick={() => setFilterMode(mode)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  filterMode === mode
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {mode === 'all'
                  ? 'Semua Video'
                  : mode === 'anomaly'
                    ? `Anomali ≥ ${minMultiplier}x`
                    : 'Organik Sehat'}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setSelectedHandle('ALL')}
            className={`rounded-xl border px-3 py-2 text-left text-xs transition ${
              selectedHandle === 'ALL'
                ? 'border-slate-900 bg-slate-900 text-white'
                : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
            }`}
          >
            <div className="font-semibold">Semua Brand</div>
            <div className="text-[11px] opacity-75">{allVideos.length} video</div>
          </button>

          {scanData.competitors.map((c) => (
            <button
              key={c.handle}
              onClick={() => setSelectedHandle(c.handle)}
              className={`rounded-xl border px-3 py-2 text-left text-xs transition ${
                selectedHandle === c.handle
                  ? 'border-emerald-600 bg-emerald-50 text-emerald-900'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <div className="flex items-center gap-1.5 font-semibold">
                <span>@{c.handle}</span>
                {c.anomalyCount > 0 && (
                  <span className="rounded-full bg-amber-100 px-1.5 py-0.2 text-[10px] font-bold text-amber-800">
                    {c.anomalyCount} spike
                  </span>
                )}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                Avg {formatCompact(c.avgViews)} views • {c.videos.length} video
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Anomaly Cards + Remake Blueprint */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {filteredVideos.map((v) => {
          const isHighSpike = v.spikeMultiplier >= minMultiplier;
          return (
            <div
              key={`${v.handle}-${v.id}`}
              className={`flex flex-col justify-between rounded-2xl border bg-white p-5 shadow-sm transition ${
                isHighSpike ? 'border-amber-200' : 'border-slate-200'
              }`}
            >
              <div>
                {/* Top Meta Row */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-semibold text-white">
                      @{v.handle}
                    </span>
                    <span className="text-xs text-slate-500">
                      {v.publishedAt || 'Baru'} {v.durationSec > 0 ? `• ${v.durationSec}s` : ''}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ${
                        isHighSpike
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      <Flame className="h-3 w-3" />
                      {v.spikeMultiplier}x rata-rata
                    </span>

                    {v.likelyBoosted ? (
                      <span
                        className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 text-[11px] font-medium text-rose-700"
                        title="Views sangat tinggi tapi rasio like < 0.35% — indikasi didorong ads/boost"
                      >
                        <AlertTriangle className="h-3 w-3" />
                        Indikasi Boost
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700">
                        <CheckCircle2 className="h-3 w-3" />
                        Organik Sehat
                      </span>
                    )}
                  </div>
                </div>

                {/* Caption */}
                <p className="mt-3 line-clamp-3 text-sm leading-relaxed text-slate-700">
                  {v.desc || '(Tanpa caption)'}
                </p>

                {/* Metrics Strip */}
                <div className="mt-3 grid grid-cols-5 gap-2 rounded-xl bg-slate-50 p-2.5 text-center">
                  <div>
                    <div className="flex items-center justify-center gap-1 text-[10px] text-slate-400">
                      <Eye className="h-3 w-3" /> Views
                    </div>
                    <div className="mt-0.5 text-xs font-bold tabular-nums text-slate-900">
                      {formatCompact(v.views)}
                    </div>
                  </div>
                  <div>
                    <div className="flex items-center justify-center gap-1 text-[10px] text-slate-400">
                      <Heart className="h-3 w-3" /> Likes
                    </div>
                    <div className="mt-0.5 text-xs font-bold tabular-nums text-slate-900">
                      {formatCompact(v.likes)}
                    </div>
                  </div>
                  <div>
                    <div className="flex items-center justify-center gap-1 text-[10px] text-slate-400">
                      <MessageCircle className="h-3 w-3" /> Komen
                    </div>
                    <div className="mt-0.5 text-xs font-bold tabular-nums text-slate-900">
                      {formatCompact(v.comments)}
                    </div>
                  </div>
                  <div>
                    <div className="flex items-center justify-center gap-1 text-[10px] text-slate-400">
                      <Share2 className="h-3 w-3" /> Share
                    </div>
                    <div className="mt-0.5 text-xs font-bold tabular-nums text-slate-900">
                      {formatCompact(v.shares)}
                    </div>
                  </div>
                  <div>
                    <div className="flex items-center justify-center gap-1 text-[10px] text-slate-400">
                      <Bookmark className="h-3 w-3" /> Save
                    </div>
                    <div className="mt-0.5 text-xs font-bold tabular-nums text-slate-900">
                      {formatCompact(v.saves)}
                    </div>
                  </div>
                </div>

                {/* Remake Blueprint */}
                <div className="mt-3 rounded-xl border border-emerald-100 bg-emerald-50/60 p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-900">
                      <Sparkles className="h-3.5 w-3.5 text-emerald-600" />
                      Ide Remake untuk @scentplus — {v.remakeIdea.angle}
                    </div>
                    <button
                      onClick={() => copyRemakeBrief(v)}
                      className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-1 text-[11px] font-medium text-emerald-700 shadow-xs hover:bg-emerald-50"
                    >
                      {copiedId === v.id ? (
                        <>
                          <Check className="h-3 w-3" /> Tersalin
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" /> Copy Brief
                        </>
                      )}
                    </button>
                  </div>
                  <div className="mt-2 space-y-1 text-xs text-slate-700">
                    <p>
                      <span className="font-semibold text-slate-900">Hook:</span>{' '}
                      {v.remakeIdea.hookSuggestion}
                    </p>
                    <p>
                      <span className="font-semibold text-slate-900">Struktur:</span>{' '}
                      {v.remakeIdea.structure}
                    </p>
                    <p>
                      <span className="font-semibold text-slate-900">CTA:</span>{' '}
                      {v.remakeIdea.cta}
                    </p>
                  </div>
                </div>
              </div>

              {/* Action Footer */}
              <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
                <span className="text-[11px] text-slate-400">
                  Avg akun: {formatCompact(v.avgAccountViews)} views • ER {v.engagementRate}%
                </span>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setPlayingVideo(v)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
                  >
                    <Play className="h-3 w-3" /> Putar Video
                  </button>
                  <a
                    href={v.tiktokUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    TikTok <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {filteredVideos.length === 0 && (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
          Tidak ada video yang cocok dengan filter saat ini. Coba turunkan ambang anomali atau klik{' '}
          <strong>Scan Radar Sekarang</strong>.
        </div>
      )}

      {/* Video Player Modal */}
      {playingVideo && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs"
          onClick={() => setPlayingVideo(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <div>
                <div className="text-sm font-semibold text-slate-900">
                  @{playingVideo.handle} ({playingVideo.spikeMultiplier}x spike)
                </div>
                <div className="text-xs text-slate-500">
                  {formatCompact(playingVideo.views)} views • {playingVideo.publishedAt}
                </div>
              </div>
              <button
                onClick={() => setPlayingVideo(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="overflow-hidden rounded-xl bg-slate-950">
              <TikTokEmbedPlayer
                videoUrl={playingVideo.tiktokUrl}
                title={playingVideo.desc || `@${playingVideo.handle}`}
                label={`Kompetitor @${playingVideo.handle}`}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
