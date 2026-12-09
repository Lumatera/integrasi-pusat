// Komisi CS CRM (WhatsApp Commerce), port dari Dashboard Team Dea (dbcscrm) dengan data asli dari API Wacommerce.
//   omzet valid    = Σ (total − ongkir) pesanan PAID yang ditangani CS, bulan dari waktu bayar (WIB)
//   syarat lolos   = poin ≥ 15.000, lead baru ≥ 400, outbound ≥ 10.000 (poin, lead baru, outbound dari /metrics)
//   tarif omzet    = < 15 jt → 0; < 40 jt → 1%; < 65 jt → 1,5%; < 100 jt → 2%; ≥ 100 jt → 2,5% (0 bila tidak lolos;
//                    syarat lolos hanya menahan komisi omzet, bonus conversion dan growth tetap dihitung seperti di dbcscrm)
//   conversion tim = closing unik ÷ lead baru tim; pengali: < 8% → 0; < 10% → 15; < 12% → 20; < 15% → 25; < 18% → 30; ≥ 18% → 35
//   bonus convers. = poin × pengali (rupiah)
//   bonus growth   = 0,5% × omzet bila growth ≥ 20%, conversion tim ≥ 10%, dan omzet bulan lalu > 0
//   bersih         = bruto − potongan sistem 5%
// Leader: tarif omzet tim menurut capaian target (< 65% → 0; < 75% → 0,5%; < 85% → 0,75%; < 95% → 1%; ≥ 95% → 1,5%),
//   bonus conversion = rata-rata poin CS ber-omzet × pengali, bonus growth = 0,5% × omzet tim dengan syarat yang sama.

export const RULES = { minPoin: 15_000, minLeads: 400, minOutbound: 10_000, potongan: 0.05, growthMin: 0.2, growthConvMin: 0.1, growthRate: 0.005 };

export interface OrderAgg { user_id: number | null; name: string; orders: number; buyers: number; omzet: number; omzet_prev: number }
export interface CsMetric { user_id: number; name: string | null; role: string | null; counts: Record<string, number> | null; total_points: number | null; outbound: number | null }
export interface TeamMetric { closing: number | null; total_leads: number | null; outbound: number | null; conversations: number | null; weights: Record<string, number> | null }
export interface CrmMonth { month: string; orders: OrderAgg[]; metrics: CsMetric[]; team: TeamMetric | null; target: number | null; synced_at: string | null }

export function omzetRate(omzet: number, lolos: boolean): number {
  if (!lolos || omzet < 15_000_000) return 0;
  if (omzet < 40_000_000) return 0.01;
  if (omzet < 65_000_000) return 0.015;
  if (omzet < 100_000_000) return 0.02;
  return 0.025;
}

export function conversionMultiplier(conv: number): number {
  if (conv < 0.08) return 0;
  if (conv < 0.1) return 15;
  if (conv < 0.12) return 20;
  if (conv < 0.15) return 25;
  if (conv < 0.18) return 30;
  return 35;
}

export function leaderRate(capaian: number): number {
  if (capaian < 0.65) return 0;
  if (capaian < 0.75) return 0.005;
  if (capaian < 0.85) return 0.0075;
  if (capaian < 0.95) return 0.01;
  return 0.015;
}

const n = (v: unknown) => (v == null ? 0 : Number(v) || 0);
const EXCLUDE = new Set(['admin', 'tanpa cs', 'none', 'unknown']);

