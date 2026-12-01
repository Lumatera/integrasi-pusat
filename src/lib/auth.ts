import { createHash } from 'node:crypto';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { db } from './db';

// Login memakai akun admin yang sudah ada (tabel admin_sessions, token disimpan sebagai hash sha256).
// Ini menjaga data tidak terbuka publik sampai metode login produksi diputuskan (BRIEF.md bagian 9: GATE PRODUKSI).
export const SESSION_COOKIE = 'pi_session';

export async function getSession(): Promise<{ adminId: string; expiresAt: string } | null> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (!token || token.length > 200) return null;
  const hash = createHash('sha256').update(token).digest('hex');
  const { data } = await db().from('admin_sessions').select('admin_id, expires_at').eq('token_hash', hash).maybeSingle();
  if (!data || new Date(data.expires_at).getTime() < Date.now()) return null;
  return { adminId: String(data.admin_id), expiresAt: data.expires_at };
}

export function functionUrl(path: string): string {
  const base = process.env.SUPABASE_URL;
  if (!base) throw new Error('SUPABASE_URL belum diset');
  return `${base}/functions/v1/integrasi${path}`;
}

// Dipanggil di awal setiap halaman, sebelum data apa pun dibaca (jangan hanya mengandalkan layout).
export async function requireSession(): Promise<{ adminId: string; expiresAt: string }> {
  const s = await getSession();
  if (!s) redirect('/login');
  return s;
}
