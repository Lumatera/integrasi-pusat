/**
 * WAHA Chat List Proxy for Tri's WhatsApp Business
 * GET /api/waha/chats?limit=60&offset=0&q=...
 */

const DEFAULT_WAHA_URL =
  'http://my-first-project-wahatri-hio63t-b2eea6-103-253-245-232.sslip.io';
const DEFAULT_WAHA_KEY = '';

function extractWaId(chatId) {
  return String(chatId || '')
    .split('@')[0]
    .replace(/[^0-9]/g, '');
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
    const rawLimit = parseInt(urlObj.searchParams.get('limit') || '60', 10);
    const limit = Math.min(Math.max(isNaN(rawLimit) ? 60 : rawLimit, 1), 150);
    const rawOffset = parseInt(urlObj.searchParams.get('offset') || '0', 10);
    const offset = Math.max(isNaN(rawOffset) ? 0 : rawOffset, 0);
    const q = (urlObj.searchParams.get('q') || '').trim().toLowerCase();

    const headers = {
      'X-Api-Key': apiKey,
      Accept: 'application/json',
    };

    // Prefer /chats/overview which includes name, lastMessage, picture
    let fetchRes = await fetch(
      `${baseUrl}/api/default/chats/overview?limit=${limit}&offset=${offset}`,
      { headers }
    );

    if (!fetchRes.ok) {
      fetchRes = await fetch(
        `${baseUrl}/api/default/chats?limit=${limit}&offset=${offset}`,
        { headers }
      );
    }

    if (!fetchRes.ok) {
      const errTxt = await fetchRes.text();
      res.statusCode = fetchRes.status;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      return res.end(
        JSON.stringify({
          ok: false,
          error: `WAHA HTTP ${fetchRes.status}: ${errTxt.slice(0, 150)}`,
        })
      );
    }

    const rawList = await fetchRes.json();
    const items = Array.isArray(rawList) ? rawList : [];

    let normalized = items
      .filter((c) => {
        if (!c || !c.id) return false;
        const idStr = String(c.id);
        if (idStr.includes('status@broadcast')) return false;
        const digits = extractWaId(idStr);
        return digits.length >= 5;
      })
      .map((c) => {
        const chatId = String(c.id);
        const waId = extractWaId(chatId);
        const lastMsgObj = c.lastMessage || null;
        const dataMsg = lastMsgObj?._data?.message || {};
        const isPoll = Boolean(
          dataMsg.pollCreationMessage ||
            dataMsg.pollCreationMessageV2 ||
            dataMsg.pollCreationMessageV3
        );
        const lastBody =
          lastMsgObj?.body ||
          dataMsg.conversation ||
          dataMsg.extendedTextMessage?.text ||
          dataMsg.imageMessage?.caption ||
          dataMsg.videoMessage?.caption ||
          (isPoll
            ? `Polling: ${dataMsg.pollCreationMessage?.name || dataMsg.pollCreationMessageV2?.name || dataMsg.pollCreationMessageV3?.name || ''}`
            : '') ||
          (lastMsgObj?.hasMedia ? '(Media / Lampiran)' : '');
        const rawTs =
          lastMsgObj?.timestamp ||
          c._chat?.conversationTimestamp ||
          c.conversationTimestamp ||
          c.timestamp ||
          0;
        const updatedAt = rawTs > 1e12 ? rawTs : rawTs * 1000;
        const rawUnread =
          Number(c.unreadCount ?? c._chat?.unreadCount ?? 0) ||
          (c._chat?.markedAsUnread ? 1 : 0);
        const lastFromMe = Boolean(lastMsgObj?.fromMe);
        const needsReply = Boolean(lastMsgObj && lastMsgObj.fromMe === false);

        return {
          chatId,
          waId,
          isGroup: chatId.endsWith('@g.us'),
          name: c.name || c.pushName || waId || chatId,
          lastMessage: String(lastBody || '').trim(),
          updatedAt,
          unreadCount: rawUnread,
          lastFromMe,
          needsReply,
          picture: c.picture || null,
        };
      });

    if (q) {
      const qDigits = q.replace(/[^0-9]/g, '');
      const normQ = qDigits.startsWith('08') ? '628' + qDigits.slice(2) : qDigits;
      normalized = normalized.filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          c.waId.includes(q) ||
          (normQ.length >= 4 && c.waId.includes(normQ)) ||
          c.lastMessage.toLowerCase().includes(q)
      );
    }

    normalized.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));

    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    return res.end(
      JSON.stringify({
        ok: true,
        total: normalized.length,
        hasMore: items.length >= limit,
        list: normalized,
      })
    );
  } catch (err) {
    res.statusCode = 502;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.end(
      JSON.stringify({
        ok: false,
        error: err && err.message ? err.message : 'Gagal memuat daftar chat WA Tri',
      })
    );
  }
}
