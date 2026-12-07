'use server';

import { revalidatePath } from 'next/cache';
import { editGuard, getMe, type Me } from '@/lib/access';
import { checkTransition, type Role, type Status } from '@/lib/wild/pengajuan';
import { wildRole } from '@/lib/wild/data';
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

// ------------------------------------------------------------------ Pengajuan Harga & peran tim
// Peran: akun akses penuh = Pemilik; selain itu dari ws_team_roles (diatur Pemilik). Melihat modul Wild wajib punya akses modul.
async function viewGuard(): Promise<{ me: Me; role: Role | null }> {
  const me = await getMe();
  if (!me || me.hostCode || !(me.full || me.modules.has('wild'))) throw new Error('Tidak punya akses ke modul Wild Series.');
  return { me, role: await wildRole(me) };
}
const num0 = (f: FormData, k: string) => { const v = str(f, k, 30); if (!v) return null; const n = parseIdNumber(v); return n == null || !Number.isFinite(n) ? NaN : n; };

export async function createPriceRequest(_: State, f: FormData): Promise<State> {
  return run(async () => {
    const { me, role } = await viewGuard();
    if (role !== 'bd' && role !== 'pemilik') return { error: 'Draft pengajuan dibuat oleh Business Development (atau Pemilik).' };
    const title = str(f, 'title', 160); const rationale = str(f, 'rationale', 2000);
    const product = opt(f, 'product'); const channel = opt(f, 'channel');
    const normal = num0(f, 'normal_price'); const proposed = num0(f, 'proposed_price'); const minp = num0(f, 'min_price'); const qty = num0(f, 'qty_plan');
    const from = opt(f, 'period_from'); const to = opt(f, 'period_to'); const evalMonth = opt(f, 'eval_month');
    if (!title || !rationale) return { error: 'Judul dan dasar pengajuan wajib diisi.' };
    if (proposed == null || Number.isNaN(proposed) || [normal, minp, qty].some((x) => Number.isNaN(x))) return { error: 'Angka harga/qty tidak valid.' };
    if (product && !PRODUCT_CODES.includes(product as never)) return { error: 'Produk tidak dikenal.' };
    if ((from && !ISO.test(from)) || (to && !ISO.test(to)) || (from && to && from > to)) return { error: 'Periode promo tidak valid.' };
    if (evalMonth && !/^\d{4}-\d{2}$/.test(evalMonth)) return { error: 'Periode evaluasi tidak valid.' };
    const sb = db();
    const { data, error } = await sb.from('ws_price_requests').insert({
      title, product, channel, normal_price: normal, proposed_price: proposed, min_price: minp, qty_plan: qty == null ? null : Math.round(qty),
      period_from: from, period_to: to, eval_month: evalMonth, rationale, created_by: me.username,
    }).select('id').single();
    if (error) return { error: error.message };
    await sb.from('ws_price_request_events').insert({ request_id: data.id, actor: me.username, role, to_status: 'draft', note: 'Draft dibuat' });
    await audit(me.username, 'price_request_create', 'ws_price_requests', data.id, null, { title, proposed });
    return done(['/wild/pengajuan'], `Draft pengajuan #${data.id} dibuat.`);
  });
}

export async function movePriceRequest(_: State, f: FormData): Promise<State> {
  return run(async () => {
    const { me, role } = await viewGuard();
    const id = Number(str(f, 'id', 20)); const to = str(f, 'to', 20) as Status;
    const note = opt(f, 'note', 1000); const naiRef = opt(f, 'nai_ref', 500); const evaluation = opt(f, 'evaluation', 2000);
    const qtyActual = num0(f, 'qty_actual');
    if (Number.isNaN(qtyActual)) return { error: 'Qty aktual tidak valid.' };
    const sb = db();
    const { data: req } = await sb.from('ws_price_requests').select('id, status').eq('id', id).maybeSingle();
    if (!req) return { error: 'Pengajuan tidak ditemukan.' };
    const err = checkTransition(req.status as Status, to, role, { note, naiRef, evaluation });
    if (err) return { error: err };
    const patch: Record<string, unknown> = { status: to, updated_at: new Date().toISOString() };
    if (naiRef) patch.nai_decision_ref = naiRef;
    if (evaluation) patch.evaluation = evaluation;
    if (qtyActual != null) patch.qty_actual = Math.round(qtyActual);
    // Kunci optimistis: hanya berubah bila status masih sama (cegah dua orang memproses bersamaan)
    const { data: upd, error } = await sb.from('ws_price_requests').update(patch).eq('id', id).eq('status', req.status).select('id');
    if (error) return { error: error.message };
    if (!upd?.length) return { error: 'Status pengajuan sudah berubah. Muat ulang halaman.' };
    await sb.from('ws_price_request_events').insert({ request_id: id, actor: me.username, role, from_status: req.status, to_status: to, note: [note, naiRef && `Bukti NAI: ${naiRef}`, evaluation].filter(Boolean).join(' · ') || null });
    await audit(me.username, 'price_request_move', 'ws_price_requests', id, { status: req.status }, patch, note);
    return done(['/wild/pengajuan'], `Pengajuan #${id} dipindah ke status baru.`);
  });
}

export async function setTeamRole(_: State, f: FormData): Promise<State> {
  return run(async () => {
    const { me, role } = await viewGuard();
    if (role !== 'pemilik') return { error: 'Peran tim diatur oleh Pemilik.' };
    const username = str(f, 'username', 80); const r = str(f, 'role', 20);
    if (!username) return { error: 'Isi username.' };
    const sb = db();
    const { data: user } = await sb.from('admin_users').select('username').eq('username', username).maybeSingle();
    if (!user) return { error: `Akun ${username} tidak ditemukan.` };
    if (r === 'hapus') {
      await sb.from('ws_team_roles').delete().eq('username', username);
      await audit(me.username, 'team_role_remove', 'ws_team_roles', username, null, null);
      return done(['/wild/pengajuan'], `Peran ${username} dihapus.`);
    }
    if (!['bd', 'marketplace', 'finance', 'pemilik'].includes(r)) return { error: 'Peran tidak dikenal.' };
    const { error } = await sb.from('ws_team_roles').upsert({ username, role: r, updated_by: me.username, updated_at: new Date().toISOString() });
    if (error) return { error: error.message };
    await audit(me.username, 'team_role_set', 'ws_team_roles', username, null, { role: r });
    return done(['/wild/pengajuan'], `Peran ${username} disimpan. Pastikan divisinya punya akses modul Wild Series di halaman Akses.`);
  });
}

// ------------------------------------------------------------------ pemeriksaan harian
export async function recordDailyCheck(_: State, f: FormData): Promise<State> {
  return run(async () => {
    const actor = await guard();
    const yes = (k: string) => f.get(k) === 'on';
    const row = { check_date: todayWib(), checked_by: actor, checked_at: new Date().toISOString(), sales_ok: yes('sales_ok'), sheets_ok: yes('sheets_ok'), finance_ok: yes('finance_ok'), note: opt(f, 'note', 1000) };
    const { error } = await db().from('ws_daily_checks').upsert(row);
    if (error) return { error: error.message };
    await audit(actor, 'daily_check', 'ws_daily_checks', row.check_date, null, row);
    return done(['/wild'], 'Pemeriksaan harian dicatat.');
  });
}
