'use server';

import { createHash } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { db } from '@/lib/db';
import { SESSION_COOKIE, functionUrl, getSession } from '@/lib/auth';

// Manajemen (pindahan dari dashboard lama). Semua aksi lewat endpoint admin Edge Function yang sudah ada,
// memakai token sesi admin yang sedang login. Nilai rahasia tidak pernah dikembalikan atau dicatat.
export interface AdminState { ok?: string; error?: string; apiKey?: string }

const UUID = /^[0-9a-f-]{36}$/i;

async function call(path: string, method: string, body?: unknown): Promise<{ ok: boolean; status: number; data: any }> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value ?? '';
  const res = await fetch(functionUrl(path), {
    method, cache: 'no-store',
    headers: { Authorization: `Bearer ${token}`, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  }).catch(() => null);
  if (!res) return { ok: false, status: 0, data: { error: 'Server konektor tidak bisa dihubungi.' } };
  return { ok: res.ok, status: res.status, data: await res.json().catch(() => ({})) };
}

async function log(action: string, details: Record<string, unknown>) {
  await db().from('ops_action_log').insert({ action, source: 'manual', details });
}

const str = (form: FormData, k: string) => String(form.get(k) ?? '').trim();
const fail = (r: { status: number; data: any }, what: string): AdminState => ({ error: r.data?.error ?? `${what} gagal (HTTP ${r.status}).` });

export async function addUserAction(_: AdminState | undefined, form: FormData): Promise<AdminState> {
  if (!(await getSession())) return { error: 'Sesi habis. Silakan masuk lagi.' };
  const username = str(form, 'username'); const email = str(form, 'email'); const password = String(form.get('password') ?? '');
  if (username.length < 3) return { error: 'Username minimal 3 karakter.' };
  if (password.length < 8) return { error: 'Password minimal 8 karakter.' };
  const r = await call('/admin/users', 'POST', { username, email, password });
  if (!r.ok) return fail(r, 'Menambah akun');
  await log('admin_user_add', { username });
  revalidatePath('/settings');
  return { ok: `Akun "${username}" ditambahkan.` };
}

export async function deleteUserAction(_: AdminState | undefined, form: FormData): Promise<AdminState> {
  if (!(await getSession())) return { error: 'Sesi habis. Silakan masuk lagi.' };
  const id = str(form, 'id');
  if (!UUID.test(id)) return { error: 'Akun tidak valid.' };
  const r = await call(`/admin/users/${id}`, 'DELETE');
  if (!r.ok) return fail(r, 'Menghapus akun');
  await log('admin_user_delete', { id });
  revalidatePath('/settings');
  return { ok: 'Akun dihapus.' };
}

export async function addConnectionAction(_: AdminState | undefined, form: FormData): Promise<AdminState> {
  if (!(await getSession())) return { error: 'Sesi habis. Silakan masuk lagi.' };
  const body = {
    marketplace: str(form, 'marketplace'), environment: str(form, 'environment'),
    label: str(form, 'label') || null, partner_id: str(form, 'partner_id') || null, app_key: str(form, 'app_key') || null,
  };
  const r = await call('/admin/connections', 'POST', body);
  if (!r.ok) return fail(r, 'Menambah koneksi');
  await log('connection_add', { marketplace: body.marketplace, label: body.label });
  revalidatePath('/settings');
  return { ok: 'Koneksi ditambahkan. Lanjutkan dengan menyimpan kunci rahasia, lalu Hubungkan.' };
}

export async function deleteConnectionAction(_: AdminState | undefined, form: FormData): Promise<AdminState> {
  if (!(await getSession())) return { error: 'Sesi habis. Silakan masuk lagi.' };
  const id = str(form, 'id');
  if (!UUID.test(id)) return { error: 'Koneksi tidak valid.' };
  const r = await call(`/admin/connections/${id}`, 'DELETE');
  if (!r.ok) return fail(r, 'Menghapus koneksi');
  await log('connection_delete', { id });
  revalidatePath('/settings');
  return { ok: 'Koneksi dihapus.' };
}

