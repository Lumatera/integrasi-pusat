'use server';

import { redirect } from 'next/navigation';
import { db } from '@/lib/db';
import { getSession } from '@/lib/auth';
import { CODE_TTL_S, loadUser, randomToken, scopesFor, sha256 } from '@/lib/mcp/oauth';
import { backTo, parseAuthz } from './_lib';

// Persetujuan: semua parameter divalidasi ulang di server (isian form bisa diubah pengguna).
export async function decideAction(form: FormData): Promise<void> {
  const sp = Object.fromEntries(['client_id', 'redirect_uri', 'response_type', 'state', 'code_challenge', 'code_challenge_method', 'resource']
    .map((k) => [k, String(form.get(k) ?? '') || undefined]));
  const parsed = await parseAuthz(sp);
  if ('error' in parsed) redirect('/oauth/authorize?' + new URLSearchParams(Object.entries(sp).filter(([, v]) => v) as [string, string][]));
  const r = parsed.ok;
  if (form.get('decision') !== 'allow') redirect(backTo(r.redirectUri, { error: 'access_denied', state: r.state }));

  const session = await getSession();
  if (!session) redirect('/login');
  const user = await loadUser(session.adminId);
  const scopes = user ? scopesFor(user) : null;
  if (!scopes) redirect(backTo(r.redirectUri, { error: 'access_denied', error_description: 'Akun tidak berhak', state: r.state }));

  const code = randomToken();
  const { error } = await db().from('oauth_codes').insert({
    code_hash: sha256(code), client_id: r.clientId, admin_id: session.adminId, redirect_uri: r.redirectUri,
    code_challenge: r.challenge, scopes, resource: r.resource || null, expires_at: new Date(Date.now() + CODE_TTL_S * 1000).toISOString(),
  });
  if (error) redirect(backTo(r.redirectUri, { error: 'server_error', state: r.state }));
  await db().from('ops_action_log').insert({ action: 'mcp_oauth_grant', source: 'manual', details: { admin_id: session.adminId, client: r.clientName, client_id: r.clientId, scopes } }).then(() => null, () => null);
  redirect(backTo(r.redirectUri, { code, state: r.state }));
}
