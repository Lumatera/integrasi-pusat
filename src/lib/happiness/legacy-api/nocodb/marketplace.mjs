/**
 * Vercel Serverless API Proxy for NocoDB Customer Profiling Database (348K+ rows)
 * - GET  /api/nocodb/marketplace                         -> server-side paginated/filtered query
 * - GET  /api/nocodb/marketplace?action=sync-status      -> WA Commerce PAID auto-sync status & live totals
 * - POST /api/nocodb/marketplace?action=sync-wacommerce  -> idempotent PAID-only sync from WA Commerce API -> NocoDB
 * - GET  /api/nocodb/marketplace?action=sync-wacommerce  -> cron-friendly trigger (supports &minIntervalMinutes=15)
 */

const DEFAULT_NOCODB_URL =
  'http://my-first-project-nocodb-084edc-103-253-245-232.sslip.io';
const DEFAULT_NOCODB_TOKEN = '';
const DEFAULT_MARKETPLACE_TABLE_ID = 'ma8elfbmdrdk1nd';
const DEFAULT_SYNC_STATE_TABLE_ID = 'migh1ncvnrrhsui';
const DEFAULT_CDP_ORDERS_TABLE_ID = 'mfn2hwjrudczpik';
const DEFAULT_CDP_IDENTITIES_TABLE_ID = 'mxxiommvb19w38a';
const SYNC_STATE_KEY = 'wacommerce_paid_v1';

function getNocoConfig() {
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
      process.env.VITE_NOCODB_MARKETPLACE_TABLE_ID ||
      process.env.NOCODB_MARKETPLACE_TABLE_ID ||
      DEFAULT_MARKETPLACE_TABLE_ID,
    syncStateTableId:
      process.env.NOCODB_SYNC_STATE_TABLE_ID || DEFAULT_SYNC_STATE_TABLE_ID,
    crmApiKey: process.env.VITE_CRM_API_KEY || process.env.CRM_API_KEY || '',
  };
}

function sanitizeWhereVal(val) {
  return String(val || '')
    .replace(/[(),~]/g, ' ')
    .trim();
}

function normalizePhone(raw) {
  const digits = String(raw || '').replace(/[^0-9]/g, '');
  if (digits.length < 9 || digits.length > 15) return '';
  if (digits.startsWith('6208')) return '628' + digits.slice(4);
  if (digits.startsWith('08')) return '628' + digits.slice(2);
  if (digits.startsWith('8')) return '62' + digits;
  if (digits.startsWith('62')) return digits;
  return '';
}

const STANDARD_PROVINCES = [
  'DKI JAKARTA', 'JAWA BARAT', 'BANTEN', 'JAWA TENGAH', 'DI YOGYAKARTA', 'JAWA TIMUR', 'BALI',
  'SUMATERA UTARA', 'SUMATERA BARAT', 'SUMATERA SELATAN', 'KEPULAUAN RIAU', 'RIAU', 'JAMBI',
  'BENGKULU', 'LAMPUNG', 'KEPULAUAN BANGKA BELITUNG', 'ACEH',
  'KALIMANTAN BARAT', 'KALIMANTAN TENGAH', 'KALIMANTAN SELATAN', 'KALIMANTAN TIMUR', 'KALIMANTAN UTARA',
  'SULAWESI UTARA', 'SULAWESI TENGAH', 'SULAWESI SELATAN', 'SULAWESI TENGGARA', 'SULAWESI BARAT', 'GORONTALO',
  'NUSA TENGGARA BARAT', 'NUSA TENGGARA TIMUR', 'MALUKU UTARA', 'MALUKU',
  'PAPUA BARAT DAYA', 'PAPUA BARAT', 'PAPUA SELATAN', 'PAPUA TENGAH', 'PAPUA PEGUNUNGAN', 'PAPUA',
];

