// Daily Pareto Sales Intelligence (tugas Pak Jefri, 16 Des 2026): JSON dari RPC report_pareto_daily → teks Slack (mrkdwn).
// Fungsi murni tanpa akses database supaya bisa dites. Aturan laporan:
//  - Data kosong = N/A, bukan 0.
//  - GMV atribusi iklan tidak pernah dijumlah dengan GMV toko.
//  - Estimasi dampak selalu ditandai "est."

type N = number | null | undefined;
type Sales = { orders: number; gross: number; paid: number; net: number; cancel: number; refund: number; cancel_orders: number; pcs: number; pcs_net: number; aov: N };
type SalesSet = Record<string, Sales | undefined>;
type LiveSession = { host: string | null; start: string | null; end: string | null; minutes: N; gmv: N; orders: N; views: N; viewers: N; product_clicks: N; ctr: N; title: string | null };
type LivePlatform = { sessions: number; minutes: N; gmv: N; orders: N; viewers: N; views: N; product_clicks: N; sessions_no_metric: number; aff_sessions: number; aff_gmv: N };
type Sku = { code: string; name: string; gmv_h1: N; qty_h1: N; qty_h1_platform: Record<string, number> | null; velocity_7d: N; stock: N; days_left: N; priority: boolean; guard: boolean };
type AdsChannel = { spend: N; revenue: N; roas: N; synced_at: string | null };
type Traffic = { gmv: N; live: N; video: N; card: N; visitors: N; customers: N; orders: N; product_clicks: N; impressions: N; hours: number; synced_at: string | null };

export type ParetoData = {
  report_date: string; h1: string; cut: string; generated_at: string;
  mtd_range: [string, string]; pmtd_range: [string, string];
  targets: { daily_gmv?: number; final_sale_gmv?: number; final_sale_pcs?: number; days_in_month: number; mtd_days: number };
  sales: Record<'h1' | 'h8' | 'today' | 'h1_cut' | 'd7_cut' | 'w7' | 'mtd' | 'pmtd', SalesSet | undefined>;
  tiktok_traffic: Record<string, Traffic> | null;
  live: { by_platform: Record<string, LivePlatform> | null; sessions: Record<string, LiveSession[]> | null; targets_month: Record<string, number> | null };
  skus: Sku[] | null;
  ads: { channels: Record<string, AdsChannel> | null; top_campaigns: { channel: string; campaign: string; spend: number; revenue: N; roas: N }[] | null };
  freshness: Record<string, unknown>;
  // Final Sale: paid net 31 SKU program (SKU single, bundle belum dipecah) sejak start s/d H-1
  final_sale?: { start: string; days: number; sku_count: number; h1_net: number; h1_pcs: number; cum_net: number; cum_pcs: number } | null;
};

export type Finding = { key: string; impact: number; finding: string; action: string; pic: string };

// ---------- format angka ----------
const f0 = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 });
const f1 = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 });
// Teks bebas dari marketplace (nama kampanye, SKU, host) di-escape supaya tidak jadi <!channel>, <@user> atau link di Slack.
export const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const ok = (v: N): v is number => v != null && Number.isFinite(Number(v));
export const NA = 'N/A';

export function rpj(v: N): string { // Rp ringkas: Rp236,8 jt / Rp3,52 M
  if (!ok(v)) return NA;
  const n = Number(v); const a = Math.abs(n); const s = n < 0 ? '−' : '';
  if (a >= 1e9) return `${s}Rp${new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }).format(a / 1e9)} M`;
  if (a >= 1e6) return `${s}Rp${f1.format(a / 1e6)} jt`;
  if (a >= 1e3) return `${s}Rp${f0.format(a / 1e3)} rb`;
  return `${s}Rp${f0.format(a)}`;
}
const n0 = (v: N) => (ok(v) ? f0.format(Number(v)) : NA);
const p1 = (v: N) => (ok(v) ? `${f1.format(Number(v) * 100)}%` : NA);
export function delta(cur: N, prev: N): string {
  if (!ok(cur) || !ok(prev) || Number(prev) === 0) return NA;
  const g = (Number(cur) - Number(prev)) / Math.abs(Number(prev));
  return `${g >= 0 ? '+' : '−'}${f1.format(Math.abs(g) * 100)}%`;
}
const div = (a: N, b: N): number | null => (ok(a) && ok(b) && Number(b) !== 0 ? Number(a) / Number(b) : null);
const day = (iso: string) => new Intl.DateTimeFormat('id-ID', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'short' }).format(new Date(`${iso}T00:00:00Z`));
const dShort = (iso: string) => new Intl.DateTimeFormat('id-ID', { timeZone: 'UTC', day: 'numeric', month: 'short' }).format(new Date(`${iso}T00:00:00Z`));
const hm = (ts: unknown) => (ts ? new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(String(ts))) : NA);
const shortName = (s: string) => esc(s).replace(/^(SCENTPLUS|BLACK KATALOG)\s+/i, '').replace(/EXTRAIT DE PARFU?ME?/i, '').replace(/\s+BOX.*$/i, '').replace(/\s+/g, ' ').trim();
const PF: Record<string, string> = { tiktok_shop: 'TikTok', shopee: 'Shopee', whatsapp: 'WA', lazada: 'Lazada' };

