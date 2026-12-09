// Aturan bisnis Wild Series (spesifikasi: docs/WILD-SERIES.md). Fungsi murni tanpa akses database, supaya bisa diuji.

export const PRODUCTS = [
  { code: 'DOMW50', name: 'Dominant Wild 50ml', line: 'DOMW', size: 50 },
  { code: 'SIDEFW50', name: 'Side Effect Wild 50ml', line: 'SIDEFW', size: 50 },
  { code: 'DOMW100', name: 'Dominant Wild 100ml', line: 'DOMW', size: 100 },
  { code: 'SIDEFW100', name: 'Side Effect Wild 100ml', line: 'SIDEFW', size: 100 },
] as const;
export type ProductCode = (typeof PRODUCTS)[number]['code'];
export const PRODUCT_CODES = PRODUCTS.map((p) => p.code) as ProductCode[];
export const productName = (c: string) => PRODUCTS.find((p) => p.code === c)?.name ?? c;

export const CHANNELS = ['shopee', 'tiktok_shop', 'whatsapp', 'lazada', 'blibli'] as const;
export const CHANNEL_LABEL: Record<string, string> = {
  shopee: 'Shopee', tiktok_shop: 'TikTok Shop', whatsapp: 'WhatsApp', lazada: 'Lazada', blibli: 'Blibli',
};

export const DATE_BASIS_LABEL: Record<string, string> = {
  order: 'Tanggal order', paid: 'Tanggal bayar', cod_shipped: 'COD: tanggal kirim',
  cod_shipped_estimated: 'COD: tanggal kirim (perkiraan)', upload: 'Upload spreadsheet',
};

export type InvoiceFormula = 'sales_minus_return_plus_comp' | 'sales_only';
export const FORMULA_LABEL: Record<InvoiceFormula, string> = {
  sales_minus_return_plus_comp: '(Sales − Retur + Complimentary) × hak NAI',
  sales_only: 'Sales × hak NAI (retur & complimentary dicatat terpisah)',
};

export interface AggRow { d: string; channel: string; product: string; qty: number; orders: number; value: number | null }
export interface AdjRow { kind: 'retur' | 'complimentary'; product: string; qty: number }
export interface AdjDetail { kind: 'retur' | 'complimentary'; date: string; product: string; qty: number; note: string | null }

export type ByProduct = Record<ProductCode, number>;
export const zeroByProduct = (): ByProduct => ({ DOMW50: 0, SIDEFW50: 0, DOMW100: 0, SIDEFW100: 0 });

export function sumByProduct(rows: { product: string; qty: number }[]): ByProduct {
  const out = zeroByProduct();
  for (const r of rows) if (r.product in out) out[r.product as ProductCode] += Number(r.qty) || 0;
  return out;
}
export const total = (b: Partial<Record<string, number>>) => Object.values(b).reduce<number>((t, v) => t + (Number(v) || 0), 0);

// Pencapaian = aktual ÷ target. Tidak dibatasi 100%. Target 0/kosong → null.
export function achievement(actual: number, target: number | null | undefined): { ratio: number | null; remaining: number | null } {
  if (!target) return { ratio: null, remaining: null };
  return { ratio: actual / target, remaining: target - actual };
}

// Qty bulanan = Sales − seluruh Retur + Complimentary.
export const monthlyQty = (sales: number, retur: number, comp: number) => sales - retur + comp;

// Dasar invoice sesuai formula yang berlaku pada periode.
export function invoiceBasis(formula: InvoiceFormula, sales: number, retur: number, comp: number): number {
  return formula === 'sales_minus_return_plus_comp' ? sales - retur + comp : sales;
}

// Daftar tanggal (YYYY-MM-DD) dari..sampai, inklusif.
export function daysBetween(from: string, to: string): string[] {
  const out: string[] = [];
  const d = new Date(`${from}T00:00:00Z`);
  const end = new Date(`${to}T00:00:00Z`);
  while (d <= end) { out.push(d.toISOString().slice(0, 10)); d.setUTCDate(d.getUTCDate() + 1); }
  return out;
}

