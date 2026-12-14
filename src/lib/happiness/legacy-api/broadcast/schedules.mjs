/**
 * Broadcast Schedules CRUD & Runner API (backed by NocoDB table mjdm6r5har8wf54)
 * GET    /api/broadcast/schedules               -> list scheduled/recent broadcasts
 * GET    /api/broadcast/schedules?runDue=1      -> execute due SCHEDULED broadcasts (for Cron/Dokploy)
 * GET    /api/broadcast/schedules?runId=123     -> force execute a specific broadcast now
 * POST   /api/broadcast/schedules               -> create new scheduled broadcast
 * DELETE /api/broadcast/schedules?id=123        -> delete/cancel a scheduled broadcast
 */

import { syncWacommercePaidToNocoDB } from '../nocodb/marketplace.mjs';

const DEFAULT_NOCODB_URL =
  'http://my-first-project-nocodb-084edc-103-253-245-232.sslip.io';
const DEFAULT_NOCODB_TOKEN = '';
const DEFAULT_SCHEDULES_TABLE_ID = 'mjdm6r5har8wf54';
const DEFAULT_CUSTOMERS_TABLE_ID = 'ma8elfbmdrdk1nd';
const DEFAULT_INTERACTIONS_TABLE_ID = 'mp8j99s1vy0o89j';

const DEFAULT_WAHA_URL =
  'http://my-first-project-wahatri-hio63t-b2eea6-103-253-245-232.sslip.io';
const DEFAULT_WAHA_KEY = '';

function getWibTimestampString(date = new Date()) {
  const wib = new Date(date.getTime() + 7 * 3600 * 1000);
  return `${wib.toISOString().slice(0, 10)} ${wib.toISOString().slice(11, 16)}`;
}

async function recordBroadcastLogAndStamp(cfg, nocoHeaders, entry) {
  const waId = normalizeWa(entry.kontak || entry.phone);
  if (!waId) return;

  const now = new Date();
  const wibStamp = getWibTimestampString(now);
  const status = entry.status === 'FAILED' ? 'FAILED' : 'SENT';
  const interactionsUrl = `${cfg.baseUrl}/api/v2/tables/${DEFAULT_INTERACTIONS_TABLE_ID}/records`;
  const customersUrl = `${cfg.baseUrl}/api/v2/tables/${DEFAULT_CUSTOMERS_TABLE_ID}/records`;

  const cleanName = String(entry.nama || 'Customer').replace(/\|/g, '/').trim().slice(0, 80);
  const cleanCamp = String(entry.campaignName || 'Broadcast WA').replace(/\|/g, '/').trim().slice(0, 80);
  const cleanMp = String(entry.marketplace || 'Master DB').replace(/\|/g, '/').trim().slice(0, 40) || 'Master DB';
  const cleanPreview = String(entry.preview || '').trim().slice(0, 800);
  const errNote = entry.error ? `\n[Error: ${String(entry.error).slice(0, 100)}]` : '';

  const logRow = {
    InteractionKey: `BC-${now.getTime()}-${waId}-${Math.random().toString(36).slice(2, 6)}`,
    OneId: `SCP-${waId}`,
    CustomerPhone: waId,
    Channel: entry.mode === 'cloud' ? 'WAHA Broadcast (Cloud)' : 'WAHA Broadcast (Browser)',
    EventType: status === 'SENT' ? 'BROADCAST_SENT' : 'BROADCAST_FAILED',
    Summary: `${cleanName} | ${cleanCamp} | MP:${cleanMp} | ${cleanPreview}${errNote}`,
    Status: status,
    OccurredAt: wibStamp,
  };

  // 1. Write permanent audit log into cdp_interactions
  try {
    await fetch(interactionsUrl, {
      method: 'POST',
      headers: nocoHeaders,
      body: JSON.stringify(logRow),
    });
  } catch {
    // Non-fatal log write
  }

  // 2. If SENT, stamp 'Terakhir Broadcast' on master customer table for anti-duplicate tracking
  if (status === 'SENT') {
    try {
      let rowId = Number(entry.customerId || 0);
      if (!rowId) {
        const findRes = await fetch(
          `${customersUrl}?limit=1&fields=Id&where=${encodeURIComponent(`(Kontak WhatsApp,eq,${waId})`)}`,
          { headers: nocoHeaders }
        );
        if (findRes.ok) {
          const findJson = await findRes.json();
          rowId = Number(findJson?.list?.[0]?.Id || 0);
        }
      }
      if (rowId > 0) {
        await fetch(customersUrl, {
          method: 'PATCH',
          headers: nocoHeaders,
          body: JSON.stringify({
            Id: rowId,
            'Terakhir Broadcast': wibStamp,
          }),
        });
      }
    } catch {
      // Non-fatal master stamp
    }
  }
}

