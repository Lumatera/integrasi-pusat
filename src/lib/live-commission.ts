// Komisi host live, alur "brief v5" dari Dashboard Live Host (situs asal). Semua angka per bulan.
//   dasar organik = (omzet TikTok − biaya iklan TikTok host) + (omzet Shopee − alokasi iklan Shopee menurut porsi omzet)
//   target host   = target manual, atau sisa target divisi dibagi menurut rata-rata porsi organik 3 bulan sebelumnya
//   pengali       = capaian < 50% → 0; < 80% → 0,5; < 100% → 0,8; ≥ 100% → 1
//   faktor divisi = capaian divisi < 100% → faktor_divisi_bawah (0,8), selain itu 1
//   komisi utama  = floor(dasar × tarif_utama × pengali × faktor divisi)
//   bonus hadir   = floor(dasar × tarif hadir); tarif: hadir/shift < 80% → 0; < 90% → 0,1%; < 100% → 0,15%; 100% → 0,2%
//   anggaran      = round(total dasar × plafon_total)

// shift_wajib = cadangan untuk host yang tipe kerjanya belum diatur; shift_wajib_tipe = shift wajib per tipe kerja.
export interface Params { tarif_utama: number; faktor_divisi_bawah: number; plafon_total: number; plafon_bonus: number; shift_wajib: number; shift_wajib_tipe?: Partial<Record<WorkType, number>>; leaders?: string[] }
export interface HostMonth { host_code: string; tt_omzet: number | null; sp_omzet: number | null; tt_sessions: number; sp_sessions: number }
export interface AdsMonth { tt_total: number | null; tt_source: string | null; sp_total: number | null; sp_source: string | null; tt_host: Record<string, number> }
export interface MonthData { month: string; hosts: HostMonth[]; ads: AdsMonth | null }
export interface TargetRow { host_code: string; platform: 'tiktok' | 'shopee'; target: number }
export interface Attendance { host_code: string; hadir: number | null; izin: number | null; sakit: number | null; cuti: number | null; alpa: number | null; note: string | null }

const n = (v: unknown) => (v == null ? 0 : Number(v) || 0);

export function organic(md: MonthData) {
  const ads = md.ads;
  const ttTotalOmzet = md.hosts.reduce((s, h) => s + n(h.tt_omzet), 0);
  const spTotalOmzet = md.hosts.reduce((s, h) => s + n(h.sp_omzet), 0);
  const ttHostManual = ads?.tt_host ?? {};
  const manualSum = Object.values(ttHostManual).reduce((s, v) => s + n(v), 0);
  const ttRest = ads?.tt_total != null ? Math.max(0, n(ads.tt_total) - manualSum) : null;
  const restOmzet = md.hosts.filter((h) => ttHostManual[h.host_code] == null).reduce((s, h) => s + n(h.tt_omzet), 0);
  return md.hosts.map((h) => {
    const ttOmzet = n(h.tt_omzet); const spOmzet = n(h.sp_omzet);
    const ttBiaya = ttHostManual[h.host_code] != null ? n(ttHostManual[h.host_code])
      : ttRest != null && restOmzet > 0 ? ttRest * (ttOmzet / restOmzet) : 0;
    const spAds = ads?.sp_total != null && spTotalOmzet > 0 ? n(ads.sp_total) * (spOmzet / spTotalOmzet) : null;
    const ttOrganic = Math.max(0, ttOmzet - ttBiaya);
    const spOrganic = Math.max(0, spOmzet - (spAds ?? 0));
    return { host: h.host_code, ttOmzet, ttBiaya, ttOrganic, spOmzet, spAds, spOrganic, totalOmzet: ttOmzet + spOmzet, dasar: ttOrganic + spOrganic,
      sessions: n(h.tt_sessions) + n(h.sp_sessions), ttTotalOmzet, spTotalOmzet };
  });
}