export function monthRange(month: string): { from: string; to: string } {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
}

// Periode evaluasi bulanan sejak launching: bulan pertama mulai tanggal launching sampai akhir bulan itu.
export function evaluationMonths(launch: string, today: string): { month: string; from: string; to: string }[] {
  const out: { month: string; from: string; to: string }[] = [];
  let m = launch.slice(0, 7);
  while (m <= today.slice(0, 7)) {
    const r = monthRange(m);
    out.push({ month: m, from: r.from < launch ? launch : r.from, to: r.to });
    const [y, mm] = m.split('-').map(Number);
    m = mm === 12 ? `${y + 1}-01` : `${y}-${String(mm + 1).padStart(2, '0')}`;
  }
  return out;
}

export interface ReportParams {
  formula: InvoiceFormula | null;           // formula pada period_from
  formulaAtEnd: InvoiceFormula | null;      // formula pada period_to (harus sama)
  naiPct: number | null;
  hargaDasar: Partial<Record<ProductCode, number | null>>;   // tarif acuan per pcs
  hpp?: Partial<Record<ProductCode, number | null>>;          // HPP produksi per pcs (informasi, tidak mengurangi hak NAI)
}

export interface ReportProduct {
  code: ProductCode; name: string; sales: number; retur: number; comp: number; final: number;
  byChannel: Record<string, number>; basis: number | null; hargaDasar: number | null; invoice: number | null;
  // Informasi (tidak mengubah tagihan bila formula sales saja): qty retur/comp pada periode, nilai acuan 100%, HPP produksi
  returInfo?: number; compInfo?: number; gross?: number | null; hpp?: number | null; hppTotal?: number | null;
}
export interface ReportPayload {
  kind: 'daily' | 'weekly' | 'monthly'; from: string; to: string;
  products: ReportProduct[]; channels: string[];
  totals: {
    sales: number; retur: number; comp: number; final: number; basis: number | null; invoice: number | null;
    returInfo?: number; compInfo?: number; returValue?: number | null; compValue?: number | null; gross?: number | null; hppTotal?: number | null;
    // Monthly mulai Agustus: complimentary = kewajiban ke NAI (qty × tarif × hak NAI); retur bukan kewajiban (barang kembali).
    compDue?: number | null; totalDue?: number | null;
  };
  daily: { d: string; qty: number }[];
  dailyBy?: ({ d: string; total: number } & Record<ProductCode, number>)[];   // penyerapan harian per SKU
  adjRows?: AdjDetail[];                                                         // rincian retur & comp periode (diisi saat dihitung)
  sources?: { label: string; at: string | null }[];                              // cutoff sinkron tiap sumber
  formula: InvoiceFormula | null; naiPct: number | null;
  issues: string[];                         // hal yang perlu verifikasi; laporan tetap bisa dibaca
  generatedAt: string;
}

