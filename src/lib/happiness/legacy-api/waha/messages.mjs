/**
 * WAHA Chat Messages Proxy + Media/Poll Normalizer + Cross-Channel Master Database (NocoDB 252K) Lookup
 * GET /api/waha/messages?chatId=...&waId=...&limit=60
 */

const DEFAULT_WAHA_URL =
  'http://my-first-project-wahatri-hio63t-b2eea6-103-253-245-232.sslip.io';
const DEFAULT_WAHA_KEY = '';

function toProxyMediaUrl(rawUrl, filename) {
  if (!rawUrl) return null;
  let pathOnly = String(rawUrl);
  if (pathOnly.startsWith('http://') || pathOnly.startsWith('https://')) {
    try {
      const u = new URL(pathOnly);
      pathOnly = u.pathname + u.search;
    } catch {
      return null;
    }
  }
  if (!pathOnly.startsWith('/api/files/')) return null;
  const qs = new URLSearchParams();
  qs.set('path', pathOnly);
  if (filename) qs.set('filename', filename);
  return `/api/waha/media?${qs.toString()}`;
}

function detectMediaType(mimetype, rawMsg) {
  const mime = String(mimetype || '').toLowerCase();
  const dataMsg = rawMsg?._data?.message || {};
  if (dataMsg.stickerMessage || mime.includes('webp')) return 'sticker';
  if (dataMsg.imageMessage || mime.startsWith('image/')) return 'image';
  if (dataMsg.videoMessage || mime.startsWith('video/')) return 'video';
  if (dataMsg.audioMessage || mime.startsWith('audio/')) return 'audio';
  if (dataMsg.documentMessage || dataMsg.documentWithCaptionMessage || mime) {
    return 'document';
  }
  return null;
}

function extractPoll(rawMsg) {
  const dataMsg = rawMsg?._data?.message || {};
  const pollObj =
    dataMsg.pollCreationMessage ||
    dataMsg.pollCreationMessageV2 ||
    dataMsg.pollCreationMessageV3 ||
    null;
  if (!pollObj) return null;

  const options = Array.isArray(pollObj.options)
    ? pollObj.options
        .map((o) => String(o?.optionName || o?.name || o || '').trim())
        .filter(Boolean)
    : [];

  return {
    name: String(pollObj.name || 'Polling').trim(),
    options,
    multipleAnswers: Number(pollObj.selectableOptionsCount) !== 1,
  };
}

