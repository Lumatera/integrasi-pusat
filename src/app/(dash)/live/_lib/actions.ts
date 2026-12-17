'use server';

import { revalidatePath } from 'next/cache';
import { editGuard } from '@/lib/access';
import { db } from '@/lib/db';

export interface LState { ok?: string; error?: string }
const CODE = /^[A-Z0-9_]{2,20}$/;
const MONTH = /^\d{4}-\d{2}$/;
const str = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
const money = (v: string) => {
  const s = v.replace(/\./g, '').replace(',', '.').trim();
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? n : NaN;
};
function done(msg: string): LState {
  for (const p of ['/live/pengaturan', '/live/host', '/live/komisi', '/live/kalender', '/live']) revalidatePath(p);
  return { ok: msg };
}
async function log(action: string, details: Record<string, unknown>) {
  await db().from('ops_action_log').insert({ action, source: 'manual', details });
}

export async function addHostAction(_: LState | undefined, f: FormData): Promise<LState> {
  const g = await editGuard('live'); if ('error' in g) return { error: g.error };
  const code = str(f, 'code').toUpperCase(); const name = str(f, 'name') || null; const aliasOf = str(f, 'alias_of').toUpperCase();
  if (!CODE.test(code)) return { error: 'Kode host 2–20 huruf/angka tanpa spasi, mis. TYASS.' };
  if (aliasOf) {
    if (!CODE.test(aliasOf)) return { error: 'Host tujuan tidak valid.' };
    const { error } = await db().from('live_host_aliases').upsert({ alias: code, host_code: aliasOf });
    if (error) return { error: 'Gagal menyimpan alias (pastikan host tujuan terdaftar).' };
    await log('live_alias', { alias: code, host_code: aliasOf, by: g.me.username });
    return done(`${code} dicatat sebagai nama lain dari ${aliasOf}.`);
  }
  const { error } = await db().from('live_hosts').insert({ code, name });
  if (error) return { error: 'Gagal menambah host (mungkin sudah ada).' };
  await log('live_host_add', { code, by: g.me.username });
  return done(`Host ${code} ditambahkan. Sesi dengan nama ini di judul otomatis terpetakan.`);
}

export async function updateHostAction(_: LState | undefined, f: FormData): Promise<LState> {
  const g = await editGuard('live'); if ('error' in g) return { error: g.error };
  const code = str(f, 'code');
  if (!CODE.test(code)) return { error: 'Host tidak valid.' };
  const wt = str(f, 'work_type');
  if (wt && !['full_time', 'freelance', 'part_time'].includes(wt)) return { error: 'Tipe kerja tidak valid.' };
  const { error } = await db().from('live_hosts').update({
    name: str(f, 'name') || null, active: f.get('active') === 'on', work_type: wt || null,
    updated_at: new Date().toISOString(),
  }).eq('code', code).is('removed_at', null);
  if (error) return { error: 'Gagal menyimpan host.' };
  await log('live_host_update', { code, by: g.me.username });
  return done(`Host ${code} disimpan.`);
}

export async function deleteAliasAction(_: LState | undefined, f: FormData): Promise<LState> {
  const g = await editGuard('live'); if ('error' in g) return { error: g.error };
  const alias = str(f, 'alias');
  const { error } = await db().from('live_host_aliases').delete().eq('alias', alias);
  if (error) return { error: 'Gagal menghapus alias.' };
  await log('live_alias_delete', { alias, by: g.me.username });
  return done(`Alias ${alias} dihapus.`);
}