// ---------- temuan Pareto (bagian 6) ----------
// Kandidat dihitung dengan dampak rupiah (est.) lalu diurutkan; tiga teratas jadi temuan + tindakan hari ini.
export function findings(d: ParetoData): Finding[] {
  const out: Finding[] = [];
  const h1 = d.sales.h1?.total; const tgt = d.targets.daily_gmv;
  if (h1 && ok(tgt) && h1.gross < tgt) {
    out.push({ key: 'gap', impact: tgt - h1.gross,
      finding: `GMV H-1 ${rpj(h1.gross)} = ${p1(h1.gross / tgt)} target ${rpj(tgt)} (gap ${rpj(h1.gross - tgt)}).`,
      action: 'Tutup gap lewat channel dengan ROAS tertinggi & slot LIVE terbaik (lihat bagian 3 & 5).', pic: 'Azhar' });
  }
  for (const [pf, s] of Object.entries(d.sales.h1 ?? {})) {
    if (!s || pf === 'total' || s.gross <= 0) continue;
    const r = s.cancel / s.gross;
    if (r >= 0.1 && s.cancel >= 5e6) out.push({ key: `cancel_${pf}`, impact: s.cancel,
      finding: `Pembatalan ${PF[pf] ?? pf} ${rpj(s.cancel)} (${p1(r)} dari GMV, ${n0(s.cancel_orders)} order).`,
      action: `Cek alasan batal ${PF[pf] ?? pf} H-1 (stok/ongkir/COD/unpaid) dan follow-up order belum bayar.`, pic: 'Tim CS/Happiness' });
  }
  for (const s of d.skus ?? []) {
    if (!(s.priority || s.guard) || !ok(s.days_left) || !ok(s.velocity_7d) || s.days_left >= 14) continue;
    const price = div(s.gmv_h1, s.qty_h1) ?? 0;
    // Hari habis pakai laju 7 hari (lebih cepat = lebih waspada), tapi omzet berisiko pakai laju terendah
    // antara H-1 dan rata-rata 7 hari supaya estimasi tidak membengkak saat puncak promo (mis. 12.12).
    const rate = ok(s.qty_h1) ? Math.min(Number(s.qty_h1), s.velocity_7d) : s.velocity_7d;
    const risk = Math.max(0, 14 - s.days_left) * rate * price;
    out.push({ key: `stock_${s.code}`, impact: risk,
      finding: `Stok ${shortName(s.name)} ${n0(s.stock)} pcs ≈ ${f1.format(s.days_left)} hari (laju 7 hari ${f1.format(s.velocity_7d)}/hari, H-1 ${n0(s.qty_h1)}).`,
      action: `Pastikan restock ${shortName(s.name)} sebelum habis; omzet berisiko est. ${rpj(risk)} dalam 14 hari.`, pic: 'Gudang/Supply' });
  }
  const lt = d.live.targets_month ?? {}; const lp = d.live.by_platform ?? {};
  for (const pf of ['tiktok', 'shopee'] as const) {
    const key = pf === 'tiktok' ? 'tiktok_shop' : 'shopee';
    const daily = ok(lt[pf]) ? lt[pf] / d.targets.days_in_month : null; const g = lp[key]?.gmv;
    if (daily && ok(g) && g < daily * 0.8) out.push({ key: `live_${pf}`, impact: daily - g,
      finding: `LIVE ${PF[key]} H-1 ${rpj(g)} = ${p1(g / daily)} target harian ${rpj(daily)}.`,
      action: `Review slot/host LIVE ${PF[key]} terbawah (bagian 3) dan geser jam ke slot dengan GMV/jam tertinggi.`, pic: 'Leader Live' });
  }
  for (const c of d.ads.top_campaigns ?? []) {
    if (c.spend >= 5e5 && ok(c.roas) && c.roas < 5) out.push({ key: `roas_${c.campaign}`, impact: c.spend * 0.5,
      finding: `Kampanye ${c.channel} "${esc(c.campaign)}" ROAS ${f1.format(c.roas)} (spend ${rpj(c.spend)}).`,
      action: `Evaluasi kampanye "${esc(c.campaign)}" (butuh persetujuan sebelum ubah budget).`, pic: 'Tim Ads' });
  }
  return out.sort((a, b) => b.impact - a.impact);
}

