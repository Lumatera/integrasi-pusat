import { db } from '@/lib/db';
import { validRedirect } from '@/lib/mcp/oauth';

export interface AuthzReq {
  clientId: string; clientName: string; redirectUri: string; state: string; challenge: string; resource: string;
}

// Validasi permintaan otorisasi. Galat pada client/redirect TIDAK boleh diarahkan balik ke redirect_uri
// (bisa jadi open redirect), jadi dikembalikan sebagai pesan untuk ditampilkan.
export async function parseAuthz(sp: Record<string, string | undefined>): Promise<{ ok: AuthzReq } | { error: string }> {
  const clientId = sp.client_id ?? '';
  const redirectUri = sp.redirect_uri ?? '';
  if (!clientId || !redirectUri || !validRedirect(redirectUri)) return { error: 'Permintaan tidak lengkap: client_id atau redirect_uri tidak valid.' };
  const { data: client } = await db().from('oauth_clients').select('client_name, redirect_uris').eq('client_id', clientId).maybeSingle();
  if (!client) return { error: 'Aplikasi ini belum terdaftar. Sambungkan ulang dari aplikasi AI-nya.' };
  if (!(client.redirect_uris as string[]).includes(redirectUri)) return { error: 'Alamat kembali (redirect_uri) tidak cocok dengan pendaftaran aplikasi.' };
  if (sp.response_type !== 'code') return { error: 'response_type harus code.' };
  if (!sp.code_challenge || sp.code_challenge_method !== 'S256' || !/^[A-Za-z0-9_-]{43,128}$/.test(sp.code_challenge)) {
    return { error: 'Aplikasi wajib memakai PKCE (S256).' };
  }
  return {
    ok: {
      clientId, clientName: client.client_name, redirectUri,
      state: (sp.state ?? '').slice(0, 500), challenge: sp.code_challenge, resource: (sp.resource ?? '').slice(0, 300),
    },
  };
}

export function backTo(redirectUri: string, params: Record<string, string>): string {
  const u = new URL(redirectUri);
  for (const [k, v] of Object.entries(params)) if (v) u.searchParams.set(k, v);
  return u.toString();
}