// Susun isi laporan. Daily & Weekly: hanya sales (retur & complimentary tidak ikut).
// Monthly: mengikuti formula periode — Juni–Juli (sales_minus_return_plus_comp) Sales − Retur + Complimentary;
// mulai Agustus (sales_only) sales saja seperti weekly, complimentary jadi kewajiban terpisah dan retur hanya dilampirkan.
export function buildReport(kind: ReportPayload['kind'], from: string, to: string, agg: AggRow[], adj: AdjRow[], p: ReportParams, now = new Date()): ReportPayload {
  const issues: string[] = [];
  const rows = agg.filter((r) => r.d >= from && r.d <= to);
  const sales = sumByProduct(rows);
  const useAdj = kind === 'monthly' || p.formula === 'sales_minus_return_plus_comp';
  const retur = useAdj ? sumByProduct(adj.filter((a) => a.kind === 'retur')) : zeroByProduct();
  const comp = useAdj ? sumByProduct(adj.filter((a) => a.kind === 'complimentary')) : zeroByProduct();
  // Retur & complimentary selalu dihitung sebagai informasi (ditampilkan terpisah dari tagihan sales)
  const allRetur = sumByProduct(adj.filter((a) => a.kind === 'retur'));
  const allComp = sumByProduct(adj.filter((a) => a.kind === 'complimentary'));
  const channels = [...new Set(rows.map((r) => r.channel))].sort((a, b) => CHANNELS.indexOf(a as never) - CHANNELS.indexOf(b as never));

  if (!p.formula) issues.push('Formula invoice untuk periode ini belum ada di parameter.');
  if (p.naiPct == null) issues.push('Persentase hak NAI belum diisi di parameter. Nilai rekap NAI tampil – sampai parameter diverifikasi.');
  if (p.formula && p.formulaAtEnd && p.formula !== p.formulaAtEnd) issues.push('Periode melewati perubahan formula invoice. Pisahkan laporan di tanggal perubahan formula.');
  if (p.naiPct == null) issues.push('Persentase hak NAI belum diisi di parameter.');
  const missingPrice = PRODUCT_CODES.filter((c) => p.hargaDasar[c] == null);
  if (missingPrice.length) issues.push(`Tarif acuan belum diisi untuk ${missingPrice.map(productName).join(', ')}. Nilai invoice tidak dihitung sampai parameter diverifikasi.`);

  const formulaOk = !!p.formula && (!p.formulaAtEnd || p.formula === p.formulaAtEnd);
  const products: ReportProduct[] = PRODUCTS.map((pr) => {
    const s = sales[pr.code]; const r = retur[pr.code]; const c = comp[pr.code];
    const byChannel: Record<string, number> = {};
    for (const row of rows) if (row.product === pr.code) byChannel[row.channel] = (byChannel[row.channel] ?? 0) + Number(row.qty);
    const basis = formulaOk ? invoiceBasis(p.formula!, s, r, c) : null;
    const price = p.hargaDasar[pr.code] ?? null;
    const invoice = basis != null && price != null && p.naiPct != null ? Math.round(basis * price * p.naiPct) : null;
    const hpp = p.hpp?.[pr.code] ?? null;
    return {
      code: pr.code, name: pr.name, sales: s, retur: r, comp: c,
      // Qty bulanan: Juni–Juli = Sales − Retur + Comp (metode lama); mulai Agustus sama dengan sales (retur & comp dilampirkan terpisah)
      final: kind === 'monthly' && p.formula === 'sales_minus_return_plus_comp' ? monthlyQty(s, r, c) : s, byChannel, basis, hargaDasar: price, invoice,
      returInfo: allRetur[pr.code], compInfo: allComp[pr.code], gross: price == null ? null : s * price,
      hpp, hppTotal: hpp == null ? null : s * hpp,
    };
  });
  const sum = (k: 'sales' | 'retur' | 'comp' | 'final') => products.reduce((t, x) => t + x[k], 0);
  // Complimentary ditagihkan di report bulanan (mulai Agustus). Weekly: hanya informasi. Juni–Juli: sudah masuk basis.
  const compDue = kind === 'monthly' && p.formula === 'sales_only' ? null as number | null : undefined;
  // Nilai acuan hak NAI dari qty per produk (qty × tarif × hak NAI); null bila tarif/hak NAI belum lengkap
  const valueOf = (b: ByProduct) => (p.naiPct == null || PRODUCT_CODES.some((c) => b[c] && p.hargaDasar[c] == null) ? null
    : Math.round(PRODUCT_CODES.reduce((t, c) => t + b[c] * (p.hargaDasar[c] ?? 0) * p.naiPct!, 0)));
  const basisTotal = products.every((x) => x.basis != null) ? products.reduce((t, x) => t + (x.basis ?? 0), 0) : null;
  const invTotal = products.every((x) => x.invoice != null) ? products.reduce((t, x) => t + (x.invoice ?? 0), 0) : null;
  const byDay = new Map<string, number>();
  for (const r of rows) byDay.set(r.d, (byDay.get(r.d) ?? 0) + Number(r.qty));
  return {
    kind, from, to, products, channels,
    totals: {
      sales: sum('sales'), retur: sum('retur'), comp: sum('comp'), final: sum('final'), basis: basisTotal, invoice: invTotal,
      returInfo: total(allRetur), compInfo: total(allComp),
      returValue: valueOf(allRetur), compValue: valueOf(allComp),
      gross: products.every((x) => x.gross != null) ? products.reduce((t, x) => t + (x.gross ?? 0), 0) : null,
      hppTotal: products.every((x) => x.hppTotal != null) ? products.reduce((t, x) => t + (x.hppTotal ?? 0), 0) : null,
      compDue: compDue === undefined ? undefined : valueOf(allComp), totalDue: invTotal == null ? null : compDue === undefined ? invTotal : (() => { const cv = valueOf(allComp); return cv == null ? null : invTotal + cv; })(),
    },
    daily: daysBetween(from, to).map((d) => ({ d, qty: byDay.get(d) ?? 0 })),
    dailyBy: daysBetween(from, to).map((d) => { const b = sumByProduct(rows.filter((r) => r.d === d)); return { d, ...b, total: total(b) }; }),
    formula: p.formula, naiPct: p.naiPct, issues, generatedAt: now.toISOString(),
  };
}