export async function setSessionHostAction(_: LState | undefined, f: FormData): Promise<LState> {
  const g = await editGuard('live'); if ('error' in g) return { error: g.error };
  const platform = str(f, 'platform'); const sid = str(f, 'session_id'); const host = str(f, 'host_code');
  if (!['shopee', 'tiktok_shop'].includes(platform) || !/^[\w-]{1,40}$/.test(sid)) return { error: 'Sesi tidak valid.' };
  if (!host) {
    const { error } = await db().from('live_session_host').delete().eq('platform', platform).eq('session_id', sid).eq('source', 'manual');
    if (error) return { error: 'Gagal mengembalikan ke otomatis.' };
    await log('live_session_host_clear', { platform, sid, by: g.me.username });
    return done('Kembali ke host otomatis.');
  }
  if (!CODE.test(host)) return { error: 'Host tidak valid.' };
  const { error } = await db().from('live_session_host').upsert({ platform, session_id: sid, host_code: host, source: 'manual', updated_by: g.me.username, updated_at: new Date().toISOString() });
  if (error) return { error: 'Gagal menyimpan host sesi.' };
  await log('live_session_host', { platform, sid, host, by: g.me.username });
  return done(`Host sesi diatur ke ${host}.`);
}

// Simpan banyak nilai bulanan sekaligus. Kolom kosong = hapus nilai bulan itu.
export async function saveTargetsAction(_: LState | undefined, f: FormData): Promise<LState> {
  const g = await editGuard('live'); if ('error' in g) return { error: g.error };
  const month = str(f, 'month'); if (!MONTH.test(month)) return { error: 'Bulan tidak valid.' };
  const m = `${month}-01`; const up: Record<string, unknown>[] = []; const del: { host: string; pf: string }[] = [];
  for (const [k, v] of f.entries()) {
    const mm = k.match(/^t:([A-Z0-9_]*):(tiktok|shopee)$/); if (!mm) continue;
    const val = money(String(v)); if (Number.isNaN(val)) return { error: `Angka target ${mm[1] || 'divisi'} ${mm[2]} tidak valid.` };
    if (val == null) del.push({ host: mm[1], pf: mm[2] }); else up.push({ month: m, host_code: mm[1], platform: mm[2], target: val, updated_by: g.me.username, updated_at: new Date().toISOString() });
  }
  if (up.length) { const { error } = await db().from('live_targets').upsert(up); if (error) return { error: 'Gagal menyimpan target.' }; }
  for (const x of del) await db().from('live_targets').delete().eq('month', m).eq('host_code', x.host).eq('platform', x.pf);
  await log('live_targets', { month, n: up.length, by: g.me.username });
  return done(`Target ${month} disimpan.`);
}

export async function saveAttendanceAction(_: LState | undefined, f: FormData): Promise<LState> {
  const g = await editGuard('live'); if ('error' in g) return { error: g.error };
  const month = str(f, 'month'); if (!MONTH.test(month)) return { error: 'Bulan tidak valid.' };
  const m = `${month}-01`; const rows = new Map<string, Record<string, unknown>>();
  for (const [k, v] of f.entries()) {
    const mm = k.match(/^a:([A-Z0-9_]+):(hadir|izin|sakit|cuti|alpa|note)$/); if (!mm) continue;
    const r = rows.get(mm[1]) ?? { month: m, host_code: mm[1], updated_by: g.me.username, updated_at: new Date().toISOString() };
    const s = String(v).trim();
    if (mm[2] === 'note') r.note = s.slice(0, 200) || null;
    else { if (s && !/^\d{1,3}$/.test(s)) return { error: `Angka kehadiran ${mm[1]} tidak valid.` }; r[mm[2]] = s ? Number(s) : null; }
    rows.set(mm[1], r);
  }
  const up = [...rows.values()].filter((r) => ['hadir', 'izin', 'sakit', 'cuti', 'alpa'].some((k) => r[k] != null) || r.note);
  const empty = [...rows.values()].filter((r) => !up.includes(r)).map((r) => String(r.host_code));
  if (up.length) { const { error } = await db().from('live_attendance').upsert(up); if (error) return { error: 'Gagal menyimpan kehadiran.' }; }
  if (empty.length) await db().from('live_attendance').delete().eq('month', m).in('host_code', empty);
  await log('live_attendance', { month, n: up.length, by: g.me.username });
  return done(`Kehadiran ${month} disimpan.`);
}

