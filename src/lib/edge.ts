import { cookies } from 'next/headers';
import { SESSION_COOKIE, functionUrl } from '@/lib/auth';

// Panggil endpoint admin Edge Function dengan token sesi admin yang sedang login (server saja).
export async function edge<T = unknown>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value ?? '';
  const res = await fetch(functionUrl(path), {
    method: init?.method ?? 'GET', cache: 'no-store',
    headers: { Authorization: `Bearer ${token}`, ...(init?.body !== undefined ? { 'content-type': 'application/json' } : {}) },
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
  }).catch(() => null);
  if (!res) throw new Error('Server konektor tidak bisa dihubungi.');
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error ?? `HTTP ${res.status}`);
  return data as T;
}
