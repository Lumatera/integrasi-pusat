import { isBlankRow, parseCsv, parseIdNumber } from './csv';

// Validasi file CSV master SKU. Bila ada satu error, seluruh file ditolak (tidak ada upsert parsial).
// Aturan khusus mengikuti BRIEF.md bagian 12 (keputusan user).

export type ImportKind = 'single' | 'hpp' | 'stock' | 'bundle';

export interface ImportIssue { row: number | null; message: string }
export interface ImportResult<T> { kind: ImportKind; ok: boolean; rows: T[]; errors: ImportIssue[]; warnings: ImportIssue[] }

export interface SingleRow { sku_code: string; name: string; brand: string | null; category: string | null; unit: string | null; barcode: string | null; status: 'AKTIF' | 'NON AKTIF' }
export interface HppRow { sku_code: string; hpp: number; create?: boolean; name?: string; brand?: string; category?: string; unit?: string }
export interface StockRow { sku_code: string; stock: number; allocated: number }
export interface BundleRow { bundle_code: string; name: string; brand: string | null; category: string | null; unit: string; status: 'AKTIF' | 'NON AKTIF'; components: { sku_code: string; qty: number }[] }

export const TEMPLATE_HEADERS: Record<ImportKind, string[]> = {
  single: ['NO', 'MASTER SKU', 'SKU NAME', 'BRAND', 'CATEGORY', 'JENIS SKU', 'STATUS', 'UNIT', 'BARCODE', 'QTY STOCK'],
  bundle: ['No', 'MASTER SKU BUNDLING', 'SKU NAME', 'SKU TUNGGAL 1', 'SKU TUNGGAL 2', 'SKU TUNGGAL 3', 'SKU TUNGGAL 4', 'SKU TUNGGAL 5', 'BRAND', 'CATEGORY', 'JENIS SKU', 'STATUS', 'UNIT'],
  stock: ['SKU Pusat ERP', 'Qty Stock', 'Dialokasikan Pesanan'],
  hpp: ['', 'Variant Parfum Scentplus', 'SKU', 'Ukuran', 'HPP PARFUM', 'FRAGRANCE', 'BOTOL', 'COLOURING', 'MAKLOON', 'HPP PACKAGING', 'INNER BOX', 'BOX', 'OUTER BOX', 'STICKER BOTOL', 'STICKER NA', 'SHIELDTAG', 'TY CARD', 'TOTAL HPP'],
};

// Keputusan user (BRIEF.md bagian 12)
export const FORCED_INACTIVE = new Set(['SCNT-925-ABENK-100-BOX-U']);
export const ZERO_HPP = new Set(['POUCH-ADD-ON', 'MERCH-POUCH-BC', 'MERCH-ECO-POUCH', 'TAS-FOCKSCO', 'STIKERPACK', 'STIKERPACK-RESIN']);
export const HPP_OVERRIDE: Record<string, number> = { 'SCNT-DOM-50-BOX-M': 48840, 'SCNT-DOM-100-BOX-M': 83250, 'SCNT-DOM-35-BOX-M': 31310 };
export const NEW_FROM_HPP = new Set(['SCNT-925-TDS-50-BOX-U', 'SCNT-925-TDS-100-BOX-U', 'SCNT-FIO2-50-BOX-U', 'SCNT-FIOTL2-50-BOX-U']);

const norm = (s: string | undefined) => (s ?? '').trim();
const headerMatches = (got: string[], want: string[]) =>
  want.every((h, i) => norm(got[i]).toUpperCase() === h.toUpperCase());

function result<T>(kind: ImportKind, rows: T[], errors: ImportIssue[], warnings: ImportIssue[]): ImportResult<T> {
  return { kind, ok: errors.length === 0, rows: errors.length ? [] : rows, errors, warnings };
}

function status(raw: string, row: number, errors: ImportIssue[], fallback?: 'AKTIF'): 'AKTIF' | 'NON AKTIF' | null {
  const v = norm(raw).toUpperCase().replace(/\s+/g, ' ');
  if (v === 'AKTIF' || v === 'NON AKTIF') return v;
  if (v === '' && fallback) return fallback;
  errors.push({ row, message: `STATUS harus AKTIF atau NON AKTIF (isi: "${raw}")` });
  return null;
}