export async function saveAdsCostAction(_: LState | undefined, f: FormData): Promise<LState> {
  const g = await editGuard('live'); if ('error' in g) return { error: g.error };
  const month = str(f, 'month'); if (!MONTH.test(month)) return { error: 'Bulan tidak valid.' };
  const m = `${month}-01`; const up: Record<string, unknown>[] = []; const del: { pf: string; host: string }[] = [];
  for (const [k, v] of f.entries()) {
    const mm = k.match(/^c:(tiktok|shopee):([A-Z0-9_]*)$/); if (!mm) continue;
    const val = money(String(v)); if (Number.isNaN(val)) return { error: 'Angka biaya iklan tidak valid.' };
    if (val == null) del.push({ pf: mm[1], host: mm[2] }); else up.push({ month: m, platform: mm[1], host_code: mm[2], amount: val, updated_by: g.me.username, updated_at: new Date().toISOString() });
  }
  if (up.length) { const { error } = await db().from('live_ads_cost').upsert(up); if (error) return { error: 'Gagal menyimpan biaya iklan.' }; }
  for (const x of del) await db().from('live_ads_cost').delete().eq('month', m).eq('platform', x.pf).eq('host_code', x.host);
  await log('live_ads_cost', { month, n: up.length, by: g.me.username });
  return done(`Biaya iklan live ${month} disimpan.`);
}

export async function saveParamsAction(_: LState | undefined, f: FormData): Promise<LState> {
  const g = await editGuard('live'); if ('error' in g) return { error: g.error };
  // Terima "1,3", "1.3", "1,3 %"; kosong atau teks lain ditolak dengan nama kolomnya.
  const dec = (k: string) => { const v = str(f, k).replace(/[%\s]/g, '').replace(',', '.'); return v === '' ? NaN : Number(v); };
  const pc = (k: string) => Math.round(dec(k) * 10_000) / 1_000_000; // persen → pecahan, tanpa sisa floating point
  const p = {
    tarif_utama: pc('tarif_utama'), faktor_divisi_bawah: dec('faktor_divisi_bawah'),
    plafon_total: pc('plafon_total'), plafon_bonus: pc('plafon_bonus'),
    // Kolom shift diformat ribuan oleh NumberInputs ("1.000"), jadi buang pemisah sebelum dibaca
    shift_wajib: Number(str(f, 'shift_wajib').replace(/\D/g, '') || NaN),
  };
  const shiftOf = (k: string) => Number(str(f, k).replace(/\D/g, '') || NaN);
  const tipe = { full_time: shiftOf('shift_full_time'), freelance: shiftOf('shift_freelance'), part_time: shiftOf('shift_part_time') };
  const bad: string[] = [];
  const pctOk = (v: number) => Number.isFinite(v) && v >= 0 && v <= 1;
  if (!pctOk(p.tarif_utama)) bad.push('tarif utama (0–100%)');
  if (!(Number.isFinite(p.faktor_divisi_bawah) && p.faktor_divisi_bawah >= 0 && p.faktor_divisi_bawah <= 1)) bad.push('faktor divisi (0–1, mis. 0,8)');
  if (!pctOk(p.plafon_total)) bad.push('plafon total (0–100%)');
  if (!pctOk(p.plafon_bonus)) bad.push('plafon bonus (0–100%)');
  // Satu hari bisa lebih dari satu shift, jadi batas atasnya 3 shift × 31 hari
  const shiftOk = (v: number) => Number.isInteger(v) && v >= 1 && v <= 93;
  if (!shiftOk(tipe.full_time)) bad.push('shift wajib Full-Time (1–93)');
  if (!shiftOk(tipe.freelance)) bad.push('shift wajib Freelance (1–93)');
  if (!shiftOk(tipe.part_time)) bad.push('shift minimal Part-Time (1–93)');
  if (!shiftOk(p.shift_wajib)) bad.push('shift wajib tipe belum diatur (1–93)');
  const leaders = str(f, 'leaders').split(',').map((x) => x.trim().toUpperCase()).filter(Boolean).slice(0, 10);
  if (!leaders.length) bad.push('leader penerima komisi (minimal satu nama)');
  if (bad.length) return { error: `Periksa lagi isian: ${bad.join(', ')}.` };
  const { data: cur } = await db().from('ops_settings').select('value').eq('key', 'live_commission').maybeSingle();
  const value = { ...(cur?.value ?? {}), ...p, shift_wajib_tipe: tipe, leaders };
  const { error } = await db().from('ops_settings').upsert({ key: 'live_commission', value, updated_at: new Date().toISOString() });
  if (error) return { error: 'Gagal menyimpan parameter.' };
  await log('live_commission_params', { ...p, shift_wajib_tipe: tipe, leaders, by: g.me.username });
  return done('Parameter komisi disimpan.');
}

