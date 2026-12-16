import { randomBytes } from 'node:crypto';
import { db } from '@/lib/db';
import { json, oauthError, validRedirect } from '@/lib/mcp/oauth';

// RFC 7591: pendaftaran klien dinamis (klien publik + PKCE, tanpa client_secret).
// Mendaftar tidak memberi akses apa pun: tetap perlu login akun Pusat Integrasi dan persetujuan di /oauth/authorize.
export async function POST(req: Request) {
  const b = await req.json().catch(() => null);
  if (!b || typeof b !== 'object') return oauthError('invalid_client_metadata', 'Body harus JSON');
  const uris: unknown = b.redirect_uris;
  if (!Array.isArray(uris) || !uris.length || uris.length > 5 || !uris.every((u) => typeof u === 'string' && u.length <= 500 && validRedirect(u))) {
    return oauthError('invalid_redirect_uri', 'redirect_uris wajib berisi 1–5 URL callback penyedia AI yang didukung (ChatGPT, Claude) atau localhost');
  }
  // Rem pendaftaran massal: maksimal 30 klien baru per jam
  const since = new Date(Date.now() - 3600_000).toISOString();
  const { count } = await db().from('oauth_clients').select('client_id', { count: 'exact', head: true }).gte('created_at', since);
  if ((count ?? 0) >= 30) return oauthError('temporarily_unavailable', 'Terlalu banyak pendaftaran, coba lagi nanti', 429);

  const name = typeof b.client_name === 'string' && b.client_name.trim() ? b.client_name.trim().slice(0, 100) : 'Aplikasi AI';
  const clientId = 'mcp_' + randomBytes(16).toString('hex');
  const { error } = await db().from('oauth_clients').insert({ client_id: clientId, client_name: name, redirect_uris: uris });
  if (error) return oauthError('server_error', 'Gagal menyimpan klien', 500);
  return json({
    client_id: clientId,
    client_id_issued_at: Math.floor(Date.now() / 1000),
    client_name: name,
    redirect_uris: uris,
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none',
  }, 201);
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': '*' } });
}
