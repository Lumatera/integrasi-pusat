import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/server';
import { db, rpc } from '@/lib/db';
import { growthPct, weekRange } from './week';
import { addDays, todayWib } from '@/lib/filters';
import { crmCommission, type CrmMonth } from '@/lib/crm-commission';

// ---------------------------------------------------------------------------------------------------------------
// Alat MCP Pusat Integrasi (hanya baca). Dipakai Hermes, Claude, ChatGPT, dan klien MCP lain lewat /api/mcp.
// Izin per kunci (api_clients.scopes):
//   mcp:read    → data analisis semua modul (tanpa data pribadi pembeli, tanpa Wild Series)
//   buyers:read → tabel berisi data pribadi pembeli/pelanggan
//   wild:read   → tabel Wild Series (modul khusus akun akses penuh)
//   finance:read → keuangan marketplace (settlement, penarikan dana)
//   hr:read     → kompensasi & kehadiran (komisi CS, kehadiran host)
// Tabel di luar daftar izin (akun admin, sesi, kunci API, koneksi marketplace, Vault, log API mentah) tidak terjangkau.
// ---------------------------------------------------------------------------------------------------------------

type Scope = 'mcp:read' | 'buyers:read' | 'wild:read' | 'finance:read' | 'hr:read';
interface Ctx { http?: { authInfo?: { clientId: string; scopes: string[] } } }

const TABLES: Record<string, { scope: Scope; desc: string }> = {
  // Penjualan & pesanan
  shop_orders: { scope: 'mcp:read', desc: 'Pesanan ternormalisasi semua marketplace (status_group, total, platform, tanggal)' },
  shop_order_items: { scope: 'mcp:read', desc: 'Item per pesanan: seller_sku, qty, harga, gmv, pemetaan SKU' },
  mart_shop_daily: { scope: 'mcp:read', desc: 'Ringkasan penjualan harian per platform/toko' },
  mart_overview_daily: { scope: 'mcp:read', desc: 'Ringkasan harian lintas modul (overview)' },
  mart_health_score_daily: { scope: 'mcp:read', desc: 'Skor kesehatan data harian' },
  mp_listings: { scope: 'mcp:read', desc: 'Listing Shopee & TikTok per SKU: status, stok marketplace, harga jual (snapshot tiap jam)' },
  shopee_item_snapshots: { scope: 'mcp:read', desc: 'Snapshot per jam views/likes/penjualan kumulatif produk Shopee (mulai 16 Des 2026)' },
  shopee_item_traffic_hourly: { scope: 'mcp:read', desc: 'Page views & unit terjual produk Shopee per jam (selisih snapshot)' },
  tiktok_product_daily: { scope: 'mcp:read', desc: 'Performa harian per produk TikTok: impresi, page views, CTR, CVR, GMV IDR, per sumber' },
  promo_campaigns: { scope: 'mcp:read', desc: 'Promo & campaign toko Shopee/TikTok' },
  // Live
  live_sessions: { scope: 'mcp:read', desc: 'Sesi live TikTok & Shopee (GMV, durasi, penonton). Kolom host TIDAK dipakai: host ada di live_sessions_host. Shopee: kolom viewers tidak disediakan API (selalu 0) — pakai views/peak_viewers; sesi Shopee dengan views=0 dan peak_viewers kosong = metrik tidak tertarik, bukan sesi tanpa penjualan.' },
  live_sessions_host: { scope: 'mcp:read', desc: 'Sesi live toko + host_code terpetakan (dari koreksi manual atau judul "W/ NAMA"). Pakai ini untuk analisis per host.' },
  live_session_host: { scope: 'mcp:read', desc: 'Pemetaan sesi live ke host' },
  live_hosts: { scope: 'mcp:read', desc: 'Daftar host live, tipe kerja' },
  live_targets: { scope: 'mcp:read', desc: 'Target omzet live per bulan, per host/divisi' },
  live_schedule: { scope: 'mcp:read', desc: 'Jadwal shift host' },
  live_attendance: { scope: 'hr:read', desc: 'Rekap kehadiran host' },
  tiktok_live_daily: { scope: 'mcp:read', desc: 'Metrik live TikTok harian' },
  tiktok_live_hourly: { scope: 'mcp:read', desc: 'Performa SELURUH toko TikTok per jam (nama lama): pengunjung, impresi & klik produk, order, GMV per sumber live/video/kartu produk. GMV dalam USD; pakai shop_orders untuk GMV IDR.' },
  tiktok_live_products: { scope: 'mcp:read', desc: 'Produk per sesi live TikTok' },
  tiktok_live_sessions: { scope: 'mcp:read', desc: 'Sesi live TikTok (detail API)' },
  shopee_live_sessions: { scope: 'mcp:read', desc: 'Sesi live Shopee' },
  shopee_live_items: { scope: 'mcp:read', desc: 'Produk per sesi live Shopee' },
  // Video
  video_metrics_daily: { scope: 'mcp:read', desc: 'Metrik harian per video (TikTok & Shopee, brand & affiliate)' },
  // Iklan
  ads_campaign_daily: { scope: 'mcp:read', desc: 'Performa kampanye iklan harian (spend, GMV, ROAS)' },
  ext_ads_campaign_daily: { scope: 'mcp:read', desc: 'Arsip kampanye iklan dari Performance Ads (berhenti 16 Des 2026)' },
  ext_ads_daily_target: { scope: 'mcp:read', desc: 'Arsip target iklan harian dari Performance Ads (berhenti 16 Des 2026); target aktif di ads_targets' },
  shopee_ads_daily: { scope: 'mcp:read', desc: 'Iklan Shopee harian' },
  tiktok_ads_daily: { scope: 'mcp:read', desc: 'Iklan TikTok harian' },
  // KOL & affiliate
  kol_affiliate_orders: { scope: 'mcp:read', desc: 'Pesanan affiliate per kreator' },
  shopee_affiliate_performance: { scope: 'mcp:read', desc: 'Performa affiliate Shopee' },
  kol_crm_kols: { scope: 'mcp:read', desc: 'Daftar KOL (CRM KOL)' },
  kol_crm_campaigns: { scope: 'mcp:read', desc: 'Kampanye KOL' },
  kol_crm_contents: { scope: 'mcp:read', desc: 'Konten KOL' },
  kol_crm_payments: { scope: 'mcp:read', desc: 'Pembayaran KOL' },
  kol_crm_seedings: { scope: 'mcp:read', desc: 'Seeding sampel KOL' },
  // SKU & stok
  sku_single: { scope: 'mcp:read', desc: 'Master SKU tunggal: HPP, harga, stok' },
  sku_bundle: { scope: 'mcp:read', desc: 'Master bundling' },
  sku_bundle_component: { scope: 'mcp:read', desc: 'Komponen bundling' },
  sku_bundle_view: { scope: 'mcp:read', desc: 'Bundling dengan HPP & stok terhitung' },
  sku_platform_mapping: { scope: 'mcp:read', desc: 'Pemetaan SKU marketplace ke SKU internal' },
  sku_stock_movements: { scope: 'mcp:read', desc: 'Pergerakan stok' },
  sku_price_log: { scope: 'mcp:read', desc: 'Riwayat perubahan harga' },
  // CRM
  crm_cs_metrics: { scope: 'mcp:read', desc: 'Metrik CS per bulan dari Wacommerce (poin, lead, outbound)' },
  crm_team_metrics: { scope: 'mcp:read', desc: 'Metrik tim CRM per bulan (closing, total lead)' },
  crm_targets: { scope: 'mcp:read', desc: 'Target omzet tim CRM per bulan' },
  // Keuangan
  fin_tiktok_statements: { scope: 'finance:read', desc: 'Statement settlement TikTok' },
  fin_tiktok_withdrawals: { scope: 'finance:read', desc: 'Penarikan dana TikTok' },
  tiktok_finance: { scope: 'finance:read', desc: 'Rincian keuangan pesanan TikTok' },
  // Operasional
  ops_alerts: { scope: 'mcp:read', desc: 'Alert operasional (rules engine)' },
  ops_reconciliation: { scope: 'mcp:read', desc: 'Rekonsiliasi dashboard vs sumber' },
  // Data pribadi pembeli
  order_buyer_details: { scope: 'buyers:read', desc: 'Data pembeli/penerima pesanan Shopee & TikTok (nama, telepon, alamat, wilayah)' },
  wa_orders: { scope: 'buyers:read', desc: 'Pesanan WhatsApp Commerce (berisi data pelanggan)' },
  wa_chats: { scope: 'buyers:read', desc: 'Percakapan WhatsApp Commerce' },
  tiktok_returns: { scope: 'buyers:read', desc: 'Retur TikTok (payload bisa berisi data pembeli)' },
  // Wild Series
  ws_sales_lines: { scope: 'wild:read', desc: 'Wild Series: baris penjualan' },
  ws_products: { scope: 'wild:read', desc: 'Wild Series: produk' },
  ws_stock: { scope: 'wild:read', desc: 'Wild Series: stok' },
  ws_params: { scope: 'wild:read', desc: 'Wild Series: parameter PKS (target, tarif, hak NAI)' },
  ws_adjustments: { scope: 'wild:read', desc: 'Wild Series: retur & complimentary' },
  ws_invoices: { scope: 'wild:read', desc: 'Wild Series: invoice' },
  ws_payments: { scope: 'wild:read', desc: 'Wild Series: pembayaran' },
};

