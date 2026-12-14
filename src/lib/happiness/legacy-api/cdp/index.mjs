/**
 * Unified Enterprise CDP 360° API (Sprint 1 — Slot 12/12 Vercel Hobby)
 * Benchmarked against Alibaba OneID / Dataphin & Amazon Customer Profiles
 *
 * Actions:
 *  - GET  /api/cdp?action=overview             -> Live CDP relational totals + refill radar + scent affinity
 *  - GET  /api/cdp?action=profile&phone=628... -> Full Customer 360° Unified Profile (OneID, RFM, Orders, Items, Identities)
 *  - POST /api/cdp?action=sync                 -> Idempotent incremental sync of WA Commerce PAID orders -> CDP tables
 */

const DEFAULT_NOCODB_URL =
  'http://my-first-project-nocodb-084edc-103-253-245-232.sslip.io';
const DEFAULT_NOCODB_TOKEN = '';
const DEFAULT_PUSAT_SUPABASE_URL = 'https://pmulgfhxpqlsdkqhzhbh.supabase.co';
const DEFAULT_PUSAT_SUPABASE_KEY = '';

const TABLE_IDS = {
  customers: 'ma8elfbmdrdk1nd',
  orders: 'mfn2hwjrudczpik',
  items: 'mv1rl6bpfagjf39',
  identities: 'mxxiommvb19w38a',
  interactions: 'mp8j99s1vy0o89j',
};

const STANDARD_PROVINCES = [
  'DKI JAKARTA', 'JAWA BARAT', 'BANTEN', 'JAWA TENGAH', 'DI YOGYAKARTA', 'JAWA TIMUR', 'BALI',
  'SUMATERA UTARA', 'SUMATERA BARAT', 'SUMATERA SELATAN', 'KEPULAUAN RIAU', 'RIAU', 'JAMBI',
  'BENGKULU', 'LAMPUNG', 'KEPULAUAN BANGKA BELITUNG', 'ACEH',
  'KALIMANTAN BARAT', 'KALIMANTAN TENGAH', 'KALIMANTAN SELATAN', 'KALIMANTAN TIMUR', 'KALIMANTAN UTARA',
  'SULAWESI UTARA', 'SULAWESI TENGAH', 'SULAWESI SELATAN', 'SULAWESI TENGGARA', 'SULAWESI BARAT', 'GORONTALO',
  'NUSA TENGGARA BARAT', 'NUSA TENGGARA TIMUR', 'MALUKU UTARA', 'MALUKU',
  'PAPUA BARAT DAYA', 'PAPUA BARAT', 'PAPUA SELATAN', 'PAPUA TENGAH', 'PAPUA PEGUNUNGAN', 'PAPUA',
];

function getCfg() {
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
    crmApiKey: process.env.VITE_CRM_API_KEY || process.env.CRM_API_KEY || '',
  };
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

function toWibDate(rawVal) {
  let ms = NaN;
  if (typeof rawVal === 'number') {
    ms = rawVal > 1e12 ? rawVal : rawVal * 1000;
  } else if (rawVal) {
    const num = Number(rawVal);
    if (!isNaN(num) && num > 1e9) {
      ms = num > 1e12 ? num : num * 1000;
    } else {
      ms = Date.parse(String(rawVal));
    }
  }
  if (isNaN(ms)) ms = Date.now();
  return {
    iso: new Date(ms).toISOString(),
    dateStr: new Date(ms + 7 * 60 * 60 * 1000).toISOString().slice(0, 10),
    ms,
  };
}

function parseFragranceMeta(sku, name) {
  const text = `${sku || ''} ${name || ''}`.toUpperCase();
  let sizeMl = 0;
  const mlMatch =
    text.match(/(\d{1,3})\s*ML\b/) ||
    text.match(/-(100|60|50|35|30|15|10|5)-/);
  if (mlMatch) sizeMl = parseInt(mlMatch[1], 10) || 0;

  let scentFamily = 'Signature Blend';
  if (/RDIF|DIFFUSER/.test(text)) scentFamily = 'Home Fragrance';
  else if (/925|ARI/.test(text)) scentFamily = 'Fresh & Aromatic';
  else if (/DOMW|STAY|CRUSH|FLORAL/.test(text)) scentFamily = 'Floral & Powdery';
  else if (/DOM|ELITE|WOODY/.test(text)) scentFamily = 'Woody & Masculine';
  else if (/SIDE|HRNY|H12NY|SWEET/.test(text)) scentFamily = 'Sweet & Sensual';
  else if (/PRO-PLAYER|PRO\b|SPORT/.test(text)) scentFamily = 'Fresh & Sporty';
  else if (/505|TKYO|TOKYO|WG|PLCE|PLACE/.test(text)) scentFamily = 'Warm & Oriental';

  return { sizeMl, scentFamily };
}