export async function saveCampaignAction(_: LState | undefined, f: FormData): Promise<LState> {
  const g = await editGuard('live'); if ('error' in g) return { error: g.error };
  const row = { name: str(f, 'name'), marketplace: str(f, 'marketplace'), kind: str(f, 'kind') || null, start_date: str(f, 'start_date'), end_date: str(f, 'end_date'), status: str(f, 'status') || 'rencana', note: str(f, 'note') || null };
  if (!row.name) return { error: 'Nama campaign wajib diisi.' };
  if (!['tiktok', 'shopee', 'semua'].includes(row.marketplace)) return { error: 'Pilih marketplace.' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(row.start_date) || !/^\d{4}-\d{2}-\d{2}$/.test(row.end_date) || row.end_date < row.start_date) return { error: 'Periksa tanggal mulai dan selesai.' };
  const id = str(f, 'id');
  const q = id ? db().from('live_campaigns').update({ ...row, updated_at: new Date().toISOString() }).eq('id', Number(id)) : db().from('live_campaigns').insert({ ...row, created_by: g.me.username });
  const { error } = await q;
  if (error) return { error: 'Gagal menyimpan campaign.' };
  await log('live_campaign', { ...row, id: id || null, by: g.me.username });
  return done(id ? 'Campaign diperbarui.' : 'Campaign ditambahkan.');
}

export async function deleteCampaignAction(_: LState | undefined, f: FormData): Promise<LState> {
  const g = await editGuard('live'); if ('error' in g) return { error: g.error };
  const id = Number(str(f, 'id')); if (!id) return { error: 'Campaign tidak valid.' };
  const { error } = await db().from('live_campaigns').delete().eq('id', id);
  if (error) return { error: 'Gagal menghapus campaign.' };
  await log('live_campaign_delete', { id, by: g.me.username });
  return done('Campaign dihapus.');
}

// ---------- Akun host (portal "Saya") ----------
// Leader Live membuat akun untuk host: peran member, divisi Live, staff, ditautkan ke kode host.
export async function createHostAccountAction(_: LState | undefined, f: FormData): Promise<LState> {
  const g = await editGuard('live'); if ('error' in g) return { error: g.error };
  const host = str(f, 'host'); const username = str(f, 'username').toLowerCase(); const password = String(f.get('password') ?? '');
  if (!CODE.test(host) || host === 'PART_TIME') return { error: 'Host tidak valid.' };
  if (!/^[a-z0-9._-]{3,40}$/.test(username)) return { error: 'Username 3–40 karakter: huruf kecil, angka, titik, minus, garis bawah.' };
  if (password.length < 8) return { error: 'Password minimal 8 karakter.' };
  const sb = db();
  const { data: exists } = await sb.from('admin_users').select('id').eq('host_code', host).maybeSingle();
  if (exists) return { error: `Host ${host} sudah punya akun.` };
  const { data: id, error } = await sb.rpc('admin_create_user', { p_username: username, p_email: '', p_password: password });
  if (error || !id) return { error: /duplicate key/i.test(error?.message ?? '') ? 'Username sudah dipakai.' : 'Gagal membuat akun.' };
  const { error: e2 } = await sb.from('admin_users').update({ role: 'member', division: 'live', division_role: 'staff', host_code: host }).eq('id', id);
  if (e2) { await sb.from('admin_users').delete().eq('id', id); return { error: 'Gagal menautkan akun ke host.' }; }
  await log('host_account_create', { host, username, by: g.me.username });
  return done(`Akun ${username} untuk ${host} dibuat. Berikan username & password ke host; minta ganti password di menu akun.`);
}

