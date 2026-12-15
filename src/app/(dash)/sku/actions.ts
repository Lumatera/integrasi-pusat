'use server';

import { editGuard } from '@/lib/access';
import { revalidatePath } from 'next/cache';
import { db, rpc } from '@/lib/db';
import { validateBundle, validateHpp, validateSingle, validateStock, type ImportKind, type ImportResult } from '@/lib/sku/import';

async function guard() {
  const g = await editGuard('gudang'); if ('error' in g) throw new Error(g.error);
}

const toNum = (v: FormDataEntryValue | null) => {
  const s = String(v ?? '').trim().replace(/\./g, '').replace(',', '.');
  if (s === '') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
};

export interface ActionState { ok?: string; error?: string }

export async function saveSingle(_: ActionState | undefined, form: FormData): Promise<ActionState> {
  try {
    await guard();
    const id = Number(form.get('id'));
    const stock = toNum(form.get('stock')); const price = toNum(form.get('price')); const hpp = toNum(form.get('hpp'));
    if ([stock, price, hpp].some((v) => Number.isNaN(v))) return { error: 'Isi angka yang valid (titik = ribuan).' };
    if (stock != null && (!Number.isInteger(stock) || stock < 0)) return { error: 'Stok harus bilangan bulat >= 0.' };
    if (stock != null) {
      await rpc('sku_set_stock', { p_sku_id: id, p_stock: stock, p_reason: 'manual', p_ref: 'dashboard' });
      // sku_set_stock hanya menandai "dilacak" bila angka berubah; stok 0 yang diisi sengaja pada SKU tak dilacak juga harus dilacak
      await db().from('sku_single').update({ stock_tracked: true, updated_at: new Date().toISOString() }).eq('id', id).eq('stock_tracked', false);
    }
    await rpc('sku_set_price', { p_type: 'single', p_id: id, p_price: price });
    if (hpp != null) await rpc('sku_set_hpp', { p_sku_id: id, p_hpp: hpp });
    revalidatePath('/sku');
    return { ok: 'Tersimpan' };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

export async function saveBundlePrice(_: ActionState | undefined, form: FormData): Promise<ActionState> {
  try {
    await guard();
    const price = toNum(form.get('price'));
    if (Number.isNaN(price)) return { error: 'Harga tidak valid.' };
    await rpc('sku_set_price', { p_type: 'bundle', p_id: Number(form.get('id')), p_price: price });
    revalidatePath('/sku');
    return { ok: 'Tersimpan' };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

export async function saveMapping(_: ActionState | undefined, form: FormData): Promise<ActionState> {
  try {
    await guard();
    const platform = String(form.get('platform') ?? '');
    const psid = String(form.get('platform_sku_id') ?? '').trim();
    const code = String(form.get('target_code') ?? '').trim();
    if (!['shopee', 'tiktok_shop', 'whatsapp', 'lazada'].includes(platform) || !psid || !code) return { error: 'Lengkapi platform, SKU ID marketplace, dan kode SKU internal.' };
    const sb = db();
    const [{ data: s }, { data: b }] = await Promise.all([
      sb.from('sku_single').select('id').ilike('sku_code', code).maybeSingle(),
      sb.from('sku_bundle').select('id').ilike('bundle_code', code).maybeSingle(),
    ]);
    const target = s ? { target_type: 'single', target_id: s.id } : b ? { target_type: 'bundle', target_id: b.id } : null;
    if (!target) return { error: `Kode ${code} tidak ada di master SKU tunggal maupun bundling.` };
    const { error } = await sb.from('sku_platform_mapping').upsert({
      platform, platform_sku_id: psid, seller_sku: String(form.get('seller_sku') ?? '') || null, ...target, source: 'manual', updated_at: new Date().toISOString(),
    });
    if (error) return { error: error.message };
    await sb.from('ops_action_log').insert({ action: 'sku_mapping', source: 'manual', details: { platform, platform_sku_id: psid, code } });
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
    const from = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
    await rpc('shop_apply_mapping', { p_from: from, p_to: today });
    revalidatePath('/sku');
    return { ok: `Dipetakan ke ${code}. HPP order 30 hari terakhir dihitung ulang.` };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

export interface ImportState { kind?: ImportKind; ok?: boolean; message?: string; errors?: { row: number | null; message: string }[]; warnings?: { row: number | null; message: string }[] }

const MAX_BYTES = 2 * 1024 * 1024;

export async function importCsv(_: ImportState | undefined, form: FormData): Promise<ImportState> {
  try {
    await guard();
    const kind = String(form.get('kind')) as ImportKind;
    const file = form.get('file');
    if (!['single', 'hpp', 'stock', 'bundle'].includes(kind)) return { ok: false, message: 'Pilih jenis file.' };
    if (!(file instanceof File) || file.size === 0) return { ok: false, message: 'Pilih file CSV.' };
    if (!file.name.toLowerCase().endsWith('.csv')) return { ok: false, message: 'Hanya file .csv yang diterima.' };
    if (file.size > MAX_BYTES) return { ok: false, message: 'Ukuran file maksimal 2 MB.' };
    const text = await file.text();
    const sb = db();
    const { data: singles } = await sb.from('sku_single').select('sku_code').limit(10000);
    const known = new Set((singles ?? []).map((r) => r.sku_code as string));
    let res: ImportResult<unknown>;
    if (kind === 'single') res = validateSingle(text);
    else if (kind === 'hpp') res = validateHpp(text, known);
    else if (kind === 'stock') res = validateStock(text, known);
    else res = validateBundle(text, known);
    if (!res.ok) {
      // Seluruh file ditolak, file asli tetap disimpan untuk audit
      await sb.from('raw_csv_imports').insert({ module: `sku:${kind}`, filename: file.name, content: text, rows_total: null, status: 'rejected', errors: res.errors, warnings: res.warnings });
      return { kind, ok: false, message: `File ditolak: ${res.errors.length} error. Tidak ada data yang diubah.`, errors: res.errors.slice(0, 200), warnings: res.warnings };
    }
    const out = await rpc<{ rows: number; changed: number; import_id: number }>('sku_apply_import', {
      p_kind: kind, p_filename: file.name, p_content: text, p_rows: res.rows, p_warnings: res.warnings,
    });
    revalidatePath('/sku');
    return { kind, ok: true, message: `Import #${out.import_id} berhasil: ${out.rows} baris diproses, ${out.changed} nilai berubah.`, warnings: res.warnings };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
}

// ---------- Tambah SKU manual (tanpa CSV) ----------
// Setelah dibuat, sku_auto_map dijalankan: SKU marketplace yang seller_sku-nya sama dengan kode baru langsung terpetakan.
// Kode diterima apa adanya (seller SKU marketplace bisa berisi spasi/tanda baca, mis. "- SCNT-FIOTL-50-BOX-U-02"); hanya wajib terisi & ≤ 100 karakter
const codeOk = (c: string) => c.length > 0 && c.length <= 100;
const txt = (v: FormDataEntryValue | null, max = 120) => String(v ?? '').trim().slice(0, max) || null;

async function mapAfterCreate(): Promise<string> {
  try { await rpc('sku_auto_map'); return ' Pemetaan otomatis ke SKU marketplace sudah dijalankan.'; } catch { return ''; }
}

export async function createSingle(_: ActionState | undefined, form: FormData): Promise<ActionState> {
  try {
    await guard();
    const code = String(form.get('sku_code') ?? '').trim();
    const name = txt(form.get('name'), 200);
    if (!codeOk(code)) return { error: 'Kode SKU wajib diisi (maksimal 100 karakter).' };
    if (!name) return { error: 'Nama produk wajib diisi.' };
    const hpp = toNum(form.get('hpp')); const price = toNum(form.get('price')); const stock = toNum(form.get('stock'));
    if ([hpp, price, stock].some((v) => Number.isNaN(v))) return { error: 'Isi angka yang valid (titik = ribuan, koma = desimal).' };
    if (hpp != null && hpp < 0) return { error: 'HPP tidak boleh negatif.' };
    if (stock != null && (!Number.isInteger(stock) || stock < 0)) return { error: 'Stok awal harus bilangan bulat ≥ 0.' };
    const sb = db();
    const { data: dupe } = await sb.from('sku_bundle').select('id').eq('bundle_code', code).maybeSingle();
    if (dupe) return { error: `Kode ${code} sudah dipakai sebagai kode bundling.` };
    const { data, error } = await sb.from('sku_single').insert({
      sku_code: code, name, brand: txt(form.get('brand')), category: txt(form.get('category')), unit: txt(form.get('unit'), 20) ?? 'PCS',
      barcode: txt(form.get('barcode'), 64), status: form.get('status') === 'NON AKTIF' ? 'NON AKTIF' : 'AKTIF',
      hpp: hpp ?? 0, price: null, stock: 0, allocated: 0, stock_tracked: false, source: 'manual',
    }).select('id').single();
    if (error) return { error: /duplicate key/i.test(error.message) ? `Kode SKU ${code} sudah ada.` : 'Gagal menyimpan SKU.' };
    // Harga & stok lewat RPC supaya tercatat di log harga / pergerakan stok
    if (price != null) await rpc('sku_set_price', { p_type: 'single', p_id: data.id, p_price: price });
    if (stock != null) {
      await rpc('sku_set_stock', { p_sku_id: data.id, p_stock: stock, p_reason: 'manual', p_ref: 'tambah SKU' });
      await sb.from('sku_single').update({ stock_tracked: true }).eq('id', data.id); // stok awal 0 juga dilacak
    }
    const mapped = await mapAfterCreate();
    revalidatePath('/sku');
    return { ok: `SKU ${code} ditambahkan.${mapped}` };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

export async function createBundle(_: ActionState | undefined, form: FormData): Promise<ActionState> {
  try {
    await guard();
    const code = String(form.get('bundle_code') ?? '').trim();
    const name = txt(form.get('name'), 200);
    if (!codeOk(code)) return { error: 'Kode bundling wajib diisi (maksimal 100 karakter).' };
    if (!name) return { error: 'Nama bundling wajib diisi.' };
    const price = toNum(form.get('price'));
    if (Number.isNaN(price)) return { error: 'Harga tidak valid.' };
    // Komponen: pasangan comp_code[] + comp_qty[]
    const codes = form.getAll('comp_code').map((v) => String(v).trim());
    const qtys = form.getAll('comp_qty').map((v) => Number(String(v).trim()));
    const comps = codes.map((c, i) => ({ c, q: qtys[i] })).filter((x) => x.c);
    if (!comps.length) return { error: 'Tambahkan minimal satu komponen SKU tunggal.' };
    if (comps.some((x) => !Number.isInteger(x.q) || x.q < 1 || x.q > 999)) return { error: 'Qty komponen harus bilangan bulat 1–999.' };
    if (new Set(comps.map((x) => x.c.toUpperCase())).size !== comps.length) return { error: 'Komponen yang sama tercantum dua kali; gabungkan qty-nya.' };
    const sb = db();
    const { data: found } = await sb.from('sku_single').select('id, sku_code').in('sku_code', comps.map((x) => x.c));
    const byCode = new Map((found ?? []).map((r) => [String(r.sku_code).toUpperCase(), r.id as number]));
    const missing = comps.filter((x) => !byCode.has(x.c.toUpperCase())).map((x) => x.c);
    if (missing.length) return { error: `SKU tunggal belum ada di master: ${missing.join(', ')}. Tambahkan dulu di form SKU tunggal.` };
    const { data: dupe } = await sb.from('sku_single').select('id').eq('sku_code', code).maybeSingle();
    if (dupe) return { error: `Kode ${code} sudah dipakai sebagai SKU tunggal.` };
    const { data, error } = await sb.from('sku_bundle').insert({
      bundle_code: code, name, brand: txt(form.get('brand')), category: txt(form.get('category')), unit: 'PCS',
      status: form.get('status') === 'NON AKTIF' ? 'NON AKTIF' : 'AKTIF', price: null, source: 'manual',
    }).select('id').single();
    if (error) return { error: /duplicate key/i.test(error.message) ? `Kode bundling ${code} sudah ada.` : 'Gagal menyimpan bundling.' };
    const { error: e2 } = await sb.from('sku_bundle_component').insert(comps.map((x) => ({ bundle_id: data.id, sku_id: byCode.get(x.c.toUpperCase())!, qty: x.q, active: true })));
    if (e2) {
      await sb.from('sku_bundle').delete().eq('id', data.id); // jangan tinggalkan bundling tanpa komponen
      return { error: 'Gagal menyimpan komponen; bundling dibatalkan.' };
    }
    if (price != null) await rpc('sku_set_price', { p_type: 'bundle', p_id: data.id, p_price: price });
    const mapped = await mapAfterCreate();
    revalidatePath('/sku');
    return { ok: `Bundling ${code} ditambahkan dengan ${comps.length} komponen. HPP & stok dihitung otomatis dari komponen.${mapped}` };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}