function normalizeProvince(raw) {
  const cleaned = String(raw || '')
    .toUpperCase()
    .replace(/^[\s,.;:-]+|[\s,.;:-]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  for (const std of STANDARD_PROVINCES) {
    if (cleaned === std || cleaned.includes(std)) return std;
  }
  return cleaned.replace(/,/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
}

function toWibDateStr(isoStr) {
  const t = Date.parse(isoStr || '');
  const ms = isNaN(t) ? Date.now() : t;
  return new Date(ms + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

async function fetchJson(url, opts = {}) {
  const r = await fetch(url, opts);
  if (!r.ok) {
    const txt = await r.text();
    throw new Error(`HTTP ${r.status}: ${txt.slice(0, 180)}`);
  }
  return r.json();
}

async function getLiveNocoTotals(cfg, headers) {
  const recordsUrl = `${cfg.baseUrl}/api/v2/tables/${cfg.tableId}/records`;
  const [allRes, active2026Res] = await Promise.all([
    fetchJson(`${recordsUrl}?limit=1&fields=Id`, { headers }),
    fetchJson(
      `${recordsUrl}?limit=1&fields=Id&where=${encodeURIComponent('(Tahun Aktif,like,%2026%)')}`,
      { headers }
    ),
  ]);
  return {
    totalCustomers: Number(allRes?.pageInfo?.totalRows || 0),
    active2026: Number(active2026Res?.pageInfo?.totalRows || 0),
  };
}

export async function getWacommerceSyncStatus() {
  const cfg = getNocoConfig();
  const headers = {
    'xc-token': cfg.token,
    Accept: 'application/json',
    'Content-Type': 'application/json',
  };
  const stateUrl = `${cfg.baseUrl}/api/v2/tables/${cfg.syncStateTableId}/records`;
  const fields = encodeURIComponent('Id,StateKey,LastSyncAt,SyncedOrderCount,LastSummaryJson');
  const where = encodeURIComponent(`(StateKey,eq,${SYNC_STATE_KEY})`);

  const [stateRes, liveTotals] = await Promise.all([
    fetchJson(`${stateUrl}?limit=1&where=${where}&fields=${fields}`, { headers }),
    getLiveNocoTotals(cfg, headers),
  ]);

  const row = (stateRes?.list || [])[0] || null;
  let lastSummary = null;
  if (row?.LastSummaryJson) {
    try {
      lastSummary = JSON.parse(row.LastSummaryJson);
    } catch {
      lastSummary = null;
    }
  }

  return {
    ok: true,
    configured: Boolean(cfg.crmApiKey),
    lastSyncAt: row?.LastSyncAt || null,
    syncedOrderCount: Number(row?.SyncedOrderCount || 0),
    lastSummary,
    liveTotals,
  };
}

/**
 * Idempotent PAID-only sync from WA Commerce Public API -> NocoDB Customer Profiling.
 * Tracks synced Order IDs in `wacommerce_sync_state` so orders are never double-counted.
 */
export async function syncWacommercePaidToNocoDB({ minIntervalMinutes = 0, source = 'manual' } = {}) {
  const startedMs = Date.now();
  const cfg = getNocoConfig();

  if (!cfg.crmApiKey) {
    throw new Error('VITE_CRM_API_KEY belum dikonfigurasi di environment server.');
  }

  const nocoHeaders = {
    'xc-token': cfg.token,
    Accept: 'application/json',
    'Content-Type': 'application/json',
  };

  const stateUrl = `${cfg.baseUrl}/api/v2/tables/${cfg.syncStateTableId}/records`;
  const customerUrl = `${cfg.baseUrl}/api/v2/tables/${cfg.tableId}/records`;

  // 1. Load current sync ledger row
  const stateRes = await fetchJson(
    `${stateUrl}?limit=1&where=${encodeURIComponent(`(StateKey,eq,${SYNC_STATE_KEY})`)}`,
    { headers: nocoHeaders }
  );
  const stateRow = (stateRes?.list || [])[0] || null;

  // Throttle check for automated cron invocations
  if (minIntervalMinutes > 0 && stateRow?.LastSyncAt) {
    const lastMs = Date.parse(stateRow.LastSyncAt);
    if (!isNaN(lastMs) && Date.now() - lastMs < minIntervalMinutes * 60 * 1000) {
      let lastSummary = null;
      try {
        lastSummary = stateRow.LastSummaryJson ? JSON.parse(stateRow.LastSummaryJson) : null;
      } catch {
        lastSummary = null;
      }
      return {
        ok: true,
        skipped: true,
        reason: `Sudah disinkronkan < ${minIntervalMinutes} menit lalu`,
        lastSyncAt: stateRow.LastSyncAt,
        syncedOrderCount: Number(stateRow.SyncedOrderCount || 0),
        lastSummary,
      };
    }
  }

  // 1b. Immediately stamp LastSyncAt lock so overlapping/failing cron runs never double-add
  const nowIso = new Date().toISOString();
  if (stateRow) {
    await fetchJson(stateUrl, {
      method: 'PATCH',
      headers: nocoHeaders,
      body: JSON.stringify({ Id: stateRow.Id, LastSyncAt: nowIso }),
    });
  }

  const syncedIds = new Set(
    String(stateRow?.SyncedOrderIds || '')
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)
  );

  // 2. Fetch live WA Commerce orders
  const waRes = await fetchJson('https://dashboard.wacommerce.id/api/public/v1/orders', {
    headers: {
      Authorization: `Bearer ${cfg.crmApiKey}`,
      Accept: 'application/json',
    },
  });
  const apiOrders = Array.isArray(waRes?.data) ? waRes.data : [];

  // 2b. Cross-check against CdpOrders table (mfn2hwjrudczpik) to guarantee idempotency even if ledger is truncated
  const paidCandidates = apiOrders.filter(
    (o) => o && o.id && String(o.payment?.status || '').toUpperCase() === 'PAID'
  );
  const cdpOrdersUrl = `${cfg.baseUrl}/api/v2/tables/mfn2hwjrudczpik/records`;
  for (let i = 0; i < paidCandidates.length; i += 40) {
    const ids = paidCandidates
      .slice(i, i + 40)
      .map((o) => sanitizeWhereVal(o.id))
      .filter(Boolean);
    if (ids.length === 0) continue;
    try {
      const chk = await fetchJson(
        `${cdpOrdersUrl}?limit=100&fields=OrderId&where=${encodeURIComponent(`(OrderId,in,${ids.join(',')})`)}`,
        { headers: nocoHeaders }
      );
      for (const row of chk?.list || []) {
        if (row?.OrderId) syncedIds.add(String(row.OrderId).trim());
      }
    } catch {
      // Non-fatal fallback to ledger Set
    }
  }

  // 3. Strictly filter PAID orders not yet present in syncedIds
  const newPaidOrders = paidCandidates.filter(
    (o) => !syncedIds.has(String(o.id).trim())
  );

  if (newPaidOrders.length === 0) {
    if (stateRow) {
      await fetchJson(stateUrl, {
        method: 'PATCH',
        headers: nocoHeaders,
        body: JSON.stringify({
          Id: stateRow.Id,
          LastSyncAt: nowIso,
        }),
      });
    }
    const liveTotals = await getLiveNocoTotals(cfg, nocoHeaders);
    return {
      ok: true,
      skipped: false,
      newOrders: 0,
      newCustomers: 0,
      updatedCustomers: 0,
      skippedNoPhone: 0,
      syncedOrderCount: syncedIds.size,
      lastSyncAt: nowIso,
      durationMs: Date.now() - startedMs,
      liveTotals,
    };
  }

  // 4. Aggregate new PAID orders per normalized WhatsApp phone
  const byPhone = new Map();
  let skippedNoPhone = 0;

  for (const o of newPaidOrders) {
    const orderId = String(o.id).trim();
    syncedIds.add(orderId);

    const rawPhone = o.customer?.phone || o.shipping?.phone || o.waId || '';
    const phone = normalizePhone(rawPhone);
    if (!phone) {
      skippedNoPhone++;
      continue;
    }

    const nama =
      String(o.customer?.name || o.shipping?.fullName || '').trim() ||
      `Customer ${phone.slice(-4)}`;
    const prov = normalizeProvince(o.shipping?.province);
    const totalRp = Math.max(0, Math.round(Number(o.summary?.totalPayment || 0)));
    const items = Array.isArray(o.items) ? o.items : [];
    const dateStr = toWibDateStr(o.payment?.paidAt || o.createdAt || nowIso);
    const yearStr = dateStr.slice(0, 4) || '2026';

    let orderQty = 0;
    const itemEntries = [];
    for (const it of items) {
      const q = Math.max(1, parseInt(String(it?.quantity || 1), 10) || 1);
      orderQty += q;
      const pName = String(it?.sku || it?.name || '').trim().slice(0, 80);
      if (pName) itemEntries.push([pName, q]);
    }
    if (orderQty === 0) orderQty = 1;

    let rec = byPhone.get(phone);
    if (!rec) {
      rec = {
        nama,
        kontak: phone,
        provinsi: prov,
        orderCount: 0,
        totalQty: 0,
        maxOrderQty: 0,
        totalBelanjaRp: 0,
        prodCounts: new Map(),
        years: new Set(),
        orders: [],
        orderPertama: dateStr,
        terakhirBelanja: dateStr,
      };
      byPhone.set(phone, rec);
    }

    rec.orderCount += 1;
    rec.totalQty += orderQty;
    if (orderQty > rec.maxOrderQty) rec.maxOrderQty = orderQty;
    rec.totalBelanjaRp += totalRp;
    rec.years.add(yearStr);
    rec.orders.push({ orderId, qty: orderQty, totalRp, dateStr });
    if (!rec.provinsi && prov) rec.provinsi = prov;
    if (dateStr < rec.orderPertama) rec.orderPertama = dateStr;
    if (dateStr > rec.terakhirBelanja) rec.terakhirBelanja = dateStr;
    for (const [pName, q] of itemEntries) {
      rec.prodCounts.set(pName, (rec.prodCounts.get(pName) || 0) + q);
    }
  }

  // 5. Lookup existing customer records in NocoDB (50 phones per batch)
  const phoneList = Array.from(byPhone.keys());
  const existingMap = new Map();
  const lookupFields = encodeURIComponent(
    'Id,Kontak WhatsApp,Provinsi,Produk Favorit,Tahun Aktif,Total Order,Total Qty,Total Belanja Rp,Sumber Marketplace,Order Pertama,Terakhir Belanja'
  );

  for (let i = 0; i < phoneList.length; i += 50) {
    const chunk = phoneList.slice(i, i + 50);
    const where = encodeURIComponent(`(Kontak WhatsApp,in,${chunk.join(',')})`);
    const j = await fetchJson(
      `${customerUrl}?limit=100&where=${where}&fields=${lookupFields}`,
      { headers: nocoHeaders }
    );
    for (const row of j?.list || []) {
      const wa = normalizePhone(row['Kontak WhatsApp']);
      if (wa) existingMap.set(wa, row);
    }
  }

  // 6. Split into brand-new inserts vs idempotent recomputed updates
  const toInsert = [];
  const toPatch = [];
  const baseTablesUrl = `${cfg.baseUrl}/api/v2/tables`;

  async function recomputeCustomerFromLedger(phone, currentBatchOrders) {
    const [idJson, ordJson] = await Promise.all([
      fetchJson(
        `${baseTablesUrl}/${DEFAULT_CDP_IDENTITIES_TABLE_ID}/records?limit=50&where=${encodeURIComponent(`(PrimaryPhone,eq,${phone})`)}`,
        { headers: nocoHeaders }
      ).catch(() => null),
      fetchJson(
        `${baseTablesUrl}/${DEFAULT_CDP_ORDERS_TABLE_ID}/records?limit=200&where=${encodeURIComponent(`(CustomerPhone,eq,${phone})`)}`,
        { headers: nocoHeaders }
      ).catch(() => null),
    ]);

    const seenOrderIds = new Set();
    let trueOrders = 0;
    let trueQty = 0;
    let trueRp = 0;
    let minDate = '';
    let maxDate = '';
    const years = new Set();
    const addDate = (d) => {
      if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return;
      if (!minDate || d < minDate) minDate = d;
      if (!maxDate || d > maxDate) maxDate = d;
      years.add(d.slice(0, 4));
    };

    for (const idRow of idJson?.list || []) {
      if (!String(idRow.IdentityType || '').startsWith('HIST_')) continue;
      let val = {};
      try { val = JSON.parse(idRow.IdentityValue || '{}'); } catch {}
      trueOrders += Number(val.o) || 0;
      trueQty += Number(val.q) || 0;
      trueRp += Number(val.r) || 0;
      for (const ord of val.orders || []) {
        if (ord[0]) seenOrderIds.add(String(ord[0]));
        if (ord[1]) addDate(String(ord[1]));
      }
      addDate(idRow.FirstSeenAt);
      addDate(idRow.LastSeenAt);
    }

    for (const o of ordJson?.list || []) {
      const oid = String(o.OrderId || '').trim();
      if (!oid || seenOrderIds.has(oid)) continue;
      seenOrderIds.add(oid);
      trueOrders += 1;
      trueQty += Number(o.TotalQty) || 1;
      trueRp += Number(o.TotalAmountRp) || 0;
      addDate(o.OrderDate);
    }

    for (const o of currentBatchOrders || []) {
      const oid = String(o.orderId || '').trim();
      if (!oid || seenOrderIds.has(oid)) continue;
      seenOrderIds.add(oid);
      trueOrders += 1;
      trueQty += Number(o.qty) || 1;
      trueRp += Number(o.totalRp) || 0;
      addDate(o.dateStr);
    }

    return { trueOrders, trueQty, trueRp, minDate, maxDate, years };
  }

  for (const rec of byPhone.values()) {
    let topProd = '';
    let topQty = 0;
    for (const [p, q] of rec.prodCounts.entries()) {
      if (q > topQty) {
        topQty = q;
        topProd = p;
      }
    }

    const ex = existingMap.get(rec.kontak);
    if (!ex) {
      // Auto-tagging Reseller dijeda sementara menunggu hasil meeting kriteria Reseller
      const insertRow = {
        'Nama Customer': rec.nama.slice(0, 120),
        'Kontak WhatsApp': rec.kontak,
        'Provinsi': rec.provinsi,
        'Total Order': rec.orderCount,
        'Total Qty': rec.totalQty,
        'Total Belanja Rp': rec.totalBelanjaRp,
        'Produk Favorit': topProd,
        'Sumber Marketplace': 'WA Commerce',
        'Tahun Aktif': Array.from(rec.years).sort().join(', '),
        'Order Pertama': rec.orderPertama,
        'Terakhir Belanja': rec.terakhirBelanja,
      };
      toInsert.push(insertRow);
    } else {
      const exSources = new Set(
        String(ex['Sumber Marketplace'] || '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      );
      exSources.add('WA Commerce');

      const ledger = await recomputeCustomerFromLedger(rec.kontak, rec.orders);

      const exYears = new Set(
        String(ex['Tahun Aktif'] || '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      );
      for (const y of rec.years) exYears.add(y);
      for (const y of ledger.years) exYears.add(y);

      const exFirst = String(ex['Order Pertama'] || '').trim();
      const exLast = String(ex['Terakhir Belanja'] || '').trim();
      const mergedFirst =
        ledger.minDate || (exFirst && exFirst < rec.orderPertama ? exFirst : rec.orderPertama);
      const mergedLast =
        ledger.maxDate || (exLast && exLast > rec.terakhirBelanja ? exLast : rec.terakhirBelanja);

      // Recompute from ledger (CdpIdentities + CdpOrders + current batch) so Total Order/Rp can never double-count
      const useLedger = ledger.trueOrders > 0;
      const mergedOrders = useLedger
        ? ledger.trueOrders
        : (Number(ex['Total Order']) || 0) + rec.orderCount;
      const mergedQty = useLedger
        ? ledger.trueQty
        : (Number(ex['Total Qty']) || 0) + rec.totalQty;
      const mergedRp = useLedger
        ? ledger.trueRp
        : (Number(ex['Total Belanja Rp']) || 0) + rec.totalBelanjaRp;

      const patchPayload = {
        Id: ex.Id,
        'Sumber Marketplace': Array.from(exSources).join(', '),
        'Tahun Aktif': Array.from(exYears).sort().join(', '),
        'Total Order': mergedOrders,
        'Total Qty': mergedQty,
        'Total Belanja Rp': mergedRp,
        'Order Pertama': mergedFirst,
        'Terakhir Belanja': mergedLast,
      };
      if (!String(ex['Provinsi'] || '').trim() && rec.provinsi) {
        patchPayload['Provinsi'] = rec.provinsi;
      }
      if (!String(ex['Produk Favorit'] || '').trim() && topProd) {
        patchPayload['Produk Favorit'] = topProd;
      }
      toPatch.push(patchPayload);
    }
  }

  // 7. Execute NocoDB writes (strictly max 100 entities per request)
  for (let i = 0; i < toPatch.length; i += 100) {
    await fetchJson(customerUrl, {
      method: 'PATCH',
      headers: nocoHeaders,
      body: JSON.stringify(toPatch.slice(i, i + 100)),
    });
  }
  for (let i = 0; i < toInsert.length; i += 100) {
    await fetchJson(customerUrl, {
      method: 'POST',
      headers: nocoHeaders,
      body: JSON.stringify(toInsert.slice(i, i + 100)),
    });
  }

  // 8. Persist updated SyncedOrderIds ledger
  const summaryObj = {
    source,
    newOrders: newPaidOrders.length,
    newCustomers: toInsert.length,
    updatedCustomers: toPatch.length,
    skippedNoPhone,
    totalSyncedOrders: syncedIds.size,
    syncedAt: nowIso,
  };

  // Keep only the latest 1,500 IDs in SyncedOrderIds so payload never exceeds NocoDB row limit
  const recentIds = Array.from(syncedIds).slice(-1500);
  const statePayload = {
    StateKey: SYNC_STATE_KEY,
    LastSyncAt: nowIso,
    SyncedOrderCount: syncedIds.size,
    LastSummaryJson: JSON.stringify(summaryObj),
    SyncedOrderIds: recentIds.join('\n'),
  };

  if (stateRow) {
    await fetchJson(stateUrl, {
      method: 'PATCH',
      headers: nocoHeaders,
      body: JSON.stringify({ Id: stateRow.Id, ...statePayload }),
    });
  } else {
    await fetchJson(stateUrl, {
      method: 'POST',
      headers: nocoHeaders,
      body: JSON.stringify(statePayload),
    });
  }

  const liveTotals = await getLiveNocoTotals(cfg, nocoHeaders);

  return {
    ok: true,
    skipped: false,
    ...summaryObj,
    durationMs: Date.now() - startedMs,
    liveTotals,
  };
}

function buildNocoWhere(params) {
  const clauses = [];

  const tahun = (params.get('tahun') || '').trim();
  if (tahun && tahun !== 'all') {
    if (tahun === 'loyal') {
      clauses.push(`(Tahun Aktif,like,%,%)`);
    } else if (tahun === '2026') {
      clauses.push(`(Tahun Aktif,like,%2026%)`);
    } else if (tahun === '2025') {
      clauses.push(`(Tahun Aktif,like,%2025%)`);
    } else if (tahun === '2025_only') {
      clauses.push(`(Tahun Aktif,eq,2025)`);
    } else if (tahun === '2024') {
      clauses.push(`(Tahun Aktif,like,%2024%)`);
    } else if (tahun === '2024_only') {
      clauses.push(`(Tahun Aktif,eq,2024)`);
    } else if (tahun === '2023') {
      clauses.push(`(Tahun Aktif,like,%2023%)`);
    } else if (tahun === '2022') {
      clauses.push(`(Tahun Aktif,like,%2022%)`);
    } else if (tahun === '2023_only') {
      clauses.push(`(Tahun Aktif,eq,2023)`);
    } else if (tahun === '2022_only') {
      clauses.push(`(Tahun Aktif,eq,2022)`);
    }
  }

  const tier = (params.get('tier') || '').trim();
  if (tier && tier !== 'all') {
    if (tier === 'top') {
      clauses.push(`(Total Belanja Rp,ge,5000000)`);
    } else if (tier === 'high') {
      clauses.push(`(Total Belanja Rp,ge,3000000)`);
      clauses.push(`(Total Belanja Rp,lt,5000000)`);
    } else if (tier === 'mid') {
      clauses.push(`(Total Belanja Rp,ge,1000000)`);
      clauses.push(`(Total Belanja Rp,lt,3000000)`);
    } else if (tier === 'repeat') {
      clauses.push(`(Total Order,ge,2)`);
    } else if (tier === 'new_buyer') {
      clauses.push(`(Total Order,eq,1)`);
    } else if (tier === 'regular') {
      clauses.push(`(Total Belanja Rp,gt,0)`);
      clauses.push(`(Total Belanja Rp,lt,1000000)`);
    }
  }

  const buyerType = (params.get('buyerType') || '').trim().toLowerCase();
  if (buyerType === 'reseller') {
    clauses.push(`(Tipe Buyer,eq,Reseller)`);
  } else if (buyerType === 'retail') {
    clauses.push(`(Tipe Buyer,isblank)`);
  }

  const lifecycle = (params.get('lifecycle') || '').trim().toLowerCase();
  if (lifecycle === 'new_buyer') {
    clauses.push(`(Total Order,eq,1)`);
  } else if (lifecycle === 'repeat_buyer') {
    clauses.push(`(Total Order,ge,2)`);
    clauses.push(`(Total Order,le,3)`);
  } else if (lifecycle === 'loyal_buyer') {
    clauses.push(`(Total Order,ge,4)`);
  }

  const frequency = (params.get('frequency') || '').trim().toLowerCase();
  if (frequency && frequency !== 'all') {
    if (frequency === '1') {
      clauses.push(`(Total Order,eq,1)`);
    } else if (frequency === '2') {
      clauses.push(`(Total Order,eq,2)`);
    } else if (frequency === '3') {
      clauses.push(`(Total Order,eq,3)`);
    } else if (frequency === '2_3') {
      clauses.push(`(Total Order,ge,2)`);
      clauses.push(`(Total Order,le,3)`);
    } else if (frequency === '4_5') {
      clauses.push(`(Total Order,ge,4)`);
      clauses.push(`(Total Order,le,5)`);
    } else if (frequency === '5_plus') {
      clauses.push(`(Total Order,ge,5)`);
    } else if (frequency === '10_plus') {
      clauses.push(`(Total Order,ge,10)`);
    } else if (frequency === 'custom') {
      const rawMin = parseInt(params.get('minOrders') || '', 10);
      const rawMax = parseInt(params.get('maxOrders') || '', 10);
      let minVal = !isNaN(rawMin) && rawMin >= 0 ? rawMin : null;
      let maxVal = !isNaN(rawMax) && rawMax >= 0 ? rawMax : null;
      if (minVal !== null && maxVal !== null && minVal > maxVal) {
        const tmp = minVal;
        minVal = maxVal;
        maxVal = tmp;
      }
      if (minVal !== null) clauses.push(`(Total Order,ge,${minVal})`);
      if (maxVal !== null) clauses.push(`(Total Order,le,${maxVal})`);
    }
  }

  const marketplace = sanitizeWhereVal(params.get('marketplace'));
  if (marketplace && marketplace !== 'all') {
    if (marketplace === '__MARKETPLACE_ONLY__') {
      clauses.push(`(Sumber Marketplace,neq,WA Commerce)`);
    } else {
      clauses.push(`(Sumber Marketplace,like,%${marketplace}%)`);
    }
  }

  const provinsi = sanitizeWhereVal(params.get('provinsi'));
  if (provinsi && provinsi !== 'all') {
    if (provinsi === '__EMPTY__') {
      clauses.push(`(Provinsi,isblank)`);
    } else {
      clauses.push(`(Provinsi,eq,${provinsi})`);
    }
  }

  const varian = sanitizeWhereVal(params.get('varian'));
  if (varian && varian !== 'all') {
    clauses.push(`(Produk Favorit,like,%${varian}%)`);
  }

  const excludeBlasted = (params.get('excludeBlasted') || '').trim().toLowerCase();
  if (excludeBlasted && excludeBlasted !== 'all') {
    if (excludeBlasted === 'never') {
      clauses.push(`(Terakhir Broadcast,isblank)`);
    } else if (excludeBlasted === 'blasted_only') {
      clauses.push(`(Terakhir Broadcast,isnotblank)`);
    } else if (excludeBlasted === '7d' || excludeBlasted === '14d' || excludeBlasted === '30d') {
      const days = parseInt(excludeBlasted, 10) || 30;
      const cutoff = new Date(Date.now() + 7 * 3600 * 1000 - days * 86400 * 1000)
        .toISOString()
        .slice(0, 10);
      clauses.push(`((Terakhir Broadcast,isblank)~or(Terakhir Broadcast,lt,${cutoff}))`);
    }
  }

  const q = sanitizeWhereVal(params.get('q'));
  if (q) {
    const isPhoneLike = /^[0-9+\s-]{4,}$/.test(q);
    if (isPhoneLike) {
      let digits = q.replace(/[^0-9]/g, '');
      if (digits.startsWith('08')) digits = '628' + digits.slice(2);
      clauses.push(`(Kontak WhatsApp,like,%${digits}%)`);
    } else {
      clauses.push(`((Nama Customer,like,%${q}%)~or(Kontak WhatsApp,like,%${q}%))`);
    }
  }

  return clauses.join('~and');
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

/**
 * Fast batch lookup of normalized phone numbers against NocoDB 348K Customer Profiling
 * Used to accurately distinguish Repeat Orders (existing DB customers) vs New Buyers.
 */
async function lookupPhonesInNocoDB(rawPhones) {
  const cfg = getNocoConfig();
  const headers = {
    'xc-token': cfg.token,
    Accept: 'application/json',
  };
  const customerUrl = `${cfg.baseUrl}/api/v2/tables/${cfg.tableId}/records`;

  const uniquePhones = Array.from(
    new Set((Array.isArray(rawPhones) ? rawPhones : []).map(normalizePhone).filter(Boolean))
  ).slice(0, 1500);

  if (uniquePhones.length === 0) {
    return { ok: true, checked: 0, matched: 0, profiles: {} };
  }

  const fields = encodeURIComponent(
    'Kontak WhatsApp,Total Order,Total Belanja Rp,Sumber Marketplace,Tahun Aktif,Order Pertama,Terakhir Belanja'
  );

  const chunks = [];
  for (let i = 0; i < uniquePhones.length; i += 50) {
    chunks.push(uniquePhones.slice(i, i + 50));
  }

  const profiles = {};
  const CONCURRENCY = 5;
  for (let i = 0; i < chunks.length; i += CONCURRENCY) {
    const batch = chunks.slice(i, i + CONCURRENCY);
    const results = await Promise.all(
      batch.map((chunk) => {
        const where = encodeURIComponent(`(Kontak WhatsApp,in,${chunk.join(',')})`);
        return fetchJson(`${customerUrl}?limit=100&where=${where}&fields=${fields}`, { headers });
      })
    );
    for (const j of results) {
      for (const row of j?.list || []) {
        const wa = normalizePhone(row['Kontak WhatsApp']);
        if (!wa) continue;
        profiles[wa] = {
          totalOrder: Number(row['Total Order'] || 0),
          totalBelanjaRp: Number(row['Total Belanja Rp'] || 0),
          sumberMarketplace: String(row['Sumber Marketplace'] || '').trim(),
          tahunAktif: String(row['Tahun Aktif'] || '').trim(),
          orderPertama: String(row['Order Pertama'] || '').trim(),
          terakhirBelanja: String(row['Terakhir Belanja'] || '').trim(),
        };
      }
    }
  }

  return {
    ok: true,
    checked: uniquePhones.length,
    matched: Object.keys(profiles).length,
    profiles,
  };
}

export default async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');

  try {
    const urlObj = new URL(req.url, 'http://localhost');
    const params = urlObj.searchParams;
    const action = (params.get('action') || '').trim().toLowerCase();

    // Action 1: Sync Status & Live Totals
    if (action === 'sync-status') {
      const status = await getWacommerceSyncStatus();
      res.statusCode = 200;
      return res.end(JSON.stringify(status));
    }

    // Action 2: Idempotent WA Commerce PAID -> NocoDB Sync
    if (action === 'sync-wacommerce') {
      const minIntervalMinutes = Math.max(
        0,
        parseInt(params.get('minIntervalMinutes') || '0', 10) || 0
      );
      const source = params.get('source') || (req.method === 'POST' ? 'manual' : 'cron');
      const result = await syncWacommercePaidToNocoDB({ minIntervalMinutes, source });
      res.statusCode = 200;
      return res.end(JSON.stringify(result));
    }

    // Action 3: Batch phone lookup for New Buyer vs Repeat Order breakdown
    if (action === 'check-phones') {
      const body = req.method === 'POST' ? await readJsonBody(req) : {};
      const phones = Array.isArray(body.phones)
        ? body.phones
        : (params.get('phones') || '').split(',').filter(Boolean);
      const result = await lookupPhonesInNocoDB(phones);
      res.statusCode = 200;
      return res.end(JSON.stringify(result));
    }

    // Default Action: Server-Side Paginated NocoDB Query
    const cfg = getNocoConfig();
    const rawLimit = parseInt(params.get('limit') || '25', 10);
    const limit = Math.min(Math.max(isNaN(rawLimit) ? 25 : rawLimit, 1), 200);
    const rawOffset = parseInt(params.get('offset') || '0', 10);
    const offset = Math.max(isNaN(rawOffset) ? 0 : rawOffset, 0);

    const allowedSorts = new Set([
      '-Total Belanja Rp',
      'Total Belanja Rp',
      '-Total Order',
      '-Terakhir Belanja',
      'Terakhir Belanja',
      'Nama Customer',
    ]);
    const requestedSort = params.get('sort') || '-Total Belanja Rp';
    const sort = allowedSorts.has(requestedSort) ? requestedSort : '-Total Belanja Rp';

    const where = buildNocoWhere(params);

    const nocoParams = new URLSearchParams();
    nocoParams.set('limit', String(limit));
    nocoParams.set('offset', String(offset));
    nocoParams.set('sort', sort);
    if (where) {
      nocoParams.set('where', where);
    }

    const targetUrl = `${cfg.baseUrl}/api/v2/tables/${cfg.tableId}/records?${nocoParams.toString()}`;
    const fetchRes = await fetch(targetUrl, {
      method: 'GET',
      headers: {
        'xc-token': cfg.token,
        Accept: 'application/json',
      },
    });

    const data = await fetchRes.text();
    res.statusCode = fetchRes.status;
    return res.end(data);
  } catch (err) {
    res.statusCode = 502;
    return res.end(
      JSON.stringify({
        ok: false,
        error: err && err.message ? err.message : 'Failed to query NocoDB Customer Profiling',
      })
    );
  }
}
