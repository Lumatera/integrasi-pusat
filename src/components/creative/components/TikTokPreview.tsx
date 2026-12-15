'use client';

import React, { useEffect, useState } from 'react';
import { ExternalLink, Play } from 'lucide-react';

export function extractTikTokVideoId(url: string): string | null {
  const match = url.match(/\/video\/(\d{15,22})/);
  return match ? match[1] : null;
}

export function isRealTikTokVideoUrl(url: string): boolean {
  return extractTikTokVideoId(url) !== null;
}

export const TikTokThumbnail: React.FC<{
  videoUrl: string;
  videoCode: string;
  title: string;
  coverUrl?: string;
  onClick?: () => void;
}> = ({ videoUrl, videoCode, title, coverUrl, onClick }) => {
  const realId = extractTikTokVideoId(videoUrl);
  const [imgFailed, setImgFailed] = useState(false);
  const coverKey = `${coverUrl ?? ''}|${videoUrl}`;
  const [prevCoverKey, setPrevCoverKey] = useState(coverKey);
  if (prevCoverKey !== coverKey) {
    setPrevCoverKey(coverKey);
    setImgFailed(false);
  }

  const showImage = Boolean(coverUrl) && !imgFailed;

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Putar preview video ${title}`}
      className="relative w-14 h-20 rounded-xl overflow-hidden border border-slate-200/80 bg-slate-900 shrink-0 group focus-visible:ring-2 focus-visible:ring-emerald-700"
    >
      {showImage ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={coverUrl}
            alt={title}
            width={56}
            height={80}
            referrerPolicy="no-referrer"
            loading="lazy"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
          />
        </>
      ) : (
        <div className="w-full h-full flex flex-col items-center justify-between py-1.5 bg-slate-900 text-white px-1">
          <span className="text-[9px] font-extrabold tabular-nums-mono tracking-tight text-emerald-300">
            {videoCode}
          </span>
          <span className="text-[8px] font-semibold text-slate-400">
            {realId ? 'TikTok' : 'Video'}
          </span>
        </div>
      )}
      <div className="absolute inset-0 bg-slate-950/20 group-hover:bg-slate-950/5 transition-colors flex items-center justify-center">
        <span className="w-6 h-6 rounded-full bg-white/90 text-slate-900 flex items-center justify-center shadow-xs">
          <Play className="w-3 h-3 fill-current ml-0.5" aria-hidden="true" />
        </span>
      </div>
    </button>
  );
};

export const TikTokEmbedPlayer: React.FC<{
  videoUrl: string;
  title: string;
  label?: string;
}> = ({ videoUrl, title, label = 'Live Preview @scentplus' }) => {
  const videoId = extractTikTokVideoId(videoUrl);
  const [playUrl, setPlayUrl] = useState<string | null>(null);
  const [loadingStream, setLoadingStream] = useState<boolean>(Boolean(videoId));
  const [streamError, setStreamError] = useState<boolean>(false);
  const [prevVideoUrl, setPrevVideoUrl] = useState<string>(videoUrl);
  if (prevVideoUrl !== videoUrl) {
    setPrevVideoUrl(videoUrl);
    setPlayUrl(null);
    setStreamError(false);
    setLoadingStream(Boolean(videoId));
  }

  useEffect(() => {
    if (!videoId) return;
    let cancelled = false;

    const resolveStream = async () => {
      try {
        const res = await fetch(`/api/tiktok-video?url=${encodeURIComponent(videoUrl)}`);
        if (res.ok) {
          const data = (await res.json()) as { playUrl?: string };
          if (!cancelled && data.playUrl) {
            setPlayUrl(data.playUrl);
            setLoadingStream(false);
            return;
          }
        }
      } catch {
        // fallback ke tikwm langsung bila jalan di Vite dev tanpa Vercel proxy
      }
      try {
        const direct = await fetch(
          `https://www.tikwm.com/api/?url=${encodeURIComponent(videoUrl)}`
        );
        if (direct.ok) {
          const j = (await direct.json()) as { code?: number; data?: { play?: string } };
          if (!cancelled && j.code === 0 && j.data?.play) {
            setPlayUrl(j.data.play);
            setLoadingStream(false);
            return;
          }
        }
      } catch {
        // fallback ke TikTok iframe
      }
      if (!cancelled) {
        setStreamError(true);
        setLoadingStream(false);
      }
    };

    resolveStream();
    return () => {
      cancelled = true;
    };
  }, [videoId, videoUrl]);

  if (!videoId) {
    return (
      <div className="bg-slate-900 text-white rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="text-xs font-bold text-emerald-300">
            Video TikTok Belum Terhubung ke URL Asli
          </div>
          <p className="text-[11px] text-slate-300 leading-relaxed">
            Paste link video asli dari <span className="font-semibold">@scentplus</span> di kolom URL di bawah untuk memutar video langsung di sini.
          </p>
        </div>
        <a
          href="https://www.tiktok.com/@scentplus"
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-white text-slate-900 hover:bg-slate-100 rounded-lg shrink-0"
        >
          Buka @scentplus
          <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
        </a>
      </div>
    );
  }

  return (
    <div className="bg-slate-950 rounded-2xl overflow-hidden border border-slate-200">
      <div className="flex items-center justify-between px-3.5 py-2 bg-slate-900 text-white text-[11px]">
        <span className="font-semibold text-emerald-300">{label}</span>
        <div className="flex items-center gap-3">
          {playUrl && (
            <a
              href={playUrl}
              target="_blank"
              rel="noreferrer"
              download={`${videoId}.mp4`}
              className="text-slate-300 hover:text-white font-medium"
            >
              Download MP4
            </a>
          )}
          <a
            href={videoUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-slate-300 hover:text-white"
          >
            Buka di TikTok <ExternalLink className="w-3 h-3" aria-hidden="true" />
          </a>
        </div>
      </div>
      <div className="w-full flex justify-center bg-black">
        {loadingStream ? (
          <div className="w-full max-w-[325px] h-[520px] flex items-center justify-center text-xs text-slate-400">
            Memuat video...
          </div>
        ) : playUrl && !streamError ? (
          <video
            key={playUrl}
            src={playUrl}
            controls
            autoPlay
            playsInline
            poster={`/covers/${videoId}.jpg`}
            onError={() => setStreamError(true)}
            className="w-full max-w-[325px] h-[520px] object-contain bg-black"
          />
        ) : (
          <iframe
            src={`https://www.tiktok.com/player/v1/${videoId}?music_info=1&description=1`}
            title={`TikTok video ${title}`}
            width={325}
            height={540}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; fullscreen; gyroscope; picture-in-picture"
            className="w-full max-w-[325px] h-[540px] border-0"
          />
        )}
      </div>
    </div>
  );
};