function extractBody(rawMsg) {
  if (rawMsg?.body) return String(rawMsg.body).trim();
  const dataMsg = rawMsg?._data?.message || {};
  const caption =
    dataMsg.imageMessage?.caption ||
    dataMsg.videoMessage?.caption ||
    dataMsg.documentMessage?.caption ||
    dataMsg.documentWithCaptionMessage?.message?.documentMessage?.caption ||
    dataMsg.extendedTextMessage?.text ||
    dataMsg.conversation ||
    '';
  return String(caption || '').trim();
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
    const waId = (urlObj.searchParams.get('waId') || '').replace(/[^0-9]/g, '');
    const chatId =
      urlObj.searchParams.get('chatId') || (waId ? `${waId}@c.us` : '');
    const limit = Math.min(
      Math.max(parseInt(urlObj.searchParams.get('limit') || '50', 10) || 50, 1),
      100
    );

    if (!chatId) {
      res.statusCode = 400;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      return res.end(JSON.stringify({ ok: false, error: 'Missing chatId or waId' }));
    }

    const nocoBase = (
      process.env.VITE_NOCODB_URL ||
      process.env.NOCODB_URL ||
      'http://my-first-project-nocodb-084edc-103-253-245-232.sslip.io'
    ).replace(/\/$/, '');
    const nocoToken =
      process.env.VITE_NOCODB_TOKEN ||
      process.env.NOCODB_TOKEN ||
      '';
    const nocoTableId =
      process.env.VITE_NOCODB_MARKETPLACE_TABLE_ID ||
      process.env.NOCODB_MARKETPLACE_TABLE_ID ||
      'ma8elfbmdrdk1nd';

    const wahaPromise = fetch(
      `${baseUrl}/api/default/chats/${encodeURIComponent(chatId)}/messages?limit=${limit}&downloadMedia=true`,
      {
        headers: {
          'X-Api-Key': apiKey,
          Accept: 'application/json',
        },
      }
    ).catch(() => null);

    const lookupWa = waId || chatId.split('@')[0].replace(/[^0-9]/g, '');
    let nocoPromise = Promise.resolve(null);
    if (lookupWa.length >= 10) {
      const nocoParams = new URLSearchParams();
      nocoParams.set('limit', '1');
      nocoParams.set('where', `(Kontak WhatsApp,eq,${lookupWa})`);
      nocoPromise = fetch(
        `${nocoBase}/api/v2/tables/${nocoTableId}/records?${nocoParams.toString()}`,
        {
          headers: {
            'xc-token': nocoToken,
            Accept: 'application/json',
          },
        }
      ).catch(() => null);
    }

    const labelsPromise = fetch(
      `${baseUrl}/api/default/labels/chats/${encodeURIComponent(chatId)}`,
      {
        headers: {
          'X-Api-Key': apiKey,
          Accept: 'application/json',
        },
      }
    ).catch(() => null);

    const [wahaRes, nocoRes, labelsRes] = await Promise.all([
      wahaPromise,
      nocoPromise,
      labelsPromise,
    ]);

    let messages = [];
    if (wahaRes && wahaRes.ok) {
      const rawMsgs = await wahaRes.json();
      if (Array.isArray(rawMsgs)) {
        messages = rawMsgs
          .map((m) => {
            const rawTs = Number(m.timestamp) || 0;
            const ms = rawTs > 1e12 ? rawTs : rawTs * 1000;
            const dataMsg = m._data?.message || {};
            const docMsg =
              dataMsg.documentMessage ||
              dataMsg.documentWithCaptionMessage?.message?.documentMessage ||
              null;
            const filename =
              m.media?.filename ||
              docMsg?.fileName ||
              docMsg?.title ||
              null;
            const mimetype =
              m.media?.mimetype ||
              docMsg?.mimetype ||
              dataMsg.imageMessage?.mimetype ||
              dataMsg.videoMessage?.mimetype ||
              dataMsg.audioMessage?.mimetype ||
              null;
            const mediaUrl = m.media?.url
              ? toProxyMediaUrl(m.media.url, filename)
              : null;
            const mediaType =
              m.hasMedia || mediaUrl ? detectMediaType(mimetype, m) : null;
            const poll = extractPoll(m);
            const participantRaw =
              m.participant || m._data?.key?.participant || '';
            const participantId = participantRaw
              ? String(participantRaw).split('@')[0]
              : '';
            const senderName = m.fromMe
              ? 'WA Business Tri'
              : String(m._data?.pushName || '').trim() ||
                (chatId.endsWith('@g.us') && participantId
                  ? `+${participantId}`
                  : null);

            return {
              id: String(m.id || `${ms}-${Math.random()}`),
              direction: m.fromMe ? 'out' : 'in',
              createdAt: ms ? new Date(ms).toISOString() : '',
              timestamp: ms,
              body: extractBody(m),
              senderName,
              participant: participantId || null,
              hasMedia: Boolean(m.hasMedia || mediaUrl),
              mediaUrl,
              mediaType,
              mimetype,
              filename,
              isPtt: Boolean(dataMsg.audioMessage?.ptt),
              poll,
              ack: m.ack,
            };
          })
          .sort((a, b) => a.timestamp - b.timestamp);
      }
    }

    let chatLabels = [];
    if (labelsRes && labelsRes.ok) {
      try {
        const rawLabels = await labelsRes.json();
        if (Array.isArray(rawLabels)) {
          chatLabels = rawLabels
            .filter((l) => l && l.name && (!l.type || l.type === 5))
            .map((l) => ({
              id: String(l.id),
              name: String(l.name).trim(),
              colorHex: l.colorHex || '#127a60',
            }));
        }
      } catch {
        // Non-fatal
      }
    }

    let masterProfile = null;
    if (nocoRes && nocoRes.ok) {
      try {
        const nocoJson = await nocoRes.json();
        if (Array.isArray(nocoJson?.list) && nocoJson.list.length > 0) {
          masterProfile = nocoJson.list[0];
        }
      } catch {
        // Non-fatal
      }
    }

    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    return res.end(
      JSON.stringify({
        ok: true,
        chatId,
        waId: lookupWa,
        messages,
        chatLabels,
        masterProfile,
      })
    );
  } catch (err) {
    res.statusCode = 502;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.end(
      JSON.stringify({
        ok: false,
        error: err && err.message ? err.message : 'Gagal memuat riwayat pesan WA Tri',
      })
    );
  }
}
