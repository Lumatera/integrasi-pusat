/**
 * WAHA Media & Contact Avatar Binary Proxy for Tri's WhatsApp Business
 * GET /api/waha/media?path=/api/files/default/...&download=1&filename=...
 * GET /api/waha/media?avatarChatId=628xxx@c.us
 */

const DEFAULT_WAHA_URL =
  'http://my-first-project-wahatri-hio63t-b2eea6-103-253-245-232.sslip.io';
const DEFAULT_WAHA_KEY = '';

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
      const contentType = imgRes.headers.get('content-type') || 'image/jpeg';
      const buf = Buffer.from(await imgRes.arrayBuffer());
      res.statusCode = 200;
      res.setHeader('Content-Type', contentType);
      res.setHeader('Content-Length', String(buf.length));
      res.setHeader('Cache-Control', 'public, max-age=3600');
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

    if (mediaPath.startsWith('http://') || mediaPath.startsWith('https://')) {
      try {
        const parsed = new URL(mediaPath);
        mediaPath = parsed.pathname + parsed.search;
      } catch {
        // fall through
      }
    }

    if (!mediaPath.startsWith('/api/files/')) {
      res.statusCode = 403;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      return res.end(JSON.stringify({ ok: false, error: 'Invalid media path' }));
    }

    const upstream = await fetch(`${baseUrl}${mediaPath}`, {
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

    const contentType =
      upstream.headers.get('content-type') || 'application/octet-stream';
    const buf = Buffer.from(await upstream.arrayBuffer());

    res.statusCode = 200;
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Length', String(buf.length));
    res.setHeader('Cache-Control', 'public, max-age=3600');
    if (forceDownload) {
      const safeName = (filename || mediaPath.split('/').pop() || 'file').replace(
        /["\r\n]/g,
        ''
      );
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${safeName}"`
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
