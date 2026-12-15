'use server';

import { revalidatePath } from 'next/cache';
import { editGuard, getMe } from '@/lib/access';
import { db } from '@/lib/db';
import { APP_URL, EMAIL_RE, actionLog, createResetLink, hashToken, newToken, normPhone, rateOk } from '@/lib/account';
import { sendToAccount } from '@/lib/messaging';

// Permintaan akun, link undangan, dan link reset (migrasi 0095). Hanya Developer/Superadmin (modul Sistem).
export interface AccountState { ok?: string; error?: string; link?: string }

const UUID = /^[0-9a-f-]{36}$/i;
const CODE = /^[A-Z0-9_]{2,20}$/;
const str = (f: FormData, k: string) => String(f.get(k) ?? '').trim();

export async function approveSignupAction(_: AccountState | undefined, f: FormData): Promise<AccountState> {
  const g = await editGuard('sistem'); if ('error' in g) return { error: g.error };
  const id = str(f, 'id'); const host = str(f, 'host_code');
  let role = str(f, 'role') || 'member'; let division: string | null = str(f, 'division') || null; let divRole: string | null = str(f, 'division_role') || null;
  if (!UUID.test(id)) return { error: 'Permintaan tidak valid.' };
  const sb = db();
  if (host) {
    // Akun host: selalu anggota Live tingkat staff, hanya membuka portal Saya
    if (!CODE.test(host)) return { error: 'Kode host tidak valid.' };
    const { data: h } = await sb.from('live_hosts').select('code').eq('code', host).maybeSingle();
    if (!h) return { error: 'Host tidak ditemukan.' };
    const { data: taken } = await sb.from('admin_users').select('id').eq('host_code', host).maybeSingle();
    if (taken) return { error: `Host ${host} sudah punya akun.` };
    role = 'member'; division = 'live'; divRole = 'staff';
  } else {
    if (!['member', 'ceo', 'superadmin', 'developer'].includes(role)) return { error: 'Peran tidak valid.' };
    if (role === 'developer' && g.me.role !== 'developer') return { error: 'Peran Developer hanya bisa diberikan oleh Developer.' };
    if (role === 'member' && (!division || !divRole || !['leader', 'staff'].includes(divRole))) return { error: 'Anggota divisi wajib punya divisi dan peran (Leader/Staff).' };
    if (role !== 'member') { division = null; divRole = null; }
  }
  const { data: u, error } = await sb.from('admin_users')
    .update({ status: 'aktif', role, division, division_role: divRole, host_code: host || null, reviewed_by: g.me.id, reviewed_at: new Date().toISOString() })
    .eq('id', id).eq('status', 'menunggu').select('username, full_name, email, phone').maybeSingle();
  if (error || !u) return { error: 'Permintaan tidak ditemukan atau sudah diproses.' };
  const sent = await sendToAccount(u, 'Akun Pusat Integrasi disetujui',
    `Halo ${u.full_name || u.username}, akun Pusat Integrasi kamu sudah disetujui. Masuk di ${APP_URL}/login dengan username ${u.username}.`);
  await actionLog('account_approve', { id, username: u.username, role, division, division_role: divRole, host_code: host || null, by: g.me.username, sent });
  revalidatePath('/settings');
  return { ok: `Akun ${u.username} disetujui${sent.length ? ` dan diberi tahu lewat ${sent.join(' dan ')}` : ''}.` };
}

export async function rejectSignupAction(_: AccountState | undefined, f: FormData): Promise<AccountState> {
  const g = await editGuard('sistem'); if ('error' in g) return { error: g.error };
  const id = str(f, 'id'); const reason = str(f, 'reason').slice(0, 200);
  if (!UUID.test(id)) return { error: 'Permintaan tidak valid.' };
  // Ditolak = baris dihapus, supaya username/email/nomornya bisa dipakai lagi. Jejaknya ada di ops_action_log.
  const { data: u } = await db().from('admin_users').delete().eq('id', id).eq('status', 'menunggu').select('username').maybeSingle();
  if (!u) return { error: 'Permintaan tidak ditemukan atau sudah diproses.' };
  await actionLog('account_reject', { id, username: u.username, reason: reason || null, by: g.me.username });
  revalidatePath('/settings');
  return { ok: `Permintaan ${u.username} ditolak.` };
}

export async function createInviteAction(_: AccountState | undefined, f: FormData): Promise<AccountState> {
  const g = await editGuard('sistem'); if ('error' in g) return { error: g.error };
  const kind = str(f, 'kind'); const days = Math.min(30, Math.max(1, Number(str(f, 'days')) || 7)); const note = str(f, 'note').slice(0, 200) || null;
  const sb = db();
  let row: { division: string | null; division_role: string | null; host_code: string | null };
  if (kind === 'host') {
    const host = str(f, 'host_code');
    if (!CODE.test(host)) return { error: 'Pilih host.' };
    const { data: taken } = await sb.from('admin_users').select('id').eq('host_code', host).maybeSingle();
    if (taken) return { error: `Host ${host} sudah punya akun.` };
    row = { division: 'live', division_role: 'staff', host_code: host };
  } else {
    const division = str(f, 'division'); const divRole = str(f, 'division_role');
    const { data: d } = await sb.from('divisions').select('key').eq('key', division).maybeSingle();
    if (!d) return { error: 'Pilih divisi.' };
    if (!['leader', 'staff'].includes(divRole)) return { error: 'Pilih peran Leader atau Staff.' };
    row = { division, division_role: divRole, host_code: null };
  }
  const token = newToken();
  const { error } = await sb.from('account_invites').insert({
    ...row, note, token_hash: hashToken(token), created_by: g.me.id, expires_at: new Date(Date.now() + days * 86400e3).toISOString(),
  });
  if (error) return { error: 'Gagal membuat link undangan.' };
  await actionLog('account_invite_create', { ...row, days, by: g.me.username });
  revalidatePath('/settings');
  return { ok: `Link undangan berlaku ${days} hari untuk 1 orang. Salin sekarang, link hanya ditampilkan sekali.`, link: `${APP_URL}/daftar?undangan=${token}` };
}