function estimateRefillDate(orderMs, items) {
  let maxDays = 50;
  let totalPerfumeBottles = 0;
  for (const it of items) {
    const qty = Math.max(1, it.Qty || 1);
    const ml = it.SizeMl || 35;
    let base = 50;
    if (ml <= 10) base = 15;
    else if (ml <= 35) base = 45;
    else if (ml <= 50) base = 65;
    else if (ml <= 60) base = 75;
    else base = 110;
    if (base > maxDays) maxDays = base;
    totalPerfumeBottles += qty;
  }
  const extraFactor = totalPerfumeBottles > 1 ? Math.min(2.2, 1 + (totalPerfumeBottles - 1) * 0.45) : 1;
  const days = Math.round(maxDays * extraFactor);
  const refillMs = orderMs + days * 24 * 60 * 60 * 1000;
  return new Date(refillMs + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function computeRfmProfile({
  totalOrder,
  totalQty,
  totalBelanjaRp,
  lastOrderDate,
  activeYears,
  favoriteProduct,
  scentFamily,
  isReseller,
  maxSingleOrderQty,
}) {
  const nowMs = Date.now();
  const parsedLast = Date.parse(lastOrderDate || '');
  const recencyDays = isNaN(parsedLast)
    ? 365
    : Math.max(0, Math.floor((nowMs - parsedLast) / (24 * 60 * 60 * 1000)));
  const freq = Math.max(0, Number(totalOrder) || 0);
  const qty = Math.max(0, Number(totalQty) || 0);
  const monetary = Math.max(0, Number(totalBelanjaRp) || 0);
  const aov = freq > 0 ? Math.round(monetary / freq) : 0;
  const avgQtyPerOrder = freq > 0 ? Number((qty / freq).toFixed(1)) : 0;

  const rScore =
    recencyDays <= 30 ? 5 : recencyDays <= 60 ? 4 : recencyDays <= 120 ? 3 : recencyDays <= 240 ? 2 : 1;
  const fScore = freq >= 5 ? 5 : freq >= 3 ? 4 : freq === 2 ? 3 : freq === 1 ? 2 : 1;
  const mScore =
    monetary >= 3000000 ? 5 : monetary >= 1500000 ? 4 : monetary >= 600000 ? 3 : monetary >= 250000 ? 2 : 1;
  const healthScore = Math.round(((rScore * 0.4 + fScore * 0.3 + mScore * 0.3) / 5) * 100);

  // 4 Orthogonal Customer Status Dimensions
  const buyerType = isReseller ? 'B2B Reseller' : 'B2C Retail';
  const multiYear = String(activeYears || '').includes(',');
  const lifecycle =
    freq >= 4 || multiYear ? 'Loyal' : freq >= 2 ? 'Repeat Buyer' : 'New Buyer';
  const spendTier =
    monetary >= 5000000
      ? 'Top Spender'
      : monetary >= 3000000
      ? 'High Spender'
      : monetary >= 1000000
      ? 'Mid Spender'
      : 'Regular';
  const activityStatus =
    recencyDays <= 60
      ? 'Aktif'
      : recencyDays <= 120
      ? 'Warm'
      : recencyDays <= 240
      ? 'At-Risk'
      : 'Dormant';

  // Smart combined Persona Label
  let personaLabel = `${lifecycle} · ${spendTier}`;
  if (isReseller) {
    if (freq <= 1) personaLabel = `New Reseller · ${spendTier}`;
    else if (freq >= 4 || monetary >= 5000000) personaLabel = `Key Account Reseller · ${spendTier}`;
    else personaLabel = `Active Reseller · ${spendTier}`;
  } else if (spendTier === 'Top Spender' || spendTier === 'High Spender') {
    personaLabel = activityStatus === 'At-Risk' || activityStatus === 'Dormant'
      ? `At-Risk VIP Retail`
      : `VIP Retail · ${lifecycle}`;
  }

  let segment = 'Hibernating';
  let segmentBadge = 'amber';
  let nextBestAction = 'Kirim promo Welcome Back + subsidi ongkir untuk reaktivasi belanja.';

  if (isReseller) {
    segment = freq <= 1 ? 'New Reseller' : recencyDays <= 90 ? 'Active Reseller' : 'At-Risk Reseller';
    segmentBadge = freq <= 1 ? 'sky' : recencyDays <= 90 ? 'emerald' : 'rose';
    nextBestAction =
      freq <= 1
        ? `Onboarding jalur Reseller Resmi! Kirim pricelist grosir, tier diskon kulakan (≥15 pcs), & katalog best-seller.`
        : `Tawarkan paket restock grosir varian fast-moving (${favoriteProduct || scentFamily || 'best-seller'}) dengan margin khusus Reseller.`;
  } else if (monetary >= 3000000 || (freq >= 3 && recencyDays <= 60)) {
    segment = 'Champions';
    segmentBadge = 'emerald';
    nextBestAction = 'Berikan layanan VIP Concierge CS Tri & akses prioritas bundling edisi terbatas.';
  } else if (freq >= 2 && recencyDays <= 120) {
    segment = 'Loyal Enthusiasts';
    segmentBadge = 'sky';
    nextBestAction = `Tawarkan cross-selling varian pelengkap dari keluarga aroma ${scentFamily || 'favoritnya'}.`;
  } else if (freq === 1 && recencyDays <= 60) {
    segment = 'New Buyers';
    segmentBadge = 'teal';
    nextBestAction = 'Kirim edukasi pemakaian parfum & voucher repeat order khusus sebelum hari ke-45.';
  } else if (freq >= 2 && recencyDays > 120 && recencyDays <= 270) {
    segment = 'At-Risk';
    segmentBadge = 'rose';
    nextBestAction = `Segera kirim pengingat isi ulang personal untuk varian ${favoriteProduct || 'favoritnya'} sebelum churn.`;
  } else if (recencyDays > 365) {
    segment = 'Churned';
    segmentBadge = 'slate';
    nextBestAction = 'Masukkan ke audiens Flash Sale musiman berbiaya rendah untuk aktivasi ulang.';
  }

  return {
    recencyDays,
    frequency: freq,
    monetary,
    aov,
    avgQtyPerOrder,
    maxSingleOrderQty: maxSingleOrderQty || 0,
    rScore,
    fScore,
    mScore,
    healthScore,
    segment,
    segmentBadge,
    nextBestAction,
    statusMatrix: {
      buyerType,
      isReseller: Boolean(isReseller),
      lifecycle,
      spendTier,
      activityStatus,
      personaLabel,
    },
  };
}

async function fetchJson(url, opts = {}) {
  const r = await fetch(url, opts);
  if (!r.ok) {
    const txt = await r.text();
    throw new Error(`HTTP ${r.status}: ${txt.slice(0, 180)}`);
  }
  return r.json();
}

async function handleOverview(cfg, headers) {
  const base = `${cfg.baseUrl}/api/v2/tables`;
  const todayWib = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const plus14Wib = new Date(Date.now() + (14 * 24 + 7) * 60 * 60 * 1000).toISOString().slice(0, 10);
  const minus14Wib = new Date(Date.now() + (-14 * 24 + 7) * 60 * 60 * 1000).toISOString().slice(0, 10);

  const refillWhere = encodeURIComponent(
    `(PredictedRefillDate,ge,${minus14Wib})~and(PredictedRefillDate,le,${plus14Wib})`
  );

  const pct = (part, whole) =>
    whole > 0 ? Number(((part / whole) * 100).toFixed(2)) : 0;

  const [
    custRes,
    ordRes,
    itemRes,
    idRes,
    intRes,
    refillRes,
    topRes,
    highRes,
    midRes,
    resellerRes,
    newBuyerRes,
    resellerNewRes,
    resellerTopRes,
  ] = await Promise.all([
    fetchJson(`${base}/${TABLE_IDS.customers}/records?limit=1&fields=Id`, { headers }),
    fetchJson(`${base}/${TABLE_IDS.orders}/records?limit=1&fields=Id`, { headers }),
    fetchJson(`${base}/${TABLE_IDS.items}/records?limit=1&fields=Id`, { headers }),
    fetchJson(`${base}/${TABLE_IDS.identities}/records?limit=1&fields=Id`, { headers }),
    fetchJson(`${base}/${TABLE_IDS.interactions}/records?limit=1&fields=Id`, { headers }),
    fetchJson(
      `${base}/${TABLE_IDS.orders}/records?limit=12&sort=-OrderDate&where=${refillWhere}&fields=OrderId,OneId,CustomerPhone,CustomerName,OrderDate,TotalAmountRp,ItemsSummary,PredictedRefillDate,ShippingProvince`,
      { headers }
    ),
    fetchJson(
      `${base}/${TABLE_IDS.customers}/records?limit=1&fields=Id&where=${encodeURIComponent('(Total Belanja Rp,ge,5000000)')}`,
      { headers }
    ),
    fetchJson(
      `${base}/${TABLE_IDS.customers}/records?limit=1&fields=Id&where=${encodeURIComponent('(Total Belanja Rp,ge,3000000)~and(Total Belanja Rp,lt,5000000)')}`,
      { headers }
    ),
    fetchJson(
      `${base}/${TABLE_IDS.customers}/records?limit=1&fields=Id&where=${encodeURIComponent('(Total Belanja Rp,ge,1000000)~and(Total Belanja Rp,lt,3000000)')}`,
      { headers }
    ),
    fetchJson(
      `${base}/${TABLE_IDS.customers}/records?limit=1&fields=Id&where=${encodeURIComponent('(Tipe Buyer,eq,Reseller)')}`,
      { headers }
    ),
    fetchJson(
      `${base}/${TABLE_IDS.customers}/records?limit=1&fields=Id&where=${encodeURIComponent('(Total Order,eq,1)')}`,
      { headers }
    ),
    fetchJson(
      `${base}/${TABLE_IDS.customers}/records?limit=1&fields=Id&where=${encodeURIComponent('(Tipe Buyer,eq,Reseller)~and(Total Order,eq,1)')}`,
      { headers }
    ),
    fetchJson(
      `${base}/${TABLE_IDS.customers}/records?limit=1&fields=Id&where=${encodeURIComponent('(Tipe Buyer,eq,Reseller)~and(Total Belanja Rp,ge,5000000)')}`,
      { headers }
    ),
  ]);

  const total = Number(custRes?.pageInfo?.totalRows || 0);
  const topCount = Number(topRes?.pageInfo?.totalRows || 0);
  const highCount = Number(highRes?.pageInfo?.totalRows || 0);
  const midCount = Number(midRes?.pageInfo?.totalRows || 0);
  const regularCount = Math.max(0, total - topCount - highCount - midCount);
  const resellerCount = Number(resellerRes?.pageInfo?.totalRows || 0);
  const retailCount = Math.max(0, total - resellerCount);
  const newBuyerCount = Number(newBuyerRes?.pageInfo?.totalRows || 0);
  const repeatBuyerCount = Math.max(0, total - newBuyerCount);
  const resellerNewBuyerCount = Number(resellerNewRes?.pageInfo?.totalRows || 0);
  const resellerTopSpenderCount = Number(resellerTopRes?.pageInfo?.totalRows || 0);

  return {
    ok: true,
    todayWib,
    tables: TABLE_IDS,
    counts: {
      goldenRecords: total,
      itemizedOrders: Number(ordRes?.pageInfo?.totalRows || 0),
      skuOrderItems: Number(itemRes?.pageInfo?.totalRows || 0),
      resolvedIdentities: Number(idRes?.pageInfo?.totalRows || 0),
      interactionsLogged: Number(intRes?.pageInfo?.totalRows || 0),
      refillRadarCount: Number(refillRes?.pageInfo?.totalRows || 0),
    },
    spenderBreakdown: {
      top: { count: topCount, pct: pct(topCount, total) },
      high: { count: highCount, pct: pct(highCount, total) },
      mid: { count: midCount, pct: pct(midCount, total) },
      regular: { count: regularCount, pct: pct(regularCount, total) },
    },
    buyerTypeBreakdown: {
      reseller: { count: resellerCount, pct: pct(resellerCount, total) },
      retail: { count: retailCount, pct: pct(retailCount, total) },
      resellerNewBuyer: resellerNewBuyerCount,
      resellerTopSpender: resellerTopSpenderCount,
    },
    lifecycleBreakdown: {
      newBuyer: { count: newBuyerCount, pct: pct(newBuyerCount, total) },
      repeatBuyer: { count: repeatBuyerCount, pct: pct(repeatBuyerCount, total) },
    },
    refillRadarSample: refillRes?.list || [],
  };
}

async function handleProfile(cfg, headers, rawPhone) {
  const phone = normalizePhone(rawPhone);
  if (!phone) {
    return { statusCode: 400, body: { ok: false, error: 'Nomor WhatsApp tidak valid.' } };
  }

  const base = `${cfg.baseUrl}/api/v2/tables`;
  const oneId = `SCP-${phone}`;

  const [custRes, ordRes, itemRes, idRes, intRes] = await Promise.all([
    fetchJson(
      `${base}/${TABLE_IDS.customers}/records?limit=1&where=${encodeURIComponent(`(Kontak WhatsApp,eq,${phone})`)}`,
      { headers }
    ),
    fetchJson(
      `${base}/${TABLE_IDS.orders}/records?limit=50&sort=-OrderDate&where=${encodeURIComponent(`(CustomerPhone,eq,${phone})`)}`,
      { headers }
    ),
    fetchJson(
      `${base}/${TABLE_IDS.items}/records?limit=100&sort=-OrderDate&where=${encodeURIComponent(`(CustomerPhone,eq,${phone})`)}`,
      { headers }
    ),
    fetchJson(
      `${base}/${TABLE_IDS.identities}/records?limit=25&where=${encodeURIComponent(`(PrimaryPhone,eq,${phone})`)}`,
      { headers }
    ),
    fetchJson(
      `${base}/${TABLE_IDS.interactions}/records?limit=30&sort=-OccurredAt&where=${encodeURIComponent(`(CustomerPhone,eq,${phone})`)}`,
      { headers }
    ),
  ]);

  const master = (custRes?.list || [])[0] || null;
  const baseOrders = ordRes?.list || [];
  const baseItems = itemRes?.list || [];
  const rawIdentities = idRes?.list || [];
  const identities = rawIdentities.filter(
    (n) => !String(n?.IdentityType || '').startsWith('HIST_')
  );
  const histChannelRows = rawIdentities.filter((n) =>
    String(n?.IdentityType || '').startsWith('HIST_')
  );
  const interactions = intRes?.list || [];

  // Unpack itemized 2022-2025 historical orders stored in HIST_* identity rows
  const histOrders = [];
  const histItems = [];
  const existingOrderIds = new Set(baseOrders.map((o) => String(o.OrderId || '')));
  for (const r of histChannelRows) {
    let parsed = {};
    try {
      parsed = JSON.parse(r.IdentityValue || '{}');
    } catch {
      parsed = {};
    }
    const rawType = String(r.IdentityType || '').replace(/^HIST_/, '');
    const fallbackName =
      rawType === 'TIKTOK'
        ? 'TikTok Shop'
        : rawType === 'SHOPEE'
        ? 'Shopee'
        : rawType.charAt(0) + rawType.slice(1).toLowerCase();
    const chName = String(r.DisplayName || fallbackName).trim();
    const rawOrdList = Array.isArray(parsed.orders) ? parsed.orders : [];
    for (const entry of rawOrdList) {
      if (!Array.isArray(entry)) continue;
      const [ordId, ordDate, ordRp, rawOrdItems] = entry;
      const oid = String(ordId || '').trim();
      if (!oid || existingOrderIds.has(oid)) continue;
      existingOrderIds.add(oid);

      const itemList = Array.isArray(rawOrdItems) ? rawOrdItems : [];
      const builtItems = itemList.map((it, idx) => {
        const prodName = String((Array.isArray(it) ? it[0] : '') || 'Produk Scentplus').trim();
        const qty = Math.max(1, Number(Array.isArray(it) ? it[1] : 1) || 1);
        const price = Number(Array.isArray(it) ? it[2] : 0) || 0;
        const meta = parseFragranceMeta(prodName, prodName);
        return {
          ItemKey: `HIST:${oid}:${idx}`,
          OrderId: oid,
          OneId: oneId,
          CustomerPhone: phone,
          OrderDate: String(ordDate || ''),
          Channel: chName,
          SkuCode: prodName,
          ProductName: prodName,
          SizeMl: meta.sizeMl,
          ScentFamily: meta.scentFamily,
          Qty: qty,
          UnitPriceRp: price,
          SubtotalRp: price,
        };
      });
      histItems.push(...builtItems);
      histOrders.push({
        OrderId: oid,
        OneId: oneId,
        CustomerPhone: phone,
        CustomerName: String(master?.['Nama Customer'] || '').trim(),
        Channel: chName,
        OrderDate: String(ordDate || ''),
        OrderTimestamp: String(ordDate || ''),
        TotalAmountRp: Number(ordRp) || 0,
        DiscountRp: 0,
        TotalQty: builtItems.reduce((s, it) => s + it.Qty, 0) || 1,
        PaymentStatus: 'PAID',
        ShippingProvince: String(master?.['Provinsi'] || '').trim(),
        ShippingCity: '',
        ItemsSummary: builtItems.map((it) => `${it.Qty}x ${it.ProductName}`).join(', '),
        HandledBy: 'Arsip 2022–2025',
        CampaignName: '',
        PredictedRefillDate: '',
      });
    }
  }

  const orders = [...baseOrders, ...histOrders].sort((a, b) =>
    String(b.OrderDate || '').localeCompare(String(a.OrderDate || ''))
  );
  const items = [...baseItems, ...histItems];

  // Derive channels from master + itemized orders
  const channelSet = new Set();
  String(master?.['Sumber Marketplace'] || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .forEach((c) => channelSet.add(c));
  orders.forEach((o) => {
    if (o.Channel) channelSet.add(String(o.Channel).trim());
  });

  // Derive fragrance affinity & predicted refill date
  const familyCounts = new Map();
  items.forEach((it) => {
    const fam = it.ScentFamily || 'Signature Blend';
    familyCounts.set(fam, (familyCounts.get(fam) || 0) + Math.max(1, Number(it.Qty) || 1));
  });
  let topScentFamily = '';
  let topFamQty = 0;
  for (const [fam, qty] of familyCounts.entries()) {
    if (qty > topFamQty) {
      topFamQty = qty;
      topScentFamily = fam;
    }
  }
  if (!topScentFamily && master?.['Produk Favorit']) {
    topScentFamily = parseFragranceMeta(master['Produk Favorit'], master['Produk Favorit']).scentFamily;
  }

  const rawTotalOrder = Number(master?.['Total Order'] || orders.length || 0);
  const rawTotalQty = Number(master?.['Total Qty'] || 0);
  const rawTotalBelanjaRp = Number(master?.['Total Belanja Rp'] || 0);
  const detailedQtyCheck = orders.reduce((s, o) => s + (Number(o.TotalQty) || 0), 0);
  const detailedSpendCheck = orders.reduce((s, o) => s + (Number(o.TotalAmountRp) || 0), 0);
  const hasCompleteItemizedData =
    histOrders.length > 0 && rawTotalQty > 0 && rawTotalQty <= detailedQtyCheck;

  const totalOrder = hasCompleteItemizedData ? orders.length : rawTotalOrder;
  const totalQty = hasCompleteItemizedData ? detailedQtyCheck : rawTotalQty;
  const totalBelanjaRp =
    hasCompleteItemizedData && detailedSpendCheck > 0
      ? detailedSpendCheck
      : rawTotalBelanjaRp;
  const lastOrderDate =
    orders[0]?.OrderDate || String(master?.['Terakhir Belanja'] || '').trim();
  const firstOrderDate =
    String(master?.['Order Pertama'] || '').trim() ||
    (orders.length > 0 ? orders[orders.length - 1].OrderDate : '');

  const predictedRefillDate =
    orders[0]?.PredictedRefillDate ||
    (lastOrderDate && !isNaN(Date.parse(lastOrderDate))
      ? estimateRefillDate(Date.parse(lastOrderDate), [{ Qty: 1, SizeMl: 35 }])
      : '');

  const maxSingleOrderQty = orders.reduce(
    (mx, o) => Math.max(mx, Number(o.TotalQty) || 0),
    0
  );
  // Reseller auto-detection dijeda sampai hasil meeting kriteria Reseller disepakati
  const isReseller =
    String(master?.['Tipe Buyer'] || '').trim().toLowerCase() === 'reseller';

  const rfm = computeRfmProfile({
    totalOrder,
    totalQty,
    totalBelanjaRp,
    lastOrderDate,
    activeYears: String(master?.['Tahun Aktif'] || '').trim(),
    favoriteProduct: master?.['Produk Favorit'] || items[0]?.ProductName || '',
    scentFamily: topScentFamily,
    isReseller,
    maxSingleOrderQty,
  });

  // Synthesize identity graph nodes (stored + derived from master channels)
  const identityNodes = [...identities];
  const existingTypes = new Set(identityNodes.map((n) => `${n.IdentityType}:${n.IdentityValue}`));
  if (!existingTypes.has(`WHATSAPP:${phone}`)) {
    identityNodes.unshift({
      IdentityKey: `WHATSAPP:${phone}`,
      OneId: oneId,
      PrimaryPhone: phone,
      IdentityType: 'WHATSAPP',
      IdentityValue: phone,
      DisplayName: master?.['Nama Customer'] || orders[0]?.CustomerName || phone,
      ConfidenceScore: 100,
      FirstSeenAt: firstOrderDate,
      LastSeenAt: lastOrderDate,
    });
  }
  for (const ch of channelSet) {
    const t = ch.toUpperCase().replace(/\s+/g, '_');
    const k = `${t}:${phone}`;
    if (!existingTypes.has(k)) {
      identityNodes.push({
        IdentityKey: k,
        OneId: oneId,
        PrimaryPhone: phone,
        IdentityType: t,
        IdentityValue: ch,
        DisplayName: master?.['Nama Customer'] || phone,
        ConfidenceScore: 95,
        FirstSeenAt: firstOrderDate,
        LastSeenAt: lastOrderDate,
      });
    }
  }

  const detailedOrdersCount = orders.length;
  const detailedQty = orders.reduce((s, o) => s + (Number(o.TotalQty) || 0), 0);
  const detailedSpendRp = orders.reduce((s, o) => s + (Number(o.TotalAmountRp) || 0), 0);
  const histOrderCount = Math.max(0, totalOrder - detailedOrdersCount);
  const histChannels = Array.from(channelSet).filter(
    (c) => c.toLowerCase() !== 'wa commerce'
  );
  const histYears = String(master?.['Tahun Aktif'] || '')
    .split(',')
    .map((s) => s.trim())
    .filter((y) => y && y !== '2026');

  const channelBreakdown = histChannelRows
    .map((r) => {
      let parsed = {};
      try {
        parsed = JSON.parse(r.IdentityValue || '{}');
      } catch {
        parsed = {};
      }
      const rawType = String(r.IdentityType || '').replace(/^HIST_/, '');
      const fallbackName =
        rawType === 'TIKTOK'
          ? 'TikTok Shop'
          : rawType === 'SHOPEE'
          ? 'Shopee'
          : rawType.charAt(0) + rawType.slice(1).toLowerCase();
      return {
        channel: String(r.DisplayName || fallbackName).trim(),
        orderCount: Number(parsed.o) || 0,
        qty: Number(parsed.q) || 0,
        totalBelanjaRp: Number(parsed.r) || 0,
        firstOrderDate: String(r.FirstSeenAt || ''),
        lastOrderDate: String(r.LastSeenAt || ''),
        favoriteProduct: String(parsed.p || ''),
      };
    })
    .filter((b) => b.orderCount > 0 || b.qty > 0)
    .sort((a, b) => b.orderCount - a.orderCount);

  if (histOrderCount > 0 && channelBreakdown.length === 0 && histChannels.length === 1) {
    channelBreakdown.push({
      channel: histChannels[0].toLowerCase().includes('tiktok') ? 'TikTok Shop' : histChannels[0],
      orderCount: histOrderCount,
      qty: Math.max(0, totalQty - detailedQty),
      totalBelanjaRp: Math.max(0, totalBelanjaRp - detailedSpendRp),
      firstOrderDate,
      lastOrderDate: '',
      favoriteProduct: String(master?.['Produk Favorit'] || '').trim(),
    });
  }

  const historicalSummary =
    histOrders.length === 0 && histOrderCount > 0
      ? {
          orderCount: histOrderCount,
          qty: Math.max(0, totalQty - detailedQty),
          totalBelanjaRp: Math.max(0, totalBelanjaRp - detailedSpendRp),
          channels: histChannels.length > 0 ? histChannels : Array.from(channelSet),
          years:
            histYears.length > 0
              ? histYears
              : String(master?.['Tahun Aktif'] || '')
                  .split(',')
                  .map((s) => s.trim())
                  .filter(Boolean),
          firstOrderDate,
          favoriteProduct: String(master?.['Produk Favorit'] || '').trim(),
          channelBreakdown,
        }
      : null;

  return {
    statusCode: 200,
    body: {
      ok: true,
      profile: {
        oneId,
        phone,
        name: String(master?.['Nama Customer'] || orders[0]?.CustomerName || `Customer ${phone.slice(-4)}`).trim(),
        province: String(master?.['Provinsi'] || orders[0]?.ShippingProvince || '').trim(),
        city: String(orders[0]?.ShippingCity || '').trim(),
        activeYears: String(master?.['Tahun Aktif'] || '').trim(),
        firstOrderDate,
        lastOrderDate,
        totalOrder,
        totalQty,
        totalBelanjaRp,
        favoriteProduct: String(master?.['Produk Favorit'] || items[0]?.ProductName || '').trim(),
        topScentFamily: topScentFamily || 'Signature Blend',
        scentBreakdown: Array.from(familyCounts.entries())
          .map(([family, qty]) => ({ family, qty }))
          .sort((a, b) => b.qty - a.qty),
        channels: Array.from(channelSet),
        predictedRefillDate,
        rfm,
        identities: identityNodes,
        orders,
        items,
        interactions,
        historicalSummary,
      },
    },
  };
}

async function handleIncrementalSync(cfg, headers) {
  if (!cfg.crmApiKey) {
    return { statusCode: 500, body: { ok: false, error: 'VITE_CRM_API_KEY belum dikonfigurasi.' } };
  }
  const base = `${cfg.baseUrl}/api/v2/tables`;

  // Fetch latest WA Commerce orders & most recent 1000 CDP OrderIds for fast delta check
  const [waJson, ordJson] = await Promise.all([
    fetchJson('https://dashboard.wacommerce.id/api/public/v1/orders', {
      headers: { Authorization: `Bearer ${cfg.crmApiKey}`, Accept: 'application/json' },
    }),
    fetchJson(
      `${base}/${TABLE_IDS.orders}/records?limit=1000&sort=-Id&fields=OrderId`,
      { headers }
    ),
  ]);

  const existingIds = new Set((ordJson?.list || []).map((r) => String(r.OrderId || '')));
  const allOrders = Array.isArray(waJson?.data) ? waJson.data : [];
  const newPaid = allOrders.filter(
    (o) =>
      o &&
      o.id &&
      String(o.payment?.status || '').toUpperCase() === 'PAID' &&
      !existingIds.has(String(o.id).trim())
  );

  // Double-check against NocoDB in case > 1000 orders exist
  const toProcess = [];
  if (newPaid.length > 0 && newPaid.length <= 200) {
    for (let i = 0; i < newPaid.length; i += 40) {
      const chunk = newPaid.slice(i, i + 40);
      const ids = chunk.map((o) => String(o.id).trim()).join(',');
      const chk = await fetchJson(
        `${base}/${TABLE_IDS.orders}/records?limit=100&where=${encodeURIComponent(`(OrderId,in,${ids})`)}&fields=OrderId`,
        { headers }
      );
      const found = new Set((chk?.list || []).map((r) => String(r.OrderId || '')));
      for (const o of chunk) {
        if (!found.has(String(o.id).trim())) toProcess.push(o);
      }
    }
  }

  const orderRows = [];
  const itemRows = [];

  for (const o of toProcess.slice(0, 60)) {
    const orderId = String(o.id).trim();
    const phone = normalizePhone(o.customer?.phone || o.shipping?.phone || o.waId);
    if (!phone) continue;
    const oneId = `SCP-${phone}`;
    const customerName =
      String(o.customer?.name || o.shipping?.fullName || '').trim().slice(0, 120) ||
      `Customer ${phone.slice(-4)}`;
    const dt = toWibDate(o.payment?.paidAt || o.createdAt);
    const prov = normalizeProvince(o.shipping?.province);
    const city = String(o.shipping?.city || '').trim().slice(0, 80);
    const totalRp = Math.max(0, Math.round(Number(o.summary?.totalPayment || 0)));
    const discountRp = Math.max(0, Math.round(Number(o.summary?.discount || 0)));
    const handledBy = String(o.handledBy?.name || '').trim().slice(0, 60);
    const campaignName = String(
      o.attribution?.campaignName || o.attribution?.source || o.source || ''
    ).trim().slice(0, 100);

    const rawItems = Array.isArray(o.items) ? o.items : [];
    const parsedItems = [];
    let totalQty = 0;

    rawItems.forEach((it, idx) => {
      const qty = Math.max(1, parseInt(String(it?.quantity || 1), 10) || 1);
      totalQty += qty;
      const sku = String(it?.sku || '').trim().slice(0, 80);
      const prodName = String(it?.name || sku || 'Scentplus Product').trim().slice(0, 140);
      const unitPrice = Math.max(0, Math.round(Number(it?.unitPrice ?? it?.price ?? 0)));
      const { sizeMl, scentFamily } = parseFragranceMeta(sku, prodName);
      const row = {
        ItemKey: `${orderId}#${idx + 1}`,
        OrderId: orderId,
        OneId: oneId,
        CustomerPhone: phone,
        OrderDate: dt.dateStr,
        Channel: 'WA Commerce',
        SkuCode: sku,
        ProductName: prodName,
        SizeMl: sizeMl,
        ScentFamily: scentFamily,
        Qty: qty,
        UnitPriceRp: unitPrice,
        SubtotalRp: unitPrice * qty,
      };
      parsedItems.push(row);
      itemRows.push(row);
    });

    if (totalQty === 0) totalQty = 1;
    orderRows.push({
      OrderId: orderId,
      OneId: oneId,
      CustomerPhone: phone,
      CustomerName: customerName,
      Channel: 'WA Commerce',
      OrderDate: dt.dateStr,
      OrderTimestamp: dt.iso,
      TotalAmountRp: totalRp,
      DiscountRp: discountRp,
      TotalQty: totalQty,
      PaymentStatus: 'PAID',
      ShippingProvince: prov,
      ShippingCity: city,
      ItemsSummary: parsedItems.map((it) => `${it.Qty}x ${it.ProductName || it.SkuCode}`).join(', ').slice(0, 500),
      HandledBy: handledBy,
      CampaignName: campaignName,
      PredictedRefillDate: estimateRefillDate(dt.ms, parsedItems),
    });
  }

  if (orderRows.length > 0) {
    await fetchJson(`${base}/${TABLE_IDS.orders}/records`, {
      method: 'POST',
      headers,
      body: JSON.stringify(orderRows),
    });
  }
  if (itemRows.length > 0) {
    await fetchJson(`${base}/${TABLE_IDS.items}/records`, {
      method: 'POST',
      headers,
      body: JSON.stringify(itemRows),
    });
  }

  return {
    statusCode: 200,
    body: {
      ok: true,
      syncedOrders: orderRows.length,
      syncedItems: itemRows.length,
      syncedAt: new Date().toISOString(),
    },
  };
}

async function handleRefillRadar(cfg, headers, urlObj) {
  const base = `${cfg.baseUrl}/api/v2/tables`;
  const rawLimit = parseInt(urlObj.searchParams.get('limit') || '25', 10);
  const limit = Math.min(Math.max(isNaN(rawLimit) ? 25 : rawLimit, 1), 200);
  const rawOffset = parseInt(urlObj.searchParams.get('offset') || '0', 10);
  const offset = Math.max(isNaN(rawOffset) ? 0 : rawOffset, 0);

  const windowType = (urlObj.searchParams.get('window') || 'all').trim().toLowerCase();
  const todayWib = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const yesterdayWib = new Date(Date.now() + (-1 * 24 + 7) * 60 * 60 * 1000).toISOString().slice(0, 10);
  const plus14Wib = new Date(Date.now() + (14 * 24 + 7) * 60 * 60 * 1000).toISOString().slice(0, 10);
  const minus14Wib = new Date(Date.now() + (-14 * 24 + 7) * 60 * 60 * 1000).toISOString().slice(0, 10);

  const clauses = [];
  if (windowType === 'upcoming') {
    clauses.push(`(PredictedRefillDate,ge,${todayWib})`);
    clauses.push(`(PredictedRefillDate,le,${plus14Wib})`);
  } else if (windowType === 'overdue') {
    clauses.push(`(PredictedRefillDate,ge,${minus14Wib})`);
    clauses.push(`(PredictedRefillDate,le,${yesterdayWib})`);
  } else {
    clauses.push(`(PredictedRefillDate,ge,${minus14Wib})`);
    clauses.push(`(PredictedRefillDate,le,${plus14Wib})`);
  }

  const rawQ = String(urlObj.searchParams.get('q') || '')
    .replace(/[(),~]/g, ' ')
    .trim();
  if (rawQ) {
    const isPhoneLike = /^[0-9+\s-]{4,}$/.test(rawQ);
    if (isPhoneLike) {
      let digits = rawQ.replace(/[^0-9]/g, '');
      if (digits.startsWith('08')) digits = '628' + digits.slice(2);
      clauses.push(`(CustomerPhone,like,%${digits}%)`);
    } else {
      clauses.push(
        `((CustomerName,like,%${rawQ}%)~or(CustomerPhone,like,%${rawQ}%)~or(ItemsSummary,like,%${rawQ}%))`
      );
    }
  }

  const allowedSorts = new Set([
    'PredictedRefillDate',
    '-PredictedRefillDate',
    '-OrderDate',
    '-TotalAmountRp',
  ]);
  const reqSort = urlObj.searchParams.get('sort') || 'PredictedRefillDate';
  const sort = allowedSorts.has(reqSort) ? reqSort : 'PredictedRefillDate';

  const qs = new URLSearchParams();
  qs.set('limit', String(limit));
  qs.set('offset', String(offset));
  qs.set('sort', sort);
  qs.set('where', clauses.join('~and'));
  qs.set(
    'fields',
    'OrderId,OneId,CustomerPhone,CustomerName,OrderDate,TotalAmountRp,TotalQty,ItemsSummary,PredictedRefillDate,ShippingProvince'
  );

  const data = await fetchJson(`${base}/${TABLE_IDS.orders}/records?${qs.toString()}`, { headers });
  const list = Array.isArray(data?.list) ? data.list : [];
  const totalRows = Number(data?.pageInfo?.totalRows ?? list.length);

  return {
    ok: true,
    todayWib,
    records: list,
    totalRows,
    isFirstPage: offset === 0,
    isLastPage: offset + list.length >= totalRows,
  };
}

function getPusatCfg() {
  return {
    url: (
      process.env.PUSAT_INTEGRASI_SUPABASE_URL || DEFAULT_PUSAT_SUPABASE_URL
    ).replace(/\/$/, ''),
    key:
      process.env.PUSAT_INTEGRASI_SUPABASE_KEY || DEFAULT_PUSAT_SUPABASE_KEY,
  };
}

function normalizeMarketplaceOrderRow(row, channel) {
  const isShopee = channel === 'shopee';
  const orderId = String(isShopee ? row.order_sn || '' : row.order_id || '').trim();
  const buyerId = String(
    isShopee ? row.buyer_username || '' : row.buyer_uid || row.raw?.user_id || ''
  ).trim();
  const oneId = buyerId ? `${isShopee ? 'SHP' : 'TTK'}-${buyerId}` : `${isShopee ? 'SHP' : 'TTK'}-ANON`;
  const rawItems = Array.isArray(row.items) ? row.items : [];
  const items = rawItems.map((it) => {
    const sku = String(it?.sku || '').trim();
    const name = String(it?.name || sku || 'Produk Scentplus').trim();
    const variation = String(it?.variation || '').trim();
    const meta = parseFragranceMeta(sku, `${name} ${variation}`);
    return {
      sku,
      name,
      variation,
      qty: Math.max(1, Number(it?.qty) || 1),
      price: Number(it?.price) || 0,
      sizeMl: meta.sizeMl,
      scentFamily: meta.scentFamily,
    };
  });
  const createdIso = String(row.create_time || row.update_time || '');
  const orderMs = Date.parse(createdIso);
  const orderDate = !isNaN(orderMs)
    ? new Date(orderMs + 7 * 3600 * 1000).toISOString().slice(0, 10)
    : '';
  const predictedRefillDate =
    !isNaN(orderMs) && items.length > 0
      ? estimateRefillDate(
          orderMs,
          items.map((i) => ({ Qty: i.qty, SizeMl: i.sizeMl || 35 }))
        )
      : '';
  return {
    orderId,
    channel: isShopee ? 'Shopee' : 'TikTok Shop',
    buyerId: buyerId || '-',
    oneId,
    status: String(row.status || 'UNKNOWN').toUpperCase(),
    orderDate,
    createdAt: createdIso,
    paidAt: String(row.pay_time || ''),
    totalRp: Number(row.total) || 0,
    qty: Number(row.qty) || items.reduce((s, i) => s + i.qty, 0),
    paymentMethod: String(row.payment_method || '-'),
    trackingNumber: String(row.tracking_number || ''),
    items,
    predictedRefillDate,
  };
}

async function handleMarketplaceOrders(urlObj) {
  const pCfg = getPusatCfg();
  const channel = (urlObj.searchParams.get('channel') || 'shopee').trim().toLowerCase() === 'tiktok'
    ? 'tiktok'
    : 'shopee';
  const rawLimit = parseInt(urlObj.searchParams.get('limit') || '25', 10);
  const limit = Math.min(Math.max(isNaN(rawLimit) ? 25 : rawLimit, 1), 100);
  const rawOffset = parseInt(urlObj.searchParams.get('offset') || '0', 10);
  const offset = Math.max(isNaN(rawOffset) ? 0 : rawOffset, 0);
  const rawDays = parseInt(urlObj.searchParams.get('days') || '7', 10);
  const days = Math.min(Math.max(isNaN(rawDays) ? 7 : rawDays, 1), 365);
  const dateFrom = String(urlObj.searchParams.get('dateFrom') || '').trim();
  const dateTo = String(urlObj.searchParams.get('dateTo') || '').trim();
  const statusFilter = (urlObj.searchParams.get('status') || 'paid').trim().toLowerCase();
  const q = String(urlObj.searchParams.get('q') || '').replace(/[(),*]/g, '').trim();

  const isIsoDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d);
  const hasCustomRange = isIsoDate(dateFrom) || isIsoDate(dateTo);
  const sinceIso = new Date(Date.now() - days * 86400 * 1000).toISOString();
  const table = channel === 'shopee' ? 'shopee_orders' : 'tiktok_orders';
  const selectCols =
    channel === 'shopee'
      ? 'order_sn,status,total,qty,create_time,pay_time,buyer_username,payment_method,tracking_number,items'
      : 'order_id,status,total,qty,create_time,pay_time,payment_method,tracking_number,items,buyer_uid:raw->>user_id';

  const qs = new URLSearchParams();
  qs.set('select', selectCols);
  qs.set('order', 'create_time.desc.nullslast');
  qs.set('limit', String(limit));
  qs.set('offset', String(offset));

  const appendDateFilter = () => {
    if (hasCustomRange) {
      const andParts = [];
      if (isIsoDate(dateFrom)) {
        andParts.push(`create_time.gte.${dateFrom}T00:00:00+07:00`);
      }
      if (isIsoDate(dateTo)) {
        andParts.push(`create_time.lte.${dateTo}T23:59:59+07:00`);
      }
      if (andParts.length === 1) {
        const [col, op, val] = andParts[0].split('.');
        qs.set(col, `${op}.${val}`);
      } else if (andParts.length > 1) {
        qs.set('and', `(${andParts.join(',')})`);
      }
    } else {
      qs.set('create_time', `gte.${sinceIso}`);
    }
  };

  // If searching exact Order ID or tracking number, don't restrict to short days window
  const isOrderIdQuery = q && /^[A-Z0-9]{10,}$/i.test(q);
  if (q) {
    if (channel === 'shopee') {
      if (isOrderIdQuery) {
        qs.set('or', `(order_sn.eq.${q},tracking_number.eq.${q},buyer_username.ilike.*${q}*)`);
      } else {
        appendDateFilter();
        qs.set('or', `(buyer_username.ilike.*${q}*,order_sn.ilike.*${q}*,tracking_number.ilike.*${q}*)`);
      }
    } else {
      if (isOrderIdQuery) {
        qs.set('or', `(order_id.eq.${q},tracking_number.eq.${q})`);
      } else {
        appendDateFilter();
        qs.set('or', `(order_id.ilike.*${q}*,tracking_number.ilike.*${q}*)`);
      }
    }
  } else {
    appendDateFilter();
  }

  if (statusFilter === 'completed') {
    qs.set(
      'status',
      channel === 'shopee' ? 'eq.COMPLETED' : 'in.(COMPLETED,DELIVERED)'
    );
  } else if (statusFilter === 'cancelled') {
    qs.set('status', 'in.(CANCELLED,CANCELED,IN_CANCEL)');
  } else if (statusFilter === 'paid') {
    if (channel === 'shopee') {
      qs.set('status', 'in.(COMPLETED,SHIPPED,PROCESSED,READY_TO_SHIP,TO_CONFIRM_RECEIVE)');
    } else {
      qs.set('status', 'in.(COMPLETED,DELIVERED,IN_TRANSIT,AWAITING_COLLECTION,AWAITING_SHIPMENT)');
    }
  }

  const res = await fetch(`${pCfg.url}/rest/v1/${table}?${qs.toString()}`, {
    headers: {
      apikey: pCfg.key,
      Authorization: `Bearer ${pCfg.key}`,
      Prefer: 'count=estimated',
      Accept: 'application/json',
    },
  });
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`Pusat Integrasi Supabase HTTP ${res.status}: ${txt.slice(0, 160)}`);
  }

  const rawRows = await res.json();
  const contentRange = res.headers.get('content-range') || '';
  const totalMatch = contentRange.match(/\/(\d+)$/);
  const estimatedTotal = totalMatch ? Number(totalMatch[1]) : rawRows.length;
  const records = (Array.isArray(rawRows) ? rawRows : []).map((r) =>
    normalizeMarketplaceOrderRow(r, channel)
  );

  return {
    ok: true,
    channel,
    days,
    records,
    estimatedTotal,
    isFirstPage: offset === 0,
    isLastPage:
      records.length < limit ||
      (estimatedTotal > 0 && offset + records.length >= estimatedTotal),
  };
}

