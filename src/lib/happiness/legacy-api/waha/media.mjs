/**
 * WAHA Media & Contact Avatar Binary Proxy for Tri's WhatsApp Business
 * GET /api/waha/media?path=/api/files/default/...&download=1&filename=...
 * GET /api/waha/media?avatarChatId=628xxx@c.us
 */

const DEFAULT_WAHA_URL =
  'http://my-first-project-wahatri-hio63t-b2eea6-103-253-245-232.sslip.io';
const DEFAULT_WAHA_KEY = '';

// Strict allowlist for inline media rendering (SVG, HTML, XML, JS are intentionally excluded)
const SAFE_INLINE_MEDIA_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/gif',
  'image/webp',
  'image/avif',
  'audio/mpeg',
  'audio/mp3',
  'audio/ogg',
  'audio/wav',
  'audio/webm',
  'audio/mp4',
  'audio/aac',
  'video/mp4',
  'video/webm',
  'video/quicktime',
]);

const SAFE_IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/gif',
  'image/webp',
  'image/avif',
]);

function normalizeMimeType(raw) {
  return String(raw || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
}

function applySecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'");
}

export default async function handler(req, res) {
  try {
    const baseUrl = (
      process.env.VITE_WAHA_URL ||
      process.env.WAHA_URL ||
      DEFAULT_WAHA_URL
    ).replace(/\/$/, '');
    const apiKey =
      process.env.VITE_WAHA_API_KEY ||
      process.env.WAHA_API_KEY ||
      DEFAULT_WAHA_KEY;

    const urlObj = new URL(req.url, 'http://localhost');

    // Mode 1: Contact Profile Picture (?avatarChatId=...)
    const avatarChatId = (urlObj.searchParams.get('avatarChatId') || '').trim();
    if (avatarChatId) {
      if (!/^[a-zA-Z0-9_.@-]+$/.test(avatarChatId) || avatarChatId.includes('..')) {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        return res.end(JSON.stringify({ ok: false, error: 'Invalid avatarChatId' }));
      }
      const picRes = await fetch(
        `${baseUrl}/api/contacts/profile-picture?contactId=${encodeURIComponent(avatarChatId)}&session=default`,
        {
          headers: {
            'X-Api-Key': apiKey,
            Accept: 'application/json',
          },
        }
      );
      if (!picRes.ok) {
        res.statusCode = 204;
        res.setHeader('Cache-Control', 'public, max-age=1800');
        return res.end();
      }
      const picJson = await picRes.json();
      const picUrl = picJson?.profilePictureURL;
      if (!picUrl) {
        res.statusCode = 204;
        res.setHeader('Cache-Control', 'public, max-age=1800');
        return res.end();
      }
      const imgRes = await fetch(picUrl);
      if (!imgRes.ok) {
        res.statusCode = 204;
        res.setHeader('Cache-Control', 'public, max-age=1800');
        return res.end();
      }
      const rawMime = normalizeMimeType(imgRes.headers.get('content-type'));
      const safeAvatarMime = SAFE_IMAGE_TYPES.has(rawMime)
        ? rawMime
        : 'application/octet-stream';
      const buf = Buffer.from(await imgRes.arrayBuffer());
      res.statusCode = 200;
      res.setHeader('Content-Type', safeAvatarMime);
      res.setHeader('Content-Length', String(buf.length));
      res.setHeader('Cache-Control', 'public, max-age=3600');
      applySecurityHeaders(res);
      if (safeAvatarMime === 'application/octet-stream') {
        res.setHeader('Content-Disposition', 'attachment; filename="avatar.bin"');
      }
      return res.end(buf);
    }

    // Mode 2: Chat Media File (?path=/api/files/...)
    let mediaPath = (urlObj.searchParams.get('path') || '').trim();
    const forceDownload = urlObj.searchParams.get('download') === '1';
    const filename = (urlObj.searchParams.get('filename') || '').trim();

    if (!mediaPath) {
      res.statusCode = 400;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      return res.end(JSON.stringify({ ok: false, error: 'Missing media path' }));
    }

    const baseOrigin = new URL(baseUrl).origin;
    if (mediaPath.startsWith('http://') || mediaPath.startsWith('https://')) {
      try {
        const parsed = new URL(mediaPath);
        if (parsed.origin !== baseOrigin) {
          res.statusCode = 403;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          return res.end(JSON.stringify({ ok: false, error: 'Invalid media origin' }));
        }
        mediaPath = parsed.pathname + parsed.search;
      } catch {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        return res.end(JSON.stringify({ ok: false, error: 'Invalid media URL' }));
      }
    }

    let normalizedUrl;
    try {
      normalizedUrl = new URL(mediaPath, baseUrl);
    } catch {
      res.statusCode = 400;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      return res.end(JSON.stringify({ ok: false, error: 'Invalid media path' }));
    }

    let decodedPathname = '';
    try {
      decodedPathname = decodeURIComponent(normalizedUrl.pathname);
    } catch {
      res.statusCode = 400;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      return res.end(JSON.stringify({ ok: false, error: 'Malformed media path' }));
    }

    if (
      normalizedUrl.origin !== baseOrigin ||
      !normalizedUrl.pathname.startsWith('/api/files/') ||
      decodedPathname.includes('..') ||
      decodedPathname.includes('\\')
    ) {
      res.statusCode = 403;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      return res.end(JSON.stringify({ ok: false, error: 'Invalid media path' }));
    }

    const upstream = await fetch(normalizedUrl.toString(), {
      headers: {
        'X-Api-Key': apiKey,
      },
    });

    if (!upstream.ok) {
      res.statusCode = upstream.status;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      return res.end(
        JSON.stringify({ ok: false, error: `Media tidak ditemukan (HTTP ${upstream.status})` })
      );
    }

    const upstreamMime = normalizeMimeType(upstream.headers.get('content-type'));
    const isSafeInline = SAFE_INLINE_MEDIA_TYPES.has(upstreamMime);
    const responseMime = isSafeInline ? upstreamMime : 'application/octet-stream';
    const buf = Buffer.from(await upstream.arrayBuffer());

    res.statusCode = 200;
    res.setHeader('Content-Type', responseMime);
    res.setHeader('Content-Length', String(buf.length));
    res.setHeader('Cache-Control', 'public, max-age=3600');
    applySecurityHeaders(res);

    if (forceDownload || !isSafeInline) {
      const safeName = (
        filename ||
        normalizedUrl.pathname.split('/').pop() ||
        'file'
      ).replace(/["\r\n/\\]/g, '');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${safeName || 'file'}"`
      );
    }
    return res.end(buf);
  } catch (err) {
    res.statusCode = 502;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.end(
      JSON.stringify({
        ok: false,
        error: err && err.message ? err.message : 'Gagal memuat media WA Tri',
      })
    );
  }
}
