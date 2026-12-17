import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { db } from '@/lib/db';

// OAuth 2.1 untuk server MCP (/api/mcp). Klien web (ChatGPT, claude.ai) mendaftar dinamis, pengguna masuk dengan
// akun Pusat Integrasi lalu menyetujui; token opaque disimpan sebagai hash di oauth_tokens (migrasi 0118).

export const ACCESS_TTL_S = 60 * 60;               // 1 jam
export const REFRESH_TTL_S = 30 * 24 * 60 * 60;    // 30 hari
export const CODE_TTL_S = 5 * 60;                  // 5 menit
export const ACCESS_PREFIX = 'pio_';               // dibedakan dari kunci api_clients (pi_…)
export const REFRESH_PREFIX = 'pir_';

export const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');
export const randomToken = (prefix = '') => prefix + randomBytes(32).toString('base64url');
export const newFamily = () => randomUUID();

// Origin publik dari header proxy Vercel; dipakai sebagai issuer & resource
export function publicOrigin(req: Request): string {
  const h = req.headers;
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? new URL(req.url).host;
  const proto = h.get('x-forwarded-proto') ?? (host.startsWith('localhost') ? 'http' : 'https');
  return `${proto}://${host}`;
}

export function authServerMetadata(origin: string) {
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/oauth/authorize`,
    token_endpoint: `${origin}/oauth/token`,
    registration_endpoint: `${origin}/oauth/register`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    scopes_supported: ['mcp:read'],
  };
}

export interface OAuthUser {
  id: string; username: string; role: string; division: string | null; division_role: string | null;
  host_code: string | null; status: string;
}

export async function loadUser(adminId: string): Promise<OAuthUser | null> {
  const { data } = await db().from('admin_users')
    .select('id, username, role, division, division_role, host_code, status').eq('id', adminId).maybeSingle();
  return (data as OAuthUser) ?? null;
}

// Scope MCP diturunkan dari peran akun, mengikuti aturan visibility.ts. null = akun tidak boleh menyambungkan AI.
// Tahap awal: hanya akses penuh, CEO, dan leader divisi (semuanya lolos seesMoney, jadi HPP/margin di alat aman).
export function scopesFor(u: OAuthUser): string[] | null {
  if (u.status !== 'aktif' || u.host_code) return null;
  const full = u.role === 'developer' || u.role === 'superadmin';
  const ceo = u.role === 'ceo';
  const leader = u.role === 'member' && u.division_role === 'leader';
  if (!full && !ceo && !leader) return null;
  const scopes = ['mcp:read', 'finance:read'];
  if (full || u.division === 'crm') scopes.push('buyers:read');   // seesPii
  if (full || ceo) scopes.push('hr:read');
  if (full) scopes.push('wild:read');
  return scopes;
}

// Scope efektif saat ini: scope dasar + modul yang boleh dilihat (mod:<modul>, sama dengan akses dashboard).
// Leader hanya dapat modul divisinya; finance:read hanya bila divisinya punya modul marketplace (halaman Keuangan).
export async function scopesNow(u: OAuthUser): Promise<string[] | null> {
  const base = scopesFor(u);
  if (!base) return null;
  if (u.role === 'developer' || u.role === 'superadmin' || u.role === 'ceo') return [...base, 'mod:*'];
  const { data } = await db().from('division_modules').select('module').eq('division', u.division ?? '');
  const mods = (data ?? []).map((r) => String(r.module));
  return [...base.filter((s) => s !== 'finance:read' || mods.includes('marketplace')), ...mods.map((m) => `mod:${m}`)];
}

export const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'access-control-allow-origin': '*', ...extra },
  });

export const oauthError = (error: string, description: string, status = 400) =>
  json({ error, error_description: description }, status);

// Redirect URI hanya ke penyedia AI yang dikenal (cegah phishing persetujuan: klien palsu bernama "ChatGPT" yang
// mengalihkan kode ke domain penyerang). http hanya untuk localhost (klien desktop/CLI). Tambah host baru di sini.
export const REDIRECT_HOSTS = ['chatgpt.com', 'chat.openai.com', 'claude.ai', 'claude.com'];

export function validRedirect(uri: string): boolean {
  try {
    const u = new URL(uri);
    if (u.hash || u.username || u.password) return false;
    if (u.protocol === 'http:' || u.protocol === 'https:') {
      if (u.hostname === 'localhost' || u.hostname === '127.0.0.1') return true;
    }
    return u.protocol === 'https:' && REDIRECT_HOSTS.includes(u.hostname);
  } catch {
    return false;
  }
}
