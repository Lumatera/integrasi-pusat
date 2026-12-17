import { createHash } from 'node:crypto';
import { createMcpHandler, withMcpAuth } from 'mcp-handler';
import { db } from '@/lib/db';
import { registerTools } from '@/lib/mcp/tools';
import { ACCESS_PREFIX, loadUser, scopesNow, sha256 } from '@/lib/mcp/oauth';

// Server MCP Pusat Integrasi (Streamable HTTP, stateless). Klien: Hermes, Claude (Code/Desktop), ChatGPT, dll.
// Autentikasi: header "Authorization: Bearer <kunci pi_…>" dari Settings › Sistem konsumer (tabel api_clients),
// atau token OAuth (pio_…) dari /oauth/token untuk klien web; metadata di /.well-known/oauth-protected-resource.
// Kunci wajib punya scope mcp:read; buyers:read dan wild:read membuka tabel tambahan (dicek per alat).
export const maxDuration = 60;

const handler = createMcpHandler(registerTools, {
  serverInfo: { name: 'pusat-integrasi', version: '1.0.0' },
  instructions:
    'Data bisnis multi-marketplace Scentplus (Shopee, TikTok Shop, WhatsApp Commerce) dari Pusat Integrasi. Semua angka dalam IDR, tanggal WIB. ' +
    'Mulai dari ringkasan_bisnis atau kesehatan_data, lalu alat per modul. GMV gross tidak pernah dikurangi; net revenue = GMV − cancel − refund. ' +
    'Untuk data mentah pakai daftar_tabel lalu ambil_data dengan filter tanggal. Semua alat hanya membaca.',
});

async function verify(_req: Request, token?: string) {
  if (!token || token.length > 200) return undefined;
  // Token OAuth (ChatGPT / claude.ai web): milik satu akun; akun nonaktif atau berubah jadi host langsung ditolak
  if (token.startsWith(ACCESS_PREFIX)) {
    const { data } = await db().from('oauth_tokens')
      .select('token_hash, client_id, admin_id, scopes, expires_at, revoked_at, oauth_clients(client_name)')
      .eq('token_hash', sha256(token)).eq('kind', 'access').maybeSingle();
    if (!data || data.revoked_at || new Date(data.expires_at).getTime() < Date.now()) return undefined;
    const user = await loadUser(data.admin_id);
    const now = user ? await scopesNow(user) : null;
    if (!user || !now) return undefined;
    // Scope token dipotong dengan hak akun SAAT INI (pindah divisi/turun peran langsung berlaku), plus modul yang boleh dilihat
    const stored = (data.scopes as string[]) ?? [];
    const scopes = [...stored.filter((s) => now.includes(s)), ...now.filter((s) => s.startsWith('mod:'))];
    if (!scopes.includes('mcp:read')) return undefined;
    await db().from('oauth_tokens').update({ last_used_at: new Date().toISOString() }).eq('token_hash', data.token_hash);
    const app = (data.oauth_clients as unknown as { client_name?: string } | null)?.client_name ?? data.client_id;
    return { token, clientId: `${app} · ${user.username} (oauth)`, scopes, expiresAt: Math.floor(new Date(data.expires_at).getTime() / 1000) };
  }
  if (!token.startsWith('pi_')) return undefined;
  const hash = createHash('sha256').update(token).digest('hex');
  const { data } = await db().from('api_clients').select('id, name, scopes, active').eq('key_hash', hash).maybeSingle();
  if (!data?.active) return undefined;
  const scopes = (data.scopes as string[]) ?? [];
  if (!scopes.includes('mcp:read')) return undefined;
  await db().from('api_clients').update({ last_used_at: new Date().toISOString() }).eq('id', data.id);
  // Kunci sistem (Hermes dll.) dibuat oleh akun penuh: semua modul, dibatasi scope kuncinya saja
  return { token, clientId: `${data.name} (${data.id})`, scopes: [...scopes, 'mod:*'] };
}

const authed = withMcpAuth(handler, verify, { required: true, requiredScopes: ['mcp:read'] });

export { authed as GET, authed as POST, authed as DELETE };