export function crmCommission(d: CrmMonth, leaderName = 'Dea') {
  const hasMetrics = d.metrics.length > 0;
  const metricBy = new Map(d.metrics.map((m) => [m.user_id, m]));
  const leadsTim = d.metrics.reduce((s, m) => s + n(m.counts?.new_lead), 0);
  const closing = d.team?.closing ?? null;
  const conv = closing != null && leadsTim > 0 ? closing / leadsTim : null;
  const pengali = conv == null ? 0 : conversionMultiplier(conv);

  // Seperti dbcscrm: yang dihitung hanya CS yang punya omzet PAID bulan ini
  const ids = new Set<number>();
  for (const o of d.orders) if (o.user_id != null && o.omzet > 0) ids.add(o.user_id);

  const rows = [...ids].map((id) => {
    const o = d.orders.find((x) => x.user_id === id);
    const m = metricBy.get(id);
    const name = m?.name ?? o?.name ?? `CS ${id}`;
    const omzet = n(o?.omzet); const omzetPrev = n(o?.omzet_prev);
    const poin = m ? n(m.total_points) : null;
    const leads = m ? n(m.counts?.new_lead) : null;
    const outbound = m ? n(m.outbound) : null;
    const lolos = poin != null && leads != null && outbound != null
      && poin >= RULES.minPoin && leads >= RULES.minLeads && outbound >= RULES.minOutbound;
    const tarif = omzetRate(omzet, lolos);
    const komisiOmzet = Math.floor(omzet * tarif);
    const bonusConversion = poin != null ? Math.floor(poin * pengali) : 0;
    const growth = omzetPrev > 0 ? (omzet - omzetPrev) / omzetPrev : null;
    const bonusGrowth = growth != null && growth >= RULES.growthMin && conv != null && conv >= RULES.growthConvMin ? Math.floor(omzet * RULES.growthRate) : 0;
    const bruto = komisiOmzet + bonusConversion + bonusGrowth;
    const potongan = Math.floor(bruto * RULES.potongan);
    const kurang: string[] = [];
    if (!m) kurang.push('metrik belum tersinkron');
    else {
      if (n(poin) < RULES.minPoin) kurang.push('poin');
      if (n(leads) < RULES.minLeads) kurang.push('lead baru');
      if (n(outbound) < RULES.minOutbound) kurang.push('outbound');
    }
    return {
      id, name, isLeader: name.trim().toLowerCase() === leaderName.toLowerCase(),
      orders: n(o?.orders), buyers: n(o?.buyers), omzet, omzetPrev, growth, poin, leads, outbound, lolos,
      ket: lolos ? null : `Belum lolos: ${kurang.join(', ')}`,
      tarif, komisiOmzet, bonusConversion, bonusGrowth, bruto, potongan, bersih: bruto - potongan,
    };
  }).filter((r) => !EXCLUDE.has(r.name.trim().toLowerCase()) && !r.isLeader)
    .sort((a, b) => b.omzet - a.omzet);

  const omzetTim = d.orders.filter((o) => !EXCLUDE.has(o.name.trim().toLowerCase())).reduce((s, o) => s + n(o.omzet), 0);
  const omzetTimPrev = d.orders.filter((o) => !EXCLUDE.has(o.name.trim().toLowerCase())).reduce((s, o) => s + n(o.omzet_prev), 0);
  const capaian = d.target ? omzetTim / d.target : null;
  const lTarif = capaian == null ? 0 : leaderRate(capaian);
  const withOmzet = rows.filter((r) => r.omzet > 0 && r.poin != null);
  const avgPoin = withOmzet.length ? withOmzet.reduce((s, r) => s + n(r.poin), 0) / withOmzet.length : 0;
  const growthTim = omzetTimPrev > 0 ? (omzetTim - omzetTimPrev) / omzetTimPrev : null;
  const lKomisi = Math.floor(omzetTim * lTarif);
  const lConv = Math.floor(avgPoin * pengali);
  const lGrowth = growthTim != null && growthTim >= RULES.growthMin && conv != null && conv >= RULES.growthConvMin ? Math.floor(omzetTim * RULES.growthRate) : 0;
  const lBruto = lKomisi + lConv + lGrowth;
  const lPotongan = Math.floor(lBruto * RULES.potongan);
  const leader = { name: leaderName, tarif: lTarif, komisiOmzet: lKomisi, bonusConversion: lConv, bonusGrowth: lGrowth, bruto: lBruto, potongan: lPotongan, bersih: lBruto - lPotongan, avgPoin, growth: growthTim };

  return {
    hasMetrics, rows, leader,
    team: { omzet: omzetTim, omzetPrev: omzetTimPrev, target: d.target, capaian, leads: hasMetrics ? leadsTim : null, closing, conv, pengali, totalLeads: d.team?.total_leads ?? null, outbound: d.team?.outbound ?? null },
    totalPayout: rows.reduce((s, r) => s + r.bersih, 0) + leader.bersih,
  };
}
