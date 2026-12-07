// Hanya untuk server: db() menolak dipanggil di browser.
import { db, rpc } from '@/lib/db';
import type { Me } from '@/lib/access';
import type { Role } from './pengajuan';
import { PRODUCT_CODES, buildReport, type AdjRow, type AggRow, type InvoiceFormula, type ProductCode, type ReportPayload } from './rules';

export interface ParamRow {
  id: number; key: string; product: string | null; value: number | null; value_text: string | null;
  effective_from: string; note: string | null; created_by: string; created_at: string;
}

// Parameter yang bisa diubah dari dashboard (setiap perubahan = versi baru dengan tanggal berlaku).
export const PARAM_KEYS: Record<string, { label: string; perProduct: boolean; text?: boolean; unit?: string }> = {
  target_qty: { label: 'Target bulanan (pcs)', perProduct: true, unit: 'pcs' },
  hpp: { label: 'HPP per pcs', perProduct: true, unit: 'Rp' },
  harga_dasar: { label: 'Tarif acuan per pcs', perProduct: true, unit: 'Rp' },
  nai_target_rp: { label: 'Alokasi target hak NAI per bulan', perProduct: true, unit: 'Rp' },
  nai_commitment: { label: 'Komitmen hak NAI per bulan', perProduct: false, unit: 'Rp' },
  nai_pct: { label: 'Hak NAI', perProduct: false, unit: 'desimal, mis. 0,65' },
  akn_pct: { label: 'Porsi AKN', perProduct: false, unit: 'desimal, mis. 0,35' },
  invoice_formula: { label: 'Formula invoice', perProduct: false, text: true },
  launch_date: { label: 'Tanggal launching', perProduct: false, text: true },
  first_report_days: { label: 'Laporan pertama (hari)', perProduct: false },
  report_every_days: { label: 'Interval laporan (hari)', perProduct: false },
  po_total_ref: { label: 'Total PO acuan (pcs)', perProduct: false },
  po_min_shipment: { label: 'Minimum per pengiriman (pcs)', perProduct: false },
  po_lead_days: { label: 'Lead time produksi (hari)', perProduct: false },
};

export async function loadParams(): Promise<ParamRow[]> {
  const { data, error } = await db().from('ws_params').select('*').order('key').order('product').order('effective_from', { ascending: false }).order('id', { ascending: false });
  if (error) throw new Error(`ws_params: ${error.message}`);
  return (data ?? []) as ParamRow[];
}

// Nilai parameter yang berlaku pada tanggal tertentu (baris effective_from <= tanggal yang paling akhir).
export function paramAt(rows: ParamRow[], key: string, product: string | null, date: string): ParamRow | null {
  return rows.filter((r) => r.key === key && (r.product ?? null) === product && r.effective_from <= date)
    .sort((a, b) => (a.effective_from === b.effective_from ? b.id - a.id : a.effective_from < b.effective_from ? 1 : -1))[0] ?? null;
}
export const num = (r: ParamRow | null) => (r?.value == null ? null : Number(r.value));

export function targetsAt(rows: ParamRow[], date: string): Record<ProductCode, number | null> {
  return Object.fromEntries(PRODUCT_CODES.map((c) => [c, num(paramAt(rows, 'target_qty', c, date))])) as Record<ProductCode, number | null>;
}

export const byProductParam = (rows: ParamRow[], key: string, date: string) =>
  Object.fromEntries(PRODUCT_CODES.map((c) => [c, num(paramAt(rows, key, c, date))])) as Record<ProductCode, number | null>;
export const tariffAt = (rows: ParamRow[], date: string) => byProductParam(rows, 'harga_dasar', date);
export const hppAt = (rows: ParamRow[], date: string) => byProductParam(rows, 'hpp', date);
export const naiTargetsAt = (rows: ParamRow[], date: string) => byProductParam(rows, 'nai_target_rp', date);

// ws_agg = satu baris per tanggal × kanal × produk. PostgREST membatasi 1.000 baris per panggilan (rentang Juni–Desember
// ±1.450 baris), jadi dibaca per potongan 31 hari (maks. 31 × 5 kanal × 4 produk = 620 baris) lalu digabung.
export async function loadAgg(from: string, to: string): Promise<AggRow[]> {
  const chunks: [string, string][] = [];
  for (let a = from; a <= to; ) {
    const end = new Date(`${a}T00:00:00Z`); end.setUTCDate(end.getUTCDate() + 30);
    const b = end.toISOString().slice(0, 10) < to ? end.toISOString().slice(0, 10) : to;
    chunks.push([a, b]);
    const next = new Date(`${b}T00:00:00Z`); next.setUTCDate(next.getUTCDate() + 1); a = next.toISOString().slice(0, 10);
  }
  const parts = await Promise.all(chunks.map(([a, b]) => rpc<AggRow[]>('ws_agg', { p_from: a, p_to: b })));
  return parts.flat().map((r) => ({ ...r, qty: Number(r.qty), orders: Number(r.orders), value: r.value == null ? null : Number(r.value) }));
}