const PLATFORM = z.enum(['all', 'shopee', 'tiktok_shop', 'whatsapp', 'lazada']).default('all').describe('Platform: all, shopee, tiktok_shop, whatsapp, lazada');
const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Format YYYY-MM-DD');
const RANGE = {
  dari: DATE.optional().describe('Tanggal awal (YYYY-MM-DD, WIB). Default 30 hari terakhir.'),
  sampai: DATE.optional().describe('Tanggal akhir (YYYY-MM-DD, WIB). Default hari ini.'),
};
const MAX_TEXT = 60000;

const has = (ctx: Ctx, s: Scope) => !!ctx.http?.authInfo?.scopes.includes(s);

// Modul dashboard per alat/tabel: pemanggil harus punya salah satunya (mod:<modul>, atau mod:* untuk akses penuh/CEO/kunci sistem).
// null = data operasional tanpa angka sensitif, boleh untuk semua pemegang mcp:read.
const SALES = ['ringkasan', 'marketplace'];
const VIDEO = ['marketplace', 'kol', 'live'];
const TOOL_MODS: Record<string, string[] | null> = {
  ringkasan_bisnis: SALES, penjualan_toko: SALES, produk_teratas: SALES, laporan_channel: SALES,
  traffic_toko: ['marketplace', 'promo'], traffic_produk: ['marketplace', 'promo'], listing_promo: ['marketplace', 'promo'],
  performa_live: ['live'], performa_video: VIDEO, shopee_video_insight: VIDEO, laporan_konten: VIDEO,
  performa_iklan: ['ads'], laporan_iklan_campaign: ['ads'],
  kol_affiliate: ['kol'], laporan_kreator: ['kol'],
  keuangan: ['marketplace'], komisi_crm: ['crm'],
  kesehatan_data: null, daftar_tabel: null, ambil_data: null,
};
function tableMods(name: string): string[] | null {
  if (/^(shop_order|mart_shop|mart_overview)/.test(name)) return SALES;
  if (/^(mp_listings|shopee_item_|tiktok_product_daily|promo_)/.test(name)) return ['marketplace', 'promo'];
  if (name === 'tiktok_live_hourly') return ['live', 'marketplace'];
  if (/^(live_|tiktok_live_|shopee_live_)/.test(name)) return ['live'];
  if (name === 'video_metrics_daily') return VIDEO;
  if (/^(ads_|ext_ads_|shopee_ads_|tiktok_ads_)/.test(name)) return ['ads'];
  if (/^(kol_|shopee_affiliate_)/.test(name)) return ['kol'];
  if (/^sku_/.test(name)) return ['gudang'];
  if (/^(crm_|order_buyer_details|wa_)/.test(name)) return ['crm'];
  if (/^(fin_|tiktok_finance)/.test(name)) return ['marketplace'];
  if (name === 'tiktok_returns') return SALES;
  return null;   // ops_*, mart_health_*, ws_* (ws_* sudah dibatasi wild:read)
}
const hasMod = (ctx: Ctx, mods: string[] | null | undefined) => {
  if (!mods) return true;
  const s = ctx.http?.authInfo?.scopes ?? [];
  return s.includes('mod:*') || mods.some((m) => s.includes(`mod:${m}`));
};
const canTable = (ctx: Ctx, name: string) => !!TABLES[name] && has(ctx, TABLES[name].scope) && hasMod(ctx, tableMods(name));
const range = (a: { dari?: string; sampai?: string }) => {
  const to = a.sampai ?? todayWib();
  return { from: a.dari ?? addDays(to, -29), to };
};
function out(data: unknown, note?: string) {
  let text = JSON.stringify(data);
  if (text.length > MAX_TEXT) text = `${text.slice(0, MAX_TEXT)}… [dipotong: hasil terlalu besar, persempit rentang/filter]`;
  return { content: [{ type: 'text' as const, text: note ? `${note}\n${text}` : text }] };
}
function fail(msg: string) {
  return { content: [{ type: 'text' as const, text: msg }], isError: true };
}
async function log(ctx: Ctx, tool: string, args: unknown) {
  await db().from('ops_action_log').insert({ action: 'mcp_tool', source: 'mcp', details: { client: ctx.http?.authInfo?.clientId ?? null, tool, args } });
}