export async function resetHostPasswordAction(_: LState | undefined, f: FormData): Promise<LState> {
  const g = await editGuard('live'); if ('error' in g) return { error: g.error };
  const host = str(f, 'host'); const password = String(f.get('password') ?? '');
  if (!CODE.test(host)) return { error: 'Host tidak valid.' };
  if (password.length < 8) return { error: 'Password minimal 8 karakter.' };
  const { data, error } = await db().rpc('host_reset_password', { p_host_code: host, p_new: password });
  if (error || !data) return { error: 'Gagal mengganti password.' };
  await log('host_account_reset', { host, by: g.me.username });
  return done(`Password akun ${host} diganti; sesi lama di HP host dikeluarkan.`);
}

export async function deleteHostAccountAction(_: LState | undefined, f: FormData): Promise<LState> {
  const g = await editGuard('live'); if ('error' in g) return { error: g.error };
  const host = str(f, 'host');
  if (!CODE.test(host)) return { error: 'Host tidak valid.' };
  const { data, error } = await db().rpc('host_account_delete', { p_host_code: host });
  if (error || !data) return { error: 'Gagal menghapus akun.' };
  await log('host_account_delete', { host, by: g.me.username });
  return done(`Akun host ${host} dihapus.`);
}

// ---------- Hapus host (resign) ----------
// Host disembunyikan dari pengaturan, jadwal, dan pilihan host; histori sesi/komisi tetap atas namanya.
// Akun portal dihapus, shift setelah hari ini dikosongkan, pengajuan yang masih aktif dibatalkan.
export async function removeHostAction(_: LState | undefined, f: FormData): Promise<LState> {
  const g = await editGuard('live'); if ('error' in g) return { error: g.error };
  const code = str(f, 'code');
  if (!CODE.test(code) || code === 'PART_TIME') return { error: 'Host tidak valid.' };
  const sb = db(); const now = new Date().toISOString();
  const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
  const { data: h } = await sb.from('live_hosts').update({ removed_at: now, removed_by: g.me.username, active: false, updated_at: now }).eq('code', code).is('removed_at', null).select('code').maybeSingle();
  if (!h) return { error: 'Host tidak ditemukan atau sudah dihapus.' };
  const { data: fut } = await sb.from('live_schedule').delete().eq('host_code', code).gt('date', today).select('date');
  await sb.from('live_leave_requests').update({ status: 'cancelled', leader_note: 'Host dihapus' }).eq('host_code', code).eq('status', 'pending');
  await sb.from('live_shift_requests').update({ status: 'cancelled', leader_note: 'Host dihapus' }).in('status', ['open', 'claimed']).or(`from_host.eq.${code},claimed_by.eq.${code},target_host.eq.${code}`);
  await sb.rpc('host_account_delete', { p_host_code: code });
  await log('live_host_remove', { code, futureShifts: fut?.length ?? 0, by: g.me.username });
  revalidatePath('/live/kalender'); revalidatePath('/live/kehadiran'); revalidatePath('/live/pengajuan');
  return done(`Host ${code} dihapus${fut?.length ? `; ${fut.length} shift setelah hari ini dikosongkan, cari pengganti di Jadwal host` : ''}. Histori sesi tetap tersimpan.`);
}

