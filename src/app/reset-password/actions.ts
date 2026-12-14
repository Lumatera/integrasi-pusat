'use server';

import { db } from '@/lib/db';
import { TOKEN_RE, actionLog, clientKey, hashToken, rateOk } from '@/lib/account';

export interface ResetState { error?: string; ok?: string }

export async function resetAction(_: ResetState | undefined, f: FormData): Promise<ResetState> {
  const token = String(f.get('token') ?? ''); const pw = String(f.get('password') ?? ''); const again = String(f.get('again') ?? '');
  if (!TOKEN_RE.test(token)) return { error: 'Link tidak valid. Minta link baru di halaman Lupa password.' };
  if (pw.length < 8 || pw.length > 200) return { error: 'Password minimal 8 karakter.' };
  if (pw !== again) return { error: 'Ulangi password dengan sama persis.' };
  if (!(await rateOk('reset-use', await clientKey(), 10, '15 minutes'))) return { error: 'Terlalu banyak percobaan. Coba lagi dalam 15 menit.' };
  const { data, error } = await db().rpc('password_reset_use', { p_token_hash: hashToken(token), p_new: pw });
  if (error) return { error: error.message?.startsWith('Reset: ') ? error.message.slice(7) : 'Gagal mengganti password. Coba lagi.' };
  if (!data) return { error: 'Link sudah dipakai atau kedaluwarsa. Minta link baru di halaman Lupa password.' };
  await actionLog('password_reset_done', { admin_id: data });
  return { ok: 'Password baru tersimpan. Semua sesi lama sudah dikeluarkan; silakan masuk dengan password baru.' };
}