export function validateSingle(text: string): ImportResult<SingleRow> {
  const t = parseCsv(text); const errors: ImportIssue[] = []; const warnings: ImportIssue[] = [];
  if (!t.length || !headerMatches(t[0], TEMPLATE_HEADERS.single)) {
    return result('single', [], [{ row: 1, message: `Header tidak sesuai template: ${TEMPLATE_HEADERS.single.join(', ')}` }], []);
  }
  const rows: SingleRow[] = []; const seen = new Map<string, number>();
  t.slice(1).forEach((r, i) => {
    const line = i + 2;
    if (isBlankRow(r)) return;
    const code = norm(r[1]); const name = norm(r[2]);
    if (!code) errors.push({ row: line, message: 'MASTER SKU wajib diisi' });
    if (!name) errors.push({ row: line, message: 'SKU NAME wajib diisi' });
    if (code && seen.has(code.toUpperCase())) errors.push({ row: line, message: `MASTER SKU ${code} dobel (juga di baris ${seen.get(code.toUpperCase())})` });
    if (code) seen.set(code.toUpperCase(), line);
    let st = status(r[6], line, errors);
    if (code && FORCED_INACTIVE.has(code) && st !== 'NON AKTIF') {
      warnings.push({ row: line, message: `${code} diset NON AKTIF sesuai keputusan` }); st = 'NON AKTIF';
    }
    if (code && name && st) rows.push({ sku_code: code, name, brand: norm(r[3]) || null, category: norm(r[4]) || null, unit: norm(r[7]) || null, barcode: norm(r[8]) || null, status: st });
  });
  if (rows.length && t.slice(1).some((r) => norm(r[9]) !== '')) warnings.push({ row: null, message: 'Kolom QTY STOCK diabaikan. Stok awal diambil dari file stok (MASTER-STOCK).' });
  if (!rows.length && !errors.length) errors.push({ row: null, message: 'File tidak berisi data' });
  return result('single', rows, errors, warnings);
}

// HPP.csv: dua baris judul, header di baris ke-3. SKU di kolom 3, TOTAL HPP di kolom 18.
export function validateHpp(text: string, knownCodes: Set<string>): ImportResult<HppRow> {
  const t = parseCsv(text); const errors: ImportIssue[] = []; const warnings: ImportIssue[] = [];
  const hIdx = t.findIndex((r) => r.some((c) => norm(c).toUpperCase() === 'TOTAL HPP'));
  if (hIdx < 0 || !headerMatches(t[hIdx], TEMPLATE_HEADERS.hpp)) {
    return result('hpp', [], [{ row: hIdx < 0 ? 1 : hIdx + 1, message: 'Header HPP tidak sesuai template (kolom SKU di kolom 3, TOTAL HPP di kolom 18)' }], []);
  }
  const rows: HppRow[] = []; const seen = new Map<string, number>(); let variant = '';
  t.slice(hIdx + 1).forEach((r, i) => {
    const line = hIdx + i + 2;
    if (isBlankRow(r)) return;
    if (norm(r[1])) variant = norm(r[1]);
    const code = norm(r[2]);
    if (!code) { errors.push({ row: line, message: 'SKU wajib diisi' }); return; }
    if (seen.has(code)) { errors.push({ row: line, message: `SKU ${code} dobel (juga di baris ${seen.get(code)})` }); return; }
    seen.set(code, line);
    let hpp = parseIdNumber(r[17]);
    if (hpp == null || hpp < 0) { errors.push({ row: line, message: `TOTAL HPP ${code} harus angka >= 0 (isi: "${r[17]}")` }); return; }
    if (code in HPP_OVERRIDE && HPP_OVERRIDE[code] !== hpp) {
      warnings.push({ row: line, message: `HPP ${code} memakai nilai yang dikonfirmasi: ${HPP_OVERRIDE[code]} (TOTAL di file: ${hpp})` });
      hpp = HPP_OVERRIDE[code];
    }
    if (ZERO_HPP.has(code)) hpp = 0;
    if (knownCodes.has(code)) rows.push({ sku_code: code, hpp });
    else if (NEW_FROM_HPP.has(code)) {
      rows.push({ sku_code: code, hpp, create: true, name: `${variant} ${norm(r[3])}`.trim(), brand: 'SCENTPLUS', category: 'PARFUME', unit: 'PCS' });
      warnings.push({ row: line, message: `${code} belum ada di master, ditambahkan dengan stok 0` });
    } else warnings.push({ row: line, message: `${code} tidak ada di master SKU tunggal, dilewati` });
  });
  for (const code of ZERO_HPP) if (knownCodes.has(code) && !seen.has(code)) rows.push({ sku_code: code, hpp: 0 });
  const missing = [...knownCodes].filter((c) => !seen.has(c) && !ZERO_HPP.has(c));
  if (missing.length) warnings.push({ row: null, message: `${missing.length} SKU tunggal belum punya HPP (HPP = 0): ${missing.slice(0, 15).join(', ')}${missing.length > 15 ? ', ...' : ''}` });
  if (!rows.length && !errors.length) errors.push({ row: null, message: 'File tidak berisi data' });
  return result('hpp', rows, errors, warnings);
}

