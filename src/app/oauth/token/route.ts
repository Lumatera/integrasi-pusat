import { createHash } from 'node:crypto';
import { db } from '@/lib/db';
import {
  ACCESS_PREFIX, ACCESS_TTL_S, REFRESH_PREFIX, REFRESH_TTL_S, json, loadUser, newFamily, oauthError, randomToken, scopesFor, sha256,
} from '@/lib/mcp/oauth';

// Token endpoint: authorization_code (+PKCE S256) dan refresh_token (rotasi; refresh yang dipakai ulang
// mencabut seluruh keluarga token, tanda token bocor).
async function readParams(req: Request): Promise<Record<string, string>> {
  const ct = req.headers.get('content-type') ?? '';
  if (ct.includes('application/json')) {
    const b = await req.json().catch(() => ({}));
    return Object.fromEntries(Object.entries(b ?? {}).map(([k, v]) => [k, String(v)]));
  }
  const f = new URLSearchParams(await req.text());
  return Object.fromEntries(f.entries());
}

async function issue(clientId: string, adminId: string, scopes: string[], family: string) {
  const access = randomToken(ACCESS_PREFIX);
  const refresh = randomToken(REFRESH_PREFIX);
  const now = Date.now();
  const { error } = await db().from('oauth_tokens').insert([
    { token_hash: sha256(access), kind: 'access', client_id: clientId, admin_id: adminId, scopes, family, expires_at: new Date(now + ACCESS_TTL_S * 1000).toISOString() },
    { token_hash: sha256(refresh), kind: 'refresh', client_id: clientId, admin_id: adminId, scopes, family, expires_at: new Date(now + REFRESH_TTL_S * 1000).toISOString() },
  ]);
  if (error) return oauthError('server_error', 'Gagal membuat token', 500);
  await db().from('oauth_clients').update({ last_used_at: new Date().toISOString() }).eq('client_id', clientId);
  return json({ access_token: access, token_type: 'Bearer', expires_in: ACCESS_TTL_S, refresh_token: refresh, scope: scopes.join(' ') });
}

export async function POST(req: Request) {
  const p = await readParams(req);
  const clientId = p.client_id ?? '';
  if (!clientId) return oauthError('invalid_client', 'client_id wajib', 401);
  const { data: client } = await db().from('oauth_clients').select('client_id').eq('client_id', clientId).maybeSingle();
  if (!client) return oauthError('invalid_client', 'Klien tidak dikenal', 401);

  if (p.grant_type === 'authorization_code') {
    if (!p.code || !p.code_verifier || !p.redirect_uri) return oauthError('invalid_request', 'code, code_verifier, dan redirect_uri wajib');
    // Tandai terpakai secara atomik: kode hanya bisa ditukar sekali
    const { data: code } = await db().from('oauth_codes')
      .update({ used_at: new Date().toISOString() })
      .eq('code_hash', sha256(p.code)).is('used_at', null).gt('expires_at', new Date().toISOString())
      .select('client_id, admin_id, redirect_uri, code_challenge').maybeSingle();
    if (!code) return oauthError('invalid_grant', 'Kode tidak valid, kedaluwarsa, atau sudah dipakai');
    if (code.client_id !== clientId || code.redirect_uri !== p.redirect_uri) return oauthError('invalid_grant', 'Kode bukan untuk klien atau redirect ini');
    const challenge = createHash('sha256').update(p.code_verifier).digest('base64url');
    if (challenge !== code.code_challenge) return oauthError('invalid_grant', 'code_verifier tidak cocok');
    const user = await loadUser(code.admin_id);
    const scopes = user ? scopesFor(user) : null;
    if (!scopes) return oauthError('access_denied', 'Akun tidak berhak menyambungkan aplikasi AI', 403);
    return issue(clientId, code.admin_id, scopes, newFamily());
  }

  if (p.grant_type === 'refresh_token') {
    if (!p.refresh_token) return oauthError('invalid_request', 'refresh_token wajib');
    const { data: tok } = await db().from('oauth_tokens')
      .select('token_hash, client_id, admin_id, family, expires_at, revoked_at')
      .eq('token_hash', sha256(p.refresh_token)).eq('kind', 'refresh').maybeSingle();
    if (!tok || tok.client_id !== clientId) return oauthError('invalid_grant', 'Refresh token tidak valid');
    if (tok.revoked_at) {
      // Dipakai ulang setelah dirotasi: cabut seluruh keluarga
      await db().from('oauth_tokens').update({ revoked_at: new Date().toISOString() }).eq('family', tok.family).is('revoked_at', null);
      return oauthError('invalid_grant', 'Refresh token sudah dipakai; sambungkan ulang aplikasi');
    }
    if (new Date(tok.expires_at).getTime() < Date.now()) return oauthError('invalid_grant', 'Refresh token kedaluwarsa');
    const { data: rotated } = await db().from('oauth_tokens').update({ revoked_at: new Date().toISOString() })
      .eq('token_hash', tok.token_hash).is('revoked_at', null).select('token_hash').maybeSingle();
    if (!rotated) return oauthError('invalid_grant', 'Refresh token sudah dipakai');
    // Peran dibaca ulang: akun yang diturunkan/dinonaktifkan kehilangan akses saat refresh berikutnya
    const user = await loadUser(tok.admin_id);
    const scopes = user ? scopesFor(user) : null;
    if (!scopes) {
      await db().from('oauth_tokens').update({ revoked_at: new Date().toISOString() }).eq('family', tok.family).is('revoked_at', null);
      return oauthError('invalid_grant', 'Akun tidak lagi berhak menyambungkan aplikasi AI');
    }
    return issue(clientId, tok.admin_id, scopes, tok.family);
  }

  return oauthError('unsupported_grant_type', 'grant_type harus authorization_code atau refresh_token');
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': '*' } });
}
