'use server';

import { db } from '@/lib/db';
import { RESET_TTL_MIN, actionLog, clientKey, createResetLink, normPhone, rateOk } from '@/lib/account';
import { sendToAccount, senders } from '@/lib/messaging';

export interface ForgotState { error?: string; ok?: string }

// Jawaban sama untuk akun yang ada maupun tidak, supaya halaman ini tidak bisa dipakai menebak akun.
const SENT = `Kalau akunnya ditemukan, link reset sudah dikirim ke email atau WhatsApp yang terdaftar. Link berlaku ${RESET_TTL_MIN} menit dan hanya sekali pakai.`;

export async function forgotAction(_: ForgotState | undefined, f: FormData): Promise<ForgotState> {
  const login = String(f.get('login') ?? '').trim().toLowerCase();
  if (!login || login.length > 120) return { error: 'Isi username, email, atau nomor WhatsApp.' };
  const s = senders();
  if (!s.email && !s.wa) return { error: 'Pengiriman link otomatis belum aktif. Minta Developer atau Superadmin membuat link reset untukmu dari Settings.' };
  if (!(await rateOk('reset-ip', await clientKey(), 5, '15 minutes'))) return { error: 'Terlalu banyak permintaan. Coba lagi dalam 15 menit.' };

  // Tiga pencarian terpisah (bukan filter .or()) supaya isian pengguna tidak bisa mengubah bentuk query.
  const sb = db(); const cols = 'id, username, full_name, email, phone';
  const phone = normPhone(login);
  const user =
    (await sb.from('admin_users').select(cols).eq('status', 'aktif').eq('username', login).maybeSingle()).data
    ?? (await sb.from('admin_users').select(cols).eq('status', 'aktif').eq('email', login).maybeSingle()).data
    ?? (phone ? (await sb.from('admin_users').select(cols).eq('status', 'aktif').eq('phone', phone).maybeSingle()).data : null);
  if (!user || (!user.email && !user.phone)) return { ok: SENT };
  if (!(await rateOk('reset-acc', user.id, 3, '1 hour'))) return { ok: SENT };

  const link = await createResetLink(user.id, null, 'self');
  const name = user.full_name || user.username;
  const sent = await sendToAccount(user, 'Atur ulang password Pusat Integrasi',
    `Halo ${name}, ini link untuk mengatur ulang password Pusat Integrasi:\n${link}\n\nBerlaku ${RESET_TTL_MIN} menit dan hanya sekali pakai. Abaikan pesan ini kalau kamu tidak memintanya.`);
  await actionLog('password_reset_request', { admin_id: user.id, sent });
  return { ok: SENT };
}