// Target per host untuk bulan berjalan (manual dulu; sisanya dari histori 3 bulan)
export function hostTargets(hosts: string[], targets: TargetRow[], history: MonthData[]) {
  const div = { tiktok: targets.find((t) => t.host_code === '' && t.platform === 'tiktok')?.target ?? null, shopee: targets.find((t) => t.host_code === '' && t.platform === 'shopee')?.target ?? null };
  const res: Record<string, { tiktok: number | null; shopee: number | null; total: number | null; srcTT: string; srcSP: string }> = {};
  for (const h of hosts) res[h] = { tiktok: null, shopee: null, total: null, srcTT: 'belum', srcSP: 'belum' };
  const prev = history.map(organic);
  for (const pf of ['tiktok', 'shopee'] as const) {
    let manualSum = 0; const rest: string[] = [];
    for (const h of hosts) {
      const t = targets.find((x) => x.host_code === h && x.platform === pf);
      if (t) { res[h][pf] = Number(t.target); res[h][pf === 'tiktok' ? 'srcTT' : 'srcSP'] = 'manual'; manualSum += Number(t.target); } else rest.push(h);
    }
    const divT = div[pf];
    if (divT == null || !rest.length) continue;
    const remaining = Math.max(0, divT - manualSum);
    const share: Record<string, number> = {};
    for (const h of rest) {
      const xs: number[] = [];
      for (const mo of prev) {
        const tot = mo.reduce((s, r) => s + (pf === 'tiktok' ? r.ttOrganic : r.spOrganic), 0);
        const r = mo.find((x) => x.host === h);
        if (!r || tot <= 0) continue;
        if (pf === 'tiktok' ? !(r.ttOmzet > 0 || r.ttBiaya > 0) : !(r.spOmzet > 0)) continue;
        xs.push((pf === 'tiktok' ? r.ttOrganic : r.spOrganic) / tot);
      }
      if (xs.length) share[h] = xs.reduce((a, b) => a + b, 0) / xs.length;
    }
    const sum = Object.values(share).reduce((a, b) => a + b, 0);
    if (sum > 0) for (const h of Object.keys(share)) { res[h][pf] = remaining * (share[h] / sum); res[h][pf === 'tiktok' ? 'srcTT' : 'srcSP'] = 'histori'; }
  }
  for (const h of hosts) { const r = res[h]; r.total = r.tiktok == null && r.shopee == null ? null : n(r.tiktok) + n(r.shopee); }
  return { perHost: res, division: div.tiktok == null || div.shopee == null ? null : div.tiktok + div.shopee, divTikTok: div.tiktok, divShopee: div.shopee };
}

const pengali = (c: number) => (c < 0.5 ? 0 : c < 0.8 ? 0.5 : c < 1 ? 0.8 : 1);
const tarifHadir = (k: number) => (k < 0.8 ? 0 : k < 0.9 ? 0.001 : k < 1 ? 0.0015 : 0.002);

// Tipe kerja host: Full-Time & Freelance masuk perhitungan komisi; Part-Time tidak (omzetnya tetap dihitung ke capaian divisi).
export type WorkType = 'full_time' | 'freelance' | 'part_time';
export const WORK_TYPE_LABEL: Record<WorkType, string> = { full_time: 'Full-Time', freelance: 'Freelance', part_time: 'Part-Time' };
export const WORK_TYPES: WorkType[] = ['full_time', 'freelance', 'part_time'];
export const earnsCommission = (wt: string | null | undefined) => wt !== 'part_time';
// Shift wajib per bulan menurut tipe kerja: Full-Time 36, Freelance 26, Part-Time 12 (minimal; di atasnya lembur).
export const SHIFT_WAJIB_DEFAULT: Record<WorkType, number> = { full_time: 36, freelance: 26, part_time: 12 };
export function shiftWajib(p: Params, wt: string | null | undefined): number {
  if (wt === 'full_time' || wt === 'freelance' || wt === 'part_time') return p.shift_wajib_tipe?.[wt] ?? SHIFT_WAJIB_DEFAULT[wt];
  return p.shift_wajib;
}

export function commission(cur: ReturnType<typeof organic>, tg: ReturnType<typeof hostTargets>, att: Attendance[], p: Params, noCommission: Set<string> = new Set(), workType: Map<string, string | null> = new Map()) {
  const totalDasar = cur.reduce((s, r) => s + r.dasar, 0);
  const capDiv = tg.division && tg.division > 0 ? totalDasar / tg.division : null;
  const faktor = capDiv == null ? null : capDiv < 1 ? p.faktor_divisi_bawah : 1;
  const rows = cur.map((r) => {
    const t = tg.perHost[r.host];
    const capaian = t?.total && t.total > 0 ? r.dasar / t.total : null;
    const mult = capaian == null ? null : pengali(capaian);
    const a = att.find((x) => x.host_code === r.host);
    const hadir = a?.hadir;
    const wt = workType.get(r.host) ?? null;
    const wajib = shiftWajib(p, wt);
    const kehadiran = hadir == null || wajib <= 0 ? null : Math.min(1, hadir / wajib);
    // Part-Time: shift di atas minimal dihitung lembur
    const lembur = wt === 'part_time' && hadir != null ? Math.max(0, hadir - wajib) : null;
    const tHadir = kehadiran == null ? null : tarifHadir(kehadiran);
    const eligible = !noCommission.has(r.host);
    const utama = !eligible || mult == null || faktor == null ? null : Math.floor(r.dasar * p.tarif_utama * mult * faktor);
    const bonus = !eligible || tHadir == null ? null : Math.floor(r.dasar * tHadir);
    const total = utama == null && bonus == null ? null : n(utama) + n(bonus);
    const absen = a ? n(a.hadir) + n(a.izin) + n(a.sakit) + n(a.cuti) + n(a.alpa) : null;
    return { ...r, eligible, target: t?.total ?? null, targetSrc: t ? `${t.srcTT}/${t.srcSP}` : '', capaian, pengali: mult, hadir: hadir ?? null, wajib, lembur, kehadiran, tarifHadir: tHadir,
      komisiUtama: utama, bonus, total, warningHadir: a && absen != null && absen < wajib ? `Total hadir+izin+sakit+cuti+alpa ${absen} < ${wajib}` : null };
  });
  const totalUtama = rows.reduce((s, r) => s + n(r.komisiUtama), 0);
  const totalBonus = rows.reduce((s, r) => s + n(r.bonus), 0);
  const anggaran = Math.round(totalDasar * p.plafon_total);
  return { rows: rows.sort((a, b) => b.dasar - a.dasar), summary: { totalDasar, targetDivisi: tg.division, capDiv, faktor, anggaran, plafonBonus: Math.round(totalDasar * p.plafon_bonus),
    totalUtama, totalBonus, totalDibayar: totalUtama + totalBonus, sisa: anggaran - (totalUtama + totalBonus) } };
}