async function handleMarketplaceProfile(urlObj) {
  const pCfg = getPusatCfg();
  const channel = (urlObj.searchParams.get('channel') || 'shopee').trim().toLowerCase() === 'tiktok'
    ? 'tiktok'
    : 'shopee';
  const buyerId = String(urlObj.searchParams.get('buyerId') || '').trim();
  const rawDays = parseInt(urlObj.searchParams.get('days') || '90', 10);
  const days = Math.min(Math.max(isNaN(rawDays) ? 90 : rawDays, 7), 180);

  if (!buyerId || buyerId === '-') {
    return { statusCode: 400, body: { ok: false, error: 'Akun buyer tidak valid.' } };
  }

  const sinceIso = new Date(Date.now() - days * 86400 * 1000).toISOString();
  const table = channel === 'shopee' ? 'shopee_orders' : 'tiktok_orders';
  const selectCols =
    channel === 'shopee'
      ? 'order_sn,status,total,qty,create_time,pay_time,buyer_username,payment_method,tracking_number,items'
      : 'order_id,status,total,qty,create_time,pay_time,payment_method,tracking_number,items,buyer_uid:raw->>user_id';

  const qs = new URLSearchParams();
  qs.set('select', selectCols);
  qs.set('create_time', `gte.${sinceIso}`);
  qs.set('order', 'create_time.desc.nullslast');
  qs.set('limit', '100');
  if (channel === 'shopee') {
    qs.set('buyer_username', `eq.${buyerId}`);
  } else {
    qs.set('raw->>user_id', `eq.${buyerId}`);
  }

  const res = await fetch(`${pCfg.url}/rest/v1/${table}?${qs.toString()}`, {
    headers: {
      apikey: pCfg.key,
      Authorization: `Bearer ${pCfg.key}`,
      Accept: 'application/json',
    },
  });
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`Gagal memuat profil marketplace (HTTP ${res.status}): ${txt.slice(0, 140)}`);
  }

  const rawRows = await res.json();
  const allOrders = (Array.isArray(rawRows) ? rawRows : []).map((r) =>
    normalizeMarketplaceOrderRow(r, channel)
  );
  const validOrders = allOrders.filter(
    (o) => !['CANCELLED', 'IN_CANCEL', 'UNPAID'].includes(o.status)
  );

  const totalOrder = validOrders.length;
  const totalQty = validOrders.reduce((s, o) => s + o.qty, 0);
  const totalBelanjaRp = validOrders.reduce((s, o) => s + o.totalRp, 0);
  const aov = totalOrder > 0 ? Math.round(totalBelanjaRp / totalOrder) : 0;
  const maxSingleOrderQty = validOrders.reduce((mx, o) => Math.max(mx, o.qty), 0);

  const famMap = new Map();
  const prodMap = new Map();
  for (const ord of validOrders) {
    for (const it of ord.items) {
      famMap.set(it.scentFamily, (famMap.get(it.scentFamily) || 0) + it.qty);
      const pLabel = it.variation ? `${it.name} (${it.variation})` : it.name;
      prodMap.set(pLabel, (prodMap.get(pLabel) || 0) + it.qty);
    }
  }
  const scentBreakdown = Array.from(famMap.entries())
    .map(([family, qty]) => ({ family, qty }))
    .sort((a, b) => b.qty - a.qty);
  const favoriteProduct =
    Array.from(prodMap.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || '-';

  const lastOrderDate = validOrders[0]?.orderDate || allOrders[0]?.orderDate || '-';
  const firstOrderDate =
    validOrders[validOrders.length - 1]?.orderDate ||
    allOrders[allOrders.length - 1]?.orderDate ||
    '-';
  const predictedRefillDate = validOrders[0]?.predictedRefillDate || '';

  return {
    statusCode: 200,
    body: {
      ok: true,
      profile: {
        oneId: `${channel === 'shopee' ? 'SHP' : 'TTK'}-${buyerId}`,
        channel: channel === 'shopee' ? 'Shopee' : 'TikTok Shop',
        buyerId,
        daysWindow: days,
        totalOrder,
        cancelledOrder: allOrders.length - validOrders.length,
        totalQty,
        totalBelanjaRp,
        aov,
        maxSingleOrderQty,
        firstOrderDate,
        lastOrderDate,
        predictedRefillDate,
        topScentFamily: scentBreakdown[0]?.family || 'Signature Blend',
        scentBreakdown,
        favoriteProduct,
        orders: allOrders,
      },
    },
  };
}