// ---------- teks laporan ----------
export function formatPareto(d: ParetoData): string {
  const L: string[] = [];
  const t = d.targets; const S = d.sales;
  const h1 = S.h1?.total; const mtd = S.mtd?.total;
  const mtdTarget = ok(t.daily_gmv) ? t.daily_gmv * t.mtd_days : null;

  L.push(`*Daily Pareto Sales — ${day(d.report_date)}* (tarik ${d.cut} WIB)`);
  L.push('_Gross = semua pesanan (termasuk batal) · Paid = sudah dibayar · Net = gross − batal − refund. N/A = data tidak tersedia, bukan nol._');

  // 1. Snapshot
  L.push('', '*1. Executive snapshot*');
  if (h1) {
    L.push(`• H-1 ${dShort(d.h1)}: Gross *${rpj(h1.gross)}* · ${ok(t.daily_gmv) ? `${p1(h1.gross / t.daily_gmv)} dari target ${rpj(t.daily_gmv)} (gap ${rpj(h1.gross - t.daily_gmv)})` : 'target N/A'}`);
    L.push(`   Paid ${rpj(h1.paid)} · ${n0(h1.orders)} order · ${n0(h1.pcs_net)} pcs non-batal · AOV ${rpj(h1.aov)}`);
    L.push(finalSaleLine(d));
    L.push(`   vs ${day(addDays(d.h1, -7))}: ${delta(h1.gross, S.h8?.total?.gross)} · rata-rata 7 hari ${rpj(ok(S.w7?.total?.gross) ? S.w7!.total!.gross / 7 : null)}/hari`);
  } else L.push(`• H-1 ${dShort(d.h1)}: ${NA}`);
  const td = S.today?.total;
  L.push(`• Hari ini s/d ${d.cut}: Gross ${rpj(td?.gross)} · vs kemarin jam sama ${delta(td?.gross, S.h1_cut?.total?.gross)} · vs 7 hari lalu jam sama ${delta(td?.gross, S.d7_cut?.total?.gross)}`);
  L.push(`• MTD ${dShort(d.mtd_range[0])}–${dShort(d.mtd_range[1])}: Gross *${rpj(mtd?.gross)}*${mtdTarget ? ` · ${p1((mtd?.gross ?? 0) / mtdTarget)} target ${rpj(mtdTarget)} (gap ${rpj((mtd?.gross ?? 0) - mtdTarget)})` : ''} · vs ${dShort(d.pmtd_range[0])}–${dShort(d.pmtd_range[1])} ${delta(mtd?.gross, S.pmtd?.total?.gross)}`);

  // 2. TikTok & Shopee
  L.push('', '*2. TikTok & Shopee (H-1, vs minggu lalu hari sama)*');
  const tr = d.tiktok_traffic?.[d.h1]; const trPrev = d.tiktok_traffic?.[addDays(d.h1, -7)];
  for (const pf of ['tiktok_shop', 'shopee'] as const) {
    const s = S.h1?.[pf]; const p = S.h8?.[pf];
    if (!s) { L.push(`• *${PF[pf]}*: ${NA}`); continue; }
    L.push(`• *${PF[pf]}*: Gross ${rpj(s.gross)} (${delta(s.gross, p?.gross)}) · Paid ${rpj(s.paid)} · ${n0(s.orders)} order · ${n0(s.pcs)} pcs · AOV ${rpj(s.aov)} · batal ${rpj(s.cancel)} (${p1(div(s.cancel, s.gross))})${s.refund ? ` · refund ${rpj(s.refund)}` : ''}`);
    if (pf === 'tiktok_shop') {
      if (tr) {
        const conv = div(tr.customers, tr.visitors);
        L.push(`   Traffic ${n0(tr.visitors)} visitor (${delta(tr.visitors, trPrev?.visitors)}) · konversi ${p1(conv)} · klik produk ${n0(tr.product_clicks)}`);
        L.push(`   Sumber GMV (Shop Analytics, dasar paid): LIVE ${rpj(tr.live)} (${p1(div(tr.live, tr.gmv))}) · Video ${rpj(tr.video)} (${p1(div(tr.video, tr.gmv))}) · Kartu produk/etalase ${rpj(tr.card)} (${p1(div(tr.card, tr.gmv))}). Pisah official/affiliate per sumber: ${NA}`);
      } else L.push(`   Traffic & sumber GMV: ${NA}`);
    } else L.push(`   Traffic, konversi & sumber GMV Shopee: ${NA} (tidak tersedia di API Shopee)`);
  }

  // 3. LIVE
  L.push('', '*3. LIVE Shop (official, H-1)*');
  for (const pf of ['tiktok_shop', 'shopee'] as const) {
    const lp = d.live.by_platform?.[pf]; const tgtM = d.live.targets_month?.[pf === 'tiktok_shop' ? 'tiktok' : 'shopee'];
    const dailyT = ok(tgtM) ? tgtM / t.days_in_month : null;
    if (!lp || !lp.sessions) { L.push(`• *${PF[pf]}*: belum ada sesi official / ${NA}`); continue; }
    const gpj = div(lp.gmv, ok(lp.minutes) ? lp.minutes / 60 : null);
    L.push(`• *${PF[pf]}*: ${lp.sessions} sesi · ${ok(lp.minutes) ? f1.format(lp.minutes / 60) : NA} jam · GMV ${rpj(lp.gmv)}${dailyT ? ` (${p1(div(lp.gmv, dailyT))} target harian ${rpj(dailyT)})` : ''} · GMV/jam ${rpj(gpj)}`);
    L.push(`   Views ${n0(lp.views)} · viewers unik ${pf === 'shopee' ? `${NA} (API Shopee)` : n0(lp.viewers)} · klik produk ${pf === 'shopee' ? NA : n0(lp.product_clicks)} · order ${n0(lp.orders)} · AOV ${rpj(div(lp.gmv, lp.orders))}${pf === 'tiktok_shop' ? ` · click-to-order ${p1(div(lp.orders, lp.product_clicks))} · viewer-to-order ${p1(div(lp.orders, lp.viewers))}` : ''}`);
    if (lp.sessions_no_metric) L.push(`   ⚠️ ${lp.sessions_no_metric} sesi tanpa metrik (terdeteksi setelah live selesai)`);
    const ss = (d.live.sessions?.[pf] ?? []).filter((x) => ok(x.gmv) && (Number(x.gmv) > 0 || Number(x.views ?? 0) > 0));
    const fmt = (x: LiveSession) => `${esc(x.host ?? '?')} ${x.start ?? ''}–${x.end ?? ''} ${rpj(x.gmv)} (${rpj(div(x.gmv, ok(x.minutes) ? Number(x.minutes) / 60 : null))}/jam)`;
    if (ss.length) L.push(`   Top: ${ss.slice(0, 2).map(fmt).join(' · ')}${ss.length > 2 ? ` | Bawah: ${fmt(ss[ss.length - 1])}` : ''}`);
    if (lp.aff_sessions > 0) L.push(`   Affiliate (terpisah): ${lp.aff_sessions} sesi · GMV ${rpj(lp.aff_gmv)} (GMV affiliate lengkap di modul KOL)`);
  }

  // 4. SKU
  L.push('', '*4. Winning SKU (H-1, single SKU)*');
  const skus = (d.skus ?? []).filter((s) => ok(s.gmv_h1));
  for (const [i, s] of skus.slice(0, 8).entries()) {
    const pfq = Object.entries(s.qty_h1_platform ?? {}).map(([k, v]) => `${PF[k] ?? k} ${n0(v)}`).join('/');
    const warn = ok(s.days_left) && s.days_left < 14 ? ' ⚠️' : '';
    L.push(`${i + 1}. ${s.priority ? '⭐ ' : ''}${shortName(s.name)}: ${rpj(s.gmv_h1)} · ${n0(s.qty_h1)} pcs (${pfq || NA}) · laju ${ok(s.velocity_7d) ? f1.format(s.velocity_7d) : NA}/hari · stok ${n0(s.stock)} ≈ ${ok(s.days_left) ? `${f1.format(s.days_left)} hari` : NA}${warn}`);
  }
  const lowGuard = (d.skus ?? []).filter((s) => (s.priority || s.guard) && ok(s.days_left) && s.days_left < 14 && !skus.slice(0, 8).includes(s));
  for (const s of lowGuard) L.push(`   ⚠️ ${shortName(s.name)}: stok ${n0(s.stock)} ≈ ${f1.format(Number(s.days_left))} hari`);
  L.push('   _Stok = stok dashboard (sumber kebenaran Pusat Integrasi); sell-through & gap target per SKU Final Sale: N/A sampai daftar SKU Final Sale Master Control dipetakan._');

  // 5. Ads
  L.push('', '*5. Ads (H-1, GMV atribusi platform, tidak dijumlah dengan GMV toko)*');
  const ch = d.ads.channels ?? {}; let spend = 0;
  const rows: [string, string][] = [['tiktok_gmv_max', 'TikTok GMV Max'], ['tiktok_auction', 'TikTok Auction'], ['shopee_ads', 'Shopee Ads'], ['meta_cpas', 'Meta CPAS'], ['meta_wa', 'Meta WhatsApp']];
  for (const [k, label] of rows) {
    const c = ch[k]; if (!c || !ok(c.spend)) { L.push(`• ${label}: ${NA}`); continue; }
    spend += Number(c.spend);
    L.push(`• ${label}: spend ${rpj(c.spend)} · GMV atribusi ${rpj(c.revenue)} · ROAS ${ok(c.roas) ? f1.format(c.roas) : NA}`);
  }
  if (h1) L.push(`• Total spend ${rpj(spend)} = ${p1(div(spend, h1.gross))} dari GMV toko (TACoS) · margin kontribusi setelah HPP/fee/komisi: ${NA} (fee & komisi belum tervalidasi)`);

  // 6. Pareto
  L.push('', '*6. Pareto keputusan*');
  const fs = findings(d).slice(0, 3);
  if (!fs.length) L.push('• Tidak ada anomali besar dari aturan otomatis.');
  fs.forEach((f, i) => L.push(`${i + 1}. ${f.finding}\n   → ${f.action} _(dampak est. ${rpj(f.impact)}, PIC ${f.pic})_`));

  // Sumber & kesegaran
  const fr = d.freshness as Record<string, unknown> & { shop_orders?: Record<string, string> };
  L.push('', `_Sumber: Pusat Integrasi · pesanan TikTok ${hm(fr.shop_orders?.tiktok_shop)}, Shopee ${hm(fr.shop_orders?.shopee)} · traffic TikTok ${hm(fr.tiktok_traffic)} · LIVE ${hm(fr.live_sessions)} · iklan ${hm(fr.ads_campaign_daily)} · Meta ${hm(fr.meta_ads)} · stok ${hm(fr.stock)}. Detail di dashboard._`);
  return L.join('\n');
}