export async function loadAdj(from: string, to: string): Promise<AdjRow[]> {
  const rows = await rpc<AdjRow[]>('ws_adj_agg', { p_from: from, p_to: to });
  return (rows ?? []).map((r) => ({ ...r, qty: Number(r.qty) }));
}

// Isi laporan dihitung di server dari data terbaru + parameter yang berlaku.
export async function computeReport(kind: ReportPayload['kind'], from: string, to: string): Promise<ReportPayload> {
  const [agg, adj, params] = await Promise.all([loadAgg(from, to), loadAdj(from, to), loadParams()]);
  const formula = (paramAt(params, 'invoice_formula', null, from)?.value_text ?? null) as InvoiceFormula | null;
  const formulaAtEnd = (paramAt(params, 'invoice_formula', null, to)?.value_text ?? null) as InvoiceFormula | null;
  const sb = db();
  const [{ data: det }, { data: run }, { data: srcs }] = await Promise.all([
    sb.from('ws_adjustments').select('kind, adj_date, product, qty, note').is('voided_at', null).gte('adj_date', from).lte('adj_date', to).order('adj_date').order('id').limit(1000),
    sb.from('ops_sync_runs').select('finished_at').eq('module', 'wild').eq('job', 'ws_refresh').eq('status', 'ok').order('id', { ascending: false }).limit(1),
    sb.from('ws_sheet_sources').select('key, label, last_apply_at').in('key', ['lazada', 'retur', 'comp']).order('sort'),
  ]);
  const p = buildReport(kind, from, to, agg, adj, { formula, formulaAtEnd, naiPct: num(paramAt(params, 'nai_pct', null, from)), hargaDasar: tariffAt(params, from), hpp: hppAt(params, from) });
  p.adjRows = (det ?? []).map((r) => ({ kind: r.kind, date: r.adj_date, product: r.product, qty: Number(r.qty), note: r.note }));
  p.sources = [
    { label: 'Shopee, TikTok Shop, WhatsApp Commerce (API)', at: run?.[0]?.finished_at ?? null },
    ...(srcs ?? []).map((x) => ({ label: x.key === 'lazada' ? 'Lazada (spreadsheet)' : `${x.label} (Barang In dan Out)`, at: x.last_apply_at })),
  ];
  return p;
}

export async function lastRefresh(): Promise<{ started_at: string; finished_at: string | null; status: string; error: string | null; details: Record<string, unknown> | null } | null> {
  const { data } = await db().from('ops_sync_runs').select('started_at, finished_at, status, error, details').eq('module', 'wild').eq('job', 'ws_refresh').order('id', { ascending: false }).limit(1);
  return (data?.[0] as never) ?? null;
}

// ------------------------------------------------------------------ Stok & PO
export interface PoLine {
  po_no: string; product: string; qty: number; hpp_unit: number | null;
  qty_received_sheet: number | null; sample_qty: number | null; shortage: number | null; status_sheet: string | null; receipts: { date: string | null; qty: number }[] | null;
}
export interface Shipment {
  id: number; po_no: string; ship_no: string; product: string; qty_sent: number; sent_date: string | null;
  qty_received: number | null; received_date: string | null; pic: string | null; evidence_url: string | null; note: string | null; created_at: string;
}
export interface PoSummary {
  pos: { po_no: string; po_date: string; supplier: string | null; note: string | null }[];
  lines: PoLine[]; shipments: Shipment[];
  byProduct: { product: string; po: number; sent: number; received: number; sjReceived: number; inTransit: number; notReceived: number; hppReceived: number | null }[];
  totals: { po: number; sent: number; received: number; inTransit: number; notReceived: number; hppReceived: number | null };
  discrepancies: Shipment[];
}

