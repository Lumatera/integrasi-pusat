import { createClient, type SupabaseClient } from '@supabase/supabase-js';

// Klien database khusus server. Service role key hanya dibaca dari env server, tidak pernah dikirim ke browser.
let client: SupabaseClient | null = null;

export function db(): SupabaseClient {
  if (typeof window !== 'undefined') throw new Error('db() hanya boleh dipanggil di server');
  if (client) return client;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY belum diset di environment server');
  client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return client;
}

export async function rpc<T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await db().rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data as T;
}
