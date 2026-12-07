'use server';

import { revalidatePath } from 'next/cache';
import { editGuard } from '@/lib/access';
import { db, rpc } from '@/lib/db';
import { todayWib, addDays } from '@/lib/filters';
import { parseCsv, parseIdNumber, isBlankRow } from '@/lib/sku/csv';
import { computeReport, PARAM_KEYS } from '@/lib/wild/data';
import { PRODUCT_CODES, monthRange } from '@/lib/wild/rules';

export type State = { ok?: string; error?: string } | undefined;

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const str = (f: FormData, k: string, max = 300) => String(f.get(k) ?? '').trim().slice(0, max);
const opt = (f: FormData, k: string, max = 300) => str(f, k, max) || null;
const amount = (f: FormData, k: string): number | null => {
  const s = str(f, k, 40);
  if (!s) return null;
  const n = parseIdNumber(s);
  return n == null || !Number.isFinite(n) ? NaN : n;
};
const url = (f: FormData, k: string): string | null | false => {
  const s = str(f, k, 500);
  if (!s) return null;
  return /^https?:\/\//i.test(s) ? s : false;
};

async function guard() {
  const g = await editGuard('wild');
  if ('error' in g) throw new Error(g.error);
  return g.me.username;
}

async function audit(actor: string, action: string, entity: string, entityId: string | number | null, before: unknown, after: unknown, reason?: string | null) {
  await db().from('ws_audit').insert({ actor, action, entity, entity_id: entityId == null ? null : String(entityId), before: before ?? null, after: after ?? null, reason: reason ?? null });
}

function done(paths: string[], ok: string): State {
  for (const p of paths) revalidatePath(p);
  return { ok };
}

async function run(fn: () => Promise<State>): Promise<State> {
  try { return await fn(); } catch (e) { return { error: e instanceof Error ? e.message : String(e) }; }
}

// ------------------------------------------------------------------ sinkronisasi manual
export async function refreshModule(): Promise<State> {
  return run(async () => {
    const actor = await guard();
    const to = todayWib();
    const out = await rpc<Record<string, number>>('ws_refresh', { p_from: addDays(to, -45), p_to: to });
    await audit(actor, 'sync_manual', 'ws_sales_lines', null, null, out);
    return done(['/wild', '/wild/penjualan', '/wild/target', '/wild/rekonsiliasi'], `Data dimuat ulang: ${Object.entries(out).map(([k, v]) => `${k} ${v}`).join(', ')} baris.`);
  });
}

// ------------------------------------------------------------------ parameter (selalu versi baru)
export async function addParam(_: State, f: FormData): Promise<State> {
  return run(async () => {
    const actor = await guard();
    const key = str(f, 'key');
    const def = PARAM_KEYS[key];
    if (!def) return { error: 'Pilih parameter.' };
    const product = opt(f, 'product');
    if (def.perProduct && !PRODUCT_CODES.includes(product as never)) return { error: 'Parameter ini per produk. Pilih produk.' };
    if (!def.perProduct && product) return { error: 'Parameter ini berlaku untuk semua produk. Kosongkan produk.' };
    const eff = str(f, 'effective_from');
    if (!ISO.test(eff)) return { error: 'Isi tanggal berlaku.' };
    const note = opt(f, 'note');
    if (!note) return { error: 'Isi alasan / dasar dokumen perubahan.' };
    let value: number | null = null; let valueText: string | null = null;
    if (def.text) {
      valueText = str(f, 'value', 100);
      if (key === 'invoice_formula' && !['sales_minus_return_plus_comp', 'sales_only'].includes(valueText)) return { error: 'Formula: sales_minus_return_plus_comp atau sales_only.' };
      if (key === 'launch_date' && !ISO.test(valueText)) return { error: 'Tanggal launching format YYYY-MM-DD.' };
    } else {
      const raw = str(f, 'value', 40).replace(',', '.');
      value = key.endsWith('_pct') ? Number(raw) : parseIdNumber(str(f, 'value', 40));
      if (value == null || !Number.isFinite(value) || value < 0) return { error: 'Isi nilai angka yang valid.' };
      if (key.endsWith('_pct') && value > 1) return { error: 'Persentase ditulis desimal, mis. 0,65.' };
    }
    const row = { key, product, value, value_text: valueText, effective_from: eff, note, created_by: actor };
    const { data, error } = await db().from('ws_params').insert(row).select('id').single();
    if (error) return { error: `Gagal menyimpan parameter: ${error.message}` };
    await audit(actor, 'param_add', 'ws_params', data.id, null, row, note);
    return done(['/wild', '/wild/target', '/wild/finance', '/wild/report'], `Parameter ${def.label} berlaku mulai ${eff} disimpan.`);
  });
}