function getConfig() {
  return {
    baseUrl: (
      process.env.VITE_NOCODB_URL ||
      process.env.NOCODB_URL ||
      DEFAULT_NOCODB_URL
    ).replace(/\/$/, ''),
    token:
      process.env.VITE_NOCODB_TOKEN ||
      process.env.NOCODB_TOKEN ||
      DEFAULT_NOCODB_TOKEN,
    tableId:
      process.env.NOCODB_SCHEDULES_TABLE_ID || DEFAULT_SCHEDULES_TABLE_ID,
    wahaUrl: (
      process.env.VITE_WAHA_URL ||
      process.env.WAHA_URL ||
      DEFAULT_WAHA_URL
    ).replace(/\/$/, ''),
    wahaKey:
      process.env.VITE_WAHA_API_KEY ||
      process.env.WAHA_API_KEY ||
      DEFAULT_WAHA_KEY,
  };
}

async function readJsonBody(req) {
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
  return payload || {};
}

function renderTemplate(template, rec) {
  const firstName = rec?.nama ? String(rec.nama).split(' ')[0] : 'Kak';
  const varian = rec?.varian || 'Scentplus';
  const marketplace = rec?.marketplace || 'Scentplus';
  const provinsi = rec?.provinsi || 'Indonesia';

  return String(template || '')
    .replace(/\{nama\}/gi, firstName)
    .replace(/\{varian\}/gi, varian)
    .replace(/\{marketplace\}/gi, marketplace)
    .replace(/\{provinsi\}/gi, provinsi);
}

function normalizeWa(raw) {
  const digits = String(raw || '').replace(/[^0-9]/g, '');
  if (!digits) return '';
  if (digits.startsWith('08')) return `628${digits.slice(2)}`;
  if (digits.startsWith('8')) return `62${digits}`;
  return digits;
}