export function validateStock(text: string, knownCodes: Set<string>): ImportResult<StockRow> {
  const t = parseCsv(text); const errors: ImportIssue[] = []; const warnings: ImportIssue[] = [];
  if (!t.length || !headerMatches(t[0], TEMPLATE_HEADERS.stock)) {
    return result('stock', [], [{ row: 1, message: `Header tidak sesuai template: ${TEMPLATE_HEADERS.stock.join(', ')}` }], []);
  }
  const rows: StockRow[] = []; const seen = new Map<string, number>();
  t.slice(1).forEach((r, i) => {
    const line = i + 2;
    if (isBlankRow(r)) return;
    const code = norm(r[0]);
    if (!code) { errors.push({ row: line, message: 'SKU Pusat ERP wajib diisi' }); return; }
    if (seen.has(code)) { errors.push({ row: line, message: `SKU ${code} dobel (juga di baris ${seen.get(code)})` }); return; }
    seen.set(code, line);
    const stock = parseIdNumber(r[1]); const alloc = norm(r[2]) === '' ? 0 : parseIdNumber(r[2]);
    if (stock == null || !Number.isInteger(stock) || stock < 0) { errors.push({ row: line, message: `Qty Stock ${code} harus bilangan bulat >= 0 (isi: "${r[1]}")` }); return; }
    if (alloc == null || !Number.isInteger(alloc) || alloc < 0) { errors.push({ row: line, message: `Dialokasikan Pesanan ${code} harus bilangan bulat >= 0 (isi: "${r[2]}")` }); return; }
    if (alloc > stock) warnings.push({ row: line, message: `${code}: dialokasikan (${alloc}) lebih besar dari stok (${stock}), stok tersedia dihitung 0` });
    if (!knownCodes.has(code)) { warnings.push({ row: line, message: `${code} tidak ada di master SKU tunggal, dilewati` }); return; }
    rows.push({ sku_code: code, stock, allocated: alloc });
  });
  if (!rows.length && !errors.length) errors.push({ row: null, message: 'File tidak berisi data' });
  const absent = [...knownCodes].filter((c) => !seen.has(c)).length;
  if (rows.length && absent) warnings.push({ row: null, message: `${absent} SKU tunggal tidak ada di file stok: stok 0, tidak dilacak` });
  return result('stock', rows, errors, warnings);
}

export function validateBundle(text: string, knownCodes: Set<string>): ImportResult<BundleRow> {
  const t = parseCsv(text); const errors: ImportIssue[] = []; const warnings: ImportIssue[] = [];
  if (!t.length || !headerMatches(t[0], TEMPLATE_HEADERS.bundle)) {
    return result('bundle', [], [{ row: 1, message: `Header tidak sesuai template: ${TEMPLATE_HEADERS.bundle.join(', ')}` }], []);
  }
  const byCode = new Map<string, { row: BundleRow; line: number; sig: string }>();
  const defaulted: number[] = [];
  t.slice(1).forEach((r, i) => {
    const line = i + 2;
    if (isBlankRow(r)) return;
    const code = norm(r[1]); const name = norm(r[2]);
    if (!code) errors.push({ row: line, message: 'MASTER SKU BUNDLING wajib diisi' });
    if (!name) errors.push({ row: line, message: 'SKU NAME wajib diisi' });
    const comps = r.slice(3, 8).map(norm).filter(Boolean);
    if (!comps.length) errors.push({ row: line, message: 'Bundling wajib punya minimal 1 SKU tunggal' });
    for (const c of comps) if (!knownCodes.has(c)) errors.push({ row: line, message: `Komponen ${c} bukan SKU tunggal yang ada di master` });
    const qty = new Map<string, number>();
    for (const c of comps) qty.set(c, (qty.get(c) ?? 0) + 1);
    const components = [...qty.entries()].map(([sku_code, q]) => ({ sku_code, qty: q })).sort((a, b) => a.sku_code.localeCompare(b.sku_code));
    const blankMeta = !norm(r[8]) && !norm(r[11]) && !norm(r[12]);
    if (blankMeta) defaulted.push(line);
    const st = status(r[11], line, errors, 'AKTIF');
    if (!code || !name || !comps.length || !st) return;
    const row: BundleRow = { bundle_code: code, name, brand: norm(r[8]) || null, category: norm(r[9]) || null, unit: norm(r[12]) || 'PACK', status: st, components };
    const sig = JSON.stringify(components);
    const prev = byCode.get(code);
    if (prev) {
      if (prev.sig === sig) warnings.push({ row: line, message: `${code} dobel dengan komponen identik (baris ${prev.line}), digabung` });
      else errors.push({ row: line, message: `${code} dobel dengan komponen berbeda (baris ${prev.line})` });
      return;
    }
    byCode.set(code, { row, line, sig });
  });
  if (defaulted.length) warnings.push({ row: null, message: `${defaulted.length} baris tanpa STATUS/UNIT/BRAND diimport sebagai AKTIF, PACK (baris ${defaulted.join(', ')})` });
  const rows = [...byCode.values()].map((v) => v.row);
  if (!rows.length && !errors.length) errors.push({ row: null, message: 'File tidak berisi data' });
  return result('bundle', rows, errors, warnings);
}

// Perhitungan bundling (sama dengan view sku_bundle_view di database)
export interface ComponentState { qty: number; hpp: number; available: number; tracked: boolean }
export function bundleHpp(components: ComponentState[]): number {
  return components.reduce((s, c) => s + c.hpp * c.qty, 0);
}
export function bundleStock(components: ComponentState[]): number | null {
  const tracked = components.filter((c) => c.tracked);
  if (!tracked.length) return null; // tidak dilacak
  return Math.min(...tracked.map((c) => Math.floor(Math.max(c.available, 0) / c.qty)));
}