export async function restoreHostAction(_: LState | undefined, f: FormData): Promise<LState> {
  const g = await editGuard('live'); if ('error' in g) return { error: g.error };
  const code = str(f, 'code');
  if (!CODE.test(code)) return { error: 'Host tidak valid.' };
  const { data } = await db().from('live_hosts').update({ removed_at: null, removed_by: null, active: true, updated_at: new Date().toISOString() }).eq('code', code).not('removed_at', 'is', null).select('code').maybeSingle();
  if (!data) return { error: 'Host tidak ditemukan.' };
  await log('live_host_restore', { code, by: g.me.username });
  return done(`Host ${code} dipulihkan. Buat ulang akun portalnya bila perlu.`);
}

// Hapus permanen hanya untuk host tanpa histori sama sekali (mis. salah ketik)
export async function purgeHostAction(_: LState | undefined, f: FormData): Promise<LState> {
  const g = await editGuard('live'); if ('error' in g) return { error: g.error };
  const code = str(f, 'code');
  if (!CODE.test(code) || code === 'PART_TIME') return { error: 'Host tidak valid.' };
  const sb = db();
  const { data: hist } = await sb.rpc('live_host_history', { p_code: code });
  const hh = (hist ?? {}) as Record<string, number>;
  if (Object.values(hh).some((n) => Number(n) > 0)) return { error: `${code} punya histori (${hh.sesi ?? 0} sesi, ${hh.jadwal_lalu ?? 0} jadwal lalu); gunakan Hapus host biasa.` };
  await sb.from('live_schedule').delete().eq('host_code', code);
  await sb.rpc('host_account_delete', { p_host_code: code });
  const { error } = await sb.from('live_hosts').delete().eq('code', code);
  if (error) return { error: 'Gagal menghapus permanen.' };
  await log('live_host_purge', { code, by: g.me.username });
  return done(`Host ${code} dihapus permanen.`);
}

// Data penerima komisi: nama lengkap + rekening untuk host (kode) atau leader (nama di parameter komisi).
// Nama lengkap host disimpan di live_hosts.name supaya satu sumber dengan bagian Host.
export async function savePayeeAction(_: LState | undefined, f: FormData): Promise<LState> {
  const g = await editGuard('live'); if ('error' in g) return { error: g.error };
  if (g.me.ceo) return { error: 'Data rekening diubah oleh leader divisi Live.' };
  const kind = str(f, 'kind'); const ref = str(f, 'ref');
  if (kind !== 'host' && kind !== 'leader') return { error: 'Jenis penerima tidak valid.' };
  if (kind === 'host' ? !CODE.test(ref) : !ref || ref.length > 60) return { error: 'Penerima tidak valid.' };
  const fullName = str(f, 'full_name').slice(0, 120) || null;
  const bank = str(f, 'bank_name').slice(0, 40) || null;
  const accountNo = str(f, 'account_no').replace(/[\s.-]/g, '') || null;
  const accountName = str(f, 'account_name').slice(0, 120) || null;
  if (accountNo && !/^\d{5,20}$/.test(accountNo)) return { error: 'Nomor rekening 5–20 digit angka.' };
  if (accountNo && !bank) return { error: 'Pilih bank atau e-wallet untuk nomor rekening ini.' };
  if (kind === 'host') {
    const { error } = await db().from('live_hosts').update({ name: fullName, updated_at: new Date().toISOString() }).eq('code', ref).is('removed_at', null);
    if (error) return { error: 'Gagal menyimpan nama host.' };
  }
  const { error } = await db().from('live_payees').upsert({
    kind, ref, full_name: kind === 'leader' ? fullName : null, bank_name: bank, account_no: accountNo, account_name: accountName,
    updated_by: g.me.username, updated_at: new Date().toISOString(),
  });
  if (error) return { error: 'Gagal menyimpan rekening.' };
  // Log tanpa nomor rekening
  await log('live_payee_save', { kind, ref, bank, has_account: !!accountNo, by: g.me.username });
  return done(`Data ${kind === 'host' ? 'host' : 'leader'} ${ref} disimpan.`);
}