export async function saveSecretAction(_: AdminState | undefined, form: FormData): Promise<AdminState> {
  if (!(await getSession())) return { error: 'Sesi habis. Silakan masuk lagi.' };
  const id = str(form, 'id'); const secret = String(form.get('secret') ?? '').trim(); const serviceId = str(form, 'service_id');
  if (!UUID.test(id)) return { error: 'Pilih koneksi.' };
  if (!secret && !serviceId) return { error: 'Isi kunci rahasia atau Service ID.' };
  const r = await call(`/admin/connections/${id}/secret`, 'PUT', { secret, service_id: serviceId });
  if (!r.ok) return fail(r, 'Menyimpan kunci');
  await log('connection_secret', { id, secret: secret ? 'diganti' : 'tidak diubah', service_id: serviceId ? 'diganti' : 'tidak diubah' });
  revalidatePath('/settings');
  return { ok: 'Tersimpan di Vault. Nilainya tidak ditampilkan lagi.' };
}

export async function savePushKeyAction(_: AdminState | undefined, form: FormData): Promise<AdminState> {
  if (!(await getSession())) return { error: 'Sesi habis. Silakan masuk lagi.' };
  const secret = String(form.get('secret') ?? '').trim();
  if (!secret) return { error: 'Isi Push Key.' };
  const r = await call('/admin/shopee/push-key', 'PUT', { secret });
  if (!r.ok) return fail(r, 'Menyimpan Push Key');
  await log('shopee_push_key', { secret: 'diganti' });
  return { ok: 'Push Key tersimpan di Vault.' };
}

export async function createApiClientAction(_: AdminState | undefined, form: FormData): Promise<AdminState> {
  if (!(await getSession())) return { error: 'Sesi habis. Silakan masuk lagi.' };
  const name = str(form, 'name');
  const scopes = str(form, 'scopes').split(',').map((s) => s.trim()).filter((s) => /^[a-z]+:read$/.test(s));
  if (!name) return { error: 'Nama sistem wajib diisi.' };
  if (!scopes.length) return { error: 'Isi minimal satu scope, mis. connections:read.' };
  const r = await call('/admin/api-clients', 'POST', { name, scopes });
  if (!r.ok || typeof r.data?.api_key !== 'string') return fail(r, 'Membuat kunci API');
  await log('api_client_add', { name, scopes });
  revalidatePath('/settings');
  return { ok: `Kunci API untuk "${name}" dibuat. Salin sekarang, kunci hanya ditampilkan sekali.`, apiKey: r.data.api_key };
}

export async function testWaAction(_: AdminState | undefined, form: FormData): Promise<AdminState> {
  if (!(await getSession())) return { error: 'Sesi habis. Silakan masuk lagi.' };
  const id = str(form, 'id');
  if (!UUID.test(id)) return { error: 'Koneksi tidak valid.' };
  const r = await call('/admin/wacommerce/probe', 'POST', { connection_id: id, path: '/me' });
  if (!r.ok) return fail(r, 'Tes koneksi');
  if (r.data?.error) return { error: String(r.data.error) };
  revalidatePath('/settings');
  return r.data?.ok ? { ok: 'Koneksi WhatsApp Commerce berhasil.' } : { error: `Gagal: HTTP ${r.data?.status ?? '-'}` };
}

export async function changePasswordAction(_: AdminState | undefined, form: FormData): Promise<AdminState> {
  const s = await getSession();
  if (!s) return { error: 'Sesi habis. Silakan masuk lagi.' };
  const oldPw = String(form.get('old') ?? ''); const newPw = String(form.get('new') ?? ''); const again = String(form.get('again') ?? '');
  if (newPw.length < 8) return { error: 'Password baru minimal 8 karakter.' };
  if (newPw.length > 200) return { error: 'Password baru terlalu panjang.' };
  if (newPw !== again) return { error: 'Ulangi password baru dengan sama persis.' };
  // Sesi yang sedang dipakai dipertahankan; sesi lain akun ini dicabut di database.
  const token = (await cookies()).get(SESSION_COOKIE)?.value ?? '';
  const keep = createHash('sha256').update(token).digest('hex');
  const { data, error } = await db().rpc('admin_change_password', { p_id: s.adminId, p_old: oldPw, p_new: newPw, p_keep_token_hash: keep });
  if (error) return { error: 'Gagal mengganti password.' };
  if (!data) return { error: 'Password lama salah.' };
  await log('admin_password_change', { admin_id: s.adminId });
  return { ok: 'Password diganti. Sesi login di perangkat lain sudah dikeluarkan.' };
}