// Satu langkah lengkap untuk satu bulan (dipakai halaman Komisi Live dan PDF-nya agar angkanya selalu sama)
export interface LiveMonthInput {
  params: Params; history: MonthData[]; targets: TargetRow[]; attendance: Attendance[];
  hosts: { code: string; work_type?: string | null }[];
}
export function liveCommissionMonth(d: LiveMonthInput) {
  const cur = organic(d.history[0]);
  const tg = hostTargets(cur.map((r) => r.host), d.targets, d.history.slice(1));
  const wtOf = new Map(d.hosts.map((h) => [h.code, h.work_type ?? null]));
  const noComm = new Set(cur.map((r) => r.host).filter((h) => !earnsCommission(wtOf.get(h))));
  const c = commission(cur, tg, d.attendance, d.params, noComm, wtOf);
  const leaders = d.params.leaders?.length ? d.params.leaders : LEADERS_DEFAULT;
  return { c, tg, wtOf, ads: d.history[0].ads, lead: leaderCommission(c, leaders) };
}

// Komisi leader Live (Karin & Tommy), dari kinerja satu divisi. Tiap leader menerima jumlah penuh:
//   tarif         = capaian divisi < 65% → 0; < 85% → 0,05%; < 100% → 0,1%; ≥ 100% → 0,15% (× total dasar organik)
//   bonus disiplin= 0,02% × total dasar bila rata-rata kehadiran host Full-Time & Freelance ≥ 90%
//   anggaran      = dibayar dari sisa anggaran setelah komisi host; bila tidak cukup, sisa dibagi rata ke semua leader
export const LEADER_RULES = { bonusRate: 0.0002, minKehadiran: 0.9 };
export const LEADERS_DEFAULT = ['KARIN', 'TOMMY'];
export const leaderRate = (cap: number) => (cap < 0.65 ? 0 : cap < 0.85 ? 0.0005 : cap < 1 ? 0.001 : 0.0015);

export function leaderCommission(c: ReturnType<typeof commission>, leaders: string[]) {
  const { totalDasar, capDiv, sisa } = c.summary;
  const tarif = capDiv == null ? null : leaderRate(capDiv);
  const hadir = c.rows.filter((r) => r.eligible && r.kehadiran != null).map((r) => r.kehadiran as number);
  const avgHadir = hadir.length ? hadir.reduce((a, b) => a + b, 0) / hadir.length : null;
  const utama = tarif == null ? null : Math.floor(totalDasar * tarif);
  const bonus = avgHadir == null ? null : avgHadir >= LEADER_RULES.minKehadiran ? Math.floor(totalDasar * LEADER_RULES.bonusRate) : 0;
  const perLeader = utama == null && bonus == null ? null : n(utama) + n(bonus);
  const tersedia = Math.max(0, sisa);
  const dipotong = perLeader != null && leaders.length > 0 && perLeader * leaders.length > tersedia;
  const dibayar = perLeader == null ? null : dipotong ? Math.floor(tersedia / leaders.length) : perLeader;
  const total = n(dibayar) * leaders.length;
  return {
    tarif, avgHadir, utama, bonus, perLeader, dibayar, dipotong, total, sisaAkhir: sisa - total,
    rows: leaders.map((name) => ({ name, tarif, utama, bonus, hitung: perLeader, dibayar, ket: dipotong ? 'Dibatasi sisa anggaran' : null })),
  };
}
