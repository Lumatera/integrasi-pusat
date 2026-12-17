/**
 * WAHA Unified Send Proxy for Tri's WhatsApp Business
 * POST /api/waha/send
 * Supports:
 *   - type: 'text' (default) -> { waId, chatId?, text }
 *   - type: 'image'          -> { waId, chatId?, file: { data, mimetype, filename }, caption? }
 *   - type: 'video'          -> { waId, chatId?, file: { data, mimetype, filename }, caption? }
 *   - type: 'file'           -> { waId, chatId?, file: { data, mimetype, filename }, caption? }
 *   - type: 'voice'          -> { waId, chatId?, file: { data, mimetype, filename } }
 *   - type: 'poll'           -> { waId, chatId?, poll: { name, options[], multipleAnswers? } }
 */

const DEFAULT_WAHA_URL =
  'http://my-first-project-wahatri-hio63t-b2eea6-103-253-245-232.sslip.io';
const DEFAULT_WAHA_KEY = '';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.statusCode = 405;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.end(JSON.stringify({ ok: false, error: 'Method not allowed' }));
  }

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

    const type = String(payload.type || 'text').toLowerCase();
    const waId = String(payload.waId || '').replace(/[^0-9]/g, '');
    const chatId = payload.chatId || (waId ? `${waId}@c.us` : '');

    if (!chatId) {
      res.statusCode = 400;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      return res.end(
        JSON.stringify({ ok: false, error: 'Nomor WA tujuan wajib diisi.' })
      );
    }

    let endpoint = '/api/sendText';
    let wahaBody = { session: 'default', chatId };

    if (type === 'text') {
      const text = String(payload.text || payload.body || '').trim();
      if (!text) {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        return res.end(
          JSON.stringify({ ok: false, error: 'Nomor WA dan isi pesan wajib diisi.' })
        );
      }
      endpoint = '/api/sendText';
      wahaBody.text = text;
    } else if (type === 'poll') {
      const pollName = String(payload.poll?.name || '').trim();
      const options = Array.isArray(payload.poll?.options)
        ? payload.poll.options.map((o) => String(o || '').trim()).filter(Boolean)
        : [];
      if (!pollName || options.length < 2) {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        return res.end(
          JSON.stringify({
            ok: false,
            error: 'Pertanyaan polling dan minimal 2 pilihan jawaban wajib diisi.',
          })
        );
      }
      endpoint = '/api/sendPoll';
      wahaBody.poll = {
        name: pollName,
        options,
        multipleAnswers: Boolean(payload.poll?.multipleAnswers),
      };
    } else if (['image', 'video', 'file', 'voice'].includes(type)) {
      const fileObj = payload.file;
      if (!fileObj || !fileObj.data) {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        return res.end(
          JSON.stringify({
            ok: false,
            error: 'Lampiran wajib dikirim sebagai data base64 (URL eksternal tidak diizinkan).',
          })
        );
      }

      // Strip data URI prefix if caller sent full data URL
      let cleanData = String(fileObj.data);
      if (cleanData.includes(',')) {
        cleanData = cleanData.split(',').pop();
      }

      const filePayload = {
        mimetype: fileObj.mimetype || 'application/octet-stream',
        filename: fileObj.filename || `media-${Date.now()}`,
        data: cleanData,
      };

      const caption = String(payload.caption || payload.text || '').trim();

      if (type === 'image') {
        endpoint = '/api/sendImage';
        wahaBody.file = filePayload;
        if (caption) wahaBody.caption = caption;
      } else if (type === 'video') {
        endpoint = '/api/sendVideo';
        wahaBody.file = filePayload;
        if (caption) wahaBody.caption = caption;
      } else if (type === 'file') {
        endpoint = '/api/sendFile';
        wahaBody.file = filePayload;
        if (caption) wahaBody.caption = caption;
      } else if (type === 'voice') {
        endpoint = '/api/sendVoice';
        wahaBody.file = filePayload;
      }
    } else {
      res.statusCode = 400;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      return res.end(
        JSON.stringify({ ok: false, error: `Tipe pesan tidak didukung: ${type}` })
      );
    }

    // Dipasang server (node-adapter) untuk akun yang tidak boleh broadcast: hanya membalas chat yang punya pesan masuk.
    if (req.method === 'POST' && req.headers?.['x-pi-reply-only'] === '1') {
      // Hanya chat pribadi (bukan grup @g.us, broadcast list, newsletter, status)
      const jid = /^(\d{6,20})@(c\.us|s\.whatsapp\.net)$/.exec(String(chatId));
      if (!jid) {
        res.statusCode = 403;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        return res.end(JSON.stringify({ ok: false, error: 'Hanya bisa membalas chat pribadi pelanggan.' }));
      }
      const fromSame = (m) => String(m?.from ?? m?.author ?? '').split('@')[0] === jid[1];
      let inbound = false;
      try {
        const r = await fetch(`${baseUrl}/api/default/chats/${encodeURIComponent(chatId)}/messages?limit=100&downloadMedia=false`, {
          headers: { 'X-Api-Key': apiKey, Accept: 'application/json' },
          signal: AbortSignal.timeout(15000),
        });
        const list = r.ok ? await r.json() : [];
        inbound = Array.isArray(list) && list.some((m) => m && m.fromMe === false && fromSame(m));
      } catch {
        inbound = false;
      }
      if (!inbound) {
        res.statusCode = 403;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        return res.end(JSON.stringify({ ok: false, error: 'Kamu hanya bisa membalas chat dari pelanggan. Kirim ke nomor baru lewat Broadcast (leader CRM / staff yang ditunjuk).' }));
      }
    }

    const sendRes = await fetch(`${baseUrl}${endpoint}`, {
      method: 'POST',
      headers: {
        'X-Api-Key': apiKey,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(wahaBody),
    });

    const rawText = await sendRes.text();
    let data = {};
    try {
      data = rawText ? JSON.parse(rawText) : {};
    } catch {
      data = { raw: rawText };
    }

    if (!sendRes.ok) {
      res.statusCode = sendRes.status;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      return res.end(
        JSON.stringify({
          ok: false,
          error:
            data?.message ||
            data?.exception?.message ||
            data?.error ||
            `WAHA gagal mengirim (HTTP ${sendRes.status}). Pastikan WA Business Tri sudah ter-scan QR.`,
        })
      );
    }

    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.end(JSON.stringify({ ok: true, data }));
  } catch (err) {
    res.statusCode = 502;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.end(
      JSON.stringify({
        ok: false,
        error: err && err.message ? err.message : 'Gagal mengirim pesan via WAHA Tri',
      })
    );
  }
}