export async function revokeInviteAction(_: AccountState | undefined, f: FormData): Promise<AccountState> {
  const g = await editGuard('sistem'); if ('error' in g) return { error: g.error };
  const id = str(f, 'id');
  if (!UUID.test(id)) return { error: 'Undangan tidak valid.' };
  const { error } = await db().from('account_invites').update({ revoked_at: new Date().toISOString() }).eq('id', id).is('used_at', null);
  if (error) return { error: 'Gagal mencabut undangan.' };
  await actionLog('account_invite_revoke', { id, by: g.me.username });
  revalidatePath('/settings');
  return { ok: 'Undangan dicabut.' };
}

// Link reset manual: admin menyalin link lalu mengirimkannya sendiri (mis. lewat WA pribadi).
export async function resetLinkAction(_: AccountState | undefined, f: FormData): Promise<AccountState> {
  const g = await editGuard('sistem'); if ('error' in g) return { error: g.error };
  const id = str(f, 'id');
  if (!UUID.test(id)) return { error: 'Akun tidak valid.' };
  const { data: t } = await db().from('admin_users').select('username, role, status').eq('id', id).maybeSingle();
  if (!t || t.status !== 'aktif') return { error: 'Akun tidak ditemukan.' };
  if (t.role === 'developer' && g.me.role !== 'developer') return { error: 'Link reset akun Developer hanya bisa dibuat oleh Developer.' };
  const link = await createResetLink(id, g.me.id, 'manual');
  await actionLog('password_reset_link', { admin_id: id, by: g.me.username });
  return { ok: `Link reset untuk ${t.username}, berlaku 60 menit dan sekali pakai. Kirim hanya ke pemilik akun.`, link };
}

// Kontak untuk link reset password (WhatsApp + email). Dipakai sendiri dari Akun saya (tanpa id)
// atau oleh Developer/Superadmin dari Settings (dengan id).
async function saveContact(id: string, f: FormData): Promise<AccountState> {
  const phoneRaw = str(f, 'phone'); const email = str(f, 'email').toLowerCase();
  const phone = phoneRaw ? normPhone(phoneRaw) : null;
  if (phoneRaw && !phone) return { error: 'Nomor WhatsApp tidak dikenali. Contoh: 0812 3456 7890.' };
  if (email && !EMAIL_RE.test(email)) return { error: 'Format email tidak valid.' };
  const { data: before } = await db().from('admin_users').select('username, phone, email').eq('id', id).maybeSingle();
  const { error } = await db().from('admin_users').update({ phone, email: email || null }).eq('id', id);
  if (!error && before) {
    // Beri tahu kontak LAMA bila berubah, supaya pemilik akun tahu kalau bukan dia yang mengganti
    const old = { phone: before.phone !== phone ? before.phone : null, email: before.email && before.email !== (email || null) ? before.email : null };
    if (old.phone || old.email) {
      await sendToAccount(old, 'Kontak akun Pusat Integrasi diubah',
        `Kontak pemulihan akun ${before.username} di Pusat Integrasi baru saja diubah. Kalau bukan kamu yang mengubahnya, segera hubungi Developer atau Superadmin.`);
    }
  }
  if (error) {
    if (/admin_users_phone_key/.test(error.message)) return { error: 'Nomor WhatsApp ini sudah dipakai akun lain.' };
    if (/admin_users_email_key/.test(error.message)) return { error: 'Email ini sudah dipakai akun lain.' };
    return { error: 'Gagal menyimpan kontak.' };
  }
  return { ok: phone ? `Kontak disimpan. WhatsApp: +${phone}.` : 'Kontak disimpan.' };
}

export async function saveMyContactAction(_: AccountState | undefined, f: FormData): Promise<AccountState> {
  const me = await getMe();
  if (!me) return { error: 'Sesi habis. Silakan masuk lagi.' };
  // Wajib password saat ini: kontak ini menentukan ke mana link reset dikirim
  const pw = String(f.get('current_password') ?? '');
  if (!pw) return { error: 'Masukkan password kamu saat ini untuk mengubah kontak.' };
  if (!(await rateOk('contact-pw', me.id, 5, '15 minutes'))) return { error: 'Terlalu banyak percobaan. Coba lagi dalam 15 menit.' };
  const { data: okPw } = await db().rpc('admin_check_password', { p_id: me.id, p_password: pw });
  if (okPw !== true) return { error: 'Password saat ini salah.' };
  const r = await saveContact(me.id, f);
  if (r.ok) { await actionLog('account_contact', { admin_id: me.id, by: me.username }); revalidatePath('/akun'); }
  return r;
}

export async function setUserContactAction(_: AccountState | undefined, f: FormData): Promise<AccountState> {
  const g = await editGuard('sistem'); if ('error' in g) return { error: g.error };
  const id = str(f, 'id');
  if (!UUID.test(id)) return { error: 'Akun tidak valid.' };
  const { data: t } = await db().from('admin_users').select('role').eq('id', id).maybeSingle();
  if (!t) return { error: 'Akun tidak ditemukan.' };
  if (t.role === 'developer' && g.me.role !== 'developer' && id !== g.me.id) return { error: 'Kontak akun Developer hanya bisa diubah oleh Developer.' };
  const r = await saveContact(id, f);
  if (r.ok) { await actionLog('account_contact', { admin_id: id, by: g.me.username }); revalidatePath('/settings'); }
  return r;
}
