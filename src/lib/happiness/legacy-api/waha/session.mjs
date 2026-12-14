/**
 * WAHA Session & QR Code Proxy for Tri's WhatsApp Business
 * GET  /api/waha/session -> returns status, connected account info, and QR data URL if SCAN_QR_CODE
 * POST /api/waha/session?action=start|restart|logout -> manages the 'default' session
 */

const DEFAULT_WAHA_URL =
  'http://my-first-project-wahatri-hio63t-b2eea6-103-253-245-232.sslip.io';
const DEFAULT_WAHA_KEY = '';

function getConfig() {
  const baseUrl = (
    process.env.VITE_WAHA_URL ||
    process.env.WAHA_URL ||
    DEFAULT_WAHA_URL
  ).replace(/\/$/, '');
  const apiKey =
    process.env.VITE_WAHA_API_KEY ||
    process.env.WAHA_API_KEY ||
    DEFAULT_WAHA_KEY;
  return { baseUrl, apiKey };
}

export default async function handler(req, res) {
  try {
    const { baseUrl, apiKey } = getConfig();
    const headers = {
      'X-Api-Key': apiKey,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    };

    const urlObj = new URL(req.url, 'http://localhost');
    const action = (urlObj.searchParams.get('action') || '').toLowerCase();

    if (req.method === 'POST') {
      if (action === 'logout') {
        await fetch(`${baseUrl}/api/sessions/default/logout`, {
          method: 'POST',
          headers,
        }).catch(() => null);
        await new Promise((r) => setTimeout(r, 1500));
        const afterLogout = await fetch(`${baseUrl}/api/sessions/default`, { headers }).catch(() => null);
        const afterJson = afterLogout && afterLogout.ok ? await afterLogout.json().catch(() => null) : null;
        if (!afterJson || afterJson.status === 'STOPPED' || afterJson.status === 'FAILED') {
          await fetch(`${baseUrl}/api/sessions/default/start`, {
            method: 'POST',
            headers,
          }).catch(() => null);
        }
        await new Promise((r) => setTimeout(r, 2000));
      } else if (action === 'restart') {
        await fetch(`${baseUrl}/api/sessions/default/restart`, {
          method: 'POST',
          headers,
        });
      } else {
        // Start or create default session with NOWEB store enabled
        const check = await fetch(`${baseUrl}/api/sessions/default`, { headers });
        if (check.status === 404) {
          await fetch(`${baseUrl}/api/sessions`, {
            method: 'POST',
            headers,
            body: JSON.stringify({
              name: 'default',
              start: true,
              config: { noweb: { store: { enabled: true, fullSync: true } } },
            }),
          });
        } else {
          await fetch(`${baseUrl}/api/sessions/default/start`, {
            method: 'POST',
            headers,
          });
        }
      }
    }

    // Fetch current session state
    let sRes = await fetch(`${baseUrl}/api/sessions/default`, { headers });
    if (sRes.status === 404) {
      // Auto-initialize default session
      await fetch(`${baseUrl}/api/sessions`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: 'default',
          start: true,
          config: { noweb: { store: { enabled: true, fullSync: true } } },
        }),
      });
      sRes = await fetch(`${baseUrl}/api/sessions/default`, { headers });
    }

    let session = sRes.ok ? await sRes.json() : { status: 'STOPPED', me: null };

    // Auto-start only if unlinked session is stopped (avoid infinite restart loop on stale FAILED credentials)
    if (session.status === 'STOPPED' && !session.me) {
      await fetch(`${baseUrl}/api/sessions/default/start`, {
        method: 'POST',
        headers,
      }).catch(() => null);
      await new Promise((r) => setTimeout(r, 2000));
      const retryRes = await fetch(`${baseUrl}/api/sessions/default`, { headers });
      if (retryRes.ok) {
        session = await retryRes.json();
      }
    }

    let qrDataUrl = null;

    if (session.status === 'SCAN_QR_CODE') {
      const qrRes = await fetch(`${baseUrl}/api/default/auth/qr?format=image`, {
        headers: { 'X-Api-Key': apiKey, Accept: 'application/json' },
      });
      if (qrRes.ok) {
        const qrJson = await qrRes.json();
        if (qrJson?.data) {
          qrDataUrl = `data:${qrJson.mimetype || 'image/png'};base64,${qrJson.data}`;
        }
      }
    }

    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    return res.end(
      JSON.stringify({
        ok: true,
        status: session.status || 'STOPPED',
        me: session.me || null,
        qrDataUrl,
      })
    );
  } catch (err) {
    res.statusCode = 502;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.end(
      JSON.stringify({
        ok: false,
        error: err && err.message ? err.message : 'Gagal terhubung ke server WAHA Tri',
      })
    );
  }
}