async function runDueSchedules(cfg, nocoHeaders, recordsUrl, forceId) {
  const params = new URLSearchParams();
  params.set('limit', '15');
  params.set(
    'where',
    forceId ? `(Id,eq,${forceId})` : '((Status,eq,SCHEDULED)~or(Status,eq,RUNNING))'
  );

  const listRes = await fetch(`${recordsUrl}?${params.toString()}`, {
    headers: nocoHeaders,
  });
  if (!listRes.ok) {
    return { statusCode: listRes.status, body: { ok: false, error: 'Gagal membaca jadwal dari NocoDB' } };
  }

  const listJson = await listRes.json();
  const rows = Array.isArray(listJson.list) ? listJson.list : [];
  const now = Date.now();

  // Prevent concurrent overlap if another worker is actively mid-send (< 90s)
  if (!forceId) {
    const activeFresh = rows.find((r) => {
      if (r.Status !== 'RUNNING') return false;
      const upd = new Date(r.UpdatedAt || r.CreatedAt || 0).getTime();
      return !isNaN(upd) && now - upd < 90000;
    });
    if (activeFresh) {
      return {
        statusCode: 200,
        body: { ok: true, executed: 0, message: `Job #${activeFresh.Id} sedang aktif berjalan.` },
      };
    }
  }

  const dueRows = forceId
    ? rows.filter((r) => r.Status === 'SCHEDULED' || r.Status === 'FAILED' || r.Status === 'RUNNING')
    : rows.filter((r) => {
        if (r.Status === 'RUNNING') {
          const upd = new Date(r.UpdatedAt || r.CreatedAt || 0).getTime();
          return isNaN(upd) || now - upd >= 90000; // recover stale lock
        }
        if (r.Status !== 'SCHEDULED') return false;
        const ts = new Date(r.ScheduledAt).getTime();
        return !isNaN(ts) && ts <= now;
      });

  if (dueRows.length === 0) {
    return {
      statusCode: 200,
      body: { ok: true, executed: 0, message: 'Tidak ada jadwal jatuh tempo.' },
    };
  }

  const job = dueRows[0];
  let targets = [];
  try {
    targets = JSON.parse(job.TargetsJson || '[]');
  } catch {
    targets = [];
  }

  let sentCount = Number(job.SentCount) || 0;
  let failedCount = Number(job.FailedCount) || 0;
  const processedIdx = sentCount + failedCount;

  if (processedIdx >= targets.length) {
    const doneStatus = sentCount > 0 || targets.length === 0 ? 'DONE' : 'FAILED';
    await fetch(recordsUrl, {
      method: 'PATCH',
      headers: nocoHeaders,
      body: JSON.stringify({ Id: job.Id, Status: doneStatus }),
    });
    return {
      statusCode: 200,
      body: { ok: true, executed: 1, jobId: job.Id, status: doneStatus, sentCount, failedCount, totalTargets: targets.length },
    };
  }

  // Pre-flight check: verify WAHA Tri session is WORKING before touching targets
  try {
    const sessRes = await fetch(`${cfg.wahaUrl}/api/sessions/default`, {
      headers: { 'X-Api-Key': cfg.wahaKey, Accept: 'application/json' },
    });
    const sessJson = sessRes.ok ? await sessRes.json().catch(() => null) : null;
    if (!sessJson || sessJson.status !== 'WORKING') {
      const wahaState = sessJson?.status || `HTTP ${sessRes.status}`;
      const errMsg = `Sesi WA Business Tri terputus (${wahaState}). Scan QR ulang di tab Live Chats lalu klik Jalankan.`;
      await fetch(recordsUrl, {
        method: 'PATCH',
        headers: nocoHeaders,
        body: JSON.stringify({ Id: job.Id, Status: 'FAILED', LastError: errMsg }),
      });
      return {
        statusCode: 200,
        body: { ok: false, executed: 0, jobId: job.Id, status: 'FAILED', error: errMsg },
      };
    }
  } catch {
    // Let actual send attempt report network error if session endpoint hiccups
  }

  await fetch(recordsUrl, {
    method: 'PATCH',
    headers: nocoHeaders,
    body: JSON.stringify({ Id: job.Id, Status: 'RUNNING', LastError: '' }),
  });

  const hasMedia = Boolean(job.HasMedia && job.MediaBase64);
  const t = targets[processedIdx];
  const waId = normalizeWa(t.kontak);
  let lastError = '';
  let sessionBroken = false;

  if (!waId) {
    failedCount++;
    lastError = 'Nomor WhatsApp tidak valid';
  } else {
    const textBody = renderTemplate(job.TemplateText, t);
    const endpoint = hasMedia ? '/api/sendImage' : '/api/sendText';
    const wahaBody = hasMedia
      ? {
          session: 'default',
          chatId: `${waId}@c.us`,
          caption: textBody,
          file: {
            mimetype: job.MediaMimetype || 'image/jpeg',
            filename: job.MediaFilename || 'promo.jpg',
            data: job.MediaBase64,
          },
        }
      : {
          session: 'default',
          chatId: `${waId}@c.us`,
          text: textBody,
        };

    try {
      const sendRes = await fetch(`${cfg.wahaUrl}${endpoint}`, {
        method: 'POST',
        headers: {
          'X-Api-Key': cfg.wahaKey,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(wahaBody),
      });
      if (!sendRes.ok) {
        const errTxt = await sendRes.text();
        failedCount++;
        lastError = `HTTP ${sendRes.status}: ${errTxt.slice(0, 120)}`;
        if (sendRes.status === 422 || /Session status is not as expected/i.test(errTxt)) {
          sessionBroken = true;
        }
        await recordBroadcastLogAndStamp(cfg, nocoHeaders, {
          customerId: t.id,
          nama: t.nama,
          kontak: waId,
          marketplace: t.marketplace || 'Master DB',
          campaignName: job.CampaignName,
          preview: textBody,
          mode: 'cloud',
          status: 'FAILED',
          error: lastError,
        });
      } else {
        sentCount++;
        await recordBroadcastLogAndStamp(cfg, nocoHeaders, {
          customerId: t.id,
          nama: t.nama,
          kontak: waId,
          marketplace: t.marketplace || 'Master DB',
          campaignName: job.CampaignName,
          preview: textBody,
          mode: 'cloud',
          status: 'SENT',
        });
      }
    } catch (err) {
      failedCount++;
      lastError = err && err.message ? err.message : 'Network error ke WAHA';
      await recordBroadcastLogAndStamp(cfg, nocoHeaders, {
        customerId: t.id,
        nama: t.nama,
        kontak: waId,
        marketplace: t.marketplace || 'Master DB',
        campaignName: job.CampaignName,
        preview: textBody,
        mode: 'cloud',
        status: 'FAILED',
        error: lastError,
      });
    }
  }

  const newProcessed = sentCount + failedCount;
  const isFinished = newProcessed >= targets.length;
  const delayMinSec = Math.max(1, Number(job.DelayMinSec) || 5);
  const delayMaxSec = Math.max(delayMinSec, Number(job.DelayMaxSec) || delayMinSec);
  const batchSize = Math.max(0, Number(job.BatchSize) || 0);
  const batchCooldownSec = Math.max(0, Number(job.BatchCooldownSec) || 0);

  let nextStatus = 'SCHEDULED';
  let nextScheduledAt = job.ScheduledAt;
  let nextDelaySec = 0;

  if (sessionBroken) {
    nextStatus = 'FAILED';
    lastError = 'Sesi WA Tri terputus saat pengiriman. Scan QR ulang di Live Chats lalu klik Jalankan.';
  } else if (isFinished) {
    nextStatus = sentCount > 0 || targets.length === 0 ? 'DONE' : 'FAILED';
  } else {
    const isBatchBreak = batchSize > 0 && batchCooldownSec > 0 && newProcessed % batchSize === 0;
    if (isBatchBreak) {
      nextDelaySec = batchCooldownSec;
    } else {
      nextDelaySec =
        delayMinSec === delayMaxSec
          ? delayMinSec
          : Math.floor(delayMinSec + Math.random() * (delayMaxSec - delayMinSec + 1));
    }
    nextScheduledAt = new Date(Date.now() + nextDelaySec * 1000).toISOString();
    nextStatus = 'SCHEDULED';
  }

  await fetch(recordsUrl, {
    method: 'PATCH',
    headers: nocoHeaders,
    body: JSON.stringify({
      Id: job.Id,
      Status: nextStatus,
      ScheduledAt: nextScheduledAt,
      SentCount: sentCount,
      FailedCount: failedCount,
      LastError: lastError,
    }),
  });

  return {
    statusCode: 200,
    body: {
      ok: !sessionBroken,
      executed: 1,
      jobId: job.Id,
      status: nextStatus,
      sentCount,
      failedCount,
      totalTargets: targets.length,
      nextDelaySec,
      nextScheduledAt,
      error: sessionBroken ? lastError : undefined,
    },
  };
}

export default async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');

  try {
    const cfg = getConfig();
    const headers = {
      'xc-token': cfg.token,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    };
    const recordsUrl = `${cfg.baseUrl}/api/v2/tables/${cfg.tableId}/records`;
    const urlObj = new URL(req.url, 'http://localhost');

    if (req.method === 'GET') {
      // Action: Audit Log of Sent/Failed Broadcasts (from cdp_interactions)
      if (urlObj.searchParams.get('logs') === '1') {
        const limit = Math.min(Math.max(Number(urlObj.searchParams.get('limit') || 100), 1), 200);
        const offset = Math.max(Number(urlObj.searchParams.get('offset') || 0), 0);
        const q = String(urlObj.searchParams.get('q') || '')
          .replace(/[(),~]/g, ' ')
          .trim();

        const baseWhere = '((EventType,eq,BROADCAST_SENT)~or(EventType,eq,BROADCAST_FAILED))';
        let where = baseWhere;
        if (q) {
          const digits = q.replace(/[^0-9]/g, '');
          const isPhone = /^[0-9+\s-]{4,}$/.test(q) && digits.length >= 4;
          const searchClause = isPhone
            ? `(CustomerPhone,like,%${digits.startsWith('08') ? '628' + digits.slice(2) : digits}%)`
            : `((Summary,like,%${q}%)~or(CustomerPhone,like,%${q}%))`;
          where = `${baseWhere}~and${searchClause}`;
        }

        const logParams = new URLSearchParams();
        logParams.set('limit', String(limit));
        logParams.set('offset', String(offset));
        logParams.set('sort', '-Id');
        logParams.set('where', where);
        logParams.set('fields', 'Id,CustomerPhone,Channel,EventType,Summary,Status,OccurredAt');

        const logUrl = `${cfg.baseUrl}/api/v2/tables/${DEFAULT_INTERACTIONS_TABLE_ID}/records?${logParams.toString()}`;
        const logRes = await fetch(logUrl, { headers });
        if (!logRes.ok) {
          const txt = await logRes.text();
          res.statusCode = logRes.status;
          return res.end(
            JSON.stringify({ ok: false, error: `Gagal memuat riwayat blast: ${txt.slice(0, 140)}` })
          );
        }
        const logJson = await logRes.json();
        const logs = (logJson.list || []).map((row) => {
          const parts = String(row.Summary || '').split(' | ');
          const hasMp = parts.length >= 4 && parts[2].startsWith('MP:');
          const marketplace = hasMp ? parts[2].slice(3).trim() || '-' : '-';
          const preview = hasMp ? parts.slice(3).join(' | ') : parts.slice(2).join(' | ');
          const rawStatus = String(row.Status || '').toUpperCase();
          const normalizedStatus =
            rawStatus === 'FAILED' || row.EventType === 'BROADCAST_FAILED'
              ? 'FAILED'
              : rawStatus === 'ONGOING'
                ? 'ONGOING'
                : 'DELIVERED';
          return {
            id: row.Id,
            phone: row.CustomerPhone || '',
            nama: parts[0] || 'Customer',
            marketplace,
            campaignName: parts[1] || 'Broadcast WA',
            preview: preview || '',
            channel: row.Channel || 'WAHA Broadcast',
            status: normalizedStatus,
            occurredAt: row.OccurredAt || '',
          };
        });

        // Also surface active Cloud RUNNING / SCHEDULED queue items as ONGOING rows on page 1
        let ongoingRows = [];
        if (offset === 0) {
          try {
            const schedRes = await fetch(
              `${recordsUrl}?limit=10&sort=-Id&where=${encodeURIComponent('((Status,eq,RUNNING)~or(Status,eq,SCHEDULED))')}&fields=Id,CampaignName,ScheduledAt,Status,SentCount,FailedCount,TemplateText,TargetsJson`,
              { headers }
            );
            if (schedRes.ok) {
              const schedJson = await schedRes.json();
              const activeJobs = schedJson.list || [];
              const qLower = q.toLowerCase();
              for (const job of activeJobs) {
                let jobTargets = [];
                try {
                  jobTargets = JSON.parse(job.TargetsJson || '[]');
                } catch {
                  jobTargets = [];
                }
                const processed = (Number(job.SentCount) || 0) + (Number(job.FailedCount) || 0);
                const remaining = jobTargets.slice(processed);
                const schedWib = job.ScheduledAt
                  ? getWibTimestampString(new Date(job.ScheduledAt))
                  : getWibTimestampString();
                for (let idx = 0; idx < remaining.length && ongoingRows.length < 50; idx++) {
                  const t = remaining[idx];
                  const tName = String(t.nama || 'Customer');
                  const tPhone = normalizeWa(t.kontak);
                  const tMp = String(t.marketplace || 'Master DB');
                  const tPreview = renderTemplate(job.TemplateText || '', t);
                  if (
                    qLower &&
                    !tName.toLowerCase().includes(qLower) &&
                    !tPhone.includes(qLower) &&
                    !tMp.toLowerCase().includes(qLower) &&
                    !String(job.CampaignName || '').toLowerCase().includes(qLower)
                  ) {
                    continue;
                  }
                  ongoingRows.push({
                    id: -((job.Id * 10000) + processed + idx + 1),
                    phone: tPhone,
                    nama: tName,
                    marketplace: tMp,
                    campaignName: job.CampaignName || 'Cloud Broadcast',
                    preview: tPreview,
                    channel: 'WAHA Broadcast (Cloud)',
                    status: 'ONGOING',
                    occurredAt: schedWib,
                  });
                }
              }
            }
          } catch {
            // Non-fatal ongoing merge
          }
        }

        const mergedLogs = [...ongoingRows, ...logs];
        res.statusCode = 200;
        return res.end(
          JSON.stringify({
            ok: true,
            logs: mergedLogs,
            totalRows: Number(logJson?.pageInfo?.totalRows || logs.length) + ongoingRows.length,
          })
        );
      }

      const runDue = urlObj.searchParams.get('runDue') === '1';
      const runId = Number(urlObj.searchParams.get('runId') || 0);
      if (runDue || runId) {
        const result = await runDueSchedules(cfg, headers, recordsUrl, runId);
        // Auto-sync WA Commerce PAID orders -> NocoDB every 15 min via existing Dokploy cron
        if (runDue && !runId) {
          try {
            const syncRes = await syncWacommercePaidToNocoDB({
              minIntervalMinutes: 15,
              source: 'dokploy_cron',
            });
            result.body.wacommerceSync = syncRes;
          } catch (syncErr) {
            result.body.wacommerceSync = {
              ok: false,
              error: syncErr && syncErr.message ? syncErr.message : 'WA Commerce auto-sync error',
            };
          }
        }
        res.statusCode = result.statusCode;
        return res.end(JSON.stringify(result.body));
      }

      const params = new URLSearchParams();
      params.set('limit', '30');
      params.set('sort', '-Id');
      params.set(
        'fields',
        'Id,CreatedAt,CampaignName,ScheduledAt,Status,DelayMinSec,DelayMaxSec,BatchSize,BatchCooldownSec,TotalTargets,SentCount,FailedCount,HasMedia,MediaFilename,TemplateText,LastError'
      );
      const r = await fetch(`${recordsUrl}?${params.toString()}`, { headers });
      if (!r.ok) {
        const txt = await r.text();
        res.statusCode = r.status;
        return res.end(
          JSON.stringify({ ok: false, error: `NocoDB HTTP ${r.status}: ${txt.slice(0, 140)}` })
        );
      }
      const data = await r.json();
      res.statusCode = 200;
      return res.end(JSON.stringify({ ok: true, list: data.list || [] }));
    }

    if (req.method === 'POST') {
      const body = await readJsonBody(req);

      // Action: Log direct-browser broadcast send & stamp Terakhir Broadcast on master customer
      if (urlObj.searchParams.get('action') === 'log') {
        await recordBroadcastLogAndStamp(cfg, headers, {
          customerId: body.customerId,
          nama: body.nama,
          kontak: body.kontak || body.phone,
          marketplace: body.marketplace || body.sumberMarketplace || 'Master DB',
          campaignName: body.campaignName || 'Broadcast Langsung',
          preview: body.preview || body.text || '',
          mode: body.mode || 'browser',
          status: body.status || 'SENT',
          error: body.error || '',
        });
        res.statusCode = 200;
        return res.end(JSON.stringify({ ok: true, stampedAt: getWibTimestampString() }));
      }

      const campaignName = String(body.campaignName || '').trim() || 'Broadcast Terjadwal';
      const scheduledAt = String(body.scheduledAt || '').trim();
      const templateText = String(body.templateText || '').trim();
      const targets = Array.isArray(body.targets) ? body.targets : [];
      const delayMinSec = Math.max(1, Number(body.delayMinSec) || 5);
      const delayMaxSec = Math.max(delayMinSec, Number(body.delayMaxSec) || delayMinSec);
      const batchSize = Math.max(0, Number(body.batchSize) || 0);
      const batchCooldownSec = Math.max(0, Number(body.batchCooldownSec) || 0);

      if (!scheduledAt || isNaN(new Date(scheduledAt).getTime())) {
        res.statusCode = 400;
        return res.end(
          JSON.stringify({ ok: false, error: 'Tanggal & jam jadwal broadcast tidak valid.' })
        );
      }
      if (targets.length === 0) {
        res.statusCode = 400;
        return res.end(
          JSON.stringify({ ok: false, error: 'Daftar target broadcast tidak boleh kosong.' })
        );
      }
      if (!templateText && !body.media?.data) {
        res.statusCode = 400;
        return res.end(
          JSON.stringify({ ok: false, error: 'Pesan atau gambar broadcast wajib diisi.' })
        );
      }

      const compactTargets = targets
        .map((t) => ({
          id: Number(t.id || 0) || undefined,
          nama: String(t.nama || 'Kak').slice(0, 80),
          kontak: String(t.kontak || '').replace(/[^0-9]/g, ''),
          varian: String(t.produkFavorit || t.varian || '').slice(0, 80),
          marketplace: String(t.sumberMarketplace || t.marketplace || '').slice(0, 40),
          provinsi: String(t.provinsi || '').slice(0, 50),
        }))
        .filter((t) => t.kontak.length >= 8);

      if (compactTargets.length === 0) {
        res.statusCode = 400;
        return res.end(
          JSON.stringify({ ok: false, error: 'Tidak ada nomor WA valid di daftar target.' })
        );
      }

      // Guard against accidental double-click duplicate jobs within 20s
      try {
        const dupRes = await fetch(
          `${recordsUrl}?limit=1&sort=-Id&fields=Id,CreatedAt,CampaignName,TotalTargets,Status`,
          { headers }
        );
        if (dupRes.ok) {
          const dupJson = await dupRes.json();
          const latest = (dupJson.list || [])[0];
          if (
            latest &&
            latest.CampaignName === campaignName &&
            Number(latest.TotalTargets) === compactTargets.length &&
            (latest.Status === 'SCHEDULED' || latest.Status === 'RUNNING') &&
            Date.now() - new Date(latest.CreatedAt || 0).getTime() < 20000
          ) {
            res.statusCode = 200;
            return res.end(JSON.stringify({ ok: true, schedule: latest, deduplicated: true }));
          }
        }
      } catch {
        // Non-fatal dedup check
      }

      const record = {
        CampaignName: campaignName,
        ScheduledAt: new Date(scheduledAt).toISOString(),
        Status: 'SCHEDULED',
        DelayMinSec: delayMinSec,
        DelayMaxSec: delayMaxSec,
        BatchSize: batchSize,
        BatchCooldownSec: batchCooldownSec,
        TotalTargets: compactTargets.length,
        SentCount: 0,
        FailedCount: 0,
        HasMedia: Boolean(body.media?.data),
        MediaFilename: body.media?.filename ? String(body.media.filename) : '',
        MediaMimetype: body.media?.mimetype ? String(body.media.mimetype) : '',
        MediaBase64: body.media?.data ? String(body.media.data) : '',
        TemplateText: templateText,
        TargetsJson: JSON.stringify(compactTargets),
        LastError: '',
      };

      const createRes = await fetch(recordsUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify(record),
      });
      if (!createRes.ok) {
        const txt = await createRes.text();
        res.statusCode = createRes.status;
        return res.end(
          JSON.stringify({
            ok: false,
            error: `Gagal menyimpan jadwal (HTTP ${createRes.status}): ${txt.slice(0, 160)}`,
          })
        );
      }
      const created = await createRes.json();
      res.statusCode = 200;
      return res.end(JSON.stringify({ ok: true, schedule: created }));
    }

    if (req.method === 'PATCH') {
      const id = Number(urlObj.searchParams.get('id') || 0);
      if (!id) {
        res.statusCode = 400;
        return res.end(JSON.stringify({ ok: false, error: 'Missing schedule id' }));
      }
      const action = (urlObj.searchParams.get('action') || 'stop').toLowerCase();
      const nextStatus = action === 'stop' ? 'STOPPED' : 'SCHEDULED';
      const patchRes = await fetch(recordsUrl, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({
          Id: id,
          Status: nextStatus,
          LastError: nextStatus === 'STOPPED' ? 'Dihentikan manual oleh admin' : '',
        }),
      });
      if (!patchRes.ok) {
        const txt = await patchRes.text();
        res.statusCode = patchRes.status;
        return res.end(
          JSON.stringify({ ok: false, error: `Gagal menghentikan jadwal: ${txt.slice(0, 120)}` })
        );
      }
      res.statusCode = 200;
      return res.end(JSON.stringify({ ok: true, id, status: nextStatus }));
    }

    if (req.method === 'DELETE') {
      const id = Number(urlObj.searchParams.get('id') || 0);
      if (!id) {
        res.statusCode = 400;
        return res.end(JSON.stringify({ ok: false, error: 'Missing schedule id' }));
      }
      const delRes = await fetch(recordsUrl, {
        method: 'DELETE',
        headers,
        body: JSON.stringify({ Id: id }),
      });
      if (!delRes.ok) {
        const txt = await delRes.text();
        res.statusCode = delRes.status;
        return res.end(
          JSON.stringify({ ok: false, error: `Gagal menghapus jadwal: ${txt.slice(0, 120)}` })
        );
      }
      res.statusCode = 200;
      return res.end(JSON.stringify({ ok: true, id }));
    }

    res.statusCode = 405;
    return res.end(JSON.stringify({ ok: false, error: 'Method not allowed' }));
  } catch (err) {
    res.statusCode = 502;
    return res.end(
      JSON.stringify({
        ok: false,
        error: err && err.message ? err.message : 'Gagal mengakses jadwal broadcast',
      })
    );
  }
}