// ------------------------------------------------------------------ retur & complimentary
export async function addAdjustment(_: State, f: FormData): Promise<State> {
  return run(async () => {
    const actor = await guard();
    const kind = str(f, 'kind');
    if (!['retur', 'complimentary'].includes(kind)) return { error: 'Pilih jenis.' };
    const product = str(f, 'product');
    if (!PRODUCT_CODES.includes(product as never)) return { error: 'Pilih produk.' };
    const date = str(f, 'adj_date');
    if (!ISO.test(date)) return { error: 'Isi tanggal.' };
    const qty = parseIdNumber(str(f, 'qty'));
    if (!qty || qty <= 0 || !Number.isInteger(qty)) return { error: 'Qty harus bilangan bulat > 0.' };
    const ref = opt(f, 'ref');
    if (!ref) return { error: 'Isi nomor referensi / bukti (mis. baris Barang In-Out).' };
    const row = { kind, product, adj_date: date, qty, ref, channel: opt(f, 'channel'), order_id: opt(f, 'order_id'), source: opt(f, 'source') ?? 'Barang In/Out', note: opt(f, 'note'), created_by: actor };
    const { data, error } = await db().from('ws_adjustments').insert(row).select('id').single();
    if (error) return { error: `Gagal menyimpan: ${error.message}` };
    await audit(actor, `${kind}_add`, 'ws_adjustments', data.id, null, row);
    return done(['/wild/rekonsiliasi', '/wild/report', '/wild/target'], `${kind === 'retur' ? 'Retur' : 'Complimentary'} ${qty} pcs dicatat.`);
  });
}

export async function voidAdjustment(_: State, f: FormData): Promise<State> {
  return run(async () => {
    const actor = await guard();
    const id = Number(str(f, 'id'));
    const reason = opt(f, 'reason');
    if (!reason) return { error: 'Isi alasan pembatalan.' };
    const { data: before } = await db().from('ws_adjustments').select('*').eq('id', id).is('voided_at', null).single();
    if (!before) return { error: 'Data tidak ditemukan atau sudah dibatalkan.' };
    const { error } = await db().from('ws_adjustments').update({ voided_at: new Date().toISOString(), voided_by: actor, void_reason: reason }).eq('id', id);
    if (error) return { error: error.message };
    await audit(actor, 'adjustment_void', 'ws_adjustments', id, before, null, reason);
    return done(['/wild/rekonsiliasi', '/wild/report', '/wild/target'], 'Penyesuaian dibatalkan (data tetap tersimpan di riwayat).');
  });
}