function addDays(iso: string, n: number): string {
  const x = new Date(`${iso}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10);
}

// Final Sale dibanding target hanya untuk 31 SKU program (bukan seluruh toko).
export function finalSaleLine(d: ParetoData): string {
  const t = d.targets; const fs = d.final_sale;
  if (!fs || !fs.sku_count) return `   Final Sale (${fs?.sku_count ?? 0} SKU program): ${NA}`;
  const g = ok(t.final_sale_gmv) ? t.final_sale_gmv : null; const p = ok(t.final_sale_pcs) ? t.final_sale_pcs : null;
  const h = `   Final Sale ${fs.sku_count} SKU program, H-1: paid net ${rpj(fs.h1_net)}${g ? ` vs ${rpj(g)} (${p1(fs.h1_net / g)})` : ''} · ${n0(fs.h1_pcs)} pcs${p ? ` vs ${n0(p)} (${p1(fs.h1_pcs / p)})` : ''}`;
  const c = `   Kumulatif ${dShort(fs.start)}–${dShort(d.h1)} (${fs.days} hari): ${rpj(fs.cum_net)}${g ? ` vs ${rpj(g * fs.days)} (${p1(fs.cum_net / (g * fs.days))})` : ''} · ${n0(fs.cum_pcs)} pcs${p ? ` vs ${n0(p * fs.days)}` : ''} _(est. Pusat Integrasi, SKU single; angka resmi di Final Sale Master Control)_`;
  return `${h}\n${c}`;
}