export default async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');

  try {
    const cfg = getCfg();
    const headers = {
      'xc-token': cfg.token,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    };
    const urlObj = new URL(req.url, 'http://localhost');
    const action = (urlObj.searchParams.get('action') || 'overview').trim().toLowerCase();

    if (action === 'overview') {
      const data = await handleOverview(cfg, headers);
      res.statusCode = 200;
      return res.end(JSON.stringify(data));
    }

    if (action === 'refill-radar') {
      const data = await handleRefillRadar(cfg, headers, urlObj);
      res.statusCode = 200;
      return res.end(JSON.stringify(data));
    }

    if (action === 'marketplace-orders') {
      const data = await handleMarketplaceOrders(urlObj);
      res.statusCode = 200;
      return res.end(JSON.stringify(data));
    }

    if (action === 'marketplace-profile') {
      const result = await handleMarketplaceProfile(urlObj);
      res.statusCode = result.statusCode;
      return res.end(JSON.stringify(result.body));
    }

    if (action === 'profile') {
      const phone = urlObj.searchParams.get('phone') || '';
      const result = await handleProfile(cfg, headers, phone);
      res.statusCode = result.statusCode;
      return res.end(JSON.stringify(result.body));
    }

    if (action === 'set-buyer-type') {
      const phone = normalizePhone(urlObj.searchParams.get('phone') || '');
      const buyerTypeRaw = (urlObj.searchParams.get('buyerType') || '').trim().toLowerCase();
      if (!phone || (buyerTypeRaw !== 'reseller' && buyerTypeRaw !== 'retail')) {
        res.statusCode = 400;
        return res.end(
          JSON.stringify({ ok: false, error: 'Parameter phone atau buyerType (reseller|retail) tidak valid.' })
        );
      }
      const base = `${cfg.baseUrl}/api/v2/tables/${TABLE_IDS.customers}/records`;
      const found = await fetchJson(
        `${base}?limit=1&where=${encodeURIComponent(`(Kontak WhatsApp,eq,${phone})`)}&fields=Id`,
        { headers }
      );
      const row = (found?.list || [])[0];
      if (!row) {
        res.statusCode = 404;
        return res.end(JSON.stringify({ ok: false, error: 'Customer tidak ditemukan di Master DB.' }));
      }
      await fetchJson(base, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({
          Id: row.Id,
          'Tipe Buyer': buyerTypeRaw === 'reseller' ? 'Reseller' : '',
        }),
      });
      res.statusCode = 200;
      return res.end(
        JSON.stringify({
          ok: true,
          phone,
          buyerType: buyerTypeRaw === 'reseller' ? 'B2B Reseller' : 'B2C Retail',
        })
      );
    }

    if (action === 'sync') {
      const result = await handleIncrementalSync(cfg, headers);
      res.statusCode = result.statusCode;
      return res.end(JSON.stringify(result.body));
    }

    res.statusCode = 400;
    return res.end(JSON.stringify({ ok: false, error: `Unknown CDP action: ${action}` }));
  } catch (err) {
    res.statusCode = 502;
    return res.end(
      JSON.stringify({
        ok: false,
        error: err && err.message ? err.message : 'Failed executing CDP request',
      })
    );
  }
}
