const TREG_BASE = 'https://treg.to/call';

function cleanHandle(raw) {
  return String(raw || '')
    .trim()
    .replace(/^@+/, '')
    .toLowerCase();
}

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function buildRemakeIdea({ handle, desc, durationSec, likes, views, saves }) {
  const lower = (desc || '').toLowerCase();
  const durLabel = durationSec > 0 ? `${durationSec}s` : '25–35s';
  const likeRate = views > 0 ? (likes / views) * 100 : 0;
  const saveRate = views > 0 ? (saves / views) * 100 : 0;

  if (/tomorrow|introduce|coming soon|new arrival|launch|12\.12|joining/i.test(lower)) {
    return {
      angle: 'Teaser & Countdown Launch',
      hookSuggestion: `"Besok resmi rilis—ini 3 varian Scentplus yang paling banyak diminta..." (${durLabel})`,
      structure: '0–3s: Siluet botol / macro spray • 3–18s: Reveal 3 varian + mood singkat • 18–30s: Tanggal rilis & ajakan komen varian incaran.',
      cta: 'Komen varian yang paling ditunggu + klik keranjang kuning saat live rilis.',
    };
  }

  if (/which one|pick|favorite|favorit|pilih|mana|wishlist/i.test(lower)) {
    return {
      angle: 'Lineup Showcase + Interactive Poll',
      hookSuggestion: `"Kalau cuma boleh pilih 1 varian Scentplus buat dipakai harian, kamu tim mana?" (${durLabel})`,
      structure: '0–3s: Jejerkan 3–4 botol best seller • 3–25s: Split-screen karakter tiap aroma (fresh, sweet, woody) • 25–35s: Pancing penonton vote di komentar.',
      cta: 'Tulis nomor/nama varian favoritmu di komentar, cek harga bundel di keranjang.',
    };
  }

  if (/gloomy|cuaca|hujan|malam|date|kencan|kerja|kantor|mood/i.test(lower)) {
    return {
      angle: 'Situational / Weather Pairing',
      hookSuggestion: `"Cuaca lagi mendung/hujan gini, jangan salah pilih parfum—pakai aroma yang warm & tahan lama." (${durLabel})`,
      structure: '0–3s: Hook suasana/cuaca • 3–20s: Alasan kenapa notes tertentu cocok di situasi itu • 20–30s: Rekomendasi 1–2 varian Scentplus.',
      cta: 'Cek varian yang cocok sama aktivitasmu hari ini di etalase.',
    };
  }

  if (/recap|event|offline|pop up|behind/i.test(lower)) {
    return {
      angle: 'Social Proof / Crowd Experience',
      hookSuggestion: `"Reaksi jujur orang-orang pas pertama kali nyium aroma best seller Scentplus..." (${durLabel})`,
      structure: '0–3s: Reaksi spontan/antrean • 3–22s: Klip cepat testimoni 3 orang beda • 22–35s: Varian yang paling sering dipilih.',
      cta: 'Belum sempat coba langsung? Mulai dari varian paling laris di keranjang.',
    };
  }

  if (saveRate >= 0.1 || likeRate >= 1.5) {
    return {
      angle: 'High-Save Edukasi / Guide',
      hookSuggestion: `"Biar parfum tahan 8 jam lebih tanpa nyengat, coba trik spray & layering ini..." (${durLabel})`,
      structure: '0–3s: Masalah parfum cepat hilang • 3–22s: 3 titik semprot / pairing aroma • 22–30s: Demo hasil di varian Scentplus.',
      cta: 'Save video ini biar nggak lupa, varian lengkap ada di keranjang kuning.',
    };
  }

  return {
    angle: 'Visual Hook + Product Proof',
    hookSuggestion: `"Banyak yang belum tahu varian Scentplus ini—sekali semprot langsung kerasa mewahnya." (${durLabel})`,
    structure: '0–3s: Close-up spray/unboxing • 3–20s: Jelaskan top-middle-base notes pakai bahasa sehari-hari • 20–30s: Situasi pemakaian.',
    cta: 'Cek stok & promo hari ini langsung di keranjang kuning.',
  };
}