// kesehatan_data memakai DAFTAR IZIN kolom (bukan penyaringan nama kunci): teks error, pesan provider, ID/label koneksi,
// dan shop_id tidak pernah dikirim ke AI. Bagian lain dash_health (source_errors, failed_runs.error) tidak disertakan.
type Row = Record<string, unknown>;
const pick = (r: Row, keys: string[]) => Object.fromEntries(keys.filter((k) => k in r).map((k) => [k, r[k]]));
function healthSafe(d: Row) {
  const arr = (v: unknown) => (Array.isArray(v) ? (v as Row[]) : []);
  return {
    kesegaran_data: d.freshness ?? null,
    koneksi: arr(d.connections).map((c) => pick(c, ['marketplace', 'environment', 'status', 'health', 'token_expires_at', 'updated_at'])),
    sinkron_terakhir: arr(d.runs).map((r) => pick(r, ['source', 'module', 'job', 'mode', 'status', 'rows_ok', 'rows_failed', 'started_at', 'finished_at'])),
    jumlah_sinkron_gagal: arr(d.failed_runs).length,
    sku_belum_dipetakan: arr(d.unmapped).map((u) => pick(u, ['platform', 'seller_sku', 'name', 'units', 'last_order_date'])),
  };
}

// Bungkus handler: log pemanggilan + ubah error jadi pesan yang bisa dibaca AI
function wrap<A>(tool: string, fn: (a: A, ctx: Ctx) => Promise<ReturnType<typeof out> | ReturnType<typeof fail>>) {
  return async (a: A, ctx: Ctx) => {
    try {
      await log(ctx, tool, a);
      // Alat baru yang belum dipetakan ditolak (aman secara default)
      if (!(tool in TOOL_MODS) || !hasMod(ctx, TOOL_MODS[tool])) return fail(`Akun ini tidak punya akses modul ${TOOL_MODS[tool]?.join('/')} untuk alat ${tool}.`);
      return await fn(a, ctx);
    } catch (e) {
      return fail(`Gagal: ${(e as Error).message}`);
    }
  };
}

// ---- Laporan mingguan: agregat siap pakai (migrasi 0121), dibanding periode sebelumnya dengan panjang sama ----
type Obj = Record<string, unknown>;
const WEEK = {
  dari: DATE.optional().describe('Tanggal awal (YYYY-MM-DD, WIB). Default 7 hari lengkap terakhir (sampai kemarin).'),
  sampai: DATE.optional().describe('Tanggal akhir (YYYY-MM-DD, WIB). Default kemarin.'),
};
/** Bandingkan kunci angka yang sama di dua objek: {kunci: {sekarang, sebelumnya, tumbuh_pct}}. */
function compare(cur: Obj | undefined, prev: Obj | undefined, keys: string[]) {
  return Object.fromEntries(keys.map((k) => [k, { sekarang: cur?.[k] ?? null, sebelumnya: prev?.[k] ?? null, tumbuh_pct: growthPct(cur?.[k], prev?.[k]) }]));
}