export async function loadPo(params?: ParamRow[]): Promise<PoSummary> {
  const sb = db();
  const [{ data: pos }, { data: lines }, { data: ships }, p] = await Promise.all([
    sb.from('ws_po').select('po_no, po_date, supplier, note').order('po_date', { ascending: false }),
    sb.from('ws_po_lines').select('po_no, product, qty, hpp_unit, qty_received_sheet, sample_qty, shortage, status_sheet, receipts'),
    sb.from('ws_shipments').select('*').order('created_at', { ascending: false }),
    params ? Promise.resolve(params) : loadParams(),
  ]);
  const L = (lines ?? []) as PoLine[]; const S = (ships ?? []) as Shipment[];
  // HPP barang diterima = qty diterima × HPP baris PO (atau parameter HPP pada tanggal terima)
  const hppOf = (s: Shipment) => {
    const line = L.find((l) => l.po_no === s.po_no && l.product === s.product);
    if (line?.hpp_unit != null) return Number(line.hpp_unit);
    return num(paramAt(p, 'hpp', s.product, s.received_date ?? s.sent_date ?? '9999-12-31'));
  };
  // Diterima mengikuti kolom TOTAL DITERIMA di tab PO (sumber resmi penerimaan, sama dengan situs lama).
  // Surat Jalan = pembanding (qty kirim per SJ); bila tab PO belum ada nilainya, pakai penerimaan dari SJ.
  const byProduct = PRODUCT_CODES.map((c) => {
    const ls = L.filter((l) => l.product === c);
    const po = ls.reduce((t, l) => t + Number(l.qty), 0);
    const ss = S.filter((s) => s.product === c);
    const sent = ss.reduce((t, s) => t + Number(s.qty_sent), 0);
    const sjReceived = ss.reduce((t, s) => t + Number(s.qty_received ?? 0), 0);
    const sheetRecv = ls.some((l) => l.qty_received_sheet != null) ? ls.reduce((t, l) => t + Number(l.qty_received_sheet ?? 0), 0) : null;
    const received = sheetRecv ?? sjReceived;
    const inTransit = ss.filter((s) => s.qty_received == null).reduce((t, s) => t + Number(s.qty_sent), 0);
    const hppUnit = ls.find((l) => l.hpp_unit != null)?.hpp_unit ?? num(paramAt(p, 'hpp', c, '9999-12-31'));
    const hppReceived = sheetRecv != null
      ? (hppUnit == null ? null : Number(hppUnit) * sheetRecv)
      : (() => { const h = ss.filter((s) => s.qty_received != null).map((s) => { const u = hppOf(s); return u == null ? null : u * Number(s.qty_received); }); return h.some((x) => x == null) ? null : h.reduce<number>((t, x) => t + (x ?? 0), 0); })();
    return { product: c, po, sent, received, sjReceived, inTransit, notReceived: po - received, hppReceived };
  });
  const sum = (k: 'po' | 'sent' | 'received' | 'inTransit' | 'notReceived') => byProduct.reduce((t, r) => t + r[k], 0);
  return {
    pos: (pos ?? []) as PoSummary['pos'], lines: L, shipments: S, byProduct,
    totals: { po: sum('po'), sent: sum('sent'), received: sum('received'), inTransit: sum('inTransit'), notReceived: sum('notReceived'),
      hppReceived: byProduct.some((r) => r.hppReceived == null) ? null : byProduct.reduce((t, r) => t + (r.hppReceived ?? 0), 0) },
    discrepancies: S.filter((s) => s.qty_received != null && Number(s.qty_received) !== Number(s.qty_sent)),
  };
}

// ------------------------------------------------------------------ Finance
// Kolom *_name, recipient, verify_status, pic: dari spreadsheet Finance (bukti = nama file di sheet).
export interface Invoice {
  id: number; inv_no: string; category: string; issued_date: string; period_from: string | null; period_to: string | null; amount: number; report_id: number | null;
  evidence_url: string | null; status: string; note: string | null; created_by: string;
  source: string; recipient: string | null; qty: number | null; hpp_unit: number | null; due_date: string | null; verify_status: string | null; evidence_name: string | null; pic: string | null;
}
export interface Payment {
  id: number; pay_date: string; amount: number; category: string | null; ref: string | null; evidence_url: string | null; note: string | null; created_by: string;
  voided_at: string | null; void_reason: string | null; source: string; recipient: string | null; verify_status: string | null; evidence_name: string | null; pic: string | null;
}
export interface Allocation {
  id: number; payment_id: number; invoice_id: number | null; amount: number; created_by: string; created_at: string; voided_at: string | null;
  source: string; alloc_ref: string | null; reduce_balance: boolean | null; verify_status: string | null; note: string | null;
}
const hasEvidence = (x: { evidence_url: string | null; evidence_name: string | null }) => !!(x.evidence_url || x.evidence_name);