async function callTreg(token, endpoint, body, prefer) {
  const headers = {
    'X-Treg-Token': token,
    'Content-Type': 'application/json',
  };
  if (prefer) headers['X-Treg-Route-Prefer'] = prefer;

  const res = await fetch(`${TREG_BASE}/${endpoint}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`${endpoint} HTTP ${res.status}: ${txt.slice(0, 180)}`);
  }
  return res.json();
}

async function scanCompetitor(token, handle, days, minMultiplier) {
  const prof = await callTreg(token, 'treg.tiktok.user.profile', {
    username: handle,
    unique_id: handle,
  });

  const userObj = prof?.output?.user || prof?.output?.userInfo?.user || prof?.output || {};
  const statsObj = prof?.output?.stats || prof?.output?.userInfo?.stats || {};
  const secUid = userObj?.secUid || userObj?.sec_uid || prof?.output?.sec_uid;

  if (!secUid) {
    throw new Error(`Akun @${handle} tidak ditemukan atau private.`);
  }

  const vidsRes = await callTreg(
    token,
    'treg.tiktok.user.videos',
    { sec_uid: secUid, limit: 20 },
    'tikhub'
  );

  const rawVideos = Array.isArray(vidsRes?.output?.videos) ? vidsRes.output.videos : [];
  const cutoffSec = Math.floor(Date.now() / 1000) - days * 86400;

  const parsed = rawVideos
    .map((v) => {
      const id = String(v.aweme_id || v.id || v.post_id || '');
      if (!id) return null;
      const createTime =
        typeof v.create_time === 'number'
          ? v.create_time
          : v.created_at
            ? Math.floor(new Date(v.created_at).getTime() / 1000)
            : 0;
      const st = v.statistics || v.stats || {};
      const views = num(st.play_count ?? st.playCount ?? st.views);
      const likes = num(st.digg_count ?? st.diggCount ?? st.likes);
      const comments = num(st.comment_count ?? st.commentCount ?? st.comments);
      const shares = num(st.share_count ?? st.shareCount ?? st.shares);
      const saves = num(st.collect_count ?? st.collectCount ?? st.saves);
      const durRaw = num(v.duration_s || v.video?.duration || v.duration);
      const durationSec = durRaw > 1000 ? Math.round(durRaw / 1000) : Math.round(durRaw);
      const desc = String(v.desc || v.description || '').replace(/\s+/g, ' ').trim();
      const coverUrl =
        (typeof v.cover === 'string' ? v.cover : '') ||
        v.video?.cover?.url_list?.[0] ||
        v.video?.origin_cover?.url_list?.[0] ||
        '';

      return {
        id,
        handle,
        brandName: userObj?.nickname || userObj?.name || `@${handle}`,
        createTime,
        publishedAt: createTime ? new Date(createTime * 1000).toISOString().slice(0, 10) : '',
        views,
        likes,
        comments,
        shares,
        saves,
        durationSec,
        desc,
        coverUrl,
        tiktokUrl: `https://www.tiktok.com/@${handle}/video/${id}`,
      };
    })
    .filter(Boolean);

  const inWindow = parsed.filter((v) => v.createTime >= cutoffSec);
  const pool = inWindow.length >= 3 ? inWindow : parsed;

  const avgViews =
    pool.length > 0 ? Math.round(pool.reduce((s, v) => s + v.views, 0) / pool.length) : 0;
  const avgLikes =
    pool.length > 0 ? Math.round(pool.reduce((s, v) => s + v.likes, 0) / pool.length) : 0;

  const enriched = pool.map((v) => {
    const spikeMultiplier = avgViews > 0 ? Number((v.views / avgViews).toFixed(2)) : 0;
    const engagementRate =
      v.views > 0
        ? Number((((v.likes + v.comments + v.shares + v.saves) / v.views) * 100).toFixed(2))
        : 0;
    const likeRate = v.views > 0 ? (v.likes / v.views) * 100 : 0;
    const likelyBoosted = v.views >= 100000 && likeRate < 0.35;
    const isAnomaly = spikeMultiplier >= minMultiplier;

    return {
      ...v,
      avgAccountViews: avgViews,
      spikeMultiplier,
      engagementRate,
      likelyBoosted,
      isAnomaly,
      remakeIdea: buildRemakeIdea({
        handle,
        desc: v.desc,
        durationSec: v.durationSec,
        likes: v.likes,
        views: v.views,
        saves: v.saves,
      }),
    };
  });

  enriched.sort((a, b) => b.spikeMultiplier - a.spikeMultiplier || b.views - a.views);

  return {
    handle,
    brandName: userObj?.nickname || userObj?.name || `@${handle}`,
    followers: num(statsObj?.followerCount ?? userObj?.follower_count ?? userObj?.followers),
    avatarUrl: userObj?.avatarThumb || userObj?.avatarLarger || userObj?.avatar || '',
    totalFetched: parsed.length,
    inWindowCount: inWindow.length,
    avgViews,
    avgLikes,
    anomalyCount: enriched.filter((v) => v.isAnomaly).length,
    topVideo: enriched[0] || null,
    videos: enriched,
  };
}