// Weekly harus sama dengan akumulasi Daily pada tanggal yang sama. Mengembalikan selisih per produk (0 = konsisten).
export function weeklyVsDaily(weekly: ReportPayload, dailies: ReportPayload[]): { product: string; weekly: number; daily: number; diff: number }[] {
  return PRODUCTS.map((p) => {
    const w = weekly.products.find((x) => x.code === p.code)?.sales ?? 0;
    const d = dailies.filter((r) => r.from >= weekly.from && r.to <= weekly.to)
      .reduce((t, r) => t + (r.products.find((x) => x.code === p.code)?.sales ?? 0), 0);
    return { product: p.code, weekly: w, daily: d, diff: w - d };
  });
}

// PO & penerimaan per produk.
export interface ShipmentRow { product: string; qty_sent: number; qty_received: number | null }
export function poStatus(poQty: number, shipments: ShipmentRow[]) {
  const sent = shipments.reduce((t, s) => t + (Number(s.qty_sent) || 0), 0);
  const received = shipments.reduce((t, s) => t + (Number(s.qty_received) || 0), 0);
  const inTransit = shipments.filter((s) => s.qty_received == null).reduce((t, s) => t + (Number(s.qty_sent) || 0), 0);
  return { po: poQty, sent, received, inTransit, notReceived: poQty - received };
}

// Rekap hak NAI acuan: qty × tarif acuan × hak NAI (mis. 65%). Bukan Gross/Net Revenue terverifikasi.
export function rekapValue(qty: ByProduct | Partial<Record<string, number>>, tarif: Partial<Record<string, number | null>>, naiPct: number | null): number | null {
  if (naiPct == null) return null;
  let t = 0;
  for (const c of PRODUCT_CODES) {
    const q = Number((qty as Record<string, number>)[c] ?? 0);
    if (!q) continue;
    const price = tarif[c];
    if (price == null) return null;
    t += q * price * naiPct;
  }
  return Math.round(t);
}

// Minggu kalender dalam bulan seperti situs lama: 1–7, 8–14, 15–21, 22–akhir bulan.
export function calendarWeeks(month: string): { label: string; from: string; to: string }[] {
  const { to: end } = monthRange(month);
  const last = Number(end.slice(8, 10));
  return [[1, 7], [8, 14], [15, 21], [22, last]].map(([a, b], i) => ({
    label: `Week ${i + 1} · ${a}–${b}`, from: `${month}-${String(a).padStart(2, '0')}`, to: `${month}-${String(b).padStart(2, '0')}`,
  }));
}
