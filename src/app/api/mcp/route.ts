import { createHash } from 'node:crypto';
import { createMcpHandler, withMcpAuth } from 'mcp-handler';
import { db } from '@/lib/db';
import { registerTools } from '@/lib/mcp/tools';

// Server MCP Pusat Integrasi (Streamable HTTP, stateless). Klien: Hermes, Claude (Code/Desktop), ChatGPT, dll.
// Autentikasi: header "Authorization: Bearer <kunci pi_…>" dari Settings › Sistem konsumer (tabel api_clients).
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
  if (!token || !token.startsWith('pi_')) return undefined;
  const hash = createHash('sha256').update(token).digest('hex');
  const { data } = await db().from('api_clients').select('id, name, scopes, active').eq('key_hash', hash).maybeSingle();
  if (!data?.active) return undefined;
  const scopes = (data.scopes as string[]) ?? [];
  if (!scopes.includes('mcp:read')) return undefined;
  await db().from('api_clients').update({ last_used_at: new Date().toISOString() }).eq('id', data.id);
  return { token, clientId: `${data.name} (${data.id})`, scopes };
}

const authed = withMcpAuth(handler, verify, { required: true, requiredScopes: ['mcp:read'] });

export { authed as GET, authed as POST, authed as DELETE };
