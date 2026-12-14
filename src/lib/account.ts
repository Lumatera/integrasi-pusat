import { createHash, randomBytes } from 'node:crypto';
import { headers } from 'next/headers';
import { db } from './db';

// Daftar akun, link undangan, dan reset password (migrasi 0095). Hanya dipakai di server.

// Alamat dashboard untuk link di email/WA. Sengaja TIDAK diambil dari header Host request,
// supaya link reset tidak bisa diarahkan ke domain lain lewat request palsu.
export const APP_URL = (process.env.APP_URL || 'https://integrasi-pusat.vercel.app').replace(/\/$/, '');

export const RESET_TTL_MIN = 60;
export const PENDING_DAYS = 14;

// 32 byte acak -> 43 karakter base64url. Yang disimpan di database hanya hash SHA-256-nya.
export const newToken = () => randomBytes(32).toString('base64url');
export const hashToken = (t: string) => createHash('sha256').update(t).digest('hex');
export const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

export const USERNAME_RE = /^[a-z0-9._-]{3,40}$/;
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// Kunci batas percobaan per jaringan (IP di-hash, tidak disimpan mentah).
export async function clientKey(): Promise<string> {
  const h = await headers();
  const ip = (h.get('x-forwarded-for') ?? '').split(',')[0].trim() || h.get('x-real-ip') || 'unknown';
  return hashToken(`ip:${ip}`);
}

// true = boleh lanjut. Bila database gagal dihubungi, ditolak (lebih aman daripada membuka batas).
export async function rateOk(bucket: string, key: string, limit: number, window: string): Promise<boolean> {
  const { data, error } = await db().rpc('auth_rate_hit', { p_bucket: bucket, p_key: key, p_limit: limit, p_window: window });
  return !error && data === true;
}

// Ubah nomor WhatsApp yang diketik pengguna ke satu bentuk baku untuk disimpan dan dicari,
// mis. "0812-3456-7890", "+62 812 3456 7890", "812 3456 7890" -> "6281234567890".
// Kembalikan null bila bukan nomor ponsel Indonesia yang masuk akal.
export function normPhone(raw: string): string | null {
  // Hanya karakter nomor telepon; isian berisi huruf atau @ (username/email di Lupa password) bukan nomor.
  if (!/^[\d\s()+.-]+$/.test(raw.trim())) return null;
  let d = raw.replace(/\D/g, '');
  if (d.startsWith('0')) d = '62' + d.slice(1);
  else if (d.startsWith('8')) d = '62' + d;
  // Ponsel Indonesia saja (WhatsApp): 62 + 8 + 8–11 digit. Nomor rumah dan luar negeri ditolak.
  return /^628\d{8,11}$/.test(d) ? d : null;
}

// Buat link reset baru untuk satu akun. Link lama yang belum dipakai dibatalkan (hanya link terbaru yang berlaku).
export async function createResetLink(adminId: string, createdBy: string | null, channel: string): Promise<string> {
  const token = newToken();
  const sb = db();
  await sb.from('password_resets').delete().eq('admin_id', adminId).is('used_at', null);
  const { error } = await sb.from('password_resets').insert({
    token_hash: hashToken(token), admin_id: adminId, created_by: createdBy, channel,
    expires_at: new Date(Date.now() + RESET_TTL_MIN * 60e3).toISOString(),
  });
  if (error) throw new Error('Gagal membuat link reset');
  return `${APP_URL}/reset-password?token=${token}`;
}

export async function actionLog(action: string, details: Record<string, unknown>) {
  await db().from('ops_action_log').insert({ action, source: 'manual', details });
}
