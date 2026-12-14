/**
 * WAHA WhatsApp Business Labels Proxy
 * GET /api/waha/labels                  -> list all active WA Business labels
 * GET /api/waha/labels?labelId=38       -> list chatIds/chats tagged with labelId
 * GET /api/waha/labels?chatId=...       -> list labels attached to a specific chat
 * PUT /api/waha/labels  { chatId, labelIds: string[] } -> set labels on a chat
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

    const headers = {
      'X-Api-Key': apiKey,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    };

    const urlObj = new URL(req.url, 'http://localhost');

    // PUT: assign/update labels on a specific chat
    if (req.method === 'PUT' || req.method === 'POST') {
      let payload = req.body;
      if (!payload) {
        const chunks = [];
        for await (const chunk of req) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        }
        const raw = Buffer.concat(chunks).toString('utf8');
        payload = raw ? JSON.parse(raw) : {};
      } else if (typeof payload === 'string') {
        payload = JSON.parse(payload);
      }

      const chatId = String(payload.chatId || '').trim();
      const labelIds = Array.isArray(payload.labelIds)
        ? payload.labelIds.map((id) => ({ id: String(id) }))
        : [];

      if (!chatId) {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        return res.end(JSON.stringify({ ok: false, error: 'Missing chatId' }));
      }

      const putRes = await fetch(
        `${baseUrl}/api/default/labels/chats/${encodeURIComponent(chatId)}`,
        {
          method: 'PUT',
          headers,
          body: JSON.stringify({ labels: labelIds }),
        }
      );

      if (!putRes.ok) {
        const errTxt = await putRes.text();
        res.statusCode = putRes.status;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        return res.end(
          JSON.stringify({
            ok: false,
            error: `Gagal update label (HTTP ${putRes.status}): ${errTxt.slice(0, 150)}`,
          })
        );
      }

      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      return res.end(JSON.stringify({ ok: true }));
    }

    const labelId = (urlObj.searchParams.get('labelId') || '').trim();
    const chatId = (urlObj.searchParams.get('chatId') || '').trim();

    // GET chats for a specific label (resolves @lid -> @c.us & returns full chat overviews)
    if (labelId) {
      const r = await fetch(
        `${baseUrl}/api/default/labels/${encodeURIComponent(labelId)}/chats`,
        { headers }
      );
      const raw = r.ok ? await r.json() : [];
      const rawChats = Array.isArray(raw) ? raw : [];
      const rawIds = Array.from(
        new Set(rawChats.map((c) => String(c?.id || '')).filter(Boolean))
      ).slice(0, 150);

      const overviewItems = [];
      const CHUNK = 30;
      for (let i = 0; i < rawIds.length; i += CHUNK) {
        const chunk = rawIds.slice(i, i + CHUNK);
        const qs = chunk.map((id) => `ids=${encodeURIComponent(id)}`).join('&');
        try {
          const ovRes = await fetch(`${baseUrl}/api/default/chats/overview?${qs}`, {
            headers,
          });
          if (ovRes.ok) {
            const ovJson = await ovRes.json();
            if (Array.isArray(ovJson)) overviewItems.push(...ovJson);
          }
        } catch {
          // continue other chunks
        }
      }

      const seen = new Set();
      const resolvedChats = [];
      for (const c of overviewItems) {
        if (!c || !c.id) continue;
        const chatId = String(c.id).replace('@s.whatsapp.net', '@c.us');
        if (chatId.includes('status@broadcast') || seen.has(chatId)) continue;
        seen.add(chatId);

        const waId = chatId.split('@')[0].replace(/[^0-9]/g, '');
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

        resolvedChats.push({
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
        });
      }

      resolvedChats.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
      const chatIds = resolvedChats.map((c) => c.chatId);

      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      return res.end(
        JSON.stringify({ ok: true, labelId, chatIds, chats: resolvedChats })
      );
    }

    // GET labels attached to a specific chat
    if (chatId) {
      const r = await fetch(
        `${baseUrl}/api/default/labels/chats/${encodeURIComponent(chatId)}`,
        { headers }
      );
      const raw = r.ok ? await r.json() : [];
      const labels = (Array.isArray(raw) ? raw : []).map((l) => ({
        id: String(l.id),
        name: String(l.name || ''),
        colorHex: l.colorHex || '#127a60',
      }));

      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      return res.end(JSON.stringify({ ok: true, chatId, labels }));
    }

    // GET all labels
    const r = await fetch(`${baseUrl}/api/default/labels`, { headers });
    if (!r.ok) {
      res.statusCode = r.status;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      return res.end(JSON.stringify({ ok: false, error: `WAHA HTTP ${r.status}` }));
    }

    const raw = await r.json();
    const seenNames = new Set();
    const labels = (Array.isArray(raw) ? raw : [])
      .filter((l) => l && l.isActive !== false && l.name)
      // Prefer custom WA Business labels (type === 5), skip duplicate built-ins
      .filter((l) => {
        if (l.type && l.type !== 5) return false;
        const key = String(l.name).toLowerCase().trim();
        if (seenNames.has(key)) return false;
        seenNames.add(key);
        return true;
      })
      .map((l) => ({
        id: String(l.id),
        name: String(l.name).trim(),
        colorHex: l.colorHex || '#127a60',
      }));

    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=60');
    return res.end(JSON.stringify({ ok: true, labels }));
  } catch (err) {
    res.statusCode = 502;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.end(
      JSON.stringify({
        ok: false,
        error: err && err.message ? err.message : 'Gagal memuat label WA Business',
      })
    );
  }
}