// ------------------------------------------------------------------ upload Lazada / Blibli
// Kolom wajib: order_id, tanggal (YYYY-MM-DD), sku, qty. Opsional: nilai, status. Seluruh file ditolak bila ada satu error.
export async function uploadManualOrders(_: State, f: FormData): Promise<State> {
  return run(async () => {
    const actor = await guard();
    const channel = str(f, 'channel');
    if (!['lazada', 'blibli'].includes(channel)) return { error: 'Pilih kanal.' };
    const file = f.get('file');
    if (!(file instanceof File) || file.size === 0) return { error: 'Pilih file CSV.' };
    if (file.size > 3 * 1024 * 1024) return { error: 'Ukuran file maksimal 3 MB.' };
    const text = await file.text();
    const rows = parseCsv(text).filter((r) => !isBlankRow(r));
    if (rows.length < 2) return { error: 'File kosong.' };
    const head = rows[0].map((h) => h.trim().toLowerCase());
    const col = (names: string[]) => head.findIndex((h) => names.includes(h));
    const iId = col(['order_id', 'order id', 'no pesanan', 'order number']);
    const iDate = col(['tanggal', 'order_date', 'date', 'tanggal pesanan']);
    const iSku = col(['sku', 'seller_sku', 'seller sku', 'kode sku']);
    const iQty = col(['qty', 'quantity', 'jumlah']);
    const iAmt = col(['nilai', 'amount', 'total', 'harga']);
    const iSt = col(['status']);
    if ([iId, iDate, iSku, iQty].some((i) => i < 0)) return { error: 'Kolom wajib: order_id, tanggal, sku, qty (baris pertama = judul kolom).' };
    const errors: string[] = [];
    const out = new Map<string, Record<string, unknown>>();
    rows.slice(1).forEach((r, i) => {
      const line = i + 2;
      const id = (r[iId] ?? '').trim(); const date = (r[iDate] ?? '').trim(); const sku = (r[iSku] ?? '').trim();
      const qty = parseIdNumber(r[iQty]);
      if (!id) errors.push(`Baris ${line}: order_id kosong`);
      if (!ISO.test(date)) errors.push(`Baris ${line}: tanggal harus YYYY-MM-DD`);
      if (!sku) errors.push(`Baris ${line}: sku kosong`);
      if (!qty || qty <= 0 || !Number.isInteger(qty)) errors.push(`Baris ${line}: qty harus bilangan bulat > 0`);
      const k = `${id}|${sku}`;
      if (out.has(k)) errors.push(`Baris ${line}: order_id + sku ganda di file`);
      out.set(k, { channel, order_id: id, seller_sku: sku, order_date: date, qty, amount: iAmt >= 0 ? parseIdNumber(r[iAmt]) : null, status: iSt >= 0 ? (r[iSt] ?? '').trim() || null : null, uploaded_by: actor, uploaded_at: new Date().toISOString() });
    });
    const sb = db();
    if (errors.length) {
      await sb.from('raw_csv_imports').insert({ module: `wild:${channel}`, filename: file.name, content: text, rows_total: rows.length - 1, status: 'rejected', errors: errors.slice(0, 200).map((m) => ({ row: null, message: m })), warnings: [] });
      return { error: `File ditolak (${errors.length} error, tidak ada data diubah): ${errors.slice(0, 5).join('; ')}${errors.length > 5 ? '…' : ''}` };
    }
    const { data: imp } = await sb.from('raw_csv_imports').insert({ module: `wild:${channel}`, filename: file.name, content: text, rows_total: out.size, status: 'applied', errors: [], warnings: [] }).select('id').single();
    const payload = [...out.values()].map((r) => ({ ...r, upload_id: imp?.id ?? null }));
    for (let i = 0; i < payload.length; i += 1000) {
      const { error } = await sb.from('ws_manual_orders').upsert(payload.slice(i, i + 1000), { onConflict: 'channel,order_id,seller_sku' });
      if (error) return { error: `Gagal menyimpan: ${error.message}` };
    }
    const to = todayWib();
    await rpc('ws_refresh', { p_from: addDays(to, -1), p_to: to });
    await audit(actor, 'upload_orders', 'ws_manual_orders', imp?.id ?? null, null, { channel, file: file.name, rows: out.size });
    return done(['/wild', '/wild/penjualan', '/wild/rekonsiliasi'], `${out.size} baris ${channel} diterima. Baris dengan order_id + sku yang sama diperbarui, tidak digandakan.`);
  });
}

// ------------------------------------------------------------------ PO, pengiriman, penerimaan
export async function addPo(_: State, f: FormData): Promise<State> {
  return run(async () => {
    const actor = await guard();
    const po_no = str(f, 'po_no', 60);
    const po_date = str(f, 'po_date');
    if (!po_no) return { error: 'Isi nomor PO.' };
    if (!ISO.test(po_date)) return { error: 'Isi tanggal PO.' };
    const lines = PRODUCT_CODES.map((c) => ({ po_no, product: c, qty: parseIdNumber(str(f, `qty_${c}`)) ?? 0, hpp_unit: amount(f, `hpp_${c}`) }))
      .filter((l) => l.qty > 0);
    if (!lines.length) return { error: 'Isi qty minimal satu produk.' };
    if (lines.some((l) => !Number.isInteger(l.qty) || Number.isNaN(l.hpp_unit as number))) return { error: 'Qty harus bilangan bulat; HPP angka valid.' };
    const po = { po_no, po_date, supplier: opt(f, 'supplier'), note: opt(f, 'note'), created_by: actor };
    const sb = db();
    const { error } = await sb.from('ws_po').insert(po);
    if (error) return { error: error.code === '23505' ? 'Nomor PO sudah ada.' : error.message };
    const { error: e2 } = await sb.from('ws_po_lines').insert(lines);
    if (e2) return { error: e2.message };
    await audit(actor, 'po_add', 'ws_po', po_no, null, { ...po, lines });
    return done(['/wild/stok', '/wild'], `PO ${po_no} disimpan.`);
  });
}

