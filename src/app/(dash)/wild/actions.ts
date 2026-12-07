'use server';

import { revalidatePath } from 'next/cache';
import { editGuard } from '@/lib/access';
import { db, rpc } from '@/lib/db';
import { todayWib, addDays } from '@/lib/filters';
import { parseIdNumber } from '@/lib/sku/csv';
import { computeReport, PARAM_KEYS } from '@/lib/wild/data';
import { PRODUCT_CODES, monthRange } from '@/lib/wild/rules';

export type State = { ok?: string; error?: string } | undefined;

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const str = (f: FormData, k: string, max = 300) => String(f.get(k) ?? '').trim().slice(0, max);
const opt = (f: FormData, k: string, max = 300) => str(f, k, max) || null;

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

// ------------------------------------------------------------------ spreadsheet
// Stock, PO, Surat Jalan, Retur, Complimentary, Sales Lazada, dan Finance dikelola di Google Spreadsheet (satu-satunya
// sumber). Form input manualnya sudah dihapus; tombol ini hanya memicu sinkron sekarang (selain cron tiap 15 menit).
export async function syncSheets(): Promise<State> {
  return run(async () => {
    const actor = await guard();
    await rpc('ws_sheets_trigger', {});
    await audit(actor, 'sheets_sync_manual', 'ws_sheet_sources', null, null, null);
    return done(['/wild', '/wild/stok', '/wild/finance', '/wild/rekonsiliasi'], 'Sinkron spreadsheet dimulai. Muat ulang halaman dalam 1–2 menit untuk melihat data terbaru.');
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