export function registerTools(server: McpServer) {
  const reg = server.registerTool.bind(server) as unknown as (name: string, cfg: Record<string, unknown>, cb: (a: never, ctx: never) => unknown) => void;
  const ro = { readOnlyHint: true, openWorldHint: false };

  reg('ringkasan_bisnis', {
    title: 'Ringkasan bisnis',
    description: 'Ringkasan lintas modul (GMV, net revenue, order, live, video, iklan) untuk rentang tanggal, dibanding periode sebelumnya. Mulai analisis dari sini.',
    inputSchema: z.object({ ...RANGE, platform: PLATFORM }), annotations: ro,
  }, wrap('ringkasan_bisnis', async (a: { dari?: string; sampai?: string; platform: string }) => {
    const r = range(a);
    return out(await rpc('dash_overview', { p_from: r.from, p_to: r.to, p_platform: a.platform }), `Rentang ${r.from} s.d. ${r.to}, platform ${a.platform}`);
  }));

  reg('penjualan_toko', {
    title: 'Penjualan toko',
    description: 'Penjualan toko: GMV gross, cancel, refund, net revenue, order, unit, margin, harian & per platform. GMV gross tidak pernah dikurangi; net = GMV − cancel − refund.',
    inputSchema: z.object({ ...RANGE, platform: PLATFORM }), annotations: ro,
  }, wrap('penjualan_toko', async (a: { dari?: string; sampai?: string; platform: string }) => {
    const r = range(a);
    return out(await rpc('dash_shop', { p_from: r.from, p_to: r.to, p_platform: a.platform, p_shop: null }), `Rentang ${r.from} s.d. ${r.to}`);
  }));

  reg('produk_teratas', {
    title: 'Produk teratas',
    description: 'Produk terlaris per seller SKU menurut GMV (order tidak batal), dengan HPP/unit dari modul SKU. Bisa per platform.',
    inputSchema: z.object({ ...RANGE, platform: PLATFORM, jumlah: z.number().int().min(1).max(100).default(20) }), annotations: ro,
  }, wrap('produk_teratas', async (a: { dari?: string; sampai?: string; platform: string; jumlah: number }) => {
    const r = range(a);
    return out(await rpc('shop_top_products', { p_from: r.from, p_to: r.to, p_platform: a.platform === 'all' ? null : a.platform, p_limit: a.jumlah }));
  }));

  reg('traffic_toko', {
    title: 'Traffic toko per jam',
    description:
      'Traffic & konversi toko Shopee dan TikTok Shop per jam WIB, dua tanggal dibanding sampai jam yang sama (default hari ini vs kemarin). ' +
      'TikTok: pengunjung, impresi produk, klik produk, CTR, order, CVR (order/pengunjung). ' +
      'Shopee: API tidak menyediakan pengunjung toko; yang ada page views produk (selisih views per jam), order, dan CVR proxy (order/page views). ' +
      'Counter views Shopee TIDAK real-time (bisa tidak bergerak berjam-jam): page views null = belum tersedia, BUKAN traffic nol; jangan simpulkan traffic turun dari angka ini. ' +
      'Data Shopee per jam tersedia mulai 16 Des 2026.',
    inputSchema: z.object({
      tanggal: DATE.optional().describe('Tanggal utama (default hari ini, WIB)'),
      banding: DATE.optional().describe('Tanggal pembanding (default sehari sebelum tanggal utama)'),
      sampai_jam: z.number().int().min(0).max(23).optional().describe('Jam terakhir yang dihitung, inklusif (default: jam berjalan bila hari ini, 23 bila lampau)'),
    }), annotations: ro,
  }, wrap('traffic_toko', async (a: { tanggal?: string; banding?: string; sampai_jam?: number }) => {
    const today = todayWib();
    const d1 = a.tanggal ?? today;
    const d0 = a.banding ?? addDays(d1, -1);
    const nowHour = new Date(Date.now() + 7 * 3600_000).getUTCHours();
    const cut = a.sampai_jam ?? (d1 === today ? nowHour : 23);
    const [r1, r0] = await Promise.all([
      rpc<Row[]>('mp_traffic_hourly', { p_from: d1, p_to: d1 }),
      rpc<Row[]>('mp_traffic_hourly', { p_from: d0, p_to: d0 }),
    ]);
    const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));
    const sum = (rows: Row[], plat: string, k: string) => {
      const vals = rows.filter((r) => r.platform === plat && Number(r.stat_hour) <= cut).map((r) => n(r[k])).filter((v): v is number => v !== null);
      return vals.length ? vals.reduce((x, y) => x + y, 0) : null;
    };
    const ratio = (x: number | null, y: number | null) => (x !== null && y ? +(x / y * 100).toFixed(2) : null);
    const pct = (x: number | null, y: number | null) => (x !== null && y ? +((x - y) / y * 100).toFixed(1) : null);
    const side = (rows: Row[], plat: string): Record<string, number | null> => {
      const o = sum(rows, plat, 'orders'), v = sum(rows, plat, 'visitors'), pv = sum(rows, plat, 'page_views');
      const imp = sum(rows, plat, 'impressions'), clk = sum(rows, plat, 'clicks');
      return plat === 'tiktok_shop'
        ? { pengunjung: v, impresi_produk: imp, klik_produk: clk, ctr_persen: ratio(clk, imp), order: o, gmv: sum(rows, plat, 'gmv'), cvr_persen: ratio(o, v) }
        : { page_views_produk: pv, order: o, gmv: sum(rows, plat, 'gmv'), cvr_proxy_persen: ratio(o, pv) };
    };
    const result: Record<string, unknown> = {};
    for (const plat of ['shopee', 'tiktok_shop']) {
      const now = side(r1, plat), prev = side(r0, plat);
      result[plat] = { [d1]: now, [d0]: prev, perubahan_persen: Object.fromEntries(Object.keys(now).map((k) => [k, pct(now[k], prev[k])])) };
    }
    result.per_jam = r1.filter((r) => Number(r.stat_hour) <= cut);
    return out(result, `Jam 00.00–${String(cut).padStart(2, '0')}.59 WIB, ${d1} vs ${d0}. GMV = gross (IDR, termasuk batal). TikTok traffic tertunda ±1 jam; jam berjalan belum lengkap.`);
  }));

  reg('traffic_produk', {
    title: 'Traffic per produk',
    description:
      'Traffic per produk. TikTok (harian, data H-1): impresi, page views, CTR, CVR, order, unit, GMV per sumber LIVE/VIDEO/PRODUCT_CARD (impresi hanya untuk 40 produk ber-GMV tertinggi). ' +
      'Shopee (per jam, mulai 16 Des 2026): page views produk dan unit terjual (selisih penjualan kumulatif). ' +
      'Counter views Shopee tidak real-time: bila tidak bergerak sepanjang periode, page_views = null (belum tersedia, bukan nol) dan urutan memakai unit terjual.',
    inputSchema: z.object({ ...RANGE, platform: z.enum(['shopee', 'tiktok_shop']).describe('shopee atau tiktok_shop'), jumlah: z.number().int().min(1).max(100).default(30) }),
    annotations: ro,
  }, wrap('traffic_produk', async (a: { dari?: string; sampai?: string; platform: 'shopee' | 'tiktok_shop'; jumlah: number }) => {
    const to = a.sampai ?? todayWib();
    const from = a.dari ?? addDays(to, -6);
    const titles = new Map<string, string>();
    const { data: lst } = await db().from('mp_listings').select('product_id, title').eq('platform', a.platform);
    for (const l of lst ?? []) titles.set(l.product_id, l.title);
    if (a.platform === 'tiktok_shop') {
      const { data, error } = await db().from('tiktok_product_daily')
        .select('stat_date, product_id, impressions, page_views, unique_page_views, ctr, conversion_rate, orders, units_sold, gmv, breakdown')
        .gte('stat_date', from).lte('stat_date', to).order('stat_date', { ascending: false }).order('gmv', { ascending: false, nullsFirst: false }).limit(a.jumlah * 7);
      if (error) throw new Error(error.message);
      const rows = (data ?? []).map((r) => ({ ...r, produk: titles.get(r.product_id) ?? null }));
      return out(rows, `TikTok ${from} s.d. ${to}. ctr & conversion_rate = rasio 0–1. GMV IDR.`);
    }
    const { data, error } = await db().from('shopee_item_traffic_hourly')
      .select('item_id, stat_date, page_views, sold_delta').gte('stat_date', from).lte('stat_date', to);
    if (error) throw new Error(error.message);
    const agg = new Map<string, { page_views: number; terjual: number }>();
    for (const r of data ?? []) {
      const k = String(r.item_id);
      const g = agg.get(k) ?? { page_views: 0, terjual: 0 };
      g.page_views += Number(r.page_views) || 0; g.terjual += Number(r.sold_delta) || 0;
      agg.set(k, g);
    }
    // Counter views Shopee tidak real-time; total 0 di semua produk = counter belum bergerak, bukan traffic nol.
    const viewsMoved = [...agg.values()].some((g) => g.page_views > 0);
    const rows = [...agg.entries()].map(([id, g]) => ({
      item_id: id, produk: titles.get(id) ?? null,
      page_views: viewsMoved ? g.page_views : null, terjual: g.terjual,
      cvr_proxy_persen: viewsMoved && g.page_views ? +(g.terjual / g.page_views * 100).toFixed(2) : null,
    }))
      .sort((x, y) => (viewsMoved ? (y.page_views ?? 0) - (x.page_views ?? 0) : y.terjual - x.terjual)).slice(0, a.jumlah);
    const note = viewsMoved
      ? 'page_views = selisih views kumulatif produk (counter Shopee tidak real-time, bisa tertunda).'
      : 'page_views = null: counter views Shopee belum bergerak di periode ini (belum tersedia, BUKAN traffic nol); urutan memakai unit terjual.';
    return out(rows, `Shopee ${from} s.d. ${to}. ${note} terjual = selisih penjualan kumulatif Shopee (bisa beda dari order dashboard).`);
  }));

  reg('listing_promo', {
    title: 'Status listing, stok, harga & promo',
    description:
      'Status listing per SKU (aktif/nonaktif, stok marketplace, harga jual saat ini) di Shopee & TikTok Shop, plus voucher/diskon/flash sale/kampanye yang sedang berjalan. ' +
      'Isi "cari" dengan seller SKU atau kata di nama produk (mis. "925", "PLACE 100").',
    inputSchema: z.object({
      cari: z.string().max(60).optional().describe('Seller SKU atau kata di nama produk'),
      platform: z.enum(['all', 'shopee', 'tiktok_shop']).default('all'),
      promo: z.boolean().default(true).describe('Sertakan promo yang sedang berjalan'),
    }), annotations: ro,
  }, wrap('listing_promo', async (a: { cari?: string; platform: string; promo: boolean }) => {
    let q = db().from('mp_listings').select('platform, product_id, sku_id, seller_sku, title, product_status, sku_status, stock, price, original_price, synced_at').limit(200);
    if (a.platform !== 'all') q = q.eq('platform', a.platform);
    const term = (a.cari ?? '').replace(/[^\p{L}\p{N}\s.\-]/gu, '').trim();
    if (term) {
      // Tiap kata harus ada di SKU atau judul (urutan bebas)
      for (const w of term.split(/\s+/).slice(0, 4)) q = q.or(`seller_sku.ilike.*${w}*,title.ilike.*${w}*`);
    }
    const { data: listings, error } = await q.order('platform').order('title');
    if (error) throw new Error(error.message);
    let promos: unknown = undefined;
    if (a.promo) {
      let pq = db().from('promo_campaigns').select('platform, kind, promo_id, name, start_at, end_at, status, detail').eq('is_live', true).order('end_at').limit(150);
      if (a.platform !== 'all') pq = pq.eq('platform', a.platform === 'tiktok_shop' ? 'tiktok' : 'shopee');
      const { data } = await pq;
      promos = data ?? [];
    }
    return out({ listing: listings ?? [], promo_berjalan: promos },
      'Stok = stok di marketplace (sumber kebenaran stok tetap Master SKU dashboard). Promo tersinkron tiap 3 jam; listing tiap jam.');
  }));

  reg('performa_live', {
    title: 'Performa live',
    description: 'Dashboard live commerce: GMV live, sesi, penonton, per hari & jam, TikTok vs Shopee. Isi "host" (kode host) untuk performa satu host.',
    inputSchema: z.object({ ...RANGE, platform: PLATFORM, host: z.string().max(40).optional() }), annotations: ro,
  }, wrap('performa_live', async (a: { dari?: string; sampai?: string; platform: string; host?: string }) => {
    const r = range(a);
    if (a.host) return out(await rpc('dash_live_host', { p_from: r.from, p_to: r.to, p_platform: a.platform, p_host: a.host }));
    const [live, hosts] = await Promise.all([
      rpc('dash_live', { p_from: r.from, p_to: r.to, p_platform: a.platform }),
      rpc('dash_live_hosts_range', { p_from: r.from, p_to: r.to }).catch(() => null),
    ]);
    return out({ live, hosts });
  }));

  reg('performa_video', {
    title: 'Performa video',
    description: 'Performa video TikTok & Shopee (brand & affiliate): views, engagement, GMV, video teratas. Isi "video_id" + platform untuk detail satu video.',
    inputSchema: z.object({ ...RANGE, platform: PLATFORM, video_id: z.string().max(80).optional() }), annotations: ro,
  }, wrap('performa_video', async (a: { dari?: string; sampai?: string; platform: string; video_id?: string }) => {
    const r = range(a);
    if (a.video_id) {
      if (a.platform === 'all') return fail('Untuk detail video, isi platform (tiktok_shop atau shopee).');
      return out(await rpc('dash_video_detail', { p_platform: a.platform, p_video_id: a.video_id, p_from: r.from, p_to: r.to }));
    }
    return out(await rpc('dash_video', { p_from: r.from, p_to: r.to, p_platform: a.platform }));
  }));

  reg('shopee_video_insight', {
    title: 'Insight Shopee Video',
    description: 'Data API Shopee Video (video brand toko): ringkasan 7/30 hari, tren 25 metrik harian, demografi penonton, video & produk teratas 30 hari. Data tertunda ±1 hari dari Shopee.',
    inputSchema: z.object({ bagian: z.array(z.enum(['ringkasan', 'tren', 'demografi', 'video_teratas', 'produk'])).default(['ringkasan', 'demografi']) }), annotations: ro,
  }, wrap('shopee_video_insight', async (a: { bagian: string[] }) => {
    const MAP: Record<string, string> = { ringkasan: 'shopee.video_overview', tren: 'shopee.video_trend', demografi: 'shopee.video_demo', video_teratas: 'shopee.video_perf', produk: 'shopee.video_products' };
    const { data, error } = await db().from('affiliate_api_data').select('api, item_key, payload, fetched_at').in('api', a.bagian.map((b) => MAP[b]));
    if (error) throw new Error(error.message);
    return out(data);
  }));

  reg('performa_iklan', {
    title: 'Performa iklan',
    description: 'Iklan Shopee/TikTok/Meta: spend, GMV iklan, ROAS, kampanye, anomali spend.',
    inputSchema: z.object({ ...RANGE, platform: PLATFORM }), annotations: ro,
  }, wrap('performa_iklan', async (a: { dari?: string; sampai?: string; platform: string }) => {
    const r = range(a);
    const [ads, extra] = await Promise.all([
      rpc('dash_ads', { p_from: r.from, p_to: r.to, p_platform: a.platform }),
      rpc('dash_ads_extra', { p_from: r.from, p_to: r.to, p_platform: a.platform }).catch(() => null),
    ]);
    return out({ ads, extra });
  }));

  reg('kol_affiliate', {
    title: 'KOL & affiliate',
    description: 'Performa affiliate & KOL: GMV affiliate, kreator teratas, tren sumber (video/live/showcase). Isi "kreator" untuk detail satu kreator (perlu platform).',
    inputSchema: z.object({ ...RANGE, platform: PLATFORM, kreator: z.string().max(80).optional() }), annotations: ro,
  }, wrap('kol_affiliate', async (a: { dari?: string; sampai?: string; platform: string; kreator?: string }) => {
    const r = range(a);
    if (a.kreator) return out(await rpc('dash_kol_affiliate_detail', { p_platform: a.platform, p_creator: a.kreator, p_from: r.from, p_to: r.to }));
    const [kol, trend] = await Promise.all([
      rpc('dash_kol', { p_from: r.from, p_to: r.to, p_platform: a.platform }),
      rpc('dash_kol_trend', { p_from: r.from, p_to: r.to, p_platform: a.platform }).catch(() => null),
    ]);
    return out({ kol, trend });
  }));

  reg('keuangan', {
    title: 'Keuangan',
    description: 'Keuangan marketplace: settlement, penarikan dana, pesanan belum settle, potongan. Perlu izin finance:read.',
    inputSchema: z.object({ ...RANGE }), annotations: ro,
  }, wrap('keuangan', async (a: { dari?: string; sampai?: string }, ctx) => {
    if (!has(ctx, 'finance:read')) return fail('Kunci ini tidak punya izin finance:read untuk data keuangan.');
    const r = range(a);
    return out(await rpc('dash_finance', { p_from: r.from, p_to: r.to }));
  }));

  reg('komisi_crm', {
    title: 'Komisi CS (CRM)',
    description: 'Perhitungan komisi CS divisi CRM per bulan: omzet PAID+COD per CS, poin, lead, outbound, syarat, tarif, bonus, PPh 21, total. Memakai salinan terkunci bila periode sudah dikunci. Perlu izin hr:read.',
    inputSchema: z.object({ bulan: z.string().regex(/^\d{4}-\d{2}$/, 'Format YYYY-MM').describe('Bulan, mis. 2026-11') }), annotations: ro,
  }, wrap('komisi_crm', async (a: { bulan: string }, ctx) => {
    if (!has(ctx, 'hr:read')) return fail('Kunci ini tidak punya izin hr:read untuk data komisi.');
    const { data: lock } = await db().from('crm_locks').select('snapshot, locked_at').eq('month', a.bulan).maybeSingle();
    const d = (lock?.snapshot ?? await rpc('dash_crm_cs', { p_month: a.bulan })) as CrmMonth;
    return out(crmCommission(d), lock ? `Periode ${a.bulan} terkunci (${lock.locked_at}): angka final.` : `Periode ${a.bulan} belum dikunci: angka sementara.`);
  }));

  reg('laporan_channel', {
    title: 'Laporan: performa per channel',
    description: 'Untuk laporan mingguan. GMV, order, unit, batal, refund, omzet bersih, rata-rata per hari, dan GMV harian per marketplace (Shopee, TikTok Shop), dipecah per channel: live akun sendiri, video akun sendiri, affiliate (video/live/kartu produk/sosmed eksternal), dan sisa perkiraan (kartu produk/halaman toko/pencarian). Otomatis dibanding periode sebelumnya. Pakai ini, jangan menjumlahkan shop_orders lewat ambil_data.',
    inputSchema: z.object(WEEK), annotations: ro,
  }, wrap('laporan_channel', async (a: { dari?: string; sampai?: string }) => {
    const r = weekRange(a);
    const [cur, prev] = await Promise.all([
      rpc<Obj>('mcp_channel_performance', { p_from: r.from, p_to: r.to }),
      rpc<Obj>('mcp_channel_performance', { p_from: r.prevFrom, p_to: r.prevTo }),
    ]);
    const cp = (cur.platform ?? {}) as Record<string, Obj>, pp = (prev.platform ?? {}) as Record<string, Obj>;
    const pertumbuhan = Object.fromEntries(Object.keys(cp).map((pl) => {
      const cc = (cp[pl].channel ?? {}) as Record<string, Obj>, pc = (pp[pl]?.channel ?? {}) as Record<string, Obj>;
      return [pl, {
        ...compare(cp[pl], pp[pl], ['gmv', 'order', 'unit', 'omzet_bersih', 'order_batal', 'rata_gmv_per_hari']),
        channel_gmv: Object.fromEntries(Object.keys(cc).map((ch) => [ch, compare(cc[ch], pc[ch], ['gmv']).gmv])),
      }];
    }));
    return out({ ...cur, pertumbuhan, periode_pembanding: { dari: r.prevFrom, sampai: r.prevTo } },
      `Periode ${r.from} s.d. ${r.to} dibanding ${r.prevFrom} s.d. ${r.prevTo}. Data pengunjung toko, add to cart, dan checkout Shopee tidak tersedia dari API.`);
  }));

  reg('laporan_kreator', {
    title: 'Laporan: performa kreator affiliate',
    description: 'Untuk laporan mingguan. Kreator affiliate: Top GMV, Top order, traffic tertinggi (klik produk dari video), konversi tertinggi, dan kreator dengan traffic tanpa penjualan. Per kreator: GMV, order, unit, komisi, GMV per channel, jumlah video, views, impresi, klik, CTR, konversi. Ringkasan dibanding periode sebelumnya.',
    inputSchema: z.object({ ...WEEK, platform: z.enum(['all', 'shopee', 'tiktok_shop']).default('all'), jumlah: z.number().int().min(5).max(50).default(20).describe('Jumlah kreator di Top GMV') }),
    annotations: ro,
  }, wrap('laporan_kreator', async (a: { dari?: string; sampai?: string; platform: string; jumlah: number }) => {
    const r = weekRange(a);
    const pl = a.platform === 'all' ? null : a.platform;
    const [cur, prev] = await Promise.all([
      rpc<Obj>('mcp_creator_performance', { p_from: r.from, p_to: r.to, p_platform: pl, p_limit: a.jumlah }),
      rpc<Obj>('mcp_creator_performance', { p_from: r.prevFrom, p_to: r.prevTo, p_platform: pl, p_limit: 1 }),
    ]);
    const pertumbuhan = compare(cur.ringkasan as Obj, prev.ringkasan as Obj, ['gmv', 'order', 'komisi', 'kreator_berjualan', 'kreator_dengan_video']);
    return out({ ...cur, pertumbuhan, periode_pembanding: { dari: r.prevFrom, sampai: r.prevTo } }, `Periode ${r.from} s.d. ${r.to}, platform ${a.platform}`);
  }));

  reg('laporan_konten', {
    title: 'Laporan: performa konten (video & live)',
    description: 'Untuk laporan mingguan. Per video: judul, kreator, pembuat (brand/affiliate), views, likes, impresi & klik produk, order, GMV, CTR, konversi (Top GMV & Top views). Per sesi live akun sendiri: host, durasi, GMV, order, views, klik, konversi, plus rekap per host. Ringkasan dibanding periode sebelumnya.',
    inputSchema: z.object({
      ...WEEK,
      platform: z.enum(['all', 'shopee', 'tiktok_shop']).default('all'),
      jenis: z.enum(['semua', 'video', 'live']).default('semua'),
      pembuat: z.enum(['semua', 'brand', 'affiliate']).default('semua').describe('brand = akun toko sendiri'),
      jumlah: z.number().int().min(5).max(50).default(20),
    }),
    annotations: ro,
  }, wrap('laporan_konten', async (a: { dari?: string; sampai?: string; platform: string; jenis: string; pembuat: string; jumlah: number }) => {
    const r = weekRange(a);
    const args = { p_platform: a.platform === 'all' ? null : a.platform, p_jenis: a.jenis, p_pembuat: a.pembuat };
    const [cur, prev] = await Promise.all([
      rpc<Obj>('mcp_content_performance', { p_from: r.from, p_to: r.to, ...args, p_limit: a.jumlah }),
      rpc<Obj>('mcp_content_performance', { p_from: r.prevFrom, p_to: r.prevTo, ...args, p_limit: 1 }),
    ]);
    const sum = (o: Obj, k: string) => ((o[k] as Obj | null)?.ringkasan ?? undefined) as Obj | undefined;
    const pertumbuhan = {
      video: compare(sum(cur, 'video'), sum(prev, 'video'), ['gmv', 'views', 'klik', 'order', 'jumlah_video']),
      live: compare(sum(cur, 'live'), sum(prev, 'live'), ['gmv', 'order', 'views', 'sesi']),
    };
    return out({ ...cur, pertumbuhan, periode_pembanding: { dari: r.prevFrom, sampai: r.prevTo } }, `Periode ${r.from} s.d. ${r.to}, platform ${a.platform}`);
  }));

  reg('laporan_iklan_campaign', {
    title: 'Laporan: iklan per campaign',
    description: 'Untuk laporan mingguan. Iklan per campaign dan per jenis (TikTok GMV Max / Auction, Shopee iklan produk manual per penempatan) dengan spend, impresi, klik, CTR, CPC, order, GMV, ROAS, konversi; total akun Shopee termasuk spend iklan otomatis; campaign ROAS terbaik & terendah. Rekap per jenis dibanding periode sebelumnya. GMV iklan jangan dijumlahkan dengan GMV channel.',
    inputSchema: z.object(WEEK), annotations: ro,
  }, wrap('laporan_iklan_campaign', async (a: { dari?: string; sampai?: string }) => {
    const r = weekRange(a);
    const [cur, prev] = await Promise.all([
      rpc<Obj>('mcp_ads_performance', { p_from: r.from, p_to: r.to }),
      rpc<Obj>('mcp_ads_performance', { p_from: r.prevFrom, p_to: r.prevTo }),
    ]);
    const key = (x: Obj) => `${x.platform} · ${x.jenis}`;
    const prevJ = new Map(((prev.per_jenis ?? []) as Obj[]).map((x) => [key(x), x]));
    const pertumbuhan = Object.fromEntries(((cur.per_jenis ?? []) as Obj[]).map((x) => [key(x), compare(x, prevJ.get(key(x)), ['spend', 'gmv', 'roas', 'klik'])]));
    return out({ ...cur, pertumbuhan_per_jenis: pertumbuhan, shopee_total_akun_sebelumnya: prev.shopee_total_akun, periode_pembanding: { dari: r.prevFrom, sampai: r.prevTo } },
      `Periode ${r.from} s.d. ${r.to}`);
  }));

  reg('kesehatan_data', {
    title: 'Kesehatan data',
    description: 'Status sinkronisasi & kesegaran data tiap sumber, koneksi marketplace, rekonsiliasi. Pakai untuk mengecek apakah data terbaru sudah masuk sebelum menyimpulkan.',
    inputSchema: z.object({}), annotations: ro,
  }, wrap('kesehatan_data', async () => out(healthSafe(await rpc<Row>('dash_health')))));

  reg('daftar_tabel', {
    title: 'Daftar tabel',
    description: 'Daftar tabel yang boleh dibaca dengan ambil_data sesuai izin kunci ini, beserta keterangan. Isi "tabel" untuk melihat kolomnya.',
    inputSchema: z.object({ tabel: z.array(z.string()).max(10).optional() }), annotations: ro,
  }, wrap('daftar_tabel', async (a: { tabel?: string[] }, ctx) => {
    const allowed = Object.entries(TABLES).filter(([name]) => canTable(ctx, name));
    if (!a.tabel?.length) return out(allowed.map(([name, t]) => ({ tabel: name, keterangan: t.desc, izin: t.scope })));
    const names = a.tabel.filter((n) => allowed.some(([k]) => k === n));
    if (!names.length) return fail('Tabel tidak ada di daftar izin kunci ini. Panggil daftar_tabel tanpa argumen untuk melihat daftarnya.');
    return out(await rpc('mcp_table_columns', { p_tables: names }));
  }));

  const FILTER = z.object({
    kolom: z.string().max(63),
    op: z.enum(['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'like', 'ilike', 'in', 'is']),
    nilai: z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(z.union([z.string(), z.number()]))]),
  });
  reg('ambil_data', {
    title: 'Ambil data',
    description: 'Ambil baris dari tabel yang diizinkan (lihat daftar_tabel) dengan pilihan kolom, filter, urutan, dan batas (maks 500 baris). Untuk tabel besar (shop_orders, shop_order_items, video_metrics_daily) selalu beri filter tanggal. Untuk angka agregat, utamakan alat ringkasan.',
    inputSchema: z.object({
      tabel: z.string().max(63),
      kolom: z.array(z.string().max(63)).max(40).optional().describe('Kolom yang diambil; kosong = semua'),
      filter: z.array(FILTER).max(12).optional(),
      urut: z.object({ kolom: z.string().max(63), menurun: z.boolean().default(true) }).optional(),
      batas: z.number().int().min(1).max(500).default(100),
      lewati: z.number().int().min(0).max(100000).default(0),
    }), annotations: ro,
  }, wrap('ambil_data', async (a: {
    tabel: string; kolom?: string[]; filter?: z.infer<typeof FILTER>[]; urut?: { kolom: string; menurun: boolean }; batas: number; lewati: number;
  }, ctx) => {
    const t = TABLES[a.tabel];
    if (!t) return fail(`Tabel "${a.tabel}" tidak ada di daftar izin. Panggil daftar_tabel untuk melihat daftarnya.`);
    if (!canTable(ctx, a.tabel)) return fail(`Akun/kunci ini tidak punya izin untuk tabel ${a.tabel} (${t.scope}, modul ${tableMods(a.tabel)?.join('/') ?? '-'}).`);
    const colsMap = await rpc<Record<string, { kolom: string }[]>>('mcp_table_columns', { p_tables: [a.tabel] });
    const valid = new Set((colsMap[a.tabel] ?? []).map((c) => c.kolom));
    const bad = [...(a.kolom ?? []), ...(a.filter ?? []).map((f) => f.kolom), ...(a.urut ? [a.urut.kolom] : [])].filter((c) => !valid.has(c));
    if (bad.length) return fail(`Kolom tidak dikenal di ${a.tabel}: ${bad.join(', ')}. Panggil daftar_tabel dengan tabel=["${a.tabel}"] untuk melihat kolomnya.`);
    let q = db().from(a.tabel).select(a.kolom?.length ? a.kolom.join(',') : '*');
    for (const f of a.filter ?? []) {
      if (f.op === 'in') q = q.in(f.kolom, Array.isArray(f.nilai) ? f.nilai : [f.nilai as string]);
      else if (f.op === 'is') q = q.is(f.kolom, f.nilai as null | boolean);
      else q = q.filter(f.kolom, f.op, Array.isArray(f.nilai) ? f.nilai.join(',') : String(f.nilai));
    }
    if (a.urut) q = q.order(a.urut.kolom, { ascending: !a.urut.menurun, nullsFirst: false });
    const { data, error } = await q.range(a.lewati, a.lewati + a.batas - 1);
    if (error) throw new Error(error.message);
    return out(data, `${data?.length ?? 0} baris dari ${a.tabel}${(data?.length ?? 0) === a.batas ? ' (mungkin masih ada; pakai lewati untuk halaman berikutnya)' : ''}`);
  }));
}