export async function addShipment(_: State, f: FormData): Promise<State> {
  return run(async () => {
    const actor = await guard();
    const po_no = str(f, 'po_no', 60); const ship_no = str(f, 'ship_no', 60); const product = str(f, 'product');
    const qty = parseIdNumber(str(f, 'qty_sent'));
    const sent = opt(f, 'sent_date');
    if (!po_no || !ship_no) return { error: 'Isi nomor PO dan nomor pengiriman.' };
    if (!PRODUCT_CODES.includes(product as never)) return { error: 'Pilih produk.' };
    if (qty == null || qty < 0 || !Number.isInteger(qty)) return { error: 'Qty dikirim harus bilangan bulat.' };
    if (sent && !ISO.test(sent)) return { error: 'Tanggal kirim tidak valid.' };
    const ev = url(f, 'evidence_url'); if (ev === false) return { error: 'Link bukti harus diawali http(s)://' };
    const row = { po_no, ship_no, product, qty_sent: qty, sent_date: sent, evidence_url: ev, note: opt(f, 'note'), created_by: actor };
    const { data, error } = await db().from('ws_shipments').insert(row).select('id').single();
    if (error) return { error: error.code === '23505' ? 'Pengiriman ini sudah dicatat untuk produk tersebut.' : error.code === '23503' ? 'Nomor PO tidak ditemukan.' : error.message };
    await audit(actor, 'shipment_add', 'ws_shipments', data.id, null, row);
    return done(['/wild/stok', '/wild'], `Pengiriman ${ship_no} dicatat (dalam perjalanan sampai penerimaan dicatat).`);
  });
}

export async function receiveShipment(_: State, f: FormData): Promise<State> {
  return run(async () => {
    const actor = await guard();
    const id = Number(str(f, 'id'));
    const qty = parseIdNumber(str(f, 'qty_received'));
    const date = str(f, 'received_date');
    const pic = opt(f, 'pic');
    if (qty == null || qty < 0 || !Number.isInteger(qty)) return { error: 'Qty diterima harus bilangan bulat.' };
    if (!ISO.test(date)) return { error: 'Isi tanggal terima.' };
    if (!pic) return { error: 'Isi PIC pemeriksa.' };
    const ev = url(f, 'evidence_url'); if (ev === false) return { error: 'Link bukti harus diawali http(s)://' };
    const sb = db();
    const { data: before } = await sb.from('ws_shipments').select('*').eq('id', id).single();
    if (!before) return { error: 'Pengiriman tidak ditemukan.' };
    if (before.qty_received != null && !opt(f, 'reason')) return { error: 'Penerimaan sudah tercatat. Isi alasan koreksi untuk mengubahnya.' };
    const patch = { qty_received: qty, received_date: date, pic, evidence_url: ev ?? before.evidence_url, updated_at: new Date().toISOString() };
    const { error } = await sb.from('ws_shipments').update(patch).eq('id', id);
    if (error) return { error: error.message };
    await audit(actor, before.qty_received == null ? 'receipt_add' : 'receipt_correct', 'ws_shipments', id, before, patch, opt(f, 'reason'));
    const diff = qty - before.qty_sent;
    return done(['/wild/stok', '/wild', '/wild/finance'], diff ? `Penerimaan dicatat. Selisih ${diff} pcs masuk daftar pemeriksaan.` : 'Penerimaan dicatat.');
  });
}

