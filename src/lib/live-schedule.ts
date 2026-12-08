// Jadwal Host Live: pengecekan (libur, bentrok jam, 8 jam nonstop, kosong), rekap per host, dan usulan pengganti.
// Aturan sama dengan spreadsheet "Jadwal Live Host Scentplus".

export interface Slot { slot_no: number; platform: 'tiktok' | 'shopee'; start_time: string; end_time: string; zoom_position: string | null }
export interface SHost { code: string; name: string | null; zoom_name: string | null; employment: string | null; active: boolean; target: number | null }
export interface Assign { date: string; slot: number; host: string; note?: string }
export interface Leave { date: string; host_code: string; kind: string; note: string | null }
export interface Problem { date: string; slot: number; host: string | null; kind: 'libur' | 'bentrok' | 'nonstop' | 'kosong'; text: string }

const H = 3600e3;
const hm = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
export const slotLabel = (s: Slot) => `${s.platform === 'tiktok' ? 'TIKTOK' : 'SHOPEE'} ${s.start_time.slice(0, 2)}–${s.end_time.slice(0, 2)}`;
function interval(a: Assign, slots: Map<number, Slot>) {
  const s = slots.get(a.slot)!;
  const base = Date.parse(`${a.date}T00:00:00Z`);
  const st = base + hm(s.start_time) * 60e3;
  let en = base + hm(s.end_time) * 60e3;
  if (en <= st) en += 24 * H;
  return { st, en, platform: s.platform };
}
export function daysOf(month: string): string[] {
  const [y, m] = month.split('-').map(Number);
  const n = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Array.from({ length: n }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
}
const shiftDay = (d: string, k: number) => new Date(Date.parse(`${d}T00:00:00Z`) + k * 24 * H).toISOString().slice(0, 10);

export function analyze(month: string, slotsArr: Slot[], all: Assign[], leaves: Leave[]) {
  const slots = new Map(slotsArr.map((s) => [s.slot_no, s]));
  const leaveSet = new Set(leaves.map((l) => `${l.date}|${l.host_code}`));
  const byHost = new Map<string, (Assign & { st: number; en: number; platform: string })[]>();
  for (const a of all) { const iv = interval(a, slots); const arr = byHost.get(a.host) ?? []; arr.push({ ...a, ...iv }); byHost.set(a.host, arr); }
  const problems: Problem[] = [];
  const inMonth = (d: string) => d.startsWith(month);
  for (const [host, arr] of byHost) {
    if (host === 'PART_TIME') continue;
    arr.sort((a, b) => a.st - b.st);
    for (const a of arr) {
      if (!inMonth(a.date)) continue;
      const s = slots.get(a.slot)!;
      if (leaveSet.has(`${a.date}|${host}`)) problems.push({ date: a.date, slot: a.slot, host, kind: 'libur', text: `${host} libur tapi dijadwalkan ${slotLabel(s)}` });
      for (const b of arr) {
        if (b === a) continue;
        if (b.st < a.en && a.st < b.en) problems.push({ date: a.date, slot: a.slot, host, kind: 'bentrok', text: `${host} bentrok: ${slotLabel(s)} dengan ${slotLabel(slots.get(b.slot)!)}${b.date !== a.date ? ` (${b.date.slice(8)}/${b.date.slice(5, 7)})` : ''}` });
        else if (b.platform === a.platform && b.en === a.st) problems.push({ date: a.date, slot: a.slot, host, kind: 'nonstop', text: `${host} 8 jam nonstop: ${slotLabel(slots.get(b.slot)!)}${b.date !== a.date ? ` (${b.date.slice(8)}/${b.date.slice(5, 7)})` : ''} lanjut ${slotLabel(s)}` });
      }
    }
  }
  const filled = new Set(all.map((a) => `${a.date}|${a.slot}`));
  for (const d of daysOf(month)) for (const s of slotsArr) if (!filled.has(`${d}|${s.slot_no}`)) problems.push({ date: d, slot: s.slot_no, host: null, kind: 'kosong', text: `Slot ${slotLabel(s)} kosong` });
  return problems;
}

// Rekap per host (sesi di bulan ini). Sesi malam = slot yang seluruhnya di 22:00–07:00 (02–06, 03–07, 22–02, 23–03), sama dengan spreadsheet.
export function recap(month: string, slotsArr: Slot[], all: Assign[], leaves: Leave[], hosts: SHost[]) {
  const slots = new Map(slotsArr.map((s) => [s.slot_no, s]));
  return hosts.filter((h) => h.active || all.some((a) => a.host === h.code && a.date.startsWith(month))).map((h) => {
    const mine = all.filter((a) => a.host === h.code && a.date.startsWith(month));
    const tt = mine.filter((a) => slots.get(a.slot)!.platform === 'tiktok').length;
    const malam = mine.filter((a) => { const st = hm(slots.get(a.slot)!.start_time) / 60; return st >= 22 || st < 6; }).length;
    const weekend = mine.filter((a) => { const wd = new Date(`${a.date}T00:00:00Z`).getUTCDay(); return wd === 0 || wd === 6; }).length;
    const total = mine.length;
    return {
      host: h.code, zoom_name: h.zoom_name, employment: h.employment, target: h.target, tiktok: tt, shopee: total - tt, total,
      selisih: h.target == null ? null : total - h.target, jam: total * 4, libur: leaves.filter((l) => l.host_code === h.code && l.date.startsWith(month)).length,
      malam, pct_malam: total ? malam / total : null, weekend,
    };
  }).filter((r) => r.total > 0 || r.target);
}

// Usulan pengganti untuk sesi bermasalah: host tidak libur, maks. 2 sesi per hari, tidak bentrok/nonstop, prioritas yang sesinya masih di bawah target.
// Usulan utama diterapkan berurutan sehingga gabungan semua usulan utama tidak menimbulkan masalah baru.
export function suggestions(month: string, slotsArr: Slot[], all: Assign[], leaves: Leave[], hosts: SHost[], problems: Problem[]) {
  const slots = new Map(slotsArr.map((s) => [s.slot_no, s]));
  const leaveSet = new Set(leaves.map((l) => `${l.date}|${l.host_code}`));
  const state = all.map((a) => ({ ...a }));
  const pool = hosts.filter((h) => h.active && h.code !== 'PART_TIME' && h.target != null);
  const targets = problems.filter((p) => p.kind !== 'kosong' || true)
    .filter((p, i, arr) => arr.findIndex((q) => q.date === p.date && q.slot === p.slot) === i)
    .filter((p) => p.kind !== 'bentrok' || true);
  const ok = (host: string, date: string, slot: number) => {
    if (leaveSet.has(`${date}|${host}`)) return false;
    const mine = state.filter((a) => a.host === host && !(a.date === date && a.slot === slot));
    if (mine.filter((a) => a.date === date).length >= 2) return false;
    const iv = interval({ date, slot, host }, slots);
    for (const b of mine) {
      if (Math.abs(Date.parse(b.date) - Date.parse(date)) > 2 * 24 * H) continue;
      const jv = interval(b, slots);
      if (jv.st < iv.en && iv.st < jv.en) return false;
      if (jv.platform === iv.platform && (jv.st === iv.en || jv.en === iv.st)) return false;
    }
    return true;
  };
  const totalOf = (h: string) => state.filter((a) => a.host === h && a.date.startsWith(month)).length;
  return targets.map((p) => {
    const cand = pool.filter((h) => h.code !== p.host && ok(h.code, p.date, p.slot))
      .sort((a, b) => (totalOf(a.code) - (a.target ?? 0)) - (totalOf(b.code) - (b.target ?? 0)) || totalOf(a.code) - totalOf(b.code));
    const main = cand[0]?.code ?? null;
    if (main) { const cur = state.find((a) => a.date === p.date && a.slot === p.slot); if (cur) cur.host = main; else state.push({ date: p.date, slot: p.slot, host: main }); }
    return { date: p.date, slot: slotLabel(slots.get(p.slot)!), slot_no: p.slot, awal: p.host, masalah: p.text, utama: main, alternatif: cand.slice(1, 3).map((c) => c.code).join(' / ') || null };
  });
}

export { shiftDay };