export const CATEGORY_LABEL: Record<string, string> = { nai: 'Hak NAI (penjualan)', produksi: 'Produksi / pengadaan', rebranding: 'Rebranding' };

export async function loadFinance() {
  const sb = db();
  const [{ data: inv }, { data: pay }, { data: alloc }] = await Promise.all([
    sb.from('ws_invoices').select('*').order('issued_date', { ascending: false }),
    sb.from('ws_payments').select('*').order('pay_date', { ascending: false }),
    sb.from('ws_allocations').select('*').order('created_at', { ascending: false }),
  ]);
  const invoices = ((inv ?? []) as Invoice[]).map((i) => ({ ...i, amount: Number(i.amount) }));
  const payments = ((pay ?? []) as Payment[]).map((p) => ({ ...p, amount: Number(p.amount) }));
  const allocations = ((alloc ?? []) as Allocation[]).map((a) => ({ ...a, amount: Number(a.amount) }));
  const liveAlloc = allocations.filter((a) => !a.voided_at);
  const livePay = payments.filter((p) => !p.voided_at);
  const liveInv = invoices.filter((i) => i.status === 'terbit');
  const allocOfInv = (id: number) => liveAlloc.filter((a) => a.invoice_id === id).reduce((t, a) => t + a.amount, 0);
  const allocOfPay = (id: number) => liveAlloc.filter((a) => a.payment_id === id).reduce((t, a) => t + a.amount, 0);
  const byCategory = ['nai', 'produksi', 'rebranding'].map((c) => {
    const ci = liveInv.filter((i) => i.category === c);
    const obligation = ci.reduce((t, i) => t + i.amount, 0);
    const allocated = ci.reduce((t, i) => t + allocOfInv(i.id), 0);
    const paid = livePay.filter((p) => p.category === c).reduce((t, p) => t + p.amount, 0);
    return { category: c, label: CATEGORY_LABEL[c], obligation, paid, allocated, remaining: obligation - allocated };
  });
  const totalPaid = livePay.reduce((t, p) => t + p.amount, 0);
  const totalAlloc = liveAlloc.reduce((t, a) => t + a.amount, 0);
  const checks = {
    unallocated: livePay.filter((p) => allocOfPay(p.id) < p.amount).map((p) => ({ ...p, unallocated: p.amount - allocOfPay(p.id) })),
    noEvidence: livePay.filter((p) => !hasEvidence(p)),
    noCategory: livePay.filter((p) => !p.category),
    invoiceNoEvidence: liveInv.filter((i) => !hasEvidence(i)),
    allocNoInvoice: liveAlloc.filter((a) => a.invoice_id == null),
    overAllocated: liveInv.filter((i) => allocOfInv(i.id) > i.amount).map((i) => ({ ...i, over: allocOfInv(i.id) - i.amount })),
  };
  return {
    invoices: invoices.map((i) => ({ ...i, allocated: allocOfInv(i.id), remaining: i.status === 'terbit' ? i.amount - allocOfInv(i.id) : 0 })),
    payments: payments.map((p) => ({ ...p, allocated: allocOfPay(p.id), unallocated: p.voided_at ? 0 : p.amount - allocOfPay(p.id) })),
    allocations, byCategory,
    totals: {
      obligation: liveInv.reduce((t, i) => t + i.amount, 0), paid: totalPaid, allocated: totalAlloc,
      unallocated: totalPaid - totalAlloc, remaining: liveInv.reduce((t, i) => t + i.amount - allocOfInv(i.id), 0),
    },
    checks,
    // Status rekonsiliasi: hanya "Selesai" bila tidak ada pembayaran tanpa bukti, belum teralokasi, atau tanpa kategori.
    reconciled: !checks.unallocated.length && !checks.noEvidence.length && !checks.noCategory.length,
  };
}

// ------------------------------------------------------------------ Spreadsheet
export interface SheetSource {
  key: string; label: string; spreadsheet_id: string; sheet: string; enabled: boolean;
  last_fetch_at: string | null; last_apply_at: string | null; last_status: string | null; last_error: string | null; last_rows: number | null;
}
export async function loadSheetSources(keys: string[]): Promise<SheetSource[]> {
  const { data, error } = await db().from('ws_sheet_sources')
    .select('key, label, spreadsheet_id, sheet, enabled, last_fetch_at, last_apply_at, last_status, last_error, last_rows').in('key', keys).order('sort');
  if (error) throw new Error(`ws_sheet_sources: ${error.message}`);
  return (data ?? []) as SheetSource[];
}
export const sheetUrl = (id: string) => `https://docs.google.com/spreadsheets/d/${id}/edit`;