// ------------------------------------------------------------------ finance
export async function addInvoice(_: State, f: FormData): Promise<State> {
  return run(async () => {
    const actor = await guard();
    const inv_no = str(f, 'inv_no', 60); const category = str(f, 'category'); const issued = str(f, 'issued_date');
    const amt = amount(f, 'amount');
    if (!inv_no) return { error: 'Isi nomor invoice.' };
    if (!['nai', 'produksi', 'rebranding'].includes(category)) return { error: 'Pilih kategori.' };
    if (!ISO.test(issued)) return { error: 'Isi tanggal invoice.' };
    if (amt == null || Number.isNaN(amt) || amt < 0) return { error: 'Isi nilai invoice.' };
    const pf = opt(f, 'period_from'); const pt = opt(f, 'period_to');
    if ((pf && !ISO.test(pf)) || (pt && !ISO.test(pt))) return { error: 'Periode tidak valid.' };
    const ev = url(f, 'evidence_url'); if (ev === false) return { error: 'Link bukti harus diawali http(s)://' };
    const reportId = opt(f, 'report_id');
    const row = { inv_no, category, issued_date: issued, amount: amt, period_from: pf, period_to: pt, evidence_url: ev, note: opt(f, 'note'), report_id: reportId ? Number(reportId) : null, created_by: actor };
    const { data, error } = await db().from('ws_invoices').insert(row).select('id').single();
    if (error) return { error: error.code === '23505' ? 'Nomor invoice sudah ada.' : error.message };
    await audit(actor, 'invoice_add', 'ws_invoices', data.id, null, row);
    return done(['/wild/finance', '/wild', '/wild/report'], `Invoice ${inv_no} dicatat.`);
  });
}

export async function cancelInvoice(_: State, f: FormData): Promise<State> {
  return run(async () => {
    const actor = await guard();
    const id = Number(str(f, 'id')); const reason = opt(f, 'reason');
    if (!reason) return { error: 'Isi alasan pembatalan.' };
    const sb = db();
    const { data: before } = await sb.from('ws_invoices').select('*').eq('id', id).eq('status', 'terbit').single();
    if (!before) return { error: 'Invoice tidak ditemukan atau sudah batal.' };
    const { count } = await sb.from('ws_allocations').select('id', { count: 'exact', head: true }).eq('invoice_id', id).is('voided_at', null);
    if (count) return { error: 'Invoice masih punya alokasi pembayaran. Batalkan alokasinya dulu.' };
    const { error } = await sb.from('ws_invoices').update({ status: 'batal', note: `${before.note ? `${before.note} · ` : ''}Batal: ${reason}` }).eq('id', id);
    if (error) return { error: error.message };
    await audit(actor, 'invoice_cancel', 'ws_invoices', id, before, { status: 'batal' }, reason);
    return done(['/wild/finance', '/wild'], 'Invoice dibatalkan.');
  });
}

export async function addPayment(_: State, f: FormData): Promise<State> {
  return run(async () => {
    const actor = await guard();
    const date = str(f, 'pay_date'); const amt = amount(f, 'amount');
    if (!ISO.test(date)) return { error: 'Isi tanggal bayar.' };
    if (amt == null || Number.isNaN(amt) || amt <= 0) return { error: 'Isi nilai pembayaran.' };
    const category = opt(f, 'category');
    if (category && !['nai', 'produksi', 'rebranding'].includes(category)) return { error: 'Kategori tidak valid.' };
    const ev = url(f, 'evidence_url'); if (ev === false) return { error: 'Link bukti harus diawali http(s)://' };
    const row = { pay_date: date, amount: amt, category, ref: opt(f, 'ref', 100), evidence_url: ev, note: opt(f, 'note'), created_by: actor };
    const { data, error } = await db().from('ws_payments').insert(row).select('id').single();
    if (error) return { error: error.code === '23505' ? 'Nomor referensi transfer ini sudah tercatat (pembayaran dicatat satu kali).' : error.message };
    await audit(actor, 'payment_add', 'ws_payments', data.id, null, row);
    return done(['/wild/finance', '/wild'], `Pembayaran dicatat${ev ? '' : ' tanpa bukti: masuk daftar pemeriksaan'}.`);
  });
}

export async function voidPayment(_: State, f: FormData): Promise<State> {
  return run(async () => {
    const actor = await guard();
    const id = Number(str(f, 'id')); const reason = opt(f, 'reason');
    if (!reason) return { error: 'Isi alasan pembatalan.' };
    const sb = db();
    const { data: before } = await sb.from('ws_payments').select('*').eq('id', id).is('voided_at', null).single();
    if (!before) return { error: 'Pembayaran tidak ditemukan atau sudah dibatalkan.' };
    const { count } = await sb.from('ws_allocations').select('id', { count: 'exact', head: true }).eq('payment_id', id).is('voided_at', null);
    if (count) return { error: 'Pembayaran masih dialokasikan. Batalkan alokasinya dulu.' };
    const { error } = await sb.from('ws_payments').update({ voided_at: new Date().toISOString(), voided_by: actor, void_reason: reason }).eq('id', id);
    if (error) return { error: error.message };
    await audit(actor, 'payment_void', 'ws_payments', id, before, null, reason);
    return done(['/wild/finance', '/wild'], 'Pembayaran dibatalkan (tetap tersimpan di riwayat).');
  });
}

