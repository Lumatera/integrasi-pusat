'use server';

import { db } from '@/lib/db';
import { EMAIL_RE, PENDING_DAYS, TOKEN_RE, USERNAME_RE, actionLog, clientKey, hashToken, normPhone, rateOk } from '@/lib/account';

export interface SignupState { error?: string; ok?: string; active?: boolean }

const str = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
const PENDING_MSG = 'Pendaftaran terkirim. Kamu bisa masuk setelah disetujui Developer atau Superadmin.';

export async function signupAction(_: SignupState | undefined, f: FormData): Promise<SignupState> {
  // Kolom jebakan: manusia tidak melihatnya, bot biasanya mengisinya. Pura-pura berhasil.
  if (str(f, 'website')) return { ok: PENDING_MSG };

  const fullName = str(f, 'full_name'); const username = str(f, 'username').toLowerCase();
  const email = str(f, 'email').toLowerCase(); const phoneRaw = str(f, 'phone');
  const password = String(f.get('password') ?? ''); const again = String(f.get('again') ?? '');
  const token = str(f, 'undangan'); const note = str(f, 'note').slice(0, 500);
  let division = str(f, 'division');

  if (fullName.length < 2 || fullName.length > 80) return { error: 'Isi nama lengkap (2–80 karakter).' };
  if (!USERNAME_RE.test(username)) return { error: 'Username 3–40 karakter: huruf kecil, angka, titik, minus, atau garis bawah.' };
  if (email && !EMAIL_RE.test(email)) return { error: 'Format email tidak valid.' };
  const phone = phoneRaw ? normPhone(phoneRaw) : null;
  if (phoneRaw && !phone) return { error: 'Nomor WhatsApp tidak dikenali. Contoh: 0812 3456 7890.' };
  if (!email && !phone) return { error: 'Isi email atau nomor WhatsApp. Dipakai untuk mengirim link kalau kamu lupa password.' };
  if (password.length < 8 || password.length > 200) return { error: 'Password minimal 8 karakter.' };
  if (password !== again) return { error: 'Ulangi password dengan sama persis.' };
  if (token && !TOKEN_RE.test(token)) return { error: 'Link undangan tidak valid. Minta link baru ke admin.' };

  if (!(await rateOk('signup', await clientKey(), 5, '1 hour'))) return { error: 'Terlalu banyak pendaftaran dari jaringan ini. Coba lagi dalam 1 jam.' };

  const sb = db();
  if (division) {
    const { data } = await sb.from('divisions').select('key').eq('key', division).maybeSingle();
    if (!data) division = '';
  }
  // Permintaan lama yang tidak diproses dalam 14 hari dihapus, supaya username/email-nya bisa dipakai lagi
  await sb.from('admin_users').delete().eq('status', 'menunggu').lt('created_at', new Date(Date.now() - PENDING_DAYS * 86400e3).toISOString());

  const { data, error } = await sb.rpc('admin_signup', {
    p_username: username, p_email: email, p_phone: phone ?? '', p_password: password, p_full_name: fullName,
    p_division: division, p_note: note, p_invite_hash: token ? hashToken(token) : null,
  });
  if (error) {
    const m = error.message ?? '';
    if (/admin_users_username_key/.test(m)) return { error: 'Username sudah dipakai. Pilih username lain.' };
    if (/admin_users_email_key/.test(m)) return { error: 'Email sudah terdaftar. Kalau itu akunmu, pakai Lupa password.' };
    if (/admin_users_phone_key/.test(m)) return { error: 'Nomor WhatsApp sudah terdaftar. Kalau itu akunmu, pakai Lupa password.' };
    if (m.startsWith('Daftar: ')) return { error: m.slice(8) };
    return { error: 'Pendaftaran gagal. Coba lagi sebentar lagi.' };
  }
  const active = (data as { status?: string } | null)?.status === 'aktif';
  await actionLog('account_signup', { username, via: token ? 'undangan' : 'daftar' });
  return active ? { ok: 'Akun kamu sudah aktif. Silakan masuk.', active } : { ok: PENDING_MSG };
}