export interface StockRow { product: string; sku: string; erp: number | null; wacom: number | null; total: number | null; allocated: number | null; so_erp: number | null; so_wacom: number | null; physical: number | null; diff: number | null; sheet_updated: string | null; synced_at: string }
export async function loadStock(): Promise<StockRow[]> {
  const { data, error } = await db().from('ws_stock').select('*');
  if (error) throw new Error(`ws_stock: ${error.message}`);
  return (data ?? []) as StockRow[];
}

export type SheetParam = { row_no: number; label: string; value_text: string | null; ref: string | null; approved_by: string | null; note: string | null };
export async function loadSheetParams(): Promise<SheetParam[]> {
  const { data, error } = await db().from('ws_sheet_params').select('row_no, label, value_text, ref, approved_by, note').order('row_no');
  if (error) throw new Error(`ws_sheet_params: ${error.message}`);
  return (data ?? []) as SheetParam[];
}

// ------------------------------------------------------------------ Master payment (hanya baris CV NAI)
export type PayPlan = { id: string; plan_date: string | null; description: string | null; nominal: number | null; paid: number | null; unpaid: number | null; status_payment: string | null; status_approval: string | null; data_kind: string | null; in_recap: boolean; note: string | null; debt_opening: number | null; plan_remaining: number | null };
export type BankDebit = { mutasi_id: string; bank_date: string | null; amount: number; description: string | null };
export type PayRecon = { id: string; scheduled: string | null; purpose: string | null; nominal: number | null; approval: string | null; paid_status: string | null; mutasi_id: string | null; bank_date: string | null; result: string | null };

export async function loadMaster() {
  const sb = db();
  const [{ data: plans, error: e1 }, { data: debits, error: e2 }, { data: recon, error: e3 }] = await Promise.all([
    sb.from('ws_pay_plans').select('*').order('plan_date', { ascending: true }),
    sb.from('ws_bank_debits').select('mutasi_id, bank_date, amount, description').order('bank_date', { ascending: true }),
    sb.from('ws_pay_recon').select('id, scheduled, purpose, nominal, approval, paid_status, mutasi_id, bank_date, result').order('scheduled', { ascending: true }),
  ]);
  const err = e1 ?? e2 ?? e3;
  if (err) throw new Error(`master payment: ${err.message}`);
  const P = ((plans ?? []) as PayPlan[]).map((p) => ({ ...p, nominal: p.nominal == null ? null : Number(p.nominal), paid: p.paid == null ? null : Number(p.paid) }));
  const D = ((debits ?? []) as BankDebit[]).map((d) => ({ ...d, amount: Number(d.amount) }));
  return { plans: P, debits: D, recon: (recon ?? []) as PayRecon[] };
}

// Pasangkan pembayaran berstatus PAID dengan debit bank: nominal sama, tanggal ±3 hari, satu debit dipakai sekali.
// Hasil = usulan pencocokan otomatis (pemeriksa tetap memastikan tujuan & bukti Kopra di master).
export function matchDebits<T extends { id: string; date: string | null; amount: number }>(items: T[], debits: BankDebit[], days = 3) {
  const used = new Set<string>();
  const dist = (a: string, b: string) => Math.abs((Date.parse(a) - Date.parse(b)) / 86400000);
  const matched = items.map((it) => {
    const cand = debits.filter((d) => !used.has(d.mutasi_id) && d.amount === it.amount && it.date && d.bank_date && dist(it.date, d.bank_date) <= days)
      .sort((a, b) => dist(it.date!, a.bank_date!) - dist(it.date!, b.bank_date!))[0];
    if (cand) used.add(cand.mutasi_id);
    return { ...it, debit: cand ?? null };
  });
  return { matched, unusedDebits: debits.filter((d) => !used.has(d.mutasi_id)) };
}

// Peran tim Wild: akun akses penuh = Pemilik; lainnya dari ws_team_roles (diatur Pemilik di halaman Pengajuan Harga).
export async function wildRole(me: Me): Promise<Role | null> {
  if (me.full) return 'pemilik';
  const { data } = await db().from('ws_team_roles').select('role').eq('username', me.username).maybeSingle();
  return (data?.role as Role | undefined) ?? null;
}