export const DEFAULT_RADAR_HANDLES = [
  'hmns.id',
  'saffnco',
  'mykonosofficial',
  'scarlett_whitening',
  'kahfeveryday',
];

export async function runCompetitorRadarScan({
  token,
  handles = DEFAULT_RADAR_HANDLES,
  days = 30,
  minMultiplier = 2.0,
}) {
  const cleanHandles = [
    ...new Set((Array.isArray(handles) ? handles : []).map(cleanHandle).filter(Boolean)),
  ].slice(0, 10);

  const safeDays = Math.min(90, Math.max(1, Number(days) || 30));
  const safeMinMult = Math.min(10, Math.max(1.1, Number(minMultiplier) || 2.0));

  const results = await Promise.allSettled(
    cleanHandles.map((h) => scanCompetitor(token, h, safeDays, safeMinMult))
  );

  const competitors = [];
  const errors = [];

  results.forEach((r, idx) => {
    if (r.status === 'fulfilled') {
      competitors.push(r.value);
    } else {
      errors.push({
        handle: cleanHandles[idx],
        error: r.reason instanceof Error ? r.reason.message : 'Gagal mengambil data akun.',
      });
    }
  });

  const allVideos = competitors.flatMap((c) => c.videos);
  const anomalies = allVideos
    .filter((v) => v.isAnomaly)
    .sort((a, b) => b.spikeMultiplier - a.spikeMultiplier || b.views - a.views);

  return {
    scannedAt: new Date().toISOString(),
    days: safeDays,
    minMultiplier: safeMinMult,
    competitors,
    anomalies,
    errors,
  };
}

export default async function handler(req, res) {
  const token = process.env.TREG_TOKEN;
  if (!token) {
    return res.status(500).json({
      error: 'TREG_TOKEN belum diset di environment server (.env / Vercel Environment Variables).',
    });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      body = {};
    }
  }

  const rawHandles =
    body?.handles ||
    (typeof req.query.handles === 'string' ? req.query.handles.split(',') : null) ||
    DEFAULT_RADAR_HANDLES;

  const handles = [...new Set((Array.isArray(rawHandles) ? rawHandles : []).map(cleanHandle).filter(Boolean))].slice(
    0,
    10
  );

  if (handles.length === 0) {
    return res.status(400).json({ error: 'Minimal 1 username TikTok kompetitor diperlukan.' });
  }

  try {
    const result = await runCompetitorRadarScan({
      token,
      handles,
      days: body?.days ?? req.query.days ?? 30,
      minMultiplier: body?.minMultiplier ?? req.query.minMultiplier ?? 2.0,
    });

    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json(result);
  } catch (err) {
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'Gagal menjalankan Radar Kompetitor.',
    });
  }
}
