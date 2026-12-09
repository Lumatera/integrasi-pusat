'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { SESSION_COOKIE, functionUrl } from '@/lib/auth';

export async function loginAction(_prev: { error?: string } | undefined, form: FormData): Promise<{ error?: string }> {
  const login = String(form.get('login') ?? '').trim();
  const password = String(form.get('password') ?? '');
  const next = String(form.get('next') ?? '/');
  if (!login || !password) return { error: 'Isi login dan password.' };
  const res = await fetch(functionUrl('/auth/login'), {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ login, password }), cache: 'no-store',
  }).catch(() => null);
  if (!res) return { error: 'Server login tidak bisa dihubungi. Coba lagi.' };
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.token) return { error: 'Login atau password salah. Periksa huruf besar/kecil, atau minta admin mengatur ulang password.' };
  const store = await cookies();
  store.set(SESSION_COOKIE, body.token, {
    httpOnly: true, secure: true, sameSite: 'lax', path: '/', expires: new Date(body.expires_at),
  });
  redirect(next.startsWith('/') && !next.startsWith('//') ? next : '/');
}

export async function logoutAction(): Promise<void> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) {
    await fetch(functionUrl('/auth/logout'), { method: 'POST', headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' }).catch(() => null);
  }
  store.delete(SESSION_COOKIE);
  redirect('/login');
}