export async function addAllocation(_: State, f: FormData): Promise<State> {
  return run(async () => {
    const actor = await guard();
    const payment_id = Number(str(f, 'payment_id')); const invoice_id = Number(str(f, 'invoice_id')); const amt = amount(f, 'amount');
    if (!payment_id || !invoice_id) return { error: 'Pilih pembayaran dan invoice.' };
    if (amt == null || Number.isNaN(amt) || amt <= 0) return { error: 'Isi nilai alokasi.' };
    const row = { payment_id, invoice_id, amount: amt, created_by: actor };
    const { data, error } = await db().from('ws_allocations').insert(row).select('id').single();
    if (error) return { error: error.message.replace(/^.*?: /, '') };
    await audit(actor, 'allocation_add', 'ws_allocations', data.id, null, row);
    return done(['/wild/finance', '/wild'], 'Alokasi disimpan.');
  });
}

export async function voidAllocation(_: State, f: FormData): Promise<State> {
  return run(async () => {
    const actor = await guard();
    const id = Number(str(f, 'id'));
    const sb = db();
    const { data: before } = await sb.from('ws_allocations').select('*').eq('id', id).is('voided_at', null).single();
    if (!before) return { error: 'Alokasi tidak ditemukan.' };
    const { error } = await sb.from('ws_allocations').update({ voided_at: new Date().toISOString(), voided_by: actor }).eq('id', id);
    if (error) return { error: error.message };
    await audit(actor, 'allocation_void', 'ws_allocations', id, before, null, opt(f, 'reason'));
    return done(['/wild/finance', '/wild'], 'Alokasi dibatalkan.');
  });
}

// ------------------------------------------------------------------ laporan Final
// Isi laporan dihitung ulang di server saat diterbitkan, lalu disimpan sebagai snapshot yang tidak bisa diubah.
// Menerbitkan ulang periode yang sama = revisi (versi baru); versi lama berstatus "digantikan" dan tetap tersimpan.
export async function finalizeReport(_: State, f: FormData): Promise<State> {
  return run(async () => {
    const actor = await guard();
    const kind = str(f, 'kind') as 'daily' | 'weekly' | 'monthly';
    let from = str(f, 'from'); let to = str(f, 'to');
    if (kind === 'monthly') ({ from, to } = monthRange(str(f, 'month') || from.slice(0, 7)));
    if (kind === 'daily') to = from;
    if (!['daily', 'weekly', 'monthly'].includes(kind) || !ISO.test(from) || !ISO.test(to) || from > to) return { error: 'Periode tidak valid.' };
    if (to >= todayWib()) return { error: 'Periode belum selesai. Laporan Final hanya untuk periode yang sudah lewat.' };
    const sb = db();
    const { data: prev } = await sb.from('ws_reports').select('id, version').eq('kind', kind).eq('period_from', from).eq('period_to', to).order('version', { ascending: false }).limit(1);
    const note = opt(f, 'note');
    if (prev?.length && !note) return { error: 'Periode ini sudah punya laporan Final. Isi alasan revisi untuk menerbitkan versi baru.' };
    const payload = await computeReport(kind, from, to);
    const version = (prev?.[0]?.version ?? 0) + 1;
    const { data, error } = await sb.from('ws_reports').insert({ kind, period_from: from, period_to: to, version, payload, note, supersedes: prev?.[0]?.id ?? null, created_by: actor }).select('id').single();
    if (error) return { error: error.message };
    if (prev?.length) await sb.from('ws_reports').update({ status: 'digantikan' }).eq('id', prev[0].id);
    await audit(actor, version > 1 ? 'report_revise' : 'report_final', 'ws_reports', data.id, prev?.[0] ?? null, { kind, from, to, version, totals: payload.totals }, note);
    return done(['/wild/report', '/wild/rekonsiliasi'], `Laporan ${kind} ${from}${from === to ? '' : ` – ${to}`} diterbitkan Final (versi ${version}).`);
  });
}
