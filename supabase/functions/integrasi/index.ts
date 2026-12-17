// Edge Function "integrasi": backend Pusat Integrasi.
// - /admin/*          : dashboard admin (Bearer JWT, email harus ada di admin_emails)
// - /shopee/callback  : callback otorisasi Shopee (state sekali pakai, token disimpan di Vault)
// - /data/v1/*        : endpoint data untuk sistem lain (x-api-key dengan scope)
// Rahasia (Partner Key, token) hanya di Vault dan tidak pernah dikembalikan ke klien.
// Sejajar dengan skema di migrasi 0001 dan 0002 serta dengan versi yang sudah di-deploy.

import { createClient, SupabaseClient } from 'npm:@supabase/supabase-js@2.45.4';
// MD5 untuk part_md5 upload video Shopee (Web Crypto bawaan tidak punya MD5)
import { crypto as stdCrypto } from 'jsr:@std/crypto@1/crypto';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
// Kunci server: utamakan secret key format baru (SUPABASE_SECRET_KEYS, JSON {nama: "sb_secret_..."}) yang disediakan
// otomatis untuk edge function; kunci JWT lama (SUPABASE_SERVICE_ROLE_KEY) hanya cadangan. Sejak 8 Des 2026 17:09 WIB
// kunci JWT lama ditolak PostgREST (401), sehingga semua RPC/sinkron dari edge function gagal.
const SECRET_KEY_NEW = (() => {
  try { const o = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}') as Record<string, string>; return o.default ?? Object.values(o)[0] ?? ''; }
  catch { return ''; }
})();
const SERVICE_KEY = SECRET_KEY_NEW || (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
// Kosong sampai domain Vercel tersedia. Tanpa ini, callback memakai alamat fungsi ini sendiri.
const PUBLIC_BASE_URL = (Deno.env.get('PUBLIC_BASE_URL') ?? '').replace(/\/$/, '');
const FUNCTION_BASE = `${SUPABASE_URL}/functions/v1/integrasi`;

// Relay IP tetap untuk IP whitelist marketplace: panggilan server ke Shopee/TikTok produksi diteruskan lewat VPS
// (container integrasi-mp-relay). Tanda tangan Shopee/TikTok memakai path, bukan domain, jadi tetap sah.
// Hanya fetch yang diubah; link otorisasi untuk browser tidak lewat sini. Hapus secret MP_RELAY_URL untuk kembali langsung.
const MP_RELAY_URL = (Deno.env.get('MP_RELAY_URL') ?? '').replace(/\/$/, '');
const MP_RELAY_KEY = Deno.env.get('MP_RELAY_KEY') ?? '';
const MP_RELAY_ROUTES: [string, string][] = [
  ['https://partner.shopeemobile.com/', 'shopee/'],
  ['https://open-api.tiktokglobalshop.com/', 'tiktok/'],
  ['https://auth.tiktok-shops.com/', 'tiktok-auth/'],
  // TikTok Ads (business-api) memakai IP allowlist sejak 3 Des 2026; tanpa relay ditolak kode 40118
  ['https://business-api.tiktok.com/', 'tiktok-ads/'],
];
// Timeout bawaan untuk panggilan keluar (marketplace, WA, Google) yang belum memasang signal sendiri,
// supaya satu API yang macet tidak menahan seluruh run sampai Edge Function dimatikan (audit 17 Des, Tahap 3).
// Panggilan ke Supabase sendiri tidak diberi batas (RPC berat boleh lama). Unggahan berkas diberi 180 dtk.
{
  const rawFetch = globalThis.fetch.bind(globalThis);
  const ownBase = (Deno.env.get('SUPABASE_URL') ?? '').replace(/\/$/, '');
  globalThis.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : (input as Request).url;
    if (init?.signal || (input instanceof Request && input.signal) || (ownBase && url.startsWith(ownBase))) return rawFetch(input, init);
    const b = init?.body;
    const upload = b instanceof Blob || b instanceof ArrayBuffer || b instanceof FormData || ArrayBuffer.isView(b as any);
    return rawFetch(input, { ...init, signal: AbortSignal.timeout(upload ? 180000 : 45000) });
  };
}
if (MP_RELAY_URL && MP_RELAY_KEY) {
  const directFetch = globalThis.fetch.bind(globalThis);
  globalThis.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : null;
    const route = url ? MP_RELAY_ROUTES.find(([from]) => url.startsWith(from)) : undefined;
    if (!url || !route) return directFetch(input, init);
    const headers = new Headers(init?.headers);
    headers.set('X-Relay-Key', MP_RELAY_KEY);
    return directFetch(`${MP_RELAY_URL}/${route[1]}${url.slice(route[0].length)}`, { ...init, headers });
  };
}

const db: SupabaseClient = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

// ---------- raw API log (append-only, disimpan selamanya) ----------
// Setiap respons API data disimpan apa adanya ke raw_api_responses. Parameter rahasia (token, sign) dibuang.
// Endpoint token/OAuth tidak dicatat karena isinya rahasia.
const RAW_SECRET_KEYS = new Set(['access_token', 'refresh_token', 'sign', 'app_secret', 'partner_key', 'code']);
let RAW_BUF: Record<string, unknown>[] = [];
function rawClean(params: Record<string, unknown> | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(params ?? {})) if (!RAW_SECRET_KEYS.has(k)) out[k] = v;
  return out;
}
// Kunci rahasia di isi respons (mis. URL/kunci push livestream, token) diganti '[redacted]' sebelum disimpan
const RAW_SECRET_BODY = /^(access_token|refresh_token|token|secret|app_secret|client_secret|password|sign|signature|push_url|push_key|stream_key|stream_url|stream_url_list|rtmp_url|push_stream_url|ingest_url)$/i;
function rawRedact(v: unknown, depth = 0): unknown {
  if (depth > 12 || v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map((x) => rawRedact(x, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) out[k] = RAW_SECRET_BODY.test(k) ? '[redacted]' : rawRedact(x, depth + 1);
  return out;
}
function rawLog(platform: string, connId: string | null, endpoint: string, params: Record<string, unknown> | undefined, status: number, body: unknown) {
  RAW_BUF.push({ platform, connection_id: connId, endpoint, params: rawRedact(rawClean(params)), status, body: rawRedact(body ?? null), fetched_at: new Date().toISOString() });
  if (RAW_BUF.length >= 25) rawSchedule();
}
async function rawFlush(): Promise<void> {
  while (RAW_BUF.length) {
    const batch = RAW_BUF.splice(0, 25);
    const { error } = await db.from('raw_api_responses').insert(batch);
    if (error) console.error('raw_api_responses insert gagal:', error.message);
  }
}
function rawSchedule() {
  const p = rawFlush();
  try { (globalThis as any).EdgeRuntime?.waitUntil(p); } catch { /* lingkungan tanpa waitUntil */ }
}

const SHOPEE_HOSTS: Record<string, string> = {
  sandbox: 'https://partner.test-stable.shopeemobile.com',
  production: 'https://partner.shopeemobile.com',
};
const TIKTOK_AUTH_BASE = 'https://auth.tiktok-shops.com';
const TIKTOK_API_BASE = 'https://open-api.tiktokglobalshop.com';
const TIKTOK_AUTHORIZE = 'https://services.tiktokshop.com/open/authorize';
const MARKETPLACES = ['shopee', 'tiktok', 'tokopedia', 'lazada', 'blibli', 'wacommerce', 'meta_ads'];
// Label koneksi Shopee yang menjadi sumber pesanan dan produk (toko utama).
const SHOPEE_DATA_LABEL = 'shopee_shop';
const ENVIRONMENTS = ['sandbox', 'production'];
const STATE_TTL_MS = 15 * 60 * 1000;
const CONN_COLUMNS =
  'id,marketplace,environment,label,partner_id,app_key,shop_id,status,last_error,token_expires_at,created_at';
const PUBLIC_CONN_COLUMNS = 'id,marketplace,environment,label,shop_id,status,token_expires_at';

// CORS hanya untuk origin dari PUBLIC_BASE_URL. Jika belum diset, tidak ada header CORS.
function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('origin') ?? '';
  if (!PUBLIC_BASE_URL || origin !== PUBLIC_BASE_URL) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-api-key',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
    Vary: 'Origin',
  };
}

// ---------- util ----------

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...headers },
  });

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

// Halaman hasil callback. Supabase menampilkan HTML dari function sebagai teks biasa,
// jadi bila domain publik sudah ada, hasilnya dialihkan ke dashboard admin.
const callbackFail = (msg: string, status = 400): Response => {
  if (PUBLIC_BASE_URL) return Response.redirect(PUBLIC_BASE_URL + '/settings?oauth_error=' + encodeURIComponent(msg), 302);
  return htmlPage('Otorisasi gagal', msg, status);
};

const htmlPage = (title: string, message: string, status = 200) =>
  new Response(
    `<!doctype html><html lang="id"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
      `<title>${esc(title)}</title><body style="font:16px system-ui;max-width:520px;margin:60px auto;padding:0 16px">` +
      `<h2>${esc(title)}</h2><p>${esc(message)}</p></body></html>`,
    { status, headers: { 'content-type': 'text/html; charset=utf-8' } },
  );

const hex = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
const randomHex = (n: number) => hex(crypto.getRandomValues(new Uint8Array(n)));

function randomToken(bytes = 32): string {
  const a = crypto.getRandomValues(new Uint8Array(bytes));
  let bin = '';
  a.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function hmacHex(key: string, text: string): Promise<string> {
  const enc = new TextEncoder();
  const k = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(text))));
}

async function sha256Hex(text: string): Promise<string> {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))));
}

const secretName = (id: string, kind: 'partner_key' | 'refresh_token' | 'access_token') => `conn:${id}:${kind}`;

async function storeSecret(name: string, value: string, description: string): Promise<string> {
  const { data, error } = await db.rpc('store_secret', { p_name: name, p_value: value, p_description: description });
  if (error) throw new Error('store_secret gagal');
  return data as string;
}

async function readSecret(name: string): Promise<string | null> {
  const { data, error } = await db.rpc('read_secret', { p_name: name });
  if (error) throw new Error('read_secret gagal');
  return (data as string | null) ?? null;
}

// ---------- autentikasi ----------

// Session admin: token acak dikirim ke klien, yang disimpan di database hanya hash-nya.
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

interface AdminMe { id: string; role: string; division: string | null; division_role: string | null; modules: string[]; full: boolean }

async function adminFromReq(req: Request): Promise<AdminMe | null> {
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token) return null;
  const { data } = await db
    .from('admin_sessions')
    .select('admin_id, expires_at')
    .eq('token_hash', await sha256Hex(token))
    .maybeSingle();
  if (!data || new Date(data.expires_at).getTime() < Date.now()) return null;
  const { data: u } = await db.from('admin_users').select('id, role, division, division_role, host_code').eq('id', data.admin_id).maybeSingle();
  if (!u) return null;
  // Akun host (portal Saya) tidak pernah mendapat akses modul atau akses penuh, apa pun divisinya
  const full = !u.host_code && (u.role === 'developer' || u.role === 'superadmin');
  let modules: string[] = [];
  if (!full && !u.host_code && u.division) {
    const { data: dm } = await db.from('division_modules').select('module').eq('division', u.division);
    modules = (dm ?? []).map((r: any) => String(r.module));
  }
  return { id: u.id, role: u.role, division: u.division, division_role: u.division_role, modules, full };
}

async function requireAdmin(req: Request): Promise<boolean> {
  return (await adminFromReq(req)) !== null;
}

// Akses endpoint admin untuk anggota divisi (akun akses penuh selalu boleh). Default: tolak.
//   [method, pola path, modul, butuh leader]
const MEMBER_ROUTES: [string, RegExp, string, boolean][] = [
  ['GET', /^\/admin\/tiktok\/kol\/samples$/, 'kol', false],
  ['POST', /^\/admin\/tiktok\/kol\/samples\/review$/, 'kol', true],
  ['GET', /^\/admin\/tiktok\/creator-outreach$/, 'kol', false],
  ['GET', /^\/admin\/shopee\/affiliate-optimization$/, 'kol', false],
  ['GET', /^\/admin\/tiktok\/returns\/summary$/, 'marketplace', false],
  ['GET', /^\/admin\/tiktok\/finance$/, 'marketplace', true],
  // Aksi tulis marketplace: dicek lagi per aksi (modul promo/ads + leader) di mpWrite
  ['POST', /^\/admin\/mp-write$/, 'promo', true],
  ['POST', /^\/admin\/mp-write$/, 'ads', true],
  // Shopee Video (upload + edit/post/hapus): leader divisi yang punya modul Marketplace
  ['POST', /^\/admin\/mp-write$/, 'marketplace', true],
  ['POST', /^\/admin\/video\/upload\/(init|step|status)$/, 'marketplace', true],
];
function memberAllowed(me: AdminMe, method: string, p: string): boolean {
  if (me.full) return true;
  // Satu rute bisa terdaftar untuk beberapa modul (mis. mp-write: promo atau ads); cukup salah satu cocok
  return MEMBER_ROUTES.some(([m, re, mod, leader]) => m === method && re.test(p) && me.modules.includes(mod) && (!leader || me.division_role === 'leader'));
}

async function login(req: Request, h: Record<string, string>): Promise<Response> {
  const b = await req.json().catch(() => null);
  const login = typeof b?.login === 'string' ? b.login.trim().toLowerCase() : '';
  const password = typeof b?.password === 'string' ? b.password : '';
  if (!login || !password || password.length > 200) return json({ error: 'Login atau password salah' }, 401, h);

  const { data: adminId, error } = await db.rpc('admin_login', { p_login: login, p_password: password });
  if (error || !adminId) {
    // Jeda singkat untuk memperlambat percobaan tebak password
    await new Promise((r) => setTimeout(r, 400));
    return json({ error: 'Login atau password salah' }, 401, h);
  }

  const token = randomToken(32);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
  // Bersihkan session yang sudah kedaluwarsa
  await db.from('admin_sessions').delete().lt('expires_at', new Date().toISOString());
  await db.from('admin_sessions').insert({ token_hash: await sha256Hex(token), admin_id: adminId, expires_at: expiresAt });
  return json({ token, expires_at: expiresAt }, 200, h);
}

async function logout(req: Request, h: Record<string, string>): Promise<Response> {
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (token) await db.from('admin_sessions').delete().eq('token_hash', await sha256Hex(token));
  return json({ ok: true }, 200, h);
}

async function requireApiClient(req: Request, scope: string): Promise<boolean> {
  const key = req.headers.get('x-api-key') ?? '';
  if (!key) return false;
  const { data } = await db
    .from('api_clients')
    .select('id, scopes, active')
    .eq('key_hash', await sha256Hex(key))
    .maybeSingle();
  if (!data || !data.active || !(data.scopes as string[]).includes(scope)) return false;
  await db.from('api_clients').update({ last_used_at: new Date().toISOString() }).eq('id', data.id);
  return true;
}

// ---------- handler admin ----------

async function listConnections(): Promise<Response> {
  const { data, error } = await db.from('marketplace_connections').select(CONN_COLUMNS).order('created_at');
  if (error) return json({ error: 'Gagal membaca data' }, 500);
  return json({ data });
}

async function createConnection(req: Request, h: Record<string, string>): Promise<Response> {
  const b = await req.json().catch(() => null);
  if (!b) return json({ error: 'Body tidak valid' }, 400, h);
  const marketplace = String(b.marketplace ?? '');
  const environment = String(b.environment ?? 'sandbox');
  if (!MARKETPLACES.includes(marketplace)) return json({ error: 'Marketplace tidak dikenal' }, 400, h);
  if (!ENVIRONMENTS.includes(environment)) return json({ error: 'Environment tidak valid' }, 400, h);
  const { data, error } = await db
    .from('marketplace_connections')
    .insert({
      marketplace,
      environment,
      label: b.label ? String(b.label) : null,
      partner_id: b.partner_id ? String(b.partner_id) : null,
      app_key: b.app_key ? String(b.app_key) : null,
    })
    .select(CONN_COLUMNS)
    .single();
  if (error) return json({ error: 'Gagal menyimpan koneksi (mungkin sudah ada)' }, 400, h);
  return json({ data }, 201, h);
}

async function setSecret(req: Request, id: string, h: Record<string, string>): Promise<Response> {
  const b = await req.json().catch(() => null);
  const secret = typeof b?.secret === 'string' ? b.secret.trim() : '';
  const serviceId = typeof b?.service_id === 'string' ? b.service_id.trim() : '';
  if (!secret && !serviceId) return json({ error: 'Isi Partner Key atau Service ID' }, 400, h);
  const { data: conn } = await db.from('marketplace_connections').select('id').eq('id', id).maybeSingle();
  if (!conn) return json({ error: 'Koneksi tidak ditemukan' }, 404, h);
  if (secret) {
    const name = secretName(id, 'partner_key');
    await storeSecret(name, secret, 'Partner Key / App Secret marketplace');
    await db.from('marketplace_connections').update({ app_secret_vault_name: name }).eq('id', id);
  }
  if (serviceId) await db.from('marketplace_connections').update({ service_id: serviceId }).eq('id', id);
  return json({ ok: true }, 200, h); // nilai rahasia tidak dikembalikan
}

// ---------- TikTok Shop ----------

// Signature TikTok: HMAC-SHA256(secret, secret + path + key/value terurut + body + secret)
async function tiktokSign(secret: string, path: string, params: Record<string, string>, body = ''): Promise<string> {
  const base = path + Object.keys(params).filter((k) => k !== 'sign' && k !== 'access_token').sort()
    .map((k) => k + params[k]).join('');
  return hmacHex(secret, secret + base + body + secret);
}

async function authorizeTiktok(conn: any, h: Record<string, string>, statePrefix = ''): Promise<Response> {
  if (!conn.service_id) return json({ error: 'Service ID belum diisi' }, 400, h);
  if (!conn.app_key || !conn.app_secret_vault_name) return json({ error: 'App Key atau App Secret belum diisi' }, 400, h);
  const state = statePrefix + randomToken(24);
  const { error: stErr } = await db.from('oauth_states').insert({
    state,
    connection_id: conn.id,
    expires_at: new Date(Date.now() + STATE_TTL_MS).toISOString(),
  });
  if (stErr) return json({ error: 'Gagal membuat state otorisasi' }, 500, h);
  if (conn.status !== 'aktif') await db.from('marketplace_connections').update({ status: 'menunggu_otorisasi', last_error: null }).eq('id', conn.id);
  return json({ url: `${TIKTOK_AUTHORIZE}?service_id=${encodeURIComponent(conn.service_id)}&state=${state}` }, 200, h);
}

async function tiktokCallback(url: URL): Promise<Response> {
  const fail = callbackFail;
  const state = url.searchParams.get('state') ?? '';
  const code = url.searchParams.get('code') ?? '';
  if (!state || !code) return fail('Parameter otorisasi tidak lengkap.');

  const { data: st } = await db.from('oauth_states').select('*').eq('state', state).maybeSingle();
  if (!st) return fail('State otorisasi tidak valid atau sudah dipakai.');
  await db.from('oauth_states').delete().eq('state', state);
  if (new Date(st.expires_at).getTime() < Date.now()) return fail('State sudah kedaluwarsa. Ulangi dari dashboard.');

  const { data: conn } = await db.from('marketplace_connections').select('*').eq('id', st.connection_id).maybeSingle();
  if (!conn || conn.marketplace !== 'tiktok' || !conn.app_key || !conn.app_secret_vault_name) return fail('Koneksi tidak ditemukan.');

  try {
    const appSecret = await readSecret(conn.app_secret_vault_name);
    if (!appSecret) throw new Error('App Secret tidak ditemukan');

    // Tukar kode menjadi token. Endpoint auth TikTok memakai app_key dan app_secret langsung.
    const qs = new URLSearchParams({ app_key: conn.app_key, app_secret: appSecret, auth_code: code, grant_type: 'authorized_code' });
    const res = await fetch(`${TIKTOK_AUTH_BASE}/api/v2/token/get?${qs}`);
    const tok = await res.json();
    if (!res.ok || tok.code !== 0 || !tok.data?.access_token) throw new Error(tok.message ?? 'Token TikTok gagal didapat');
    const data = tok.data;

    const refreshId = await storeSecret(secretName(conn.id, 'refresh_token'), data.refresh_token, 'Refresh token TikTok');
    await storeSecret(secretName(conn.id, 'access_token'), data.access_token, 'Access token TikTok');

    // Ambil daftar toko untuk mendapatkan shop_id dan shop_cipher
    const shopPath = '/authorization/202309/shops';
    const params = { app_key: conn.app_key, timestamp: String(Math.floor(Date.now() / 1000)) };
    const sign = await tiktokSign(appSecret, shopPath, params);
    const shopRes = await fetch(`${TIKTOK_API_BASE}${shopPath}?${new URLSearchParams({ ...params, sign })}`, {
      headers: { 'x-tts-access-token': data.access_token, 'content-type': 'application/json' },
    });
    const shopBody = await shopRes.json().catch(() => null);
    const shops: any[] = Array.isArray(shopBody?.data?.shops) ? shopBody.data.shops : [];
    // Pilih toko yang sama dengan koneksi lama bila ada (otorisasi ulang), selain itu toko pertama.
    const shop = shops.find((s) => conn.shop_id && String(s.id) === String(conn.shop_id)) ?? shops[0];
    // Tanpa shop_id + cipher semua panggilan API toko gagal; jangan tandai aktif (audit 17 Des #13).
    if (!shop?.id || !shop?.cipher) {
      if (!(conn.shop_id && conn.shop_cipher)) {
        throw new Error(`Token didapat, tapi daftar toko TikTok gagal dibaca (${shopBody?.code ?? shopRes.status}: ${shopBody?.message ?? 'tanpa pesan'}). Ulangi otorisasi.`);
      }
    }

    const now = Math.floor(Date.now() / 1000);
    const expIn = Number(data.access_token_expire_in ?? 0);
    const expAt = expIn > 1e9 ? expIn : now + expIn;

    await db.from('marketplace_connections').update({
      status: 'aktif',
      last_error: null,
      shop_id: shop?.id && shop?.cipher ? String(shop.id) : conn.shop_id,
      shop_cipher: shop?.id && shop?.cipher ? shop.cipher : conn.shop_cipher,
      refresh_token_vault_id: refreshId,
      token_expires_at: new Date(expAt * 1000).toISOString(),
      granted_scopes: Array.isArray(data.granted_scopes) ? data.granted_scopes : null,
      scopes_checked_at: new Date().toISOString(),
      authorized_at: new Date().toISOString(),
    }).eq('id', conn.id);
  } catch (e) {
    const msg = (e as Error).message ?? 'Gagal';
    await db.from('marketplace_connections').update({ status: 'error', last_error: msg }).eq('id', conn.id);
    return fail(msg, 502);
  }

  if (PUBLIC_BASE_URL) return Response.redirect(PUBLIC_BASE_URL + (state.startsWith('n_') ? '/settings?connected=' : '/settings?connected=') + conn.id, 302);
  return htmlPage('Toko terhubung', 'Otorisasi TikTok Shop berhasil. Anda bisa menutup halaman ini.');
}

// ---------- TikTok Ads (TikTok for Business) ----------
// Alur berbeda dari TikTok Shop: otorisasi memakai app_id, tukar kode lewat endpoint OAuth v1.3.
// Tahap awal: koneksi + baca info akun dan jumlah kampanye (read-only).
const TIKTOK_ADS_API = 'https://business-api.tiktok.com/open_api/v1.3';
const TIKTOK_ADS_PORTAL = 'https://business-api.tiktok.com/portal/auth';
const ADS_SYNC_EVERY_MS = 60 * 60 * 1000;
const tiktokAdsRedirect = () => `${PUBLIC_BASE_URL || 'https://integrasi-pusat.vercel.app'}/api/tiktok-ads/callback`;

async function authorizeTiktokAds(conn: any, h: Record<string, string>, statePrefix = ''): Promise<Response> {
  if (!conn.app_key || !conn.app_secret_vault_name) return json({ error: 'App ID atau Secret belum diisi' }, 400, h);
  const state = statePrefix + randomToken(24);
  const { error: stErr } = await db.from('oauth_states').insert({
    state, connection_id: conn.id, expires_at: new Date(Date.now() + STATE_TTL_MS).toISOString(),
  });
  if (stErr) return json({ error: 'Gagal membuat state otorisasi' }, 500, h);
  if (conn.status !== 'aktif') await db.from('marketplace_connections').update({ status: 'menunggu_otorisasi', last_error: null }).eq('id', conn.id);
  const url = `${TIKTOK_ADS_PORTAL}?app_id=${encodeURIComponent(conn.app_key)}&state=${state}&redirect_uri=${encodeURIComponent(tiktokAdsRedirect())}`;
  return json({ url }, 200, h);
}

async function tiktokAdsCallback(url: URL): Promise<Response> {
  const state = url.searchParams.get('state') ?? '';
  const authCode = url.searchParams.get('auth_code') ?? url.searchParams.get('code') ?? '';
  if (!state || !authCode) return callbackFail('Parameter otorisasi tidak lengkap.');
  const { data: st } = await db.from('oauth_states').select('*').eq('state', state).maybeSingle();
  if (!st) return callbackFail('State otorisasi tidak valid atau sudah dipakai.');
  await db.from('oauth_states').delete().eq('state', state);
  if (new Date(st.expires_at).getTime() < Date.now()) return callbackFail('State sudah kedaluwarsa. Ulangi dari dashboard.');
  const { data: conn } = await db.from('marketplace_connections').select('*').eq('id', st.connection_id).maybeSingle();
  if (!conn || conn.marketplace !== 'tiktok_ads' || !conn.app_key || !conn.app_secret_vault_name) return callbackFail('Koneksi tidak ditemukan.');
  try {
    const appSecret = await readSecret(conn.app_secret_vault_name);
    if (!appSecret) throw new Error('App Secret tidak ditemukan');
    const res = await fetch(`${TIKTOK_ADS_API}/oauth2/access_token/`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ app_id: conn.app_key, secret: appSecret, auth_code: authCode }),
      signal: AbortSignal.timeout(20000),
    });
    const j: any = await res.json();
    if (j.code !== 0 || !j.data?.access_token) throw new Error(`TikTok Ads token: code=${j.code} ${j.message ?? ''}`.trim());
    await storeSecret(secretName(conn.id, 'access_token'), j.data.access_token, 'Access token TikTok Ads');
    const advIds: string[] = (j.data.advertiser_ids ?? []).map((x: any) => String(x));
    await setState(`ads:${conn.id}:advertisers`, JSON.stringify(advIds));
    await db.from('marketplace_connections').update({
      status: 'aktif', last_error: null, shop_id: advIds[0] ?? null,
      granted_scopes: Array.isArray(j.data.scope) ? j.data.scope.map((x: unknown) => String(x)) : null,
      scopes_checked_at: new Date().toISOString(),
      authorized_at: new Date().toISOString(),
    }).eq('id', conn.id);
  } catch (e) {
    const msg = (e as Error).message ?? 'Gagal';
    await db.from('marketplace_connections').update({ status: 'error', last_error: msg }).eq('id', conn.id);
    return callbackFail(msg, 502);
  }
  if (PUBLIC_BASE_URL) return Response.redirect(PUBLIC_BASE_URL + (state.startsWith('n_') ? '/settings?connected=' : '/settings?connected=') + conn.id, 302);
  return htmlPage('Akun iklan terhubung', 'Otorisasi TikTok Ads berhasil. Anda bisa menutup halaman ini.');
}

async function adsGet(token: string, path: string, params: Record<string, unknown>): Promise<any> {
  const qs = new URLSearchParams(Object.fromEntries(Object.entries(params).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)])));
  const res = await fetch(`${TIKTOK_ADS_API}${path}?${qs}`, { headers: { 'Access-Token': token }, signal: AbortSignal.timeout(20000) });
  const j: any = await res.json();
  rawLog('tiktok_ads', null, path, params as Record<string, unknown>, res.status, j);
  if (j.code !== 0) throw new Error(`TikTok Ads ${path}: code=${j.code} ${j.message ?? ''}`.trim());
  return j.data ?? {};
}

async function runAdsSync(conn: any): Promise<Record<string, unknown>> {
  const token = await readSecret(secretName(conn.id, 'access_token'));
  if (!token) throw new Error('Akses TikTok Ads belum ada. Hubungkan ulang akun.');
  const ids: string[] = JSON.parse((await getState(`ads:${conn.id}:advertisers`)) || '[]');
  if (!ids.length) throw new Error('Tidak ada akun iklan yang terhubung');
  const info = await adsGet(token, '/advertiser/info/', { advertiser_ids: ids });
  const campaigns: Record<string, number> = {};
  const pageInfo: Record<string, unknown> = {};
  for (const id of ids) {
    // Baca semua halaman kampanye (page_info.total_page), bukan hanya halaman pertama
    let total = 0, page = 1, totalPage = 1;
    do {
      const d = await adsGet(token, '/campaign/get/', { advertiser_id: id, page, page_size: 100 });
      if (page === 1) pageInfo[id] = d.page_info ?? null;
      total += (d.list ?? []).length;
      totalPage = Number(d.page_info?.total_page ?? 1) || 1;
      page += 1;
    } while (page <= totalPage && page <= 200);
    campaigns[id] = total;
  }
  // Laporan harian 30 hari terakhir per akun (biaya, tayang, klik, konversi, GMV dari TikTok Shop, ROAS)
  const curById: Record<string, string | null> = {};
  for (const a of info.list ?? []) curById[String(a.advertiser_id)] = a.currency ?? null;
  const dashYmd = (v: string) => `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}`; // TikTok Ads minta YYYY-MM-DD
  const start = dashYmd(wibYmd(-30));
  const end = dashYmd(wibYmd(-1));
  // gross_revenue tidak lagi diterima /report/integrated/get sejak 3 Des 2026 (40002); tetap dipakai di /gmv_max/report/get
  const METRICS = ['spend', 'impressions', 'clicks', 'ctr', 'cpc', 'conversion', 'cost_per_conversion', 'total_onsite_shopping_value', 'onsite_shopping_roas', 'total_purchase_value', 'complete_payment_roas'];
  let reportRows = 0;
  for (const id of ids) {
    let page = 1, totalPage = 1;
    do {
      const reportParams = { advertiser_id: id, service_type: 'AUCTION', report_type: 'BASIC', data_level: 'AUCTION_ADVERTISER',
        dimensions: ['advertiser_id', 'stat_time_day'], metrics: METRICS, page, page_size: 1000 };
      let d: any;
      try {
        d = await adsGet(token, '/report/integrated/get/', { ...reportParams, start_date: start, end_date: end });
      } catch (e1) {
        // Percobaan kedua: format datetime (jika TikTok menolak format tanggal saja)
        try {
          d = await adsGet(token, '/report/integrated/get/', { ...reportParams, start_date: `${start} 00:00:00`, end_date: `${end} 23:59:59` });
        } catch (e2) {
          throw new Error(`${(e1 as Error).message} | coba datetime: ${(e2 as Error).message}`);
        }
      }
      const now = new Date().toISOString();
      const rows = (d.list ?? []).map((r: any) => {
        const dim = r.dimensions ?? {};
        const m = r.metrics ?? {};
        return {
          connection_id: conn.id,
          advertiser_id: String(dim.advertiser_id ?? id),
          stat_date: String(dim.stat_time_day ?? '').slice(0, 10),
          currency: curById[id] ?? null,
          spend: waNum(m.spend), impressions: waNum(m.impressions), clicks: waNum(m.clicks),
          ctr: waNum(m.ctr), cpc: waNum(m.cpc), conversions: waNum(m.conversion),
          cost_per_conversion: waNum(m.cost_per_conversion), onsite_gmv: waNum(m.total_onsite_shopping_value),
          onsite_roas: waNum(m.onsite_shopping_roas), raw: r, synced_at: now,
        };
      }).filter((r: any) => r.stat_date);
      if (rows.length) { await upsertLive('tiktok_ads_daily', rows, 'connection_id,advertiser_id,stat_date'); reportRows += rows.length; }
      totalPage = Number(d.page_info?.total_page ?? 1) || 1;
      page += 1;
    } while (page <= totalPage && page <= 50);
  }
  const result = {
    advertiser_map: Object.fromEntries((info.list ?? []).map((a: any) => [String(a.advertiser_id), a.name ?? String(a.advertiser_id)])),
    report_rows: reportRows, report_range: `${start}..${end}`,
    advertisers: ids.length,
    advertiser_names: (info.list ?? []).map((a: any) => a.name ?? a.advertiser_id),
    campaigns,
    page_info: pageInfo,
    finished_at: new Date().toISOString(),
  };
  await setState(`ads:${conn.id}:last_sync`, JSON.stringify(result));
  await db.from('marketplace_connections').update({ last_error: null }).eq('id', conn.id);
  return result;
}

// Laporan per kampanye (harian 28 hari sampai kemarin) per akun iklan TikTok. Disimpan di affiliate_api_data (api tt_ads.campaign_daily).
const ADS_CAMPAIGN_EVERY_MS = 60 * 60 * 1000;
async function adsCampaignSync(conn: any): Promise<void> {
  const token = await readSecret(secretName(conn.id, 'access_token'));
  if (!token) throw new Error('Akses TikTok Ads belum ada. Hubungkan ulang akun.');
  const ids: string[] = JSON.parse((await getState(`ads:${conn.id}:advertisers`)) || '[]');
  const dashYmd = (v: string) => `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}`;
  const start = dashYmd(wibYmd(-28));
  const end = dashYmd(wibYmd(-1));
  const METRICS = ['spend', 'impressions', 'clicks', 'conversion', 'total_onsite_shopping_value', 'onsite_shopping_roas', 'total_purchase_value', 'complete_payment_roas'];
  for (const id of ids) {
    // Nama dan status kampanye (dipakai untuk tampilan), disimpan terpisah dari laporan
    const camps: any[] = [];
    for (let cp = 1, cTotal = 1; cp <= cTotal && cp <= 10; cp++) {
      const c: any = await adsGet(token, '/campaign/get/', { advertiser_id: id, page: cp, page_size: 100 });
      for (const x of c.list ?? []) camps.push({ campaign_id: String(x.campaign_id ?? ''), campaign_name: x.campaign_name ?? null, operation_status: x.operation_status ?? null, objective_type: x.objective_type ?? null, budget: waNum(x.budget), budget_mode: x.budget_mode ?? null });
      cTotal = Number(c.page_info?.total_page ?? 1) || 1;
    }
    await affPullSave(conn.id, 'tt_ads.campaigns', id, { list: camps });
    let page = 1, totalPage = 1;
    do {
      const d: any = await adsGet(token, '/report/integrated/get/', { advertiser_id: id, service_type: 'AUCTION', report_type: 'BASIC', data_level: 'AUCTION_CAMPAIGN',
        dimensions: ['campaign_id', 'stat_time_day'], metrics: METRICS, start_date: start, end_date: end, page, page_size: 200 });
      await affPullSave(conn.id, 'tt_ads.campaign_daily', `${id}:p${page}`, { list: d.list ?? [], page_info: d.page_info ?? null });
      totalPage = Number(d.page_info?.total_page ?? 1) || 1;
      page += 1;
    } while (page <= totalPage && page <= 30);
    await new Promise((r) => setTimeout(r, 1000));
  }
  await setState(`adsc:${conn.id}:last`, JSON.stringify({ advertisers: ids.length, range: `${start}..${end}`, at: new Date().toISOString() }));
}

async function adsCampaignSafe(conn: any): Promise<void> {
  try {
    const next = Number(await getState(`adsc:${conn.id}:next_at`)) || 0;
    if (Date.now() < next) return;
    await setState(`adsc:${conn.id}:next_at`, String(Date.now() + ADS_CAMPAIGN_EVERY_MS));
    await adsCampaignSync(conn);
  } catch (e) {
    await logSyncFail(conn, 'adsCampaign', e);
    await setState(`adsc:${conn.id}:last_error`, (e as Error).message.slice(0, 400));
  }
}

// ---------- TikTok Ads: GMV Max (omzet & order atribusi iklan toko) ----------
// Laporan /report/integrated/get tidak memberi omzet untuk kampanye GMV Max. Endpoint khusus: /gmv_max/report/get/
// (maks 30 hari per permintaan untuk data harian, satu store per permintaan).
const GMVMAX_METRICS = ['cost', 'net_cost', 'orders', 'cost_per_order', 'gross_revenue', 'roi'];
const GMVMAX_EVERY_MS = 60 * 60 * 1000;

async function gmvMaxStores(conn: any, token: string, adv: string): Promise<string[]> {
  const key = `gmvmax:${conn.id}:stores:${adv}`;
  const cached = await getState(key);
  if (cached) {
    const c = JSON.parse(cached);
    if (Date.now() - (c.at ?? 0) < 24 * 60 * 60 * 1000) return c.ids ?? [];
  }
  const d: any = await adsGet(token, '/gmv_max/store/list/', { advertiser_id: adv });
  await affPullSave(conn.id, 'tt_ads.gmv_max_stores', adv, d);
  const ids = [...new Set<string>((d.store_list ?? []).filter((x: any) => x.is_gmv_max_available !== false).map((x: any) => String(x.store_id)))];
  await setState(key, JSON.stringify({ ids, at: Date.now() }));
  return ids;
}

async function gmvMaxWindow(conn: any, token: string, adv: string, store: string, start: string, end: string, keyPrefix: string): Promise<number> {
  let n = 0;
  for (let page = 1; page <= 30; page++) {
    const d: any = await adsGet(token, '/gmv_max/report/get/', {
      advertiser_id: adv, store_ids: [store], start_date: start, end_date: end,
      dimensions: ['campaign_id', 'stat_time_day'], metrics: GMVMAX_METRICS,
      filtering: { campaign_statuses: ['STATUS_ALL'] }, page, page_size: 200,
    });
    const list = d.list ?? [];
    n += list.length;
    await affPullSave(conn.id, 'tt_ads.gmv_max_daily', `${keyPrefix}:${adv}:${store}:p${page}`, { list, page_info: d.page_info ?? null, window: { start, end }, advertiser_id: adv, store_id: store });
    if (Number(d.page_info?.total_page ?? 1) <= page || !list.length) break;
    await new Promise((r) => setTimeout(r, 400)); // batas QPS laporan GMV Max
  }
  return n;
}

// Nama & status kampanye GMV Max (untuk tampilan)
async function gmvMaxCampaigns(conn: any, token: string, adv: string): Promise<void> {
  const list: any[] = [];
  for (let page = 1; page <= 10; page++) {
    const d: any = await adsGet(token, '/gmv_max/campaign/get/', { advertiser_id: adv, filtering: { gmv_max_promotion_types: ['PRODUCT_GMV_MAX', 'LIVE_GMV_MAX'] }, page, page_size: 100 });
    for (const x of d.list ?? []) list.push({ campaign_id: String(x.campaign_id ?? ''), campaign_name: x.campaign_name ?? null, operation_status: x.operation_status ?? null, promotion_type: x.gmv_max_promotion_type ?? x.shopping_ads_type ?? null, budget: waNum(x.budget), budget_mode: x.budget_mode ?? null });
    if (Number(d.page_info?.total_page ?? 1) <= page) break;
  }
  // Daftar GMV Max tidak membawa budget; ambil dari endpoint detail, hanya untuk kampanye yang menyala (hemat kuota).
  // Gagal per kampanye tidak menggagalkan daftar; bentuk respons pertama dicatat untuk pengecekan.
  let probed = false;
  for (const c of list.filter((x) => x.operation_status === 'ENABLE' && x.campaign_id).slice(0, 40)) {
    try {
      const info: any = await adsGet(token, '/campaign/gmv_max/info/', { advertiser_id: adv, campaign_id: c.campaign_id });
      const src = info?.campaign ?? info ?? {};
      if (!probed) { probed = true; await setState(`gmvmax_info_keys:${adv}`, JSON.stringify({ keys: Object.keys(src), at: new Date().toISOString() })); }
      c.budget = waNum(src.budget ?? src.daily_budget) ?? c.budget;
      // GMV Max tidak punya budget_mode; budget-nya harian. Budget otomatis ditandai AUTO_DAY (TikTok boleh melewati angka budget).
      const auto = src.auto_budget_enabled === true || src.auto_budget_enabled === 'true';
      c.auto_budget = auto ? waNum(src.auto_budget) : null;
      c.budget_mode = src.budget_mode ?? (auto ? 'BUDGET_MODE_AUTO_DAY' : src.budget != null || src.daily_budget != null ? 'BUDGET_MODE_DAY' : c.budget_mode);
      c.promotion_type = c.promotion_type ?? src.gmv_max_promotion_type ?? src.shopping_ads_type ?? null;
    } catch (e) {
      if (!probed) { probed = true; await setState(`gmvmax_info_keys:${adv}`, JSON.stringify({ error: String((e as Error).message).slice(0, 300), at: new Date().toISOString() })); }
    }
  }
  await affPullSave(conn.id, 'tt_ads.gmv_max_campaigns', adv, { list });
  await setState(`gmvmax:${conn.id}:campaigns_error`, '');
}

async function gmvMaxSafe(conn: any): Promise<void> {
  try {
    const next = Number(await getState(`gmvmax:${conn.id}:next_at`)) || 0;
    if (Date.now() < next) return;
    await setState(`gmvmax:${conn.id}:next_at`, String(Date.now() + GMVMAX_EVERY_MS));
    const token = await readSecret(secretName(conn.id, 'access_token'));
    if (!token) throw new Error('Akses TikTok Ads belum ada. Hubungkan ulang akun.');
    const ids: string[] = JSON.parse((await getState(`ads:${conn.id}:advertisers`)) || '[]');
    const end = bfYesterday();
    const start = bfAddDays(end, -29);
    let n = 0;
    for (const adv of ids) {
      const stores = await gmvMaxStores(conn, token, adv);
      if (stores.length) await gmvMaxCampaigns(conn, token, adv).catch((e) => setState(`gmvmax:${conn.id}:campaigns_error`, String((e as Error).message).slice(0, 300)));
      for (const store of stores) n += await gmvMaxWindow(conn, token, adv, store, start, end, 'r');
    }
    await setState(`gmvmax:${conn.id}:last`, JSON.stringify({ records: n, range: `${start}..${end}`, at: new Date().toISOString() }));
    await setState(`gmvmax:${conn.id}:last_error`, '');
  } catch (e) {
    await logSyncFail(conn, 'gmvMax', e);
    await setState(`gmvmax:${conn.id}:last_error`, (e as Error).message.slice(0, 400));
    await setState(`gmvmax:${conn.id}:next_at`, String(Date.now() + 10 * 60 * 1000)); // coba lagi 10 menit
  }
}

async function backfillGmvMaxSafe(conn: any): Promise<void> {
  const thrKey = `thr:${conn.id}:bf_gmvmax`;
  if (Date.now() < (Number(await getState(thrKey)) || 0)) return;
  await setState(thrKey, String(Date.now() + 5 * 60 * 1000));
  try {
    const st = await bfGet(conn.id, 'tt_gmvmax');
    if (st.done) return;
    const token = await readSecret(secretName(conn.id, 'access_token'));
    if (!token) throw new Error('Akses TikTok Ads belum ada. Hubungkan ulang akun.');
    const ids: string[] = JSON.parse((await getState(`ads:${conn.id}:advertisers`)) || '[]');
    const started = Date.now();
    let cur = st;
    while (!cur.done && Date.now() - started < BF_BUDGET_MS) {
      const end = cur.end ?? bfAddDays(bfYesterday(), -30);
      let start = bfAddDays(end, -29);
      if (start < BF_FLOOR) start = BF_FLOOR;
      if (end < BF_FLOOR) { cur = { ...cur, done: true }; break; }
      let n = 0;
      for (const adv of ids) {
        for (const store of await gmvMaxStores(conn, token, adv)) n += await gmvMaxWindow(conn, token, adv, store, start, end, `w${start}`);
      }
      const streak = n === 0 ? cur.streak + 1 : 0;
      cur = { end: bfAddDays(start, -1), streak, windows: cur.windows + 1, records: cur.records + n,
        done: streak >= BF_EMPTY_STOP || bfAddDays(start, -1) < BF_FLOOR, last: { start, end, records: n, at: new Date().toISOString() } };
      await bfSet(conn.id, 'tt_gmvmax', cur);
    }
    await setState(`bf:${conn.id}:tt_gmvmax:last_error`, '');
  } catch (e) {
    await logSyncFail(conn, 'backfillGmvMax', e);
    await setState(`bf:${conn.id}:tt_gmvmax:last_error`, (e as Error).message.slice(0, 400));
  }
}

async function runAdsSafe(conn: any, onlyIfDue: boolean): Promise<void> {
  try {
    await setState(`ads:${conn.id}:last_attempt`, new Date().toISOString());
    const next = Number(await getState(`ads:${conn.id}:next_at`)) || 0;
    if (onlyIfDue && Date.now() < next) return;
    await setState(`ads:${conn.id}:next_at`, String(Date.now() + ADS_SYNC_EVERY_MS));
    await runAdsSync(conn);
  } catch (e) {
    await logSyncFail(conn, 'runAds', e);
    await db.from('marketplace_connections').update({ last_error: `Ads: ${(e as Error).message}` }).eq('id', conn.id);
  }
}

// ---------- Meta Ads (Marketing API, token di Vault) ----------
// Tidak lewat relay: Meta tidak membatasi IP. Token disimpan lewat form Kunci rahasia (slot app_secret_vault_name).
// Tahap berdampingan: hasil masuk meta_ads_daily dan dibandingkan dengan Meta dari Performance Ads (meta_ads_compare).
const META_GRAPH = 'https://graph.facebook.com/v24.0';
const META_SYNC_EVERY_MS = 60 * 60 * 1000;
const META_BACKFILL_DAYS = 90;
const META_FIELDS = 'campaign_id,campaign_name,objective,spend,impressions,reach,clicks,actions,action_values,catalog_segment_actions,catalog_segment_value,date_start';

// Token dikirim lewat header (bukan query), dan pesan error disensor, supaya token tidak pernah masuk log atau last_error.
const metaRedact = (m: string) => m.replace(/access_token=[^&\s)"']+/gi, 'access_token=[redacted]');

async function metaFetch(url: string, token: string, logPath: string, params?: Record<string, unknown>): Promise<any> {
  const u = new URL(url);
  u.searchParams.delete('access_token');
  let res: Response;
  try {
    res = await fetch(u, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30000) });
  } catch (e) {
    throw new Error(`Meta ${logPath}: gagal terhubung (${(e as Error).name})`);
  }
  const j: any = await res.json().catch(() => ({}));
  rawLog('meta_ads', null, logPath, params, res.status, j?.error ? j : { rows: j?.data?.length ?? null, has_next: !!j?.paging?.next });
  if (j?.error) throw new Error(metaRedact(`Meta ${logPath}: ${j.error.code ?? res.status} ${j.error.message ?? ''}`.trim()));
  if (!res.ok) throw new Error(`Meta ${logPath}: HTTP ${res.status}`);
  return j;
}

// Semua halaman; paging.next dari Meta berisi access_token, yang dibuang di metaFetch sebelum dipanggil.
async function metaAll(token: string, path: string, params: Record<string, string>, maxPages = 50): Promise<any[]> {
  const qs = new URLSearchParams(params);
  let j = await metaFetch(`${META_GRAPH}${path}?${qs}`, token, path, params);
  const out: any[] = [...(j.data ?? [])];
  for (let i = 1; j.paging?.next && i < maxPages; i++) {
    j = await metaFetch(j.paging.next, token, path, { page: i + 1 });
    out.push(...(j.data ?? []));
  }
  return out;
}

// Nilai satu jenis aksi dari daftar actions / action_values Meta ([{action_type, value}]).
function metaAction(list: any, types: string[]): number {
  if (!Array.isArray(list)) return 0;
  for (const t of types) {
    const hit = list.find((x: any) => x?.action_type === t);
    if (hit) return waNum(hit.value) ?? 0;
  }
  return 0;
}

// Penjualan marketplace dari iklan katalog kolaboratif (CPAS); sama dengan definisi Performance Ads.
const META_CATALOG_TYPES = ['omni_purchase', 'purchase'];
// Pembelian non-katalog: prioritas Pixel website, lalu fallback ke omni_purchase (semua konversi termasuk Conversions API / Meta Shops).
// Kalau campaign CPAS aktif, omni_purchase bisa mencakup penjualan katalog — cek catalog_value untuk memisahkan.
const META_WEB_TYPES = ['offsite_conversion.fb_pixel_purchase', 'omni_purchase'];

async function metaAccounts(token: string): Promise<{ id: string; name: string; currency: string | null; status: number | null }[]> {
  const list = await metaAll(token, '/me/adaccounts', { fields: 'account_id,name,currency,account_status', limit: '100' }, 10);
  return list.map((a: any) => ({ id: String(a.account_id), name: String(a.name ?? a.account_id), currency: a.currency ?? null, status: a.account_status ?? null }));
}

async function metaInsights(conn: any, token: string, acc: { id: string; currency: string | null }, since: string, until: string): Promise<number> {
  const params = { level: 'campaign', time_increment: '1', time_range: JSON.stringify({ since, until }), fields: META_FIELDS, limit: '500' };
  const list = await metaAll(token, `/act_${acc.id}/insights`, params);
  const now = new Date().toISOString();
  const rows = list.filter((r: any) => r.campaign_id && r.date_start).map((r: any) => ({
    connection_id: conn.id, account_id: acc.id, campaign_id: String(r.campaign_id), stat_date: String(r.date_start).slice(0, 10),
    campaign_name: r.campaign_name ?? null, objective: r.objective ?? null, currency: acc.currency,
    spend: waNum(r.spend) ?? 0, impressions: waNum(r.impressions) ?? 0, reach: waNum(r.reach) ?? 0, clicks: waNum(r.clicks) ?? 0,
    catalog_purchases: metaAction(r.catalog_segment_actions, META_CATALOG_TYPES), catalog_value: metaAction(r.catalog_segment_value, META_CATALOG_TYPES),
    web_purchases: metaAction(r.actions, META_WEB_TYPES), web_value: metaAction(r.action_values, META_WEB_TYPES),
    raw: r, synced_at: now,
  }));
  if (rows.length) await upsertLive('meta_ads_daily', rows, 'account_id,campaign_id,stat_date');
  return rows.length;
}

const ymdDash = (d: Date) => d.toISOString().slice(0, 10);

async function runMetaAdsSync(conn: any): Promise<Record<string, unknown>> {
  const token = conn.app_secret_vault_name ? await readSecret(conn.app_secret_vault_name) : null;
  if (!token) throw new Error('Token Meta belum disimpan. Isi lewat form Kunci rahasia.');
  const accounts = (await metaAccounts(token)).filter((a) => a.status === 1 || a.status == null);
  if (!accounts.length) throw new Error('Token tidak punya akun iklan aktif (cek izin ads_read dan akses ke akun iklan).');
  await setState(`meta:${conn.id}:accounts`, JSON.stringify(accounts));
  const today = new Date(Date.now() + 7 * 3600 * 1000); // WIB
  const day = (n: number) => ymdDash(new Date(today.getTime() - n * 86400000));
  // Tarikan awal META_BACKFILL_DAYS dicatat per akun, supaya akun yang baru diberi akses tetap ditarik penuh.
  const recent: [string, string][] = [[day(7), day(0)]];
  const full: [string, string][] = [];
  for (let s = 0; s < META_BACKFILL_DAYS; s += 30) full.push([day(Math.min(s + 29, META_BACKFILL_DAYS)), day(s)]);
  const perAccount: Record<string, number> = {};
  const windows: Record<string, [string, string][]> = {};
  for (const acc of accounts) {
    const doneKey = `meta:${conn.id}:backfill:${acc.id}`;
    const w = (await getState(doneKey)) ? recent : full;
    let n = 0;
    for (const [since, until] of w) n += await metaInsights(conn, token, acc, since, until);
    if (w === full) await setState(doneKey, new Date().toISOString());
    perAccount[acc.id] = n; windows[acc.id] = w;
  }
  const result = { accounts: accounts.map((a) => `${a.name} (${a.id}, ${a.currency ?? '-'})`), rows: perAccount, windows, finished_at: new Date().toISOString() };
  await setState(`meta:${conn.id}:last_sync`, JSON.stringify(result));
  await db.from('marketplace_connections').update({ last_error: null, status: 'aktif', shop_id: accounts[0].id }).eq('id', conn.id);
  return result;
}

async function runMetaAdsSafe(conn: any, onlyIfDue: boolean): Promise<void> {
  try {
    const next = Number(await getState(`meta:${conn.id}:next_at`)) || 0;
    if (onlyIfDue && Date.now() < next) return;
    await setState(`meta:${conn.id}:next_at`, String(Date.now() + META_SYNC_EVERY_MS));
    await runMetaAdsSync(conn);
  } catch (e) {
    await logSyncFail(conn, 'runMetaAds', e);
    await db.from('marketplace_connections').update({ last_error: metaRedact(`Meta Ads: ${(e as Error).message}`).slice(0, 500) }).eq('id', conn.id);
  }
}

// Tes token dari Pengaturan: cek akun iklan yang bisa dibaca, aktifkan koneksi, lalu tarik data di background.
async function metaAdsTest(conn: any, h: Record<string, string>): Promise<Response> {
  const token = conn.app_secret_vault_name ? await readSecret(conn.app_secret_vault_name) : null;
  if (!token) return json({ error: 'Token Meta belum disimpan. Isi lewat form Kunci rahasia.' }, 409, h);
  let accounts;
  try { accounts = await metaAccounts(token); } catch (e) {
    const msg = metaRedact((e as Error).message).slice(0, 300);
    await db.from('marketplace_connections').update({ status: 'error', last_error: msg }).eq('id', conn.id);
    return json({ error: msg }, 502, h);
  }
  const active = accounts.filter((a) => a.status === 1 || a.status == null);
  if (!active.length) return json({ error: 'Token valid, tetapi tidak ada akun iklan aktif yang bisa dibaca.' }, 409, h);
  await db.from('marketplace_connections').update({ status: 'aktif', last_error: null, authorized_at: new Date().toISOString(), shop_id: active[0].id }).eq('id', conn.id);
  const job = runMetaAdsSafe({ ...conn, status: 'aktif' }, false);
  if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(job); else await job;
  return json({ data: { status: 'started', accounts: active.map((a) => `${a.name} (${a.id}, ${a.currency ?? '-'})`),
    message: `Token valid. ${active.length} akun iklan ditemukan; penarikan ${META_BACKFILL_DAYS} hari terakhir berjalan di background.` } }, 202, h);
}

// ---------- Shopee Ads (laporan harian CPC) ----------
// Tahap awal: simpan respons mentah dulu untuk melihat bentuk datanya, lalu baru dibuat tabelnya.
const SHOPEE_ADS_EVERY_MS = 60 * 60 * 1000;

// Kampanye produk manual (ad_type = manual), dipaging, lalu dibagi per 20 ID untuk endpoint performa.
async function shopeeAdsManualCampaignIds(conn: any, partnerKey: string, token: string): Promise<string[]> {
  const ids: string[] = [];
  for (let page = 1; page <= 10; page++) {
    const d: any = await shopeeGet(conn, partnerKey, token, '/api/v2/ads/get_product_level_campaign_id_list', { page_no: page, page_size: 50 });
    for (const c of (d?.campaign_list ?? [])) {
      if (c?.ad_type === 'manual' && c.campaign_id !== undefined && c.campaign_id !== null) ids.push(String(c.campaign_id));
    }
    if (!d?.has_next_page) break;
    await new Promise((r) => setTimeout(r, 800));
  }
  return ids;
}

async function shopeeAdsHourlyAndProductSync(conn: any, partnerKey: string, token: string, offsets: number[]): Promise<void> {
  const ids = await shopeeAdsManualCampaignIds(conn, partnerKey, token);
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += 20) chunks.push(ids.slice(i, i + 20));
  // Pengaturan campaign (status, budget). Belum pernah dipakai: kalau endpoint ditolak, simpan pesan error-nya
  // supaya kelihatan di data, tanpa menggagalkan sync performa.
  for (let ci = 0; ci < chunks.length; ci++) {
    await new Promise((r) => setTimeout(r, 800));
    const setting: any = await shopeeGet(conn, partnerKey, token, '/api/v2/ads/get_product_level_campaign_setting_info',
      { campaign_id_list: chunks[ci].join(','), info_type_list: '1' }).catch((e) => ({ error: (e as Error).message }));
    await affPullSave(conn.id, 'shopee.ads_campaign_setting', `c${ci + 1}`, setting);
  }
  for (const off of offsets) {
    const v = wibYmd(off);
    const iso = `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}`;
    const dmy = `${v.slice(6, 8)}-${v.slice(4, 6)}-${v.slice(0, 4)}`;
    await new Promise((r) => setTimeout(r, 800));
    const cpc: any = await shopeeGet(conn, partnerKey, token, '/api/v2/ads/get_all_cpc_ads_hourly_performance', { performance_date: dmy });
    await affPullSave(conn.id, 'shopee.ads_cpc_hourly', iso, { list: Array.isArray(cpc) ? cpc : (cpc?.list ?? []) });
    for (let ci = 0; ci < chunks.length; ci++) {
      const list = chunks[ci].join(',');
      await new Promise((r) => setTimeout(r, 800));
      const daily: any = await shopeeGet(conn, partnerKey, token, '/api/v2/ads/get_product_campaign_daily_performance', { campaign_id_list: list, start_date: dmy, end_date: dmy });
      await affPullSave(conn.id, 'shopee.ads_product_daily', `${iso}:c${ci + 1}`, daily);
      await new Promise((r) => setTimeout(r, 800));
      const hourly: any = await shopeeGet(conn, partnerKey, token, '/api/v2/ads/get_product_campaign_hourly_performance', { campaign_id_list: list, performance_date: dmy });
      await affPullSave(conn.id, 'shopee.ads_product_hourly', `${iso}:c${ci + 1}`, hourly);
    }
  }
  await setState(`shopee_ads:${conn.id}:product_campaigns`, JSON.stringify({ manual: ids.length, chunks: chunks.length, at: new Date().toISOString() }));
}

async function shopeeAdsSync(conn: any): Promise<Record<string, unknown>> {
  const partnerKey = conn.app_secret_vault_name ? await readSecret(conn.app_secret_vault_name) : null;
  if (!partnerKey) throw new Error('Partner Key belum diisi');
  const token = await shopeeAccessToken(conn, partnerKey);
  const ddmmyyyy = (off: number) => { const v = wibYmd(off); return `${v.slice(6, 8)}-${v.slice(4, 6)}-${v.slice(0, 4)}`; };
  const r = await shopeeGet(conn, partnerKey, token, '/api/v2/ads/get_all_cpc_ads_daily_performance', {
    start_date: ddmmyyyy(-30), end_date: ddmmyyyy(-1),
  });
  // Respons berupa array per hari; tanggal dalam format DD-MM-YYYY
  const list: any[] = Array.isArray(r) ? r : (r?.list ?? []);
  const now = new Date().toISOString();
  const rows = list.map((x: any) => {
    const [dd, mm, yyyy] = String(x.date ?? '').split('-');
    return {
      connection_id: conn.id,
      stat_date: yyyy && mm && dd ? `${yyyy}-${mm}-${dd}` : null,
      currency: 'IDR',
      impression: waNum(x.impression), clicks: waNum(x.clicks), ctr: waNum(x.ctr),
      direct_order: waNum(x.direct_order), broad_order: waNum(x.broad_order),
      direct_conversions: waNum(x.direct_conversions), broad_conversions: waNum(x.broad_conversions),
      direct_item_sold: waNum(x.direct_item_sold), broad_item_sold: waNum(x.broad_item_sold),
      direct_gmv: waNum(x.direct_gmv), broad_gmv: waNum(x.broad_gmv),
      expense: waNum(x.expense), cost_per_conversion: waNum(x.cost_per_conversion),
      direct_roas: waNum(x.direct_roas), broad_roas: waNum(x.broad_roas),
      raw: x, synced_at: now,
    };
  }).filter((x: any) => x.stat_date);
  if (rows.length) await upsertLive('shopee_ads_daily', rows, 'connection_id,stat_date');
  // Performa per jam dan per kampanye produk (kemarin dan hari ini). Kegagalan di sini tidak menghentikan data harian.
  try {
    await shopeeAdsHourlyAndProductSync(conn, partnerKey, token, [-1, 0]);
    await setState(`shopee_ads:${conn.id}:hourly_error`, '');
  } catch (e) {
    await setState(`shopee_ads:${conn.id}:hourly_error`, (e as Error).message.slice(0, 400));
  }
  const result = { days: rows.length, expense_total: rows.reduce((a: number, x: any) => a + Number(x.expense ?? 0), 0), finished_at: now };
  await setState(`shopee_ads:${conn.id}:last_sync`, JSON.stringify(result));
  await db.from('marketplace_connections').update({ last_error: null }).eq('id', conn.id);
  return result;
}

async function runShopeeAdsSafe(conn: any, onlyIfDue: boolean): Promise<void> {
  try {
    const next = Number(await getState(`shopee_ads:${conn.id}:next_at`)) || 0;
    if (onlyIfDue && Date.now() < next) return;
    await setState(`shopee_ads:${conn.id}:next_at`, String(Date.now() + SHOPEE_ADS_EVERY_MS));
    await shopeeAdsSync(conn);
  } catch (e) {
    await logSyncFail(conn, 'runShopeeAds', e);
    await db.from('marketplace_connections').update({ last_error: `Ads Shopee: ${(e as Error).message}` }).eq('id', conn.id);
  }
}

// ---------- Performa live tingkat toko per jam (mencakup sesi live affiliate) ----------
// Endpoint performance_per_hour: 24 interval per hari. Dibaca untuk kemarin dan hari ini, tiap jam.
const LIVE_HOURLY_EVERY_MS = 60 * 60 * 1000;
const numOf = (v: any): number | null => (v && typeof v === 'object' ? waNum(v.amount) : waNum(v));
async function liveHourlySync(conn: any, offsets: number[] = [-1, 0]): Promise<Record<string, unknown>> {
  const secret = conn.app_secret_vault_name ? await readSecret(conn.app_secret_vault_name) : null;
  if (!secret) throw new Error('App Secret belum diisi');
  const token = await tiktokAccessToken(conn, secret);
  const now = new Date().toISOString();
  let rows = 0;
  for (const off of offsets) {
    if (offsets.length > 2) await new Promise((r) => setTimeout(r, 800));
    const v = wibYmd(off);
    const date = `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}`;
    const data = await tiktokApi(conn, secret, token, `/analytics/202510/shop/performance/${date}/performance_per_hour`, { currency: 'USD' }, null, 'GET');
    const intervals: any[] = data?.performance?.intervals ?? [];
    const batch = intervals.filter((iv: any) => iv.index !== undefined).map((iv: any) => ({
      connection_id: conn.id,
      stat_date: date,
      hour_index: Number(iv.index),
      currency: iv.gmv?.currency ?? null,
      gmv: numOf(iv.gmv),
      live_attributed_gmv: numOf(iv.live_attributed_gmv),
      product_card_attributed_gmv: numOf(iv.product_card_attributed_gmv),
      video_attributed_gmv: numOf(iv.video_attributed_gmv),
      avg_order_value: numOf(iv.avg_order_value),
      orders_count: waNum(iv.orders_count), sku_orders_count: waNum(iv.sku_orders_count),
      items_sold: waNum(iv.items_sold), customers: waNum(iv.customers), visitors: waNum(iv.visitors),
      unique_clicks: waNum(iv.unique_clicks), product_clicks: waNum(iv.product_clicks),
      product_impressions: waNum(iv.product_impressions), unique_product_impressions: waNum(iv.unique_product_impressions),
      raw: iv, synced_at: now,
    }));
    if (batch.length) { await upsertLive('tiktok_live_hourly', batch, 'connection_id,stat_date,hour_index'); rows += batch.length; }
  }
  const result = { rows, finished_at: now };
  await setState(`live:${conn.id}:hourly_last`, JSON.stringify(result));
  return result;
}

async function liveHourlySafe(conn: any): Promise<void> {
  // Isi awal: 28 hari sebelum kemarin (sekali; diulang bila gagal)
  const bfKey = `live:${conn.id}:hourly_backfill:v1`;
  try {
    if (!(await getState(bfKey))) {
      await setState(bfKey, 'running');
      const offs = Array.from({ length: 28 }, (_, i) => -(i + 2));
      await liveHourlySync(conn, offs);
      await setState(bfKey, 'done');
      return;
    }
  } catch (e) {
    await setState(bfKey, '');
    await setState(`live:${conn.id}:hourly_backfill_error`, (e as Error).message.slice(0, 400));
    return;
  }
  try {
    const next = Number(await getState(`live:${conn.id}:hourly_next_at`)) || 0;
    if (Date.now() < next) return;
    await setState(`live:${conn.id}:hourly_next_at`, String(Date.now() + LIVE_HOURLY_EVERY_MS));
    await liveHourlySync(conn);
  } catch (e) {
    await logSyncFail(conn, 'liveHourly', e);
    await setState(`live:${conn.id}:hourly_last`, JSON.stringify({ error: (e as Error).message, finished_at: new Date().toISOString() }));
  }
}

// ---------- Probe endpoint baca affiliate (sekali per koneksi) ----------
// Memanggil setiap endpoint GET dari backlog tanpa parameter untuk melihat: berhasil, butuh parameter, atau ditolak izin.
// Hasil disimpan di sync_state (affprobe:{id}). Dijalankan sekali; tahap berikutnya memakai hasil ini.
const SHOPEE_AFF_READ = [
  '/api/v2/ams/get_recommended_affiliate_list', '/api/v2/ams/get_managed_affiliate_list', '/api/v2/ams/query_affiliate_list',
  '/api/v2/ams/get_targeted_campaign_list', '/api/v2/ams/get_targeted_campaign_settings', '/api/v2/ams/get_performance_data_update_time',
  '/api/v2/ams/get_shop_performance', '/api/v2/ams/get_product_performance', '/api/v2/ams/get_content_performance',
  '/api/v2/ams/get_campaign_key_metrics_performance', '/api/v2/ams/get_open_campaign_performance', '/api/v2/ams/get_targeted_campaign_performance',
  '/api/v2/ams/get_conversion_report', '/api/v2/ams/get_validation_list', '/api/v2/ams/get_validation_report',
  '/api/v2/ams/get_open_campaign_added_product', '/api/v2/ams/get_open_campaign_not_added_product', '/api/v2/ams/get_auto_add_new_product_toggle_status',
  '/api/v2/ams/get_open_campaign_batch_task_result', '/api/v2/ams/get_optimization_suggestion_product', '/api/v2/ams/batch_get_products_suggested_rate',
  '/api/v2/ams/get_shop_suggested_rate', '/api/v2/ams/get_targeted_campaign_addable_product_list',
];
const TIKTOK_AFF_READ = [
  '/affiliate_creator/202508/profiles', '/affiliate_creator/202405/showcases/products', '/affiliate_creator/202412/samples/labels',
  '/affiliate_creator/202509/shop_products', '/affiliate_creator/202606/toko_product_mappers', '/affiliate_partner/202405/campaigns',
  '/affiliate_seller/202409/open_collaboration_settings', '/affiliate_seller/202410/open_collaborations/sample_rules',
  '/affiliate_seller/202508/open_collaborations/creator_content_details', '/affiliate_seller/202412/conversations',
  '/affiliate_seller/202412/conversations/messages/list/newest', '/affiliate_seller/202603/compass/offline_tasks',
  '/affiliate_seller/202608/conversations/group_counts', '/affiliate_seller/202607/creator_outreach/quota', '/affiliate_seller/202611/partner_campaigns',
];

async function affiliateApiProbe(conn: any): Promise<void> {
  const key = `affprobe:${conn.id}`;
  try {
    // Sudah selesai: lewati. Belum selesai: lanjutkan dari hasil yang sudah tersimpan.
    const prev: any = JSON.parse((await getState(key)) || 'null') ?? {};
    if (prev.finished_at) return;
    const results: any[] = prev.results ?? [];
    const doneSet = new Set(results.map((x) => x.path));
    const secret = conn.app_secret_vault_name ? await readSecret(conn.app_secret_vault_name) : null;
    if (!secret) return;
    const paths = (conn.marketplace === 'shopee' ? SHOPEE_AFF_READ : TIKTOK_AFF_READ).filter((x) => !doneSet.has(x));
    if (!paths.length) { await setState(key, JSON.stringify({ marketplace: conn.marketplace, finished_at: new Date().toISOString(), ok: results.filter((x) => x.ok).length, total: results.length, results })); return; }
    const token = conn.marketplace === 'shopee' ? await shopeeAccessToken(conn, secret) : await tiktokAccessToken(conn, secret);
    for (const path of paths) {
      await new Promise((r) => setTimeout(r, 800));
      try {
        const d: any = conn.marketplace === 'shopee'
          ? await shopeeGet(conn, secret, token, path, {})
          : await tiktokApi(conn, secret, token, path, {}, null, 'GET');
        const raw = JSON.stringify(d ?? {});
        results.push({ path, ok: true, keys: Object.keys(d ?? {}), bytes: raw.length, head: raw.slice(0, 800) });
      } catch (e) {
        results.push({ path, ok: false, error: (e as Error).message.slice(0, 300) });
      }
      await setState(key, JSON.stringify({ marketplace: conn.marketplace, partial: true, results }));
    }
    await setState(key, JSON.stringify({ marketplace: conn.marketplace, finished_at: new Date().toISOString(), ok: results.filter((x) => x.ok).length, total: results.length, results }));
  } catch (e) {
    await setState(key, JSON.stringify({ error: (e as Error).message, finished_at: new Date().toISOString() }));
  }
}

// ---------- Probe 2: mencoba beberapa kombinasi parameter per endpoint affiliate ----------
// Dicatat sebagai affprobe2:{id}. Kombinasi pertama yang berhasil dipakai sebagai acuan tahap tarik data.
async function affiliateApiProbe2(conn: any): Promise<void> {
  const key = `affprobe2:${conn.id}`;
  try {
    const prev: any = JSON.parse((await getState(key)) || 'null') ?? {};
    if (prev.finished_at) return;
    const results: any[] = prev.results ?? [];
    const doneSet = new Set(results.map((x) => x.path));
    const secret = conn.app_secret_vault_name ? await readSecret(conn.app_secret_vault_name) : null;
    if (!secret) return;
    const paths = (conn.marketplace === 'shopee' ? SHOPEE_AFF_READ : TIKTOK_AFF_READ).filter((x) => !doneSet.has(x));
    const ymd = (off: number) => wibYmd(off);
    const shopeeVariants = (): Record<string, unknown>[] => [
      { page_no: 1, page_size: 20, period_type: 'Last30d', start_date: ymd(-30), end_date: ymd(-1), order_type: 'ConfirmedOrder', channel: 'AllChannel' },
      { page_no: 1, page_size: 20, period_type: 'Last30d', start_date: ymd(-30), end_date: ymd(-1) },
      { page_no: 1, page_size: 20 },
      { period_type: 'Last30d', start_date: ymd(-30), end_date: ymd(-1), validation_month: ymd(-1).slice(0, 6), campaign_id: 0 },
    ];
    const tiktokVariants = (): Record<string, unknown>[] => [
      { page_size: '20' },
      {},
    ];
    const token = conn.marketplace === 'shopee' ? await shopeeAccessToken(conn, secret) : await tiktokAccessToken(conn, secret);
    for (const path of paths) {
      const variants = conn.marketplace === 'shopee' ? shopeeVariants() : tiktokVariants();
      let rec: any = { path, ok: false, tried: [] as string[] };
      for (const v of variants) {
        await new Promise((r) => setTimeout(r, 800));
        try {
          const d: any = conn.marketplace === 'shopee'
            ? await shopeeGet(conn, secret, token, path, v as any)
            : await tiktokApi({ ...conn, shop_cipher: path.startsWith('/affiliate_seller') ? conn.shop_cipher : null }, secret, token, path, Object.fromEntries(Object.entries(v).map(([k, x]) => [k, String(x)])), null, 'GET');
          const raw = JSON.stringify(d ?? {});
          rec = { path, ok: true, params: v, keys: Object.keys(d ?? {}), bytes: raw.length, head: raw.slice(0, 1200) };
          break;
        } catch (e) {
          rec.tried.push(`${JSON.stringify(v).slice(0, 120)} -> ${(e as Error).message.slice(0, 160)}`);
        }
      }
      results.push(rec);
      await setState(key, JSON.stringify({ marketplace: conn.marketplace, partial: true, results }));
    }
    await setState(key, JSON.stringify({ marketplace: conn.marketplace, finished_at: new Date().toISOString(), ok: results.filter((x) => x.ok).length, total: results.length, results }));
  } catch (e) {
    await setState(key, JSON.stringify({ error: (e as Error).message, finished_at: new Date().toISOString() }));
  }
}

// ---------- Tarik data endpoint affiliate yang berhasil (disimpan ke affiliate_api_data) ----------
// Tugas dijalankan berurutan dengan batas waktu per run; progres disimpan (affpull:{id}:idx) dan dilanjutkan di menit berikutnya.
const AFF_PULL_EVERY_MS = 60 * 60 * 1000;
const AFF_RUN_BUDGET_MS = 100000;

type AffTask = { api: string; itemKey: string; run: () => Promise<any> };

async function affPullSave(connId: string, api: string, itemKey: string, payload: any): Promise<void> {
  // Jumlah record dihitung sekali saat disimpan, supaya ringkasan tidak perlu membaca payload
  const arr = Object.values(payload ?? {}).find((v: any) => Array.isArray(v)) as any[] | undefined;
  await upsertLive('affiliate_api_data', [{ connection_id: connId, api, item_key: itemKey, payload, records: arr ? arr.length : 0, fetched_at: new Date().toISOString() }], 'connection_id,api,item_key');
}

// Ambil daftar tersimpan (semua halaman) dari affiliate_api_data untuk satu api.
async function affStored(connId: string, api: string): Promise<any[]> {
  const { data } = await db.from('affiliate_api_data').select('payload').eq('connection_id', connId).eq('api', api);
  return (data ?? []).map((r: any) => r.payload).filter(Boolean);
}

async function affiliateApiPull(conn: any): Promise<void> {
  const idxKey = `affpull:${conn.id}:idx`;
  const nextKey = `affpull:${conn.id}:next_at`;
  try {
    const next = Number(await getState(nextKey)) || 0;
    const idx0 = Number(await getState(idxKey)) || 0;
    if (idx0 === 0 && Date.now() < next) return;
    const secret = conn.app_secret_vault_name ? await readSecret(conn.app_secret_vault_name) : null;
    if (!secret) return;
    const sh = conn.marketplace === 'shopee';
    const stage = (name: string) => setState(`affpull:${conn.id}:stage`, JSON.stringify({ stage: name, at: new Date().toISOString() }));
    await stage('token');
    const token = sh ? await shopeeAccessToken(conn, secret) : await tiktokAccessToken(conn, secret);
    await stage('build');
    const call = async (path: string, params: Record<string, any>) => {
      await new Promise((r) => setTimeout(r, 800));
      if (sh) return shopeeGet(conn, secret, token, path, params);
      return tiktokApi(conn, secret, token, path, Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])), null, 'GET');
    };
    const sp = () => ({ channel: 'AllChannel', order_type: 'ConfirmedOrder', period_type: 'Last30d', start_date: wibYmd(-30), end_date: wibYmd(-1) });
    const tasks: AffTask[] = [];
    const shopeePaged = (api: string, path: string, listKey: string, extra: Record<string, any> = {}) => {
      for (let page = 1; page <= 10; page++) {
        tasks.push({ api, itemKey: `p${page}`, run: async () => {
          const d = await call(path, { ...sp(), ...extra, page_no: page, page_size: 50 });
          const n = (d[listKey] ?? []).length;
          return { d, stop: n < 50 };
        } });
      }
    };
    if (sh) {
      // Daftar affiliate, kampanye, produk kampanye open (berhalaman)
      for (let page = 1; page <= 10; page++) tasks.push({ api: 'shopee.recommended_affiliates', itemKey: `d${todayDash()}:p${page}`, run: async () => { const d = await call('/api/v2/ams/get_recommended_affiliate_list', { ...sp(), page_no: page, page_size: 50 }); return { d, stop: (d.affiliate_list ?? []).length < 50 }; } });
      for (let page = 1; page <= 10; page++) tasks.push({ api: 'shopee.managed_affiliates', itemKey: `p${page}`, run: async () => { const d = await call('/api/v2/ams/get_managed_affiliate_list', { ...sp(), page_no: page, page_size: 50 }); return { d, stop: (d.affiliate_list ?? []).length < 50 }; } });
      for (let page = 1; page <= 10; page++) tasks.push({ api: 'shopee.targeted_campaigns', itemKey: `p${page}`, run: async () => { const d = await call('/api/v2/ams/get_targeted_campaign_list', { ...sp(), page_no: page, page_size: 50 }); return { d, stop: (d.campaign_list ?? []).length < 50 }; } });
      for (let page = 1; page <= 10; page++) tasks.push({ api: 'shopee.open_campaign_added_products', itemKey: `p${page}`, run: async () => { const d = await call('/api/v2/ams/get_open_campaign_added_product', { ...sp(), page_no: page, page_size: 50 }); return { d, stop: !d.has_more }; } });
      for (let page = 1; page <= 10; page++) tasks.push({ api: 'shopee.open_campaign_not_added_products', itemKey: `p${page}`, run: async () => { const d = await call('/api/v2/ams/get_open_campaign_not_added_product', { ...sp(), page_no: page, page_size: 50 }); return { d, stop: !d.has_more }; } });
      tasks.push({ api: 'shopee.shop_performance', itemKey: 'all', run: async () => ({ d: await call('/api/v2/ams/get_shop_performance', sp()) }) });
      for (const [api, path] of [['shopee.product_performance', '/api/v2/ams/get_product_performance'], ['shopee.content_performance', '/api/v2/ams/get_content_performance'], ['shopee.campaign_key_metrics', '/api/v2/ams/get_campaign_key_metrics_performance'], ['shopee.open_campaign_performance', '/api/v2/ams/get_open_campaign_performance'], ['shopee.targeted_campaign_performance', '/api/v2/ams/get_targeted_campaign_performance']] as const) {
        for (let page = 1; page <= 10; page++) tasks.push({ api, itemKey: `p${page}`, run: async () => { const d = await call(path, { ...sp(), page_no: page, page_size: 20 }); return { d, stop: !d.has_more }; } });
      }
      tasks.push({ api: 'shopee.validation_list', itemKey: `d${todayDash()}`, run: async () => ({ d: await call('/api/v2/ams/get_validation_list', sp()) }) });
      for (const m of [wibYmd(-1).slice(0, 6), wibYmd(-31).slice(0, 6)]) tasks.push({ api: 'shopee.validation_report', itemKey: m, run: async () => ({ d: await call('/api/v2/ams/get_validation_report', { validation_month: m }) }) });
      tasks.push({ api: 'shopee.auto_add_toggle', itemKey: 'all', run: async () => ({ d: await call('/api/v2/ams/get_auto_add_new_product_toggle_status', sp()) }) });
      tasks.push({ api: 'shopee.shop_suggested_rate', itemKey: `d${todayDash()}`, run: async () => ({ d: await call('/api/v2/ams/get_shop_suggested_rate', {}) }) });
      // Detail per kampanye targeted (dari daftar yang sudah tersimpan)
      for (const page of await affStored(conn.id, 'shopee.targeted_campaigns')) {
        for (const c of page.campaign_list ?? []) {
          const id = c.campaign_id ?? c.id;
          if (id) tasks.push({ api: 'shopee.targeted_campaign_settings', itemKey: String(id), run: async () => ({ d: await call('/api/v2/ams/get_targeted_campaign_settings', { campaign_id: id }) }) });
        }
      }
    } else {
      const pagedTt = (api: string, path: string, extra: Record<string, any> = {}, maxPages = 10) => {
        let cursor = ''; // token halaman berikutnya; tugas dijalankan berurutan
        for (let page = 1; page <= maxPages; page++) tasks.push({ api, itemKey: `p${page}`, run: async () => {
          const d = await call(path, { page_size: 20, ...extra, ...(cursor ? { page_token: cursor } : {}) });
          cursor = d.next_page_token ?? '';
          return { d, stop: !cursor };
        } });
      };
      // Uji kampanye yang sudah didaftarkan toko (Co-Funded Voucher), dijalankan paling awal
      const TEST_CAMPAIGN = '1731289766265128136';
      tasks.push({ api: 'tt.test_campaign_detail', itemKey: TEST_CAMPAIGN, run: async () => ({ d: await call(`/affiliate_seller/202611/partner_campaigns/${TEST_CAMPAIGN}`, {}) }) });
      tasks.push({ api: 'tt.test_campaign_products', itemKey: TEST_CAMPAIGN, run: async () => ({ d: await call(`/affiliate_seller/202611/partner_campaigns/${TEST_CAMPAIGN}/products`, { page_size: 20, product_search_key: 'SEARCH_BY_PRODUCT_NAME', product_status: 'ONGOING' }) }) });
      tasks.push({ api: 'tt.test_campaign_candidate_products', itemKey: TEST_CAMPAIGN, run: async () => ({ d: await call(`/affiliate_seller/202611/partner_campaigns/${TEST_CAMPAIGN}/candidate_products`, { page_size: 20, product_search_key: 'SEARCH_BY_PRODUCT_NAME' }) }) });
      tasks.push({ api: 'tt.open_collaboration_settings', itemKey: 'all', run: async () => ({ d: await call('/affiliate_seller/202409/open_collaboration_settings', {}) }) });
      pagedTt('tt.conversations', '/affiliate_seller/202412/conversations', {}, 50);
      tasks.push({ api: 'tt.newest_messages', itemKey: 'all', run: async () => ({ d: await call('/affiliate_seller/202412/conversations/messages/list/newest', { page_size: 20 }) }) });
      tasks.push({ api: 'tt.conversation_group_counts', itemKey: 'all', run: async () => ({ d: await call('/affiliate_seller/202608/conversations/group_counts', { page_size: 20 }) }) });
      tasks.push({ api: 'tt.creator_outreach_quota', itemKey: 'all', run: async () => ({ d: await call('/affiliate_seller/202607/creator_outreach/quota', { page_size: 20 }) }) });
      pagedTt('tt.partner_campaigns', '/affiliate_seller/202611/partner_campaigns', {}, 150);
      // Video toko TikTok: ringkasan dan performa per video (30 hari terakhir)
      // Endpoint performa video membatasi rentang maksimal 30 hari
      const vStart = isoDay(Date.now() - 28 * DAY_MS), vEnd = isoDay(Date.now() + 1 * DAY_MS);
      tasks.push({ api: 'tt.shop_videos_overview', itemKey: 'all', run: async () => ({ d: await call('/analytics/202609/shop_videos/overview_performance', { start_date_ge: vStart, end_date_lt: vEnd, granularity: '1D', currency: 'USD' }) }) });
      // Token halaman berikutnya disimpan di sync_state, supaya halaman lanjutan tetap benar walau run berganti di tengah
      const vCurKey = `affpull:${conn.id}:video_cursor`;
      for (let page = 1; page <= 60; page++) tasks.push({ api: 'tt.shop_videos_performance', itemKey: `p${page}`, run: async () => {
        const cur = page === 1 ? '' : ((await getState(vCurKey)) ?? '');
        const d = await call('/analytics/202605/shop_videos/performance', { start_date_ge: vStart, end_date_lt: vEnd, currency: 'USD', page_size: '50', ...(cur ? { page_token: cur } : {}) });
        const next = d.next_page_token ?? '';
        await setState(vCurKey, next);
        return { d, stop: !next };
      } });
      // Sample rules per produk toko (product ID dari tiktok_products), 20 ID per panggilan
      await stage('products');
      const { data: tp } = await db.from('tiktok_products').select('product_id').eq('connection_id', conn.id).order('product_id');
      await stage('tasks_built');
      const pids = (tp ?? []).map((r: any) => String(r.product_id)).filter(Boolean);
      for (let i = 0; i < pids.length; i += 20) {
        const chunk = pids.slice(i, i + 20);
        tasks.push({ api: 'tt.sample_rules', itemKey: `c${i / 20 + 1}`, run: async () => ({ d: await call('/affiliate_seller/202410/open_collaborations/sample_rules', { product_ids: chunk.join(',') }) }) });
      }
      // Detail per kampanye: 200 pertama saja per siklus (total kampanye bisa ribuan)
      let detailCount = 0;
      for (const page of await affStored(conn.id, 'tt.partner_campaigns')) {
        for (const c of page.campaign_details ?? []) {
          const id = c.campaign_id ?? c.id;
          if (!id || detailCount >= 200) continue;
          detailCount += 1;
          tasks.push({ api: 'tt.partner_campaign', itemKey: String(id), run: async () => ({ d: await call(`/affiliate_seller/202611/partner_campaigns/${id}`, {}) }) });
          tasks.push({ api: 'tt.partner_campaign_products', itemKey: String(id), run: async () => ({ d: await call(`/affiliate_seller/202611/partner_campaigns/${id}/products`, { page_size: 20, product_search_key: 'SEARCH_BY_PRODUCT_NAME', product_status: 'ONGOING' }) }) });
          tasks.push({ api: 'tt.partner_campaign_candidate_products', itemKey: String(id), run: async () => ({ d: await call(`/affiliate_seller/202611/partner_campaigns/${id}/candidate_products`, { page_size: 20, product_search_key: 'SEARCH_BY_PRODUCT_NAME' }) }) });
        }
      }
    }

    // Jalankan tugas dari posisi terakhir sampai batas waktu
    const started = Date.now();
    let idx = idx0;
    const errors: string[] = [];
    while (idx < tasks.length && Date.now() - started < AFF_RUN_BUDGET_MS) {
      const t = tasks[idx];
      try {
        const res = await t.run();
        await affPullSave(conn.id, t.api, t.itemKey, res.d);
        // Halaman berikutnya: lewati sisa halaman bila sudah habis
        if (res.stop) {
          // Halaman sudah habis: lewati sisa halaman untuk api yang sama
          while (idx + 1 < tasks.length && tasks[idx + 1].api === t.api) idx += 1;
        }
      } catch (e) {
        errors.push(`${t.api} ${t.itemKey}: ${(e as Error).message.slice(0, 200)}`);
        // Hasil uji disimpan langsung (tidak hilang saat run berganti)
        if (t.api.startsWith('tt.test_campaign')) await setState(`affpull:test:${t.api}`, JSON.stringify({ ok: false, error: (e as Error).message.slice(0, 600), at: new Date().toISOString() }));
      }
      if (t.api.startsWith('tt.test_campaign') && !errors.some((x) => x.startsWith(t.api))) await setState(`affpull:test:${t.api}`, JSON.stringify({ ok: true, at: new Date().toISOString() }));
      idx += 1;
      await setState(idxKey, String(idx));
    }
    if (idx >= tasks.length) {
      await setState(idxKey, '0');
      await setState(nextKey, String(Date.now() + AFF_PULL_EVERY_MS));
      await setState(`affpull:${conn.id}:last`, JSON.stringify({ tasks: tasks.length, errors: errors.slice(0, 40), finished_at: new Date().toISOString() }));
    } else {
      await setState(`affpull:${conn.id}:last`, JSON.stringify({ partial: true, done: idx, tasks: tasks.length, errors: errors.slice(0, 40), at: new Date().toISOString() }));
    }
  } catch (e) {
    await setState(`affpull:${conn.id}:last`, JSON.stringify({ error: (e as Error).message, at: new Date().toISOString() }));
  }
}

// Uji mandiri kampanye partner yang sudah didaftarkan toko (dijalankan sekali, hasil di sync_state affpull:test:*)
async function testCampaignProbe(conn: any): Promise<void> {
  const TEST_CAMPAIGN = '1731289766265128136';
  const key = `affpull:test:done:${TEST_CAMPAIGN}`;
  try {
    if (await getState(key)) return;
    await setState(key, 'running');
    const secret = conn.app_secret_vault_name ? await readSecret(conn.app_secret_vault_name) : null;
    if (!secret) return;
    const token = await tiktokAccessToken(conn, secret);
    const tests: [string, string, Record<string, string>][] = [
      ['detail', `/affiliate_seller/202611/partner_campaigns/${TEST_CAMPAIGN}`, {}],
      ['products_ALL', `/affiliate_seller/202611/partner_campaigns/${TEST_CAMPAIGN}/products`, { page_size: '20', product_search_key: 'ALL' }],
      ['products_PRODUCT_NAME', `/affiliate_seller/202611/partner_campaigns/${TEST_CAMPAIGN}/products`, { page_size: '20', product_search_key: 'PRODUCT_NAME' }],
      ['products_PRODUCT_ID', `/affiliate_seller/202611/partner_campaigns/${TEST_CAMPAIGN}/products`, { page_size: '20', product_search_key: 'PRODUCT_ID' }],
      ['candidate_ALL', `/affiliate_seller/202611/partner_campaigns/${TEST_CAMPAIGN}/candidate_products`, { page_size: '20', product_search_key: 'ALL' }],
      ['candidate_PRODUCT_NAME', `/affiliate_seller/202611/partner_campaigns/${TEST_CAMPAIGN}/candidate_products`, { page_size: '20', product_search_key: 'PRODUCT_NAME' }],
    ];
    for (const [name, path, q] of tests) {
      try {
        const d: any = await tiktokApi(conn, secret, token, path, q, null, 'GET');
        const raw = JSON.stringify(d ?? {});
        await setState(`affpull:test:${name}`, JSON.stringify({ ok: true, keys: Object.keys(d ?? {}), head: raw.slice(0, 2500), at: new Date().toISOString() }));
        await affPullSave(conn.id, `tt.test_campaign_${name}`, TEST_CAMPAIGN, d);
      } catch (e) {
        await setState(`affpull:test:${name}`, JSON.stringify({ ok: false, error: (e as Error).message.slice(0, 800), at: new Date().toISOString() }));
      }
    }
    await setState(key, 'done');
  } catch (e) {
    await setState(key, '');
    await setState('affpull:test:fatal', (e as Error).message.slice(0, 400));
  }
}

// ---------- Shopee Livestream (otorisasi tingkat user) ----------
// Panduan Livestream: otorisasi lewat open.shopee.com/auth (auth_type=seller), tukar kode dengan v2.public.get_access_token,
// semua API livestream memakai user_id dan tanda tangan user-level.
const SHOPEE_LIVE_AUTH = 'https://open.shopee.com/auth';
const SHOPEE_LIVE_CALLBACK = () => `${PUBLIC_BASE_URL || 'https://integrasi-pusat.vercel.app'}/api/shopee-live/callback`;
const SHOPEE_LIVE_TOKEN_PREFIX = (id: string) => `conn:${id}:ls_`;

async function authorizeShopeeLive(conn: any, h: Record<string, string>, statePrefix = ''): Promise<Response> {
  if (!conn.partner_id || !conn.app_secret_vault_name) return json({ error: 'Partner ID atau Partner Key belum diisi' }, 400, h);
  const state = statePrefix + randomToken(24);
  const { error: stErr } = await db.from('oauth_states').insert({ state, connection_id: conn.id, expires_at: new Date(Date.now() + STATE_TTL_MS).toISOString() });
  if (stErr) return json({ error: 'Gagal membuat state otorisasi' }, 500, h);
  if (conn.status !== 'aktif') await db.from('marketplace_connections').update({ status: 'menunggu_otorisasi', last_error: null }).eq('id', conn.id);
  const url = `${SHOPEE_LIVE_AUTH}?partner_id=${encodeURIComponent(conn.partner_id)}&auth_type=seller&redirect_uri=${encodeURIComponent(SHOPEE_LIVE_CALLBACK())}&response_type=code&state=${state}`;
  return json({ url }, 200, h);
}

async function shopeeLiveCallback(url: URL): Promise<Response> {
  const fail = callbackFail;
  const state = url.searchParams.get('state') ?? '';
  const code = url.searchParams.get('code') ?? '';
  if (!state || !code) return fail('Parameter otorisasi tidak lengkap.');
  const { data: st } = await db.from('oauth_states').select('*').eq('state', state).maybeSingle();
  if (!st) return fail('State otorisasi tidak valid atau sudah dipakai.');
  await db.from('oauth_states').delete().eq('state', state);
  if (new Date(st.expires_at).getTime() < Date.now()) return fail('State sudah kedaluwarsa. Ulangi dari dashboard.');
  const { data: conn } = await db.from('marketplace_connections').select('*').eq('id', st.connection_id).maybeSingle();
  // Otorisasi tingkat akun seller dipakai Livestream dan Shopee Video (keduanya API level user_id)
  if (!conn || !['shopee_live', 'shopee_video'].includes(conn.label) || !conn.app_secret_vault_name) return fail('Koneksi tidak ditemukan.');
  try {
    const partnerKey = await readSecret(conn.app_secret_vault_name);
    if (!partnerKey) throw new Error('Partner Key tidak ditemukan');
    // Coba path panduan dulu; kalau tidak ditemukan (error_not_found), pakai path token v2 yang dipakai toko
    const candidates = ['/api/v2/public/get_access_token', '/api/v2/auth/token/get'];
    let body: any = null;
    const tried: string[] = [];
    for (const path of candidates) {
      const ts = Math.floor(Date.now() / 1000);
      const sign = await hmacHex(partnerKey, `${conn.partner_id}${path}${ts}`);
      const qs = new URLSearchParams({ partner_id: String(conn.partner_id), timestamp: String(ts), sign });
      const res = await fetch(`${SHOPEE_HOSTS[conn.environment]}${path}?${qs}`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, partner_id: Number(conn.partner_id) }), signal: AbortSignal.timeout(20000),
      });
      body = await res.json();
      if (body.access_token) break;
      tried.push(`${path}: ${body.error ?? res.status} ${body.message ?? ''}`.trim());
      if (body.error !== 'error_not_found') break;
    }
    if (!body?.access_token) throw new Error(`Shopee Live token: ${tried.join(' | ') || 'gagal'}`);
    const userId = (body.user_id_list ?? [])[0];
    if (!userId) throw new Error('user_id tidak dikembalikan Shopee');
    await storeSecret(`${SHOPEE_LIVE_TOKEN_PREFIX(conn.id)}access`, body.access_token, 'Access token Shopee Livestream');
    await storeSecret(`${SHOPEE_LIVE_TOKEN_PREFIX(conn.id)}refresh`, body.refresh_token, 'Refresh token Shopee Livestream');
    await setState(`shopee_live:${conn.id}:user_id`, String(userId));
    await setState(`shopee_live:${conn.id}:shop_ids`, JSON.stringify(body.shop_id_list ?? []));
    await setState(`shopee_live:${conn.id}:expires_at`, String(Date.now() + Number(body.expire_in ?? 14400) * 1000));
    // Koneksi Video tetap menyimpan shop_id toko; hanya koneksi Livestream yang memakai kolom ini untuk user_id
    await db.from('marketplace_connections').update(conn.label === 'shopee_video'
      ? { status: 'aktif', last_error: null, token_expires_at: new Date(Date.now() + Number(body.expire_in ?? 14400) * 1000).toISOString() }
      : { status: 'aktif', last_error: null, shop_id: String(userId) }).eq('id', conn.id);
  } catch (e) {
    const msg = (e as Error).message ?? 'Gagal';
    await db.from('marketplace_connections').update({ status: 'error', last_error: msg }).eq('id', conn.id);
    return fail(msg, 502);
  }
  if (PUBLIC_BASE_URL) return Response.redirect(PUBLIC_BASE_URL + (state.startsWith('n_') ? '/settings?connected=' : '/settings?connected=') + conn.id, 302);
  return htmlPage('Livestream terhubung', 'Otorisasi Shopee Livestream berhasil. Anda bisa menutup halaman ini.');
}

// Token akses livestream: pakai yang masih berlaku, atau perbarui dengan refresh token (berlaku 30 hari)
async function shopeeLiveToken(conn: any, partnerKey: string): Promise<{ token: string; userId: number }> {
  const userId = Number(await getState(`shopee_live:${conn.id}:user_id`));
  if (!userId) throw new Error('Otorisasi Livestream belum dilakukan');
  const expires = Number(await getState(`shopee_live:${conn.id}:expires_at`)) || 0;
  const access = await readSecret(`${SHOPEE_LIVE_TOKEN_PREFIX(conn.id)}access`);
  if (access && Date.now() < expires - 5 * 60 * 1000) return { token: access, userId };
  const refresh = await readSecret(`${SHOPEE_LIVE_TOKEN_PREFIX(conn.id)}refresh`);
  if (!refresh) throw new Error('Refresh token Livestream tidak ada. Otorisasi ulang.');
  let body: any = null;
  const tried: string[] = [];
  for (const path of ['/api/v2/public/refresh_access_token', '/api/v2/auth/access_token/get']) {
    const ts = Math.floor(Date.now() / 1000);
    const sign = await hmacHex(partnerKey, `${conn.partner_id}${path}${ts}`);
    const qs = new URLSearchParams({ partner_id: String(conn.partner_id), timestamp: String(ts), sign });
    const res = await fetch(`${SHOPEE_HOSTS[conn.environment]}${path}?${qs}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ refresh_token: refresh, partner_id: Number(conn.partner_id), user_id: userId }), signal: AbortSignal.timeout(20000),
    });
    body = await res.json();
    if (body.access_token) break;
    tried.push(`${path}: ${body.error ?? res.status} ${body.message ?? ''}`.trim());
    if (body.error !== 'error_not_found') break;
  }
  if (!body?.access_token) throw new Error(`Shopee Live refresh: ${tried.join(' | ') || 'gagal'}`);
  await storeSecret(`${SHOPEE_LIVE_TOKEN_PREFIX(conn.id)}access`, body.access_token, 'Access token Shopee Livestream');
  await storeSecret(`${SHOPEE_LIVE_TOKEN_PREFIX(conn.id)}refresh`, body.refresh_token, 'Refresh token Shopee Livestream');
  const expAt = Date.now() + Number(body.expire_in ?? 14400) * 1000;
  await setState(`shopee_live:${conn.id}:expires_at`, String(expAt));
  // Kolom token_expires_at di koneksi ikut diperbarui, supaya /connections menampilkan masa berlaku yang benar
  await db.from('marketplace_connections').update({ token_expires_at: new Date(expAt).toISOString() }).eq('id', conn.id);
  return { token: body.access_token, userId };
}

// Panggilan API livestream (user-level): sign = partner_id + path + timestamp + access_token + user_id
async function shopeeLiveGet(conn: any, partnerKey: string, token: string, userId: number, path: string, params: Record<string, string | number> = {}): Promise<any> {
  const ts = Math.floor(Date.now() / 1000);
  const sign = await hmacHex(partnerKey, `${conn.partner_id}${path}${ts}${token}${userId}`);
  const qs = new URLSearchParams({ partner_id: String(conn.partner_id), timestamp: String(ts), access_token: token, user_id: String(userId), sign });
  for (const [k, v] of Object.entries(params)) qs.set(k, String(v));
  const res = await fetch(`${SHOPEE_HOSTS[conn.environment]}${path}?${qs}`, { signal: AbortSignal.timeout(20000) });
  const body: any = await res.json();
  rawLog('shopee', conn.id, path, params, res.status, body);
  if (!res.ok || body.error) throw new Error(`Shopee ${path}: ${body.error ?? res.status} ${body.message ?? ''}`.trim());
  return body.response ?? body;
}


// ---------- Shopee Video (app shopee_video): API level akun seller (sign dengan user_id, seperti livestream) ----------
// Token: bila koneksi pernah diotorisasi lewat alur seller (auth_type=seller), pakai token seller-nya.
// Bila belum, pakai token toko + user_id akun seller pemilik toko (dari respons token, atau dari koneksi Livestream
// yang daftar tokonya memuat toko ini).
async function shopeeVideoAuth(conn: any, partnerKey: string): Promise<{ token: string; userId: number; mode: 'seller' | 'shop' }> {
  if (await getState(`shopee_live:${conn.id}:user_id`)) {
    const t = await shopeeLiveToken(conn, partnerKey);
    return { ...t, mode: 'seller' };
  }
  let uid = Number(await getState(`shopee:user_id:${conn.id}`)) || 0;
  if (!uid && conn.shop_id) {
    const { data: lives } = await db.from('marketplace_connections').select('id').eq('marketplace', 'shopee').eq('label', 'shopee_live');
    for (const l of lives ?? []) {
      const ids = JSON.parse((await getState(`shopee_live:${l.id}:shop_ids`)) ?? '[]') as number[];
      if (ids.map(String).includes(String(conn.shop_id))) { uid = Number(await getState(`shopee_live:${l.id}:user_id`)) || 0; if (uid) break; }
    }
  }
  if (!uid) throw new Error('user_id akun seller untuk Shopee Video tidak ditemukan. Otorisasi ulang koneksi Video.');
  const token = await shopeeAccessToken(conn, partnerKey);
  return { token, userId: uid, mode: 'shop' };
}

// Sinkronisasi Shopee Video (koneksi shopee_video), tiap jam. Semua hasil disimpan mentah di affiliate_api_data
// (api shopee.video_*); harian per video dinormalisasi ke video_metrics_daily oleh video_normalize().
// Data Shopee Video tertunda minimal 1 hari, jadi end_date selalu kemarin (WIB).
const SV_EVERY_MS = 60 * 60 * 1000;
const SV_BUDGET_MS = 110000;
const svDay = (offset: number) => new Date(Date.now() + 7 * 3600 * 1000 - offset * 86400 * 1000).toISOString().slice(0, 10);

async function shopeeVideoPull(conn: any): Promise<Record<string, unknown>> {
  const started = Date.now();
  const left = () => SV_BUDGET_MS - (Date.now() - started);
  const key = conn.app_secret_vault_name ? await readSecret(conn.app_secret_vault_name) : null;
  if (!key) throw new Error('Partner Key belum diisi');
  const auth = await shopeeVideoAuth(conn, key);
  const get = (path: string, params: Record<string, string | number>) => shopeeLiveGet(conn, key, auth.token, auth.userId, `/api/v2/video/${path}`, params);
  const end = svDay(1);
  const out: Record<string, unknown> = { auth_mode: auth.mode, end_date: end };
  const pages = async (path: string, params: Record<string, string | number>, max: number) => {
    const all: any[] = [];
    for (let page = 1; page <= max && left() > 15000; page++) {
      const r = await get(path, { ...params, page_no: page, page_size: 20 });
      all.push(...(r?.list ?? []));
      if (!r?.has_more) break;
    }
    return all;
  };

  // 1) Tingkat toko
  for (const period of ['Last7d', 'Last30d']) {
    const ov = await get('get_overview_performance', { period_type: period, end_date: end });
    await affPullSave(conn.id, 'shopee.video_overview', period, { period, end_date: end, ...ov });
  }
  await affPullSave(conn.id, 'shopee.video_trend', 'Last30d', { period: 'Last30d', end_date: end, ...(await get('get_metric_trend', { period_type: 'Last30d', end_date: end })) });
  await affPullSave(conn.id, 'shopee.video_demo', 'Last30d', { period: 'Last30d', end_date: end, ...(await get('get_user_demographics', { period_type: 'Last30d', end_date: end })) });
  const perf = await pages('get_video_performance_list', { period_type: 'Last30d', end_date: end, order_by: 'Views', sort: 'desc' }, 10);
  await affPullSave(conn.id, 'shopee.video_perf', 'Last30d', { period: 'Last30d', end_date: end, videos: perf });
  const prods = await pages('get_prodcut_performance_list', { period_type: 'Last30d', end_date: end, order_by: 'PlacedSales', sort: 'desc' }, 5);
  await affPullSave(conn.id, 'shopee.video_products', 'Last30d', { period: 'Last30d', end_date: end, products: prods });
  const latest = await pages('get_video_list', { list_type: 2 }, 3);
  await affPullSave(conn.id, 'shopee.video_list', 'latest', { videos: latest, total_count: null });
  out.videos_30d = perf.length; out.products_30d = prods.length;

  // 2) Video yang DIPOSTING per hari (period_type=Day mengembalikan video yang diposting pada tanggal itu, bukan
  //    performa harian semua video). Dua hari terakhir diperbarui; arsip 60 hari sudah terisi sekali.
  for (const off of [1, 2]) {
    if (left() < 20000) break;
    const d = svDay(off);
    const vids = await pages('get_video_performance_list', { period_type: 'Day', end_date: d, order_by: 'Views', sort: 'desc' }, 15);
    await affPullSave(conn.id, 'shopee.video_day', d, { day: d, videos: vids });
  }

  // 3) Detail + tren HARIAN per video untuk semua video yang punya performa 30 hari, bergilir selama waktu cukup.
  //    Tren per metrik (get_video_detail_metric_trend) adalah sumber angka harian per video → video_metrics_daily.
  const top = perf;
  let cur = Number(await getState(`shopee_video:${conn.id}:detail_idx`)) || 0;
  let done = 0;
  while (top.length && done < top.length && left() > 15000) {
    const v = top[cur % top.length]; cur++; done++;
    const pid = String(v.post_id);
    const [dperf, dprod, aud] = await Promise.all([
      get('get_video_detail_performance', { post_id: pid, period_type: 'Last30d', end_date: end }).catch(() => null),
      get('get_video_detail_product_performance', { post_id: pid, period_type: 'Last30d', end_date: end, page_no: 1, page_size: 20 }).catch(() => null),
      get('get_video_detail_audience_distribution', { post_id: pid }).catch(() => null),
    ]);
    const METRICS = ['Views', 'Likes', 'Comments', 'Shares', 'PlacedSales', 'PlacedOrders', 'SoldItems', 'ProductClicks'];
    const series = await Promise.all(METRICS.map((m) => get('get_video_detail_metric_trend', { post_id: pid, period_type: 'Last30d', end_date: end, metric_name: m }).catch(() => null)));
    const trend: Record<string, unknown> = Object.fromEntries(METRICS.map((m, i) => [m, series[i]?.metric_trend ?? null]));
    await affPullSave(conn.id, 'shopee.video_detail', pid, { post_id: pid, end_date: end, performance: dperf, products: dprod?.list ?? [], audience: aud?.response === null ? null : aud, trend });
  }
  await setState(`shopee_video:${conn.id}:detail_idx`, String(cur));
  out.details = done;
  out.finished_at = new Date().toISOString();
  await setState(`shopee_video:${conn.id}:last_sync`, JSON.stringify(out));
  await db.from('marketplace_connections').update({ last_error: null }).eq('id', conn.id);
  return out;
}

async function shopeeVideoSafe(conn: any): Promise<void> {
  try {
    const next = Number(await getState(`shopee_video:${conn.id}:next_at`)) || 0;
    if (Date.now() < next) return;
    await setState(`shopee_video:${conn.id}:next_at`, String(Date.now() + SV_EVERY_MS));
    await shopeeVideoPull(conn);
  } catch (e) {
    await logSyncFail(conn, 'shopeeVideo', e);
    const msg = (e as Error).message;
    const hint = /invalid_acc?e+ss?_token/.test(msg) ? ' Klik Otorisasi pada koneksi Video untuk menghubungkan ulang dengan akun seller.' : '';
    await db.from('marketplace_connections').update({ last_error: `Shopee Video: ${msg}${hint}` }).eq('id', conn.id);
  }
}

// Panggilan API livestream dengan metode POST (sesuai dokumen Shopee): parameter sesi di body JSON
async function shopeeLivePost(conn: any, partnerKey: string, token: string, userId: number, path: string, body: Record<string, any> = {}): Promise<any> {
  const ts = Math.floor(Date.now() / 1000);
  const sign = await hmacHex(partnerKey, `${conn.partner_id}${path}${ts}${token}${userId}`);
  const qs = new URLSearchParams({ partner_id: String(conn.partner_id), timestamp: String(ts), access_token: token, user_id: String(userId), sign });
  const res = await fetch(`${SHOPEE_HOSTS[conn.environment]}${path}?${qs}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(20000) });
  const text = await res.text();
  let b: any;
  try { b = JSON.parse(text); } catch { rawLog('shopee', conn.id, path, body, res.status, { non_json: text.slice(0, 2000) }); throw new Error(`Shopee ${path}: HTTP ${res.status} respons bukan JSON: ${text.slice(0, 160)}`); }
  rawLog('shopee', conn.id, path, body, res.status, b);
  if (!res.ok || b.error) throw new Error(`Shopee ${path}: ${b.error ?? res.status} ${b.message ?? ''}`.trim());
  return b.response ?? b;
}

// Job per jam: uji koneksi dengan get_item_count dan simpan hasilnya
async function shopeeLiveSync(conn: any): Promise<Record<string, unknown>> {
  const partnerKey = conn.app_secret_vault_name ? await readSecret(conn.app_secret_vault_name) : null;
  if (!partnerKey) throw new Error('Partner Key belum diisi');
  const { token, userId } = await shopeeLiveToken(conn, partnerKey);
  // Uji koneksi cukup dari token yang berhasil diperbarui. get_item_count butuh session_id, jadi tidak dipanggil di sini.
  const result = { user_id: userId, finished_at: new Date().toISOString() };
  await setState(`shopee_live:${conn.id}:last_sync`, JSON.stringify(result));
  await db.from('marketplace_connections').update({ last_error: null }).eq('id', conn.id);
  return result;
}

// Metrik per sesi live: sesi di shopee_live_watch ditarik lewat API livestream.
// Sesi yang belum pernah ditarik diprioritaskan; sesi baru (2 hari terakhir) diperbarui tiap jam.
const LIVE_WATCH_BUDGET_MS = 90000;
// Metrik API hanya ada saat sesi berjalan, jadi sesi yang sedang live ditarik tiap menit (cron tiap menit; ambang 50 detik).
// Nilai terakhir saat sesi masih berjalan tetap tersimpan (nilai null tidak ditulis).
const LIVE_WATCH_STALE_MS = 50 * 1000;
const LIVE_WATCH_RECENT_MS = 12 * 60 * 60 * 1000;

function shopeeLiveTs(v: any): string | null {
  const n = Number(v);
  return n > 0 ? new Date(n * 1000).toISOString() : null;
}

async function shopeeLiveWatchPull(conn: any): Promise<void> {
  const partnerKey = conn.app_secret_vault_name ? await readSecret(conn.app_secret_vault_name) : null;
  if (!partnerKey) return;
  const { token, userId } = await shopeeLiveToken(conn, partnerKey);
  const staleBefore = new Date(Date.now() - LIVE_WATCH_STALE_MS).toISOString();
  const recentAfter = new Date(Date.now() - LIVE_WATCH_RECENT_MS).toISOString();
  const { data: due, error: dueErr } = await db.from('shopee_live_watch')
    .select('session_id, start_time, pull_count')
    .eq('connection_id', conn.id)
    .or(`last_pulled_at.is.null,and(finished_at.is.null,last_pulled_at.lt.${staleBefore},start_time.gte.${recentAfter})`)
    .order('last_pulled_at', { ascending: true, nullsFirst: true })
    .limit(300);
  if (dueErr) throw new Error(`daftar sesi: ${dueErr.message}`);
  const started = Date.now();
  for (const w of due ?? []) {
    if (Date.now() - started > LIVE_WATCH_BUDGET_MS) break;
    const sid = String(w.session_id);
    const now = new Date().toISOString();
    const pulls = (w.pull_count ?? 0) + 1;
    try {
      const detail: any = await shopeeLiveGet(conn, partnerKey, token, userId, '/api/v2/livestream/get_session_detail', { session_id: sid });
      // Status 2 = sesi selesai: detail final disimpan, metrik dan jumlah produk (hanya ada saat live) tidak dipanggil lagi
      const ended = Number(detail?.status) === 2 || Number(detail?.end_time) > 0;
      // Metrik hanya tersedia untuk sesi yang sedang berjalan; sesi yang sudah selesai tetap disimpan detailnya
      let metric: any = null;
      if (!ended) try {
        metric = await shopeeLiveGet(conn, partnerKey, token, userId, '/api/v2/livestream/get_session_metric', { session_id: sid });
      } catch { /* sesi tidak berjalan */ }
      // Kunci push/play RTMP tidak disimpan
      const { stream_url_list: _streams, ...safeDetail } = detail ?? {};
      let itemCount: number | null = null;
      if (!ended) try {
        const ic: any = await shopeeLiveGet(conn, partnerKey, token, userId, '/api/v2/livestream/get_item_count', { session_id: sid });
        itemCount = ic?.item_count ?? null;
      } catch { /* jumlah produk opsional */ }
      const m = metric ?? {};
      const startIso = shopeeLiveTs(safeDetail.start_time);
      const sessionRow: Record<string, unknown> = {
        connection_id: conn.id, session_id: sid, title: safeDetail.title ?? null, status: safeDetail.status ?? null, is_test: safeDetail.is_test ?? null,
        create_time: shopeeLiveTs(safeDetail.create_time), start_time: startIso, end_time: shopeeLiveTs(safeDetail.end_time),
        item_count: itemCount, gmv: m.gmv ?? null, orders: m.orders ?? null, add_to_cart: m.atc ?? null, ctr: m.ctr ?? null, conversion_rate: m.co ?? null,
        views: m.views ?? null, likes: m.likes ?? null, comments: m.comments ?? null, shares: m.shares ?? null,
        ccu: m.ccu ?? null, peak_ccu: m.peak_ccu ?? null,
        // API memberi durasi dalam milidetik; tabel menyimpan dalam detik
        avg_viewing_duration: m.avg_viewing_duration != null ? Math.round(Number(m.avg_viewing_duration) / 1000) : null,
        share_url: safeDetail.share_url ?? null, detail: safeDetail, metrics: m, synced_at: now,
      };
      // Kolom yang kosong tidak ikut ditulis, supaya nilai dari laporan (penjualan, komentar) tidak tertimpa null
      const clean = Object.fromEntries(Object.entries(sessionRow).filter(([k, v]) => v !== null || k === 'connection_id' || k === 'session_id'));
      await upsertLive('shopee_live_sessions', [clean], 'connection_id,session_id');
      await db.from('shopee_live_watch').update({ last_pulled_at: now, pull_count: pulls, last_error: null, start_time: startIso ?? w.start_time, ...(ended ? { finished_at: now } : {}) })
        .eq('connection_id', conn.id).eq('session_id', sid);
    } catch (e) {
      await db.from('shopee_live_watch').update({ last_pulled_at: now, pull_count: pulls, last_error: (e as Error).message.slice(0, 500) })
        .eq('connection_id', conn.id).eq('session_id', sid);
    }
    await new Promise((r) => setTimeout(r, 800));
  }
}

async function shopeeLiveSafe(conn: any): Promise<void> {
  try {
    await shopeeLiveWatchPull(conn);
  } catch (e) {
    await logSyncFail(conn, 'shopeeLive', e);
    await db.from('marketplace_connections').update({ last_error: `Live Shopee metrik: ${(e as Error).message}` }).eq('id', conn.id);
  }
  try {
    const next = Number(await getState(`shopee_live:${conn.id}:next_at`)) || 0;
    if (Date.now() < next) return;
    await setState(`shopee_live:${conn.id}:next_at`, String(Date.now() + 60 * 60 * 1000));
    await shopeeLiveSync(conn);
  } catch (e) {
    await logSyncFail(conn, 'shopeeLive', e);
    await db.from('marketplace_connections').update({ last_error: `Live Shopee: ${(e as Error).message}` }).eq('id', conn.id);
  }
}

// Tambah session ID live (dari admin/agen). Metrik sesi tersebut ditarik otomatis oleh job live.
async function shopeeLiveAddSessions(req: Request, h: Record<string, string>): Promise<Response> {
  const me = await adminFromReq(req);
  if (!me?.full) return json({ error: 'Tidak diizinkan' }, me ? 403 : 401, h);
  const b = await req.json().catch(() => null);
  const cid = typeof b?.connection_id === 'string' ? b.connection_id : '';
  if (!/^[0-9a-f-]{36}$/.test(cid)) return json({ error: 'connection_id tidak valid' }, 400, h);
  const ids: string[] = Array.isArray(b?.session_ids) ? b.session_ids.map((x: unknown) => String(x).trim()) : [];
  const valid = [...new Set(ids.filter((x) => /^\d{1,20}$/.test(x)))];
  if (!valid.length) return json({ error: 'session_ids kosong atau tidak valid' }, 400, h);
  if (valid.length > 500) return json({ error: 'maksimal 500 session per permintaan' }, 400, h);
  try {
    await upsertLive('shopee_live_watch', valid.map((sid) => ({ connection_id: cid, session_id: sid, source: 'manual' })), 'connection_id,session_id');
  } catch (e) {
    return json({ error: `Gagal menyimpan: ${(e as Error).message}` }, 500, h);
  }
  return json({ data: { received: ids.length, accepted: valid.length } }, 200, h);
}

// Uji izin dan parameter tahap 3 (sekali per versi): keuangan dan logistik TikTok (GET dan POST baca).
const FIN_PROBE_VERSION = 'v2';
async function financeLogisticsProbe(conn: any): Promise<void> {
  const doneKey = `probe5:${conn.id}:done:${FIN_PROBE_VERSION}`;
  if (await getState(doneKey)) return;
  await setState(doneKey, 'running');
  const secret = conn.app_secret_vault_name ? await readSecret(conn.app_secret_vault_name) : null;
  if (!secret) { await setState(doneKey, ''); return; }
  const token = await tiktokAccessToken(conn, secret);
  const nowS = Math.floor(Date.now() / 1000);
  const toStr = (o: Record<string, any>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, String(v)]));
  const tests: { name: string; path: string; method: 'GET' | 'POST'; params?: Record<string, any>; body?: any }[] = [
    { name: 'statements_v2', path: '/finance/202309/statements', method: 'GET', params: { page_size: 20, sort_field: 'statement_time', sort_order: 'DESC', statement_time_ge: nowS - 30 * 86400, statement_time_lt: nowS } },
    { name: 'withdrawals_v2', path: '/finance/202309/withdrawals', method: 'GET', params: { page_size: 20, types: 'WITHDRAW', sort_field: 'create_time', sort_order: 'DESC', create_time_ge: nowS - 30 * 86400, create_time_lt: nowS } },
    { name: 'unsettled_v2', path: '/finance/202507/orders/unsettled', method: 'GET', params: { page_size: 20, sort_field: 'order_create_time', sort_order: 'DESC' } },
    { name: 'account_balances_v2', path: '/finance/202609/account_balances', method: 'GET', params: { currency: 'IDR' } },
    { name: 'warehouses', path: '/logistics/202309/warehouses', method: 'GET', params: { page_size: 20 } },
    { name: 'packages_search', path: '/fulfillment/202309/packages/search', method: 'POST', params: { page_size: 20 }, body: {} },
  ];
  for (const t of tests) {
    try {
      const d: any = await tiktokApi(conn, secret, token, t.path, toStr(t.params ?? {}), t.method === 'POST' ? (t.body ?? {}) : null, t.method);
      await setState(`probe5:${conn.id}:${t.name}`, JSON.stringify({ ok: true, path: t.path, keys: Object.keys(d ?? {}), head: JSON.stringify(d ?? {}).slice(0, 1000), at: new Date().toISOString() }));
    } catch (e) {
      await setState(`probe5:${conn.id}:${t.name}`, JSON.stringify({ ok: false, path: t.path, error: (e as Error).message.slice(0, 600), at: new Date().toISOString() }));
    }
    await new Promise((r) => setTimeout(r, 800));
  }
  await setState(doneKey, 'done');
}

// Creator outreach (TikTok affiliate seller): record outreach, paging di body (page_index, page_size). Diulang tiap jam.
const OUTREACH_EVERY_MS = 60 * 60 * 1000;
async function outreachSync(conn: any): Promise<void> {
  const secret = conn.app_secret_vault_name ? await readSecret(conn.app_secret_vault_name) : null;
  if (!secret) throw new Error('App Secret belum diisi');
  const token = await tiktokAccessToken(conn, secret);
  for (let i = 1; i <= 20; i++) {
    const d: any = await tiktokApi(conn, secret, token, '/affiliate_seller/202608/creator_outreach/records/query', {}, { page_index: i, page_size: 50 }, 'POST');
    const list: any[] = d?.data?.connect_list ?? [];
    await affPullSave(conn.id, 'tt.creator_outreach', `d${todayDash()}:p${i}`, { list, total: d?.data?.total ?? null });
    if (list.length < 50) break;
    await new Promise((r) => setTimeout(r, 800));
  }
}

async function outreachSafe(conn: any): Promise<void> {
  try {
    const next = Number(await getState(`outreach:${conn.id}:next_at`)) || 0;
    if (Date.now() < next) return;
    await setState(`outreach:${conn.id}:next_at`, String(Date.now() + OUTREACH_EVERY_MS));
    await outreachSync(conn);
  } catch (e) {
    await logSyncFail(conn, 'outreach', e);
    await setState(`outreach:${conn.id}:last_error`, (e as Error).message.slice(0, 400));
  }
}

// Ringkasan creator outreach: total record dan contoh record (struktur mengikuti respons TikTok)
async function outreachSummary(url: URL, h: Record<string, string>): Promise<Response> {
  const cid = url.searchParams.get('connection_id') ?? '';
  if (!/^[0-9a-f-]{36}$/.test(cid)) return json({ error: 'connection_id tidak valid' }, 400, h);
  try {
    const { data: outRaw, error } = await apiRowsRaw(cid, 'tt.creator_outreach');
    const data = latestDayOnly(outRaw ?? []);
    if (error) throw new Error(error.message);
    const records: any[] = [];
    let total: number | null = null;
    for (const r of data ?? []) {
      if (r.item_key === 'p1' && r.payload?.total !== null && r.payload?.total !== undefined) total = Number(r.payload.total);
      for (const x of (r.payload?.list ?? [])) records.push(x);
    }
    return json({ data: { total: total ?? records.length, records: records.slice(0, 30) } }, 200, h);
  } catch (e) {
    return json({ error: `Gagal membaca creator outreach: ${(e as Error).message}` }, 500, h);
  }
}

// Uji sekali: endpoint livestream Shopee lanjutan untuk sesi terbaru (produk per sesi, komentar, daftar item).
async function liveExtrasProbe(conn: any): Promise<void> {
  const doneKey = 'probe9:' + conn.id + ':done:v5';
  if (await getState(doneKey)) return;
  await setState(doneKey, 'running');
  const partnerKey = conn.app_secret_vault_name ? await readSecret(conn.app_secret_vault_name) : null;
  if (!partnerKey) { await setState(doneKey, ''); return; }
  const { token, userId } = await shopeeLiveToken(conn, partnerKey);
  const { data: latest } = await db.from('shopee_live_sessions').select('session_id, status')
    .eq('connection_id', conn.id).order('start_time', { ascending: false }).limit(1).maybeSingle();
  const sid = String(latest?.session_id ?? '');
  await setState(`probe9:${conn.id}:session`, JSON.stringify({ session_id: sid, status: latest?.status ?? null }));
  const tests: { name: string; path: string; params: Record<string, string | number> }[] = [
    { name: 'session_item_metric_get', path: '/api/v2/livestream/get_session_item_metric', params: { session_id: sid, offset: 0, page_size: 10 } },
    { name: 'latest_comment_get', path: '/api/v2/livestream/get_latest_comment_list', params: { session_id: sid, offset: 0 } },
    { name: 'item_list_offset', path: '/api/v2/livestream/get_item_list', params: { session_id: sid, offset: 0, page_size: 20 } },
  ];
  for (const t of tests) {
    try {
      // Contoh resmi Shopee memakai GET untuk semua endpoint livestream ini; tabel metode di dokumen (POST) tidak sesuai dengan contohnya dan uji POST menghasilkan 404.
      const d: any = await shopeeLiveGet(conn, partnerKey, token, userId, t.path, t.params);
      await setState(`probe9:${conn.id}:${t.name}`, JSON.stringify({ ok: true, keys: Object.keys(d ?? {}), head: JSON.stringify(d ?? {}).slice(0, 600), at: new Date().toISOString() }));
    } catch (e) {
      await setState(`probe9:${conn.id}:${t.name}`, JSON.stringify({ ok: false, error: (e as Error).message.slice(0, 300), at: new Date().toISOString() }));
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  await setState(doneKey, 'done');
}

// Produk Shopee Live paling sering tampil, untuk rentang tanggal sesi (start_time WIB)
async function shopeeLiveItemsSummary(url: URL, h: Record<string, string>): Promise<Response> {
  const cid = url.searchParams.get('connection_id') ?? '';
  const from = url.searchParams.get('from') ?? '';
  const to = url.searchParams.get('to') ?? '';
  if (!/^[0-9a-f-]{36}$/.test(cid) || !/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
    return json({ error: 'parameter tidak valid' }, 400, h);
  }
  const lo = from <= to ? from : to, hi = from <= to ? to : from;
  const range = { from: `${lo}T00:00:00+07:00`, to: `${hi}T23:59:59+07:00` };
  try {
    const inRange = new Set<string>();
    for (let f = 0; ; f += 1000) {
      const { data, error } = await db.from('shopee_live_sessions').select('session_id')
        .eq('connection_id', cid).gte('start_time', range.from).lte('start_time', range.to).range(f, f + 999);
      if (error) throw new Error(error.message);
      for (const r of data ?? []) inRange.add(String(r.session_id));
      if (!data || data.length < 1000) break;
    }
    const products = new Map<string, any>();
    const withItems = new Set<string>();
    for (let f = 0; ; f += 1000) {
      const { data, error } = await db.from('shopee_live_items').select('session_id,item_id,name,image_url,current_price,currency')
        .eq('connection_id', cid).neq('item_id', '-').range(f, f + 999);
      if (error) throw new Error(error.message);
      for (const r of data ?? []) {
        if (!inRange.has(String(r.session_id))) continue;
        withItems.add(String(r.session_id));
        const cur = products.get(r.item_id) ?? { item_id: r.item_id, name: r.name ?? null, image: r.image_url ?? null, price: r.current_price ?? null, currency: r.currency ?? 'IDR', sessions: 0 };
        cur.sessions += 1;
        products.set(r.item_id, cur);
      }
      if (!data || data.length < 1000) break;
    }
    const sessions = withItems.size;
    const list = [...products.values()].sort((a, b) => b.sessions - a.sessions).slice(0, 30);
    return json({ data: { sessions_with_items: sessions, sessions_in_range: inRange.size, products: list } }, 200, h);
  } catch (e) {
    return json({ error: `Gagal membaca produk live: ${(e as Error).message}` }, 500, h);
  }
}

// Daftar produk per sesi Shopee Live (get_item_list), untuk semua sesi di shopee_live_watch.
// Diproses bertahap: sesi yang sudah punya baris di affiliate_api_data dilewati. Batas 60 detik per run.
// Produk per sesi (get_item_list) disimpan per baris ke shopee_live_items. Sesi tanpa produk diberi penanda item_id '-'.
async function liveItemsUpsert(connId: string, sid: string, list: any[]): Promise<void> {
  const now = new Date().toISOString();
  let rows = list.map((it: any) => ({
    connection_id: connId, session_id: sid, item_id: String(it.item_id ?? it.item?.item_id ?? ''),
    name: it.name ?? it.item?.name ?? null, image_url: it.image_url ?? it.item?.image_url ?? null,
    current_price: it.price?.current_price ?? null, original_price: it.price?.original_price ?? null,
    currency: it.price?.currency ?? null, commission_rate: it.affiliate?.commission_rate ?? null,
    payload: it, fetched_at: now,
  })).filter((r: any) => r.item_id);
  if (!rows.length) rows = [{ connection_id: connId, session_id: sid, item_id: '-', name: null, image_url: null, current_price: null, original_price: null, currency: null, commission_rate: null, payload: {}, fetched_at: now }];
  const { error } = await db.from('shopee_live_items').upsert(rows, { onConflict: 'connection_id,session_id,item_id' });
  if (error) throw new Error(error.message);
}

// Metrik per produk dalam sesi (get_session_item_metric) dan komentar terbaru (get_latest_comment_list).
// Hanya berhasil saat sesi sedang live; sesi lain dilewati tanpa menghentikan job.
// Metrik per produk dan komentar tiap 2 menit (ambang 110 detik supaya tidak terlewat satu siklus cron)
const LIVE_METRIC_EVERY_MS = 110 * 1000;
async function liveSessionLiveSafe(conn: any): Promise<void> {
  try {
    const next = Number(await getState(`livem:${conn.id}:next_at`)) || 0;
    if (Date.now() < next) return;
    await setState(`livem:${conn.id}:next_at`, String(Date.now() + LIVE_METRIC_EVERY_MS));
    const partnerKey = conn.app_secret_vault_name ? await readSecret(conn.app_secret_vault_name) : null;
    if (!partnerKey) return;
    const { token, userId } = await shopeeLiveToken(conn, partnerKey);
    const { data: ws } = await db.from('shopee_live_watch').select('session_id,start_time').eq('connection_id', conn.id)
      .gte('start_time', new Date(Date.now() - 12 * 3600 * 1000).toISOString()).is('finished_at', null).limit(20);
    const notes: string[] = [];
    for (const w of ws ?? []) {
      const sid = String(w.session_id);
      try {
        let offset = 0;
        for (let page = 1; page <= 10; page++) {
          const d: any = await shopeeLiveGet(conn, partnerKey, token, userId, '/api/v2/livestream/get_session_item_metric', { session_id: sid, offset, page_size: 50 });
          const now = new Date().toISOString();
          const rows = (d?.list ?? []).map((x: any) => ({ connection_id: conn.id, session_id: sid, item_id: String(x.item?.item_id ?? x.item_id ?? ''), payload: x, fetched_at: now })).filter((r: any) => r.item_id);
          if (rows.length) { const { error } = await db.from('shopee_live_item_metric').upsert(rows, { onConflict: 'connection_id,session_id,item_id' }); if (error) throw new Error(error.message); }
          if (!d?.more) break;
          offset = Number(d?.next_offset ?? offset + 50);
        }
      } catch (e) { notes.push(`metrik ${sid}: ${(e as Error).message.slice(0, 120)}`); }
      try {
        const d: any = await shopeeLiveGet(conn, partnerKey, token, userId, '/api/v2/livestream/get_latest_comment_list', { session_id: sid, offset: 0 });
        const now = new Date().toISOString();
        const rows = (d?.list ?? []).map((c: any, i: number) => ({
          connection_id: conn.id, session_id: sid, comment_id: String(c.comment_id ?? c.id ?? `${c.create_time ?? ''}-${c.user_id ?? ''}-${i}`),
          created_at: c.create_time ? new Date(Number(c.create_time) * 1000).toISOString() : null, payload: c, fetched_at: now,
        }));
        if (rows.length) { const { error } = await db.from('shopee_live_comments').upsert(rows, { onConflict: 'connection_id,session_id,comment_id' }); if (error) throw new Error(error.message); }
      } catch (e) { notes.push(`komentar ${sid}: ${(e as Error).message.slice(0, 120)}`); }
    }
    await setState(`livem:${conn.id}:last_error`, notes.slice(0, 3).join(' | '));
  } catch (e) {
    await logSyncFail(conn, 'liveSessionLive', e);
    await setState(`livem:${conn.id}:last_error`, (e as Error).message.slice(0, 400));
  }
}

async function liveItemsSafe(conn: any): Promise<void> {
  try {
    const partnerKey = conn.app_secret_vault_name ? await readSecret(conn.app_secret_vault_name) : null;
    if (!partnerKey) return;
    const { token, userId } = await shopeeLiveToken(conn, partnerKey);
    const have = new Set<string>();
    for (let from = 0; ; from += 1000) {
      const { data } = await db.from('shopee_live_items').select('session_id').eq('connection_id', conn.id).range(from, from + 999);
      for (const r of data ?? []) have.add(String(r.session_id));
      if (!data || data.length < 1000) break;
    }
    const sids: string[] = [];
    for (let from = 0; ; from += 1000) {
      const { data } = await db.from('shopee_live_watch').select('session_id').eq('connection_id', conn.id).order('start_time', { ascending: false }).range(from, from + 999);
      for (const w of data ?? []) sids.push(String(w.session_id));
      if (!data || data.length < 1000) break;
    }
    const todo = sids.filter((s) => !have.has(s));
    const started = Date.now();
    let saved = 0;
    for (const sid of todo) {
      if (Date.now() - started > 60000) break;
      try {
        let list: any[] = [];
        let offset = 0;
        for (let page = 1; page <= 20; page++) {
          const d: any = await shopeeLiveGet(conn, partnerKey, token, userId, '/api/v2/livestream/get_item_list', { session_id: sid, offset, page_size: 100 });
          list = list.concat(d?.list ?? []);
          if (!d?.more) break;
          offset = Number(d?.next_offset ?? offset + 100);
          await new Promise((r) => setTimeout(r, 800));
        }
        await liveItemsUpsert(conn.id, sid, list);
      } catch (e) {
        // Sesi yang gagal tetap ditandai selesai, supaya tidak menghalangi sesi lain
        await liveItemsUpsert(conn.id, sid, []);
      }
      saved += 1;
      await new Promise((r) => setTimeout(r, 800));
    }
    await setState(`liveitems:${conn.id}:last`, JSON.stringify({ saved, remaining: todo.length - saved, total_sessions: sids.length, at: new Date().toISOString() }));
  } catch (e) {
    await logSyncFail(conn, 'liveItems', e);
    await setState(`liveitems:${conn.id}:last_error`, (e as Error).message.slice(0, 300));
  }
}

// Uji sekali: creator_outreach dengan filter waktu 90 hari (beberapa nama filter).
async function outreachTimeProbe(conn: any): Promise<void> {
  const doneKey = 'probe8:' + conn.id + ':done:v1';
  if (await getState(doneKey)) return;
  await setState(doneKey, 'running');
  const secret = conn.app_secret_vault_name ? await readSecret(conn.app_secret_vault_name) : null;
  if (!secret) { await setState(doneKey, ''); return; }
  const token = await tiktokAccessToken(conn, secret);
  const nowS = Math.floor(Date.now() / 1000);
  const ge = nowS - 90 * 86400;
  const tests: { name: string; body: any }[] = [
    { name: 'create_time_s', body: { page_index: 1, page_size: 50, create_time_ge: ge, create_time_lt: nowS } },
    { name: 'create_time_ms', body: { page_index: 1, page_size: 50, create_time_ge: ge * 1000, create_time_lt: nowS * 1000 } },
    { name: 'update_time_s', body: { page_index: 1, page_size: 50, update_time_ge: ge, update_time_lt: nowS } },
    { name: 'start_end_s', body: { page_index: 1, page_size: 50, start_time: ge, end_time: nowS } },
  ];
  for (const t of tests) {
    try {
      const d: any = await tiktokApi(conn, secret, token, '/affiliate_seller/202608/creator_outreach/records/query', {}, t.body, 'POST');
      await setState(`probe8:${conn.id}:${t.name}`, JSON.stringify({ ok: true, total: d?.data?.total ?? null, n: (d?.data?.connect_list ?? []).length, head: JSON.stringify(d ?? {}).slice(0, 400), at: new Date().toISOString() }));
    } catch (e) {
      await setState(`probe8:${conn.id}:${t.name}`, JSON.stringify({ ok: false, error: (e as Error).message.slice(0, 300), at: new Date().toISOString() }));
    }
    await new Promise((r) => setTimeout(r, 800));
  }
  await setState(doneKey, 'done');
}

// Uji sekali: creator_outreach/records/query, variasi lokasi parameter paging (query atau body).
async function outreachProbe(conn: any): Promise<void> {
  const doneKey = 'probe7:' + conn.id + ':done:v1';
  if (await getState(doneKey)) return;
  await setState(doneKey, 'running');
  const secret = conn.app_secret_vault_name ? await readSecret(conn.app_secret_vault_name) : null;
  if (!secret) { await setState(doneKey, ''); return; }
  const token = await tiktokAccessToken(conn, secret);
  const tests: { name: string; params: Record<string, string>; body: any }[] = [
    { name: 'query_snake', params: { page_index: '1', page_size: '20' }, body: {} },
    { name: 'body_snake', params: {}, body: { page_index: 1, page_size: 20 } },
    { name: 'body_pascal', params: {}, body: { PageIndex: 1, PageSize: 20 } },
    { name: 'query_pascal', params: { PageIndex: '1', PageSize: '20' }, body: {} },
  ];
  for (const t of tests) {
    try {
      const d: any = await tiktokApi(conn, secret, token, '/affiliate_seller/202608/creator_outreach/records/query', t.params, t.body, 'POST');
      await setState(`probe7:${conn.id}:${t.name}`, JSON.stringify({ ok: true, keys: Object.keys(d ?? {}), head: JSON.stringify(d ?? {}).slice(0, 600), at: new Date().toISOString() }));
    } catch (e) {
      await setState(`probe7:${conn.id}:${t.name}`, JSON.stringify({ ok: false, error: (e as Error).message.slice(0, 300), at: new Date().toISOString() }));
    }
    await new Promise((r) => setTimeout(r, 800));
  }
  await setState(doneKey, 'done');
}

// Uji sekali: pesanan belum settle dengan page_size lebih kecil. Mencatat setiap halaman sampai error.
async function finUnsettledProbe(conn: any): Promise<void> {
  const doneKey = 'probe6:' + conn.id + ':done:v1';
  if (await getState(doneKey)) return;
  await setState(doneKey, 'running');
  const secret = conn.app_secret_vault_name ? await readSecret(conn.app_secret_vault_name) : null;
  if (!secret) { await setState(doneKey, ''); return; }
  const token = await tiktokAccessToken(conn, secret);
  let tok = '';
  let total = 0;
  for (let i = 1; i <= 60; i++) {
    const q: Record<string, string> = { page_size: '20', sort_field: 'order_create_time', sort_order: 'DESC', ...(tok ? { page_token: tok } : {}) };
    try {
      const d: any = await tiktokApi(conn, secret, token, '/finance/202507/orders/unsettled', q, null, 'GET');
      const n = (d?.transactions ?? []).length;
      total += n;
      await setState(`probe6:${conn.id}:page_${i}`, JSON.stringify({ ok: true, n, total, has_next: !!d?.next_page_token, at: new Date().toISOString() }));
      tok = d?.next_page_token ?? '';
      if (!tok || !n) break;
    } catch (e) {
      await setState(`probe6:${conn.id}:page_${i}`, JSON.stringify({ ok: false, error: (e as Error).message.slice(0, 300), token_used: tok ? 'ada' : 'tidak', total, at: new Date().toISOString() }));
      break;
    }
    await new Promise((r) => setTimeout(r, 800));
  }
  await setState(doneKey, 'done');
}

// Keuangan TikTok: statement settlement dan penarikan 28 hari terakhir, serta pesanan belum settle. Diulang tiap jam.
const FIN_EVERY_MS = 60 * 60 * 1000;
async function finSync(conn: any): Promise<void> {
  const secret = conn.app_secret_vault_name ? await readSecret(conn.app_secret_vault_name) : null;
  if (!secret) throw new Error('App Secret belum diisi');
  const token = await tiktokAccessToken(conn, secret);
  const nowS = Math.floor(Date.now() / 1000);
  const range = { ge: nowS - 28 * 86400, lt: nowS };
  // Halaman diambil berurutan dengan page_token; setiap halaman disimpan sebagai satu baris.
  const pageAll = async (api: string, path: string, params: Record<string, any>, listKey: string, maxPages: number) => {
    let tok = '';
    for (let i = 1; i <= maxPages; i++) {
      const q = Object.fromEntries(Object.entries({ ...params, ...(tok ? { page_token: tok } : {}) }).map(([k, v]) => [k, String(v)]));
      const d: any = await tiktokApi(conn, secret, token, path, q, null, 'GET');
      await affPullSave(conn.id, api, `p${i}`, { [listKey]: d?.[listKey] ?? [], total_count: d?.total_count ?? null, page_sums: { sum_est_revenue_amount: d?.sum_est_revenue_amount ?? null, sum_est_fee_amount: d?.sum_est_fee_amount ?? null, sum_est_settlement_amount: d?.sum_est_settlement_amount ?? null, sum_est_adjustment_amount: d?.sum_est_adjustment_amount ?? null } });
      tok = d?.next_page_token ?? '';
      if (!tok || !(d?.[listKey] ?? []).length) break;
      await new Promise((r) => setTimeout(r, 800));
    }
  };
  await pageAll('tt.fin_statements', '/finance/202309/statements', { page_size: 50, sort_field: 'statement_time', sort_order: 'DESC', statement_time_ge: range.ge, statement_time_lt: range.lt }, 'statements', 20);
  await new Promise((r) => setTimeout(r, 800));
  await pageAll('tt.fin_withdrawals', '/finance/202309/withdrawals', { page_size: 50, types: 'WITHDRAW', sort_field: 'create_time', sort_order: 'DESC', create_time_ge: range.ge, create_time_lt: range.lt }, 'withdrawals', 10);
  await new Promise((r) => setTimeout(r, 800));
  await pageAll('tt.fin_unsettled', '/finance/202507/orders/unsettled', { page_size: 50, sort_field: 'order_create_time', sort_order: 'DESC' }, 'transactions', 40);
}

async function finSafe(conn: any): Promise<void> {
  try {
    const next = Number(await getState(`fin:${conn.id}:next_at`)) || 0;
    if (Date.now() < next) return;
    await setState(`fin:${conn.id}:next_at`, String(Date.now() + FIN_EVERY_MS));
    await finSync(conn);
  } catch (e) {
    await logSyncFail(conn, 'fin', e);
    await setState(`fin:${conn.id}:last_error`, (e as Error).message.slice(0, 400));
  }
}

// Ringkasan keuangan untuk rentang tanggal: settlement (payment_time), penarikan (create_time), dan pesanan belum settle
async function finSummary(url: URL, h: Record<string, string>): Promise<Response> {
  const cid = url.searchParams.get('connection_id') ?? '';
  const from = url.searchParams.get('from') ?? '';
  const to = url.searchParams.get('to') ?? '';
  if (!/^[0-9a-f-]{36}$/.test(cid) || !/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
    return json({ error: 'parameter tidak valid' }, 400, h);
  }
  const lo = from <= to ? from : to, hi = from <= to ? to : from;
  const loS = Math.floor(Date.parse(`${lo}T00:00:00+07:00`) / 1000), hiS = Math.floor(Date.parse(`${hi}T23:59:59+07:00`) / 1000);
  try {
    const [st, wd, us] = await Promise.all([
      apiRows(cid, 'tt.fin_statements'),
      apiRows(cid, 'tt.fin_withdrawals'),
      apiRows(cid, 'tt.fin_unsettled'),
    ]);
    const num = (v: any) => Number(v ?? 0);
    const seenSt = new Map<string, any>();
    for (const r of st.data ?? []) for (const s of (r.payload?.statements ?? [])) {
      if (s?.id && num(s.payment_time) >= loS && num(s.payment_time) <= hiS) seenSt.set(String(s.id), s);
    }
    const t = { revenue: 0, fee: 0, adjustment: 0, settlement: 0, statements: seenSt.size, withdrawn: 0, withdrawals: 0, unsettled_orders: 0, unsettled_settlement: 0 };
    for (const s of seenSt.values()) { t.revenue += num(s.revenue_amount); t.fee += num(s.fee_amount); t.adjustment += num(s.adjustment_amount); t.settlement += num(s.settlement_amount); }
    const seenWd = new Map<string, any>();
    for (const r of wd.data ?? []) for (const w of (r.payload?.withdrawals ?? [])) {
      if (w?.id && num(w.create_time) >= loS && num(w.create_time) <= hiS) seenWd.set(String(w.id), w);
    }
    for (const w of seenWd.values()) { t.withdrawn += num(w.amount); t.withdrawals += 1; }
    // Pesanan belum settle: ambil halaman terbaru (tanpa filter tanggal, karena belum settle berarti masih berjalan)
    const seenUs = new Set<string>();
    for (const r of us.data ?? []) for (const x of (r.payload?.transactions ?? [])) { if (x?.order_id) seenUs.add(String(x.order_id)); }
    t.unsettled_orders = seenUs.size;
    for (const r of us.data ?? []) t.unsettled_settlement += num(r.payload?.page_sums?.sum_est_settlement_amount);
    const statements = [...seenSt.values()].sort((a, b) => num(b.payment_time) - num(a.payment_time)).slice(0, 30).map((s) => ({
      id: String(s.id), payment_time: num(s.payment_time), revenue: num(s.revenue_amount), fee: num(s.fee_amount), adjustment: num(s.adjustment_amount), settlement: num(s.settlement_amount), status: s.payment_status ?? null,
    }));
    return json({ data: { totals: t, currency: 'IDR', statements } }, 200, h);
  } catch (e) {
    return json({ error: `Gagal membaca keuangan: ${(e as Error).message}` }, 500, h);
  }
}

// Konversi affiliate Shopee: pesanan 30 hari sampai kemarin (WIB), dipaging; detail afiliasi diambil per 50 ID.
const SHOPEE_CONV_EVERY_MS = 60 * 60 * 1000;
async function shopeeAffConversionSync(conn: any): Promise<void> {
  const partnerKey = conn.app_secret_vault_name ? await readSecret(conn.app_secret_vault_name) : null;
  if (!partnerKey) throw new Error('Partner Key belum diisi');
  const token = await shopeeAccessToken(conn, partnerKey);
  const yv = wibYmd(-1);
  const endS = Math.floor(Date.parse(`${yv.slice(0, 4)}-${yv.slice(4, 6)}-${yv.slice(6, 8)}T23:59:59+07:00`) / 1000);
  const startS = endS - 29 * 86400;
  const ids = new Set<string>();
  for (let p = 1; p <= 40; p++) {
    const d: any = await shopeeGet(conn, partnerKey, token, '/api/v2/ams/get_conversion_report', { page_no: p, page_size: 200, place_order_time_start: startS, place_order_time_end: endS });
    const list: any[] = d?.list ?? [];
    await affPullSave(conn.id, 'shopee.conversion', `p${p}`, { list, total_count: d?.total_count ?? null });
    for (const o of list) if (o?.affiliate_id) ids.add(String(o.affiliate_id));
    if (!d?.has_more || !list.length) break;
    await new Promise((r) => setTimeout(r, 800));
  }
  const arr = [...ids];
  for (let i = 0; i < arr.length; i += 50) {
    await new Promise((r) => setTimeout(r, 800));
    const d: any = await shopeeGet(conn, partnerKey, token, '/api/v2/ams/query_affiliate_list', { query_type: 1, affiliate_id_list: arr.slice(i, i + 50).join(',') });
    await affPullSave(conn.id, 'shopee.affiliate_detail', `b${i / 50 + 1}`, { affiliate_list: d?.affiliate_list ?? [] });
  }
}

async function shopeeAffConversionSafe(conn: any): Promise<void> {
  try {
    const next = Number(await getState(`shopeeconv:${conn.id}:next_at`)) || 0;
    if (Date.now() < next) return;
    await setState(`shopeeconv:${conn.id}:next_at`, String(Date.now() + SHOPEE_CONV_EVERY_MS));
    await shopeeAffConversionSync(conn);
  } catch (e) {
    await logSyncFail(conn, 'shopeeAffConversion', e);
    await setState(`shopeeconv:${conn.id}:last_error`, (e as Error).message.slice(0, 400));
  }
}

// Ringkasan konversi affiliate Shopee untuk rentang tanggal (WIB, berdasarkan waktu pesan)
async function shopeeAffConversionSummary(url: URL, h: Record<string, string>): Promise<Response> {
  const cid = url.searchParams.get('connection_id') ?? '';
  const from = url.searchParams.get('from') ?? '';
  const to = url.searchParams.get('to') ?? '';
  if (!/^[0-9a-f-]{36}$/.test(cid) || !/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
    return json({ error: 'parameter tidak valid' }, 400, h);
  }
  const lo = from <= to ? from : to, hi = from <= to ? to : from;
  try {
    const [conv, det] = await Promise.all([
      apiRows(cid, 'shopee.conversion'),
      apiRows(cid, 'shopee.affiliate_detail'),
    ]);
    if (conv.error) throw new Error(conv.error.message);
    const followers = new Map<string, number>();
    for (const r of det.data ?? []) for (const a of (r.payload?.affiliate_list ?? [])) {
      followers.set(String(a.affiliate_id), Number(a.popular_social_media?.follower_count ?? 0));
    }
    const orders = new Map<string, any>();
    for (const r of conv.data ?? []) for (const o of (r.payload?.list ?? [])) {
      const day = String(o.place_order_time ?? '').slice(0, 10);
      if (o?.order_sn && day >= lo && day <= hi) orders.set(String(o.order_sn), o);
    }
    const t = { orders: 0, completed: 0, pending: 0, cancelled: 0, commission: 0, gmv: 0, affiliates: 0 };
    const aff = new Map<string, any>();
    const channels = new Map<string, number>();
    for (const o of orders.values()) {
      t.orders += 1;
      const st = String(o.order_status ?? '');
      if (st === 'Completed') t.completed += 1; else if (st === 'Cancelled') t.cancelled += 1; else t.pending += 1;
      const comm = Number(o.order_brand_commission ?? 0) || 0;
      t.commission += comm;
      // GMV: nilai pembelian item (purchase_value) dari pesanan yang tidak dibatalkan
      if (st !== 'Cancelled') t.gmv += (o.items ?? []).reduce((x: number, it: any) => x + (Number(it.purchase_value ?? 0) || 0), 0);
      const id = String(o.affiliate_id ?? '-');
      const cur = aff.get(id) ?? { affiliate_id: id, name: o.affiliate_name ?? null, username: o.affiliate_username ?? null, orders: 0, completed: 0, commission: 0, followers: followers.get(id) ?? null };
      cur.orders += 1; if (st === 'Completed') cur.completed += 1; cur.commission += comm;
      aff.set(id, cur);
      const ch = String(o.channel ?? '-');
      channels.set(ch, (channels.get(ch) ?? 0) + 1);
    }
    t.affiliates = aff.size;
    return json({ data: {
      totals: t,
      affiliates: [...aff.values()].sort((a, b) => b.orders - a.orders).slice(0, 15),
      channels: [...channels.entries()].map(([channel, orders]) => ({ channel, orders })).sort((a, b) => b.orders - a.orders),
    } }, 200, h);
  } catch (e) {
    return json({ error: `Gagal membaca konversi affiliate: ${(e as Error).message}` }, 500, h);
  }
}

// Optimasi affiliate Shopee: produk yang disarankan Shopee untuk dinaikkan komisinya, diperpanjang masa promosinya,
// atau dijadikan peluang baru. Tiga kategori sesuai dokumen (rcmd_reason_filter), dipaging 20 per halaman, maks 5 halaman.
const SHOPEE_OPT_EVERY_MS = 6 * 60 * 60 * 1000;
const SHOPEE_OPT_FILTERS = ['product_opportunities', 'optimize_increase_commission_rate', 'optimize_extend_promotion_period'];
async function shopeeAffOptimizationSync(conn: any): Promise<void> {
  const partnerKey = conn.app_secret_vault_name ? await readSecret(conn.app_secret_vault_name) : null;
  if (!partnerKey) throw new Error('Partner Key belum diisi');
  const token = await shopeeAccessToken(conn, partnerKey);
  for (const f of SHOPEE_OPT_FILTERS) {
    for (let p = 1; p <= 5; p++) {
      await new Promise((r) => setTimeout(r, 800));
      const d: any = await shopeeGet(conn, partnerKey, token, '/api/v2/ams/get_optimization_suggestion_product', { rcmd_reason_filter: f, page_no: p, page_size: 20 });
      const list: any[] = d?.item_list ?? [];
      await affPullSave(conn.id, 'shopee.optimization', `d${todayDash()}:${f}_p${p}`, { filter: f, list, total: d?.total ?? null });
      if (!d?.has_more || !list.length) break;
    }
  }
}

async function shopeeAffOptimizationSafe(conn: any): Promise<void> {
  try {
    const next = Number(await getState(`shopeeopt:${conn.id}:next_at`)) || 0;
    if (Date.now() < next) return;
    await setState(`shopeeopt:${conn.id}:next_at`, String(Date.now() + SHOPEE_OPT_EVERY_MS));
    await shopeeAffOptimizationSync(conn);
  } catch (e) {
    await logSyncFail(conn, 'shopeeAffOptimization', e);
    await setState(`shopeeopt:${conn.id}:last_error`, (e as Error).message.slice(0, 400));
  }
}

// Ringkasan optimasi affiliate Shopee: satu baris per produk, digabung dari semua kategori
async function shopeeAffOptimizationSummary(url: URL, h: Record<string, string>): Promise<Response> {
  const cid = url.searchParams.get('connection_id') ?? '';
  if (!/^[0-9a-f-]{36}$/.test(cid)) return json({ error: 'parameter tidak valid' }, 400, h);
  try {
    const { data, error } = await apiRows(cid, 'shopee.optimization');
    if (error) throw new Error(error.message);
    const items = new Map<string, any>();
    const byFilter: Record<string, number> = {};
    for (const r of data ?? []) {
      const f = String(r.payload?.filter ?? '');
      for (const it of (r.payload?.list ?? [])) {
        const id = String(it.item_id ?? '');
        if (!id) continue;
        byFilter[f] = (byFilter[f] ?? 0) + 1;
        const cur = items.get(id) ?? {
          item_id: id, name: it.item_name ?? null, sold: Number(it.item_sold ?? 0),
          commission_rate: it.commission_rate ?? null, suggest_min_rate: it.suggest_min_rate ?? null,
          suggest_max_rate: it.suggest_max_rate ?? null, prefill_rate: it.prefill_rate ?? null,
          display_price: it.display_price ?? null, reasons: [] as string[], filters: [] as string[],
        };
        if (!cur.filters.includes(f)) cur.filters.push(f);
        for (const rr of (it.rcmd_reason ?? [])) if (!cur.reasons.includes(rr)) cur.reasons.push(rr);
        items.set(id, cur);
      }
    }
    return json({ data: {
      totals: { items: items.size, by_filter: byFilter },
      items: [...items.values()].sort((a, b) => b.sold - a.sold).slice(0, 30),
    } }, 200, h);
  } catch (e) {
    return json({ error: `Gagal membaca optimasi affiliate: ${(e as Error).message}` }, 500, h);
  }
}

// Ringkasan kampanye TikTok Ads: laporan harian (tt_ads.campaign_daily) dijumlahkan per kampanye, nama dari tt_ads.campaigns
async function tiktokAdsCampaignsSummary(url: URL, h: Record<string, string>): Promise<Response> {
  const cid = url.searchParams.get('connection_id') ?? '';
  if (!/^[0-9a-f-]{36}$/.test(cid)) return json({ error: 'parameter tidak valid' }, 400, h);
  try {
    const [rep, names] = await Promise.all([
      apiRows(cid, 'tt_ads.campaign_daily'),
      apiRows(cid, 'tt_ads.campaigns'),
    ]);
    if (rep.error) throw new Error(rep.error.message);
    if (names.error) throw new Error(names.error.message);
    const nameById = new Map<string, any>();
    const accounts = new Set<string>();
    for (const r of names.data ?? []) {
      accounts.add(String(r.item_key));
      for (const c of (r.payload?.list ?? [])) nameById.set(String(c.campaign_id), c);
    }
    const byCamp = new Map<string, any>();
    const withData = new Set<string>();
    const seenRow = new Set<string>();
    for (const r of rep.data ?? []) {
      const advId = String(r.item_key).split(':').at(-2) ?? String(r.item_key);
      for (const row of (r.payload?.list ?? [])) {
        const campId = String(row.dimensions?.campaign_id ?? '');
        if (!campId) continue;
        const dupKey = `${campId}|${String(row.dimensions?.stat_time_day ?? '').slice(0, 10)}`;
        if (seenRow.has(dupKey)) continue; // baris yang sama bisa ada di tarikan lama dan backfill
        seenRow.add(dupKey);
        const m = row.metrics ?? {};
        const cur = byCamp.get(campId) ?? { campaign_id: campId, advertiser_id: advId, name: nameById.get(campId)?.campaign_name ?? null, status: nameById.get(campId)?.operation_status ?? null, spend: 0, impressions: 0, clicks: 0, conversion: 0, gmv: 0, days: 0 };
        cur.spend += Number(m.spend ?? 0) || 0;
        cur.impressions += Number(m.impressions ?? 0) || 0;
        cur.clicks += Number(m.clicks ?? 0) || 0;
        cur.conversion += Number(m.conversion ?? 0) || 0;
        cur.gmv += Number(m.total_onsite_shopping_value ?? 0) || 0;
        cur.days += 1;
        withData.add(advId);
        byCamp.set(campId, cur);
      }
    }
    const campaigns = [...byCamp.values()].map((c) => ({
      ...c,
      ctr: c.impressions ? c.clicks / c.impressions : null,
      cpc: c.clicks ? c.spend / c.clicks : null,
      roas: c.spend ? c.gmv / c.spend : null,
    })).sort((a, b) => b.spend - a.spend);
    const tot = campaigns.reduce((t, c) => ({ spend: t.spend + c.spend, impressions: t.impressions + c.impressions, clicks: t.clicks + c.clicks, conversion: t.conversion + c.conversion, gmv: t.gmv + c.gmv }), { spend: 0, impressions: 0, clicks: 0, conversion: 0, gmv: 0 });
    return json({ data: {
      totals: { ...tot, campaigns: campaigns.length, accounts: accounts.size, accounts_with_data: withData.size, roas: tot.spend ? tot.gmv / tot.spend : null },
      campaigns: campaigns.slice(0, 50),
    } }, 200, h);
  } catch (e) {
    return json({ error: `Gagal membaca kampanye TikTok Ads: ${(e as Error).message}` }, 500, h);
  }
}

// ---------- Mapping data kampanye ke format campaign_daily ----------
// Dipakai oleh scope ads:read (/data/v1/ads/campaign-daily). Kolom mengikuti tabel performanceads.
const PERFADS_MARK = 'integrasi-pusat';
const PERFADS_PLATFORM = { shopee: 'Shopee API', tiktok: 'TikTok Ads API' };
const PERFADS_DAYS = 7;

const perfadsDmy = (v: string): string => {
  const m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(String(v ?? ''));
  return m ? `${m[3]}-${m[2]}-${m[1]}` : '';
};
const perfadsNum = (v: any): number => (Number.isFinite(Number(v)) ? Number(v) : 0);

// Baris performa kampanye Shopee (per produk per hari) dari shopee.ads_product_daily
async function perfadsShopeeRows(shopeeAdsCid: string, from: string, to: string): Promise<any[]> {
  const out: any[] = [];
  const now = new Date().toISOString();
  for (let f = 0; ; f += 1000) {
    const { data, error } = await db.from('affiliate_api_data').select('payload')
      .eq('connection_id', shopeeAdsCid).eq('api', 'shopee.ads_product_daily').range(f, f + 999);
    if (error) throw new Error(error.message);
    for (const r of data ?? []) {
      const shopId = String(r.payload?.shop_id ?? '');
      for (const c of (r.payload?.campaign_list ?? [])) {
        for (const m of (c.metrics_list ?? [])) {
          const day = perfadsDmy(m.date);
          if (!day || day < from || day > to) continue;
          const spend = perfadsNum(m.expense);
          const gmv = perfadsNum(m.direct_gmv) + perfadsNum(m.broad_gmv);
          const orders = perfadsNum(m.direct_order) + perfadsNum(m.broad_order);
          const clicks = perfadsNum(m.clicks), impr = perfadsNum(m.impression);
          out.push({
            'Tanggal WIB': day, Platform: PERFADS_PLATFORM.shopee, 'Akun ID': shopId,
            'Campaign ID': String(c.campaign_id ?? ''), 'Campaign Name': String(c.ad_name ?? ''),
            Objective: [c.ad_type, c.campaign_placement].filter(Boolean).join(' / '),
            'Spend Rp': String(spend), 'GMV Ads Rp': String(gmv), 'Paid Order Ads': String(orders),
            Impressions: String(impr), Clicks: String(clicks), CTR: String(perfadsNum(m.ctr)),
            'CPC Rp': String(clicks ? spend / clicks : 0), ROAS: String(spend ? gmv / spend : 0),
            'Status Data': 'Terverifikasi (API)', Sumber: `${PERFADS_MARK} | Shopee Open API v2 /ads/get_product_campaign_daily_performance`,
            'Waktu Tarik WIB': now,
          });
        }
      }
    }
    if (!data || data.length < 1000) break;
  }
  return out;
}

// Baris kampanye TikTok Ads (per kampanye per hari) dari tt_ads.campaign_daily, nama dari tt_ads.campaigns
async function perfadsTiktokRows(tiktokAdsCid: string, from: string, to: string): Promise<any[]> {
  const out: any[] = [];
  const now = new Date().toISOString();
  const names = new Map<string, string>();
  for (let f = 0; ; f += 1000) {
    const { data } = await db.from('affiliate_api_data').select('payload').eq('connection_id', tiktokAdsCid).eq('api', 'tt_ads.campaigns').range(f, f + 999);
    for (const r of data ?? []) for (const c of (r.payload?.list ?? [])) names.set(String(c.campaign_id), String(c.campaign_name ?? ''));
    if (!data || data.length < 1000) break;
  }
  for (let f = 0; ; f += 1000) {
    const { data, error } = await db.from('affiliate_api_data').select('item_key,payload').eq('connection_id', tiktokAdsCid).eq('api', 'tt_ads.campaign_daily').range(f, f + 999);
    if (error) throw new Error(error.message);
    for (const r of data ?? []) {
      const advId = String(r.item_key).split(':')[0];
      for (const row of (r.payload?.list ?? [])) {
        const day = String(row.dimensions?.stat_time_day ?? '').slice(0, 10);
        if (!day || day < from || day > to) continue;
        const m = row.metrics ?? {};
        const spend = perfadsNum(m.spend), clicks = perfadsNum(m.clicks), impr = perfadsNum(m.impressions);
        const gmv = perfadsNum(m.total_onsite_shopping_value);
        const campId = String(row.dimensions?.campaign_id ?? '');
        out.push({
          'Tanggal WIB': day, Platform: PERFADS_PLATFORM.tiktok, 'Akun ID': advId,
          'Campaign ID': campId, 'Campaign Name': names.get(campId) || `Kampanye ${campId}`,
          Objective: '',
          'Spend Rp': String(spend), 'GMV Ads Rp': String(gmv), 'Paid Order Ads': String(perfadsNum(m.conversion)),
          Impressions: String(impr), Clicks: String(clicks), CTR: String(impr ? (clicks / impr) * 100 : 0),
          'CPC Rp': String(clicks ? spend / clicks : 0), ROAS: String(perfadsNum(m.onsite_shopping_roas) || (spend ? gmv / spend : 0)),
          'Status Data': 'Terverifikasi (API)', Sumber: `${PERFADS_MARK} | TikTok Business API /report/integrated/get`,
          'Waktu Tarik WIB': now,
        });
      }
    }
    if (!data || data.length < 1000) break;
  }
  return out;
}

async function perfadsBuild(shopeeAdsCid: string | null, tiktokAdsCid: string | null, from: string, to: string): Promise<any[]> {
  const rows: any[] = [];
  if (shopeeAdsCid) rows.push(...await perfadsShopeeRows(shopeeAdsCid, from, to));
  if (tiktokAdsCid) rows.push(...await perfadsTiktokRows(tiktokAdsCid, from, to));
  return rows;
}

// Hapus baris bertanda PERFADS_MARK pada platform dan rentang tanggal yang sama, lalu isi ulang.
async function perfadsRange(): Promise<{ from: string; to: string }> {
  return { from: wibYmd(-(PERFADS_DAYS - 1)).replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3'), to: wibYmd(0).replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3') };
}

async function perfadsConnIds(): Promise<{ shopeeAds: string | null; tiktokAds: string | null }> {
  const { data } = await db.from('marketplace_connections').select('id,label,status').in('label', ['shopee_ads', 'tiktok_ads']).eq('status', 'aktif');
  return {
    shopeeAds: data?.find((x: any) => x.label === 'shopee_ads')?.id ?? null,
    tiktokAds: data?.find((x: any) => x.label === 'tiktok_ads')?.id ?? null,
  };
}

// ---------- Shopee AMS: ringkasan performa toko, kampanye, produk, konten, validasi, dan rekomendasi ----------
const amsN = (v: any): number => (Number.isFinite(Number(v)) ? Number(v) : 0);
async function amsRows(cid: string, api: string): Promise<any[]> {
  const out: any[] = [];
  for (let f = 0; ; f += 1000) {
    const { data, error } = await db.from('affiliate_api_data').select('item_key,payload,fetched_at')
      .eq('connection_id', cid).eq('api', api).order('fetched_at', { ascending: false }).range(f, f + 999);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

async function shopeeAmsSummary(url: URL, h: Record<string, string>): Promise<Response> {
  const cid = url.searchParams.get('connection_id') ?? '';
  const rg = kolRangeOf(url);
  if (!/^[0-9a-f-]{36}$/.test(cid) || !rg) return json({ error: 'parameter tidak valid' }, 400, h);
  try {
    const days = await amsDaysInRange(cid, rg.lo, rg.hi);
    const agg = amsAggregate(days);
    const [valRows, rateRows, affRows] = await Promise.all([
      amsRows(cid, 'shopee.validation_list').then(latestDayOnly), amsRows(cid, 'shopee.shop_suggested_rate').then(latestDayOnly), amsRows(cid, 'shopee.recommended_affiliates').then(latestDayOnly),
    ]);
    const vlist: any[] = valRows[0]?.payload?.validation_list ?? [];
    const valP = {
      count: vlist.length,
      total_amount: vlist.reduce((t, v) => t + amsN(v.online_bill?.total_amount), 0),
      pending_amount: vlist.reduce((t, v) => t + amsN(v.online_bill?.pending_amount), 0),
      deducted_amount: vlist.reduce((t, v) => t + amsN(v.online_bill?.deducted_amount), 0),
    };
    const rate = rateRows[0]?.payload ?? null;
    const rateP = rate ? { min_rate: amsN(rate.min_rate), max_rate: amsN(rate.max_rate) } : null;
    const affs = affRows.flatMap((r) => r.payload?.affiliate_list ?? []).map((a: any) => ({
      affiliate_id: String(a.affiliate_id ?? ''), user_name: a.user_name ?? null,
      gmv_range: a.gmv_range ?? null, order_range: a.order_range ?? null, total_click: amsN(a.total_click),
    })).slice(0, 20);
    const last = await getState(`amsd:${cid}:last_error`);
    return json({ data: {
      range: rg, days_loaded: days.length, last_error: last || null,
      shop: agg.shop, shop_daily: agg.shop_daily, campaigns: agg.campaigns,
      products: agg.products.slice(0, 20), contents: agg.contents.slice(0, 20),
      content_totals: { sales: agg.contents.reduce((t, c) => t + c.sales, 0) },
      validation: valP, suggested_rate: rateP, affiliates: affs,
      no_period: ['validation', 'suggested_rate', 'affiliates'],
    } }, 200, h);
  } catch (e) {
    return json({ error: `Gagal membaca AMS Shopee: ${(e as Error).message}` }, 500, h);
  }
}

// CPC Shopee per jam (shopee.ads_cpc_hourly) untuk rentang tanggal, dijumlahkan per jam
async function shopeeAdsCpcHourly(url: URL, h: Record<string, string>): Promise<Response> {
  const cid = url.searchParams.get('connection_id') ?? '';
  const from = url.searchParams.get('from') ?? '';
  const to = url.searchParams.get('to') ?? '';
  if (!/^[0-9a-f-]{36}$/.test(cid) || !/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return json({ error: 'parameter tidak valid' }, 400, h);
  try {
    const rows = await amsRows(cid, 'shopee.ads_cpc_hourly');
    const byHour = Array.from({ length: 24 }, (_, hour) => ({ hour, expense: 0, impression: 0, clicks: 0, orders: 0, gmv: 0 }));
    for (const r of rows) for (const it of (r.payload?.list ?? [])) {
      const d = perfadsDmy(it.date);
      if (!d || d < from || d > to) continue;
      const b = byHour[Number(it.hour)]; if (!b) continue;
      b.expense += amsN(it.expense); b.impression += amsN(it.impression); b.clicks += amsN(it.clicks);
      b.orders += amsN(it.direct_order) + amsN(it.broad_order); b.gmv += amsN(it.direct_gmv) + amsN(it.broad_gmv);
    }
    const t = byHour.reduce((x, b) => ({ expense: x.expense + b.expense, clicks: x.clicks + b.clicks, impression: x.impression + b.impression, orders: x.orders + b.orders, gmv: x.gmv + b.gmv }), { expense: 0, clicks: 0, impression: 0, orders: 0, gmv: 0 });
    return json({ data: { totals: { ...t, roas: t.expense ? t.gmv / t.expense : null }, hours: byHour } }, 200, h);
  } catch (e) {
    return json({ error: `Gagal membaca CPC per jam: ${(e as Error).message}` }, 500, h);
  }
}

// Ringkasan video TikTok Shop (tt.shop_videos_overview): interval harian, dalam USD seperti dari API
async function tiktokVideosOverview(url: URL, h: Record<string, string>): Promise<Response> {
  const cid = url.searchParams.get('connection_id') ?? '';
  if (!/^[0-9a-f-]{36}$/.test(cid)) return json({ error: 'parameter tidak valid' }, 400, h);
  try {
    const rows = await amsRows(cid, 'tt.shop_videos_overview');
    const intervals: any[] = rows[0]?.payload?.performance?.intervals ?? [];
    const amt = (v: any) => amsN(v?.amount);
    const days = intervals.map((x) => ({
      start_date: x.start_date, end_date: x.end_date, currency: x.video_gmv?.currency ?? 'USD',
      video_gmv: amt(x.video_gmv), video_attributed_gmv: amt(x.video_attributed_gmv), shoppable_video_attributed_gmv: amt(x.shoppable_video_attributed_gmv),
      video_indirect_gmv: amt(x.video_indirect_gmv), video_views: amsN(x.video_views), video_product_viewers: amsN(x.video_product_viewers),
      product_impressions: amsN(x.product_impressions), product_clicks: amsN(x.product_clicks), ctr: amsN(x.ctr),
      ctor_sku_order: amsN(x.ctor_sku_order), video_attributed_sku_orders: amsN(x.video_attributed_sku_orders), avg_daily_customers: amsN(x.avg_daily_customers),
      gpm: amt(x.gpm), today: !!x.today,
    }));
    const tot = days.reduce((t, d) => ({ video_gmv: t.video_gmv + d.video_gmv, video_views: t.video_views + d.video_views, product_clicks: t.product_clicks + d.product_clicks, video_attributed_sku_orders: t.video_attributed_sku_orders + d.video_attributed_sku_orders }), { video_gmv: 0, video_views: 0, product_clicks: 0, video_attributed_sku_orders: 0 });
    return json({ data: { currency: days[0]?.currency ?? 'USD', totals: tot, days } }, 200, h);
  } catch (e) {
    return json({ error: `Gagal membaca video TikTok: ${(e as Error).message}` }, 500, h);
  }
}

// ---------- KOL & Affiliate: hanya data affiliate (Shopee dan TikTok) ----------
// Kanal Shopee dipetakan ke lima kategori sesuai keputusan tim. Kanal lain masuk "lainnya".
const KOL_CHANNELS: Record<string, string[]> = {
  video: ['Shopeevideo-Shopee', 'ShopeeVideo'],
  live: ['Shopeelive-Shopee', 'LiveStreaming'],
  link_share: ['WhatsApp', 'Telegram', 'Line', 'Gmail'],
  showcase: ['Websites'],
  social_media: ['Instagram', 'Facebook', 'TikTok', 'YouTube', 'Twitter', 'Threads', 'Pinterest'],
};
const KOL_CHANNEL_LABEL: Record<string, string> = { video: 'Video', live: 'Live', link_share: 'Link share', showcase: 'Showcase', social_media: 'Social media', lainnya: 'Lainnya' };
const kolChannelOf = (ch: string): string => {
  for (const [k, names] of Object.entries(KOL_CHANNELS)) if (names.includes(ch)) return k;
  return 'lainnya';
};
// Username akun brand di TikTok. Video dari akun ini dihitung sebagai video brand, selain itu video affiliate.
const KOL_BRAND_USERNAMES = ['scentplus'];
const KOL_CANCEL_RE = /cancel|batal/i;
const kolDay = (v: unknown): string => String(v ?? '').slice(0, 10);
const kolInRange = (day: string, lo: string, hi: string): boolean => !!day && day >= lo && day <= hi;
const kolRangeOf = (url: URL): { lo: string; hi: string } | null => {
  const r = dateRange(url);
  return r ? { lo: r.from.slice(0, 10), hi: r.to.slice(0, 10) } : null;
};
const kolThumb = (portrait: unknown): string | null => (portrait ? `https://cf.shopee.sg/file/${String(portrait)}` : null);

// Pesanan konversi Shopee, satu baris per order_sn (tanpa filter tanggal)
async function kolShopeeOrderList(cid: string): Promise<any[]> {
  const byOrder = new Map<string, any>();
  for (const r of await amsRows(cid, 'shopee.conversion')) {
    for (const o of (r.payload?.list ?? [])) {
      const sn = String(o.order_sn ?? '');
      if (!sn || byOrder.has(sn)) continue;
      const status = String(o.order_status ?? '');
      const sales = KOL_CANCEL_RE.test(status) ? 0 : (o.items ?? []).reduce((t: number, it: any) => t + amsN(it.purchase_value), 0);
      byOrder.set(sn, {
        order_sn: sn, day: kolDay(o.place_order_time), status, sales,
        commission: amsN(o.order_brand_commission), channel: String(o.channel ?? '-'), channel_key: kolChannelOf(String(o.channel ?? '')),
        affiliate_id: String(o.affiliate_id ?? ''), affiliate_name: o.affiliate_name ?? null, affiliate_username: o.affiliate_username ?? null,
        items: (o.items ?? []).map((it: any) => ({ item_id: String(it.item_id ?? ''), name: it.item_name ?? null, qty: amsN(it.qty), sales: amsN(it.purchase_value) })),
        cancelled: KOL_CANCEL_RE.test(status),
      });
    }
  }
  return [...byOrder.values()];
}

// Profil affiliate Shopee dari detail AMS, indeks per affiliate_id
async function kolShopeeProfiles(cid: string): Promise<Map<string, any>> {
  const m = new Map<string, any>();
  for (const r of await amsRows(cid, 'shopee.affiliate_detail')) {
    for (const a of (r.payload?.affiliate_list ?? [])) {
      const id = String(a.affiliate_id ?? ''); if (!id || m.has(id)) continue;
      m.set(id, {
        affiliate_id: id, name: a.affiliate_name ?? null, username: a.user_name ?? null,
        thumbnail: kolThumb(a.portrait_url), followers: a.popular_social_media?.follower_count ?? null,
        platform: a.popular_social_media?.platform ?? null, gmv_range: a.gmv_range ?? null, order_range: a.order_range ?? null,
        clicks: amsN(a.total_click), orange_tick: !!a.is_orange_tick_kol, good_fulfillment: !!a.is_good_fulfillment,
        social_medias: a.social_medias ?? [], top_products: a.top_selling_products ?? [], top_contents: a.top_popular_contents ?? [],
      });
    }
  }
  return m;
}

function kolAggregate(orders: any[]): Map<string, any> {
  const m = new Map<string, any>();
  for (const o of orders) {
    const cur = m.get(o.affiliate_id) ?? { orders: 0, completed: 0, cancelled: 0, sales: 0, commission: 0 };
    cur.orders += 1; if (/completed/i.test(o.status)) cur.completed += 1; if (o.cancelled) cur.cancelled += 1;
    cur.sales += o.sales; cur.commission += o.commission;
    m.set(o.affiliate_id, cur);
  }
  return m;
}

async function shopeeKolAffiliates(url: URL, h: Record<string, string>): Promise<Response> {
  const cid = url.searchParams.get('connection_id') ?? '';
  const sales = url.searchParams.get('sales') ?? 'all';
  const rg = kolRangeOf(url);
  if (!/^[0-9a-f-]{36}$/.test(cid) || !rg || !['all', 'with', 'without'].includes(sales)) return json({ error: 'parameter tidak valid' }, 400, h);
  try {
    const orders = (await kolShopeeOrderList(cid)).filter((o) => kolInRange(o.day, rg.lo, rg.hi));
    const agg = kolAggregate(orders);
    const prof = await kolShopeeProfiles(cid);
    const ids = new Set<string>([...prof.keys(), ...agg.keys()]);
    let rows = [...ids].map((id) => {
      const p = prof.get(id) ?? { affiliate_id: id, name: null, username: null, thumbnail: null, followers: null, clicks: 0, gmv_range: null, order_range: null };
      const a = agg.get(id) ?? { orders: 0, completed: 0, cancelled: 0, sales: 0, commission: 0 };
      return { ...p, orders: a.orders, completed: a.completed, cancelled: a.cancelled, sales: a.sales, commission: a.commission, has_sales: a.sales > 0 };
    });
    if (sales === 'with') rows = rows.filter((r) => r.has_sales);
    if (sales === 'without') rows = rows.filter((r) => !r.has_sales);
    rows.sort((a, b) => b.sales - a.sales || (b.followers ?? 0) - (a.followers ?? 0));
    return json({ data: { range: rg, total: rows.length, with_sales: rows.filter((r) => r.has_sales).length, affiliates: rows.slice(0, 200) } }, 200, h);
  } catch (e) {
    return json({ error: `Gagal membaca affiliate Shopee: ${(e as Error).message}` }, 500, h);
  }
}

async function shopeeKolAffiliateDetail(url: URL, h: Record<string, string>): Promise<Response> {
  const cid = url.searchParams.get('connection_id') ?? '';
  const aid = url.searchParams.get('affiliate_id') ?? '';
  const rg = kolRangeOf(url);
  if (!/^[0-9a-f-]{36}$/.test(cid) || !/^\d{1,20}$/.test(aid) || !rg) return json({ error: 'parameter tidak valid' }, 400, h);
  try {
    const all = await kolShopeeOrderList(cid);
    const mine = all.filter((o) => o.affiliate_id === aid && kolInRange(o.day, rg.lo, rg.hi));
    const prof = (await kolShopeeProfiles(cid)).get(aid) ?? null;
    const t = kolAggregate(mine).get(aid) ?? { orders: 0, completed: 0, cancelled: 0, sales: 0, commission: 0 };
    const daily = new Map<string, { day: string; sales: number; orders: number }>();
    const channels = new Map<string, { key: string; label: string; orders: number; sales: number }>();
    const products = new Map<string, { item_id: string; name: string | null; qty: number; sales: number }>();
    for (const o of mine) {
      const d = daily.get(o.day) ?? { day: o.day, sales: 0, orders: 0 }; d.sales += o.sales; d.orders += 1; daily.set(o.day, d);
      const c = channels.get(o.channel_key) ?? { key: o.channel_key, label: KOL_CHANNEL_LABEL[o.channel_key] ?? o.channel_key, orders: 0, sales: 0 };
      c.orders += 1; c.sales += o.sales; channels.set(o.channel_key, c);
      for (const it of o.items) {
        const pk = it.item_id || it.name || '-';
        const pr = products.get(pk) ?? { item_id: it.item_id, name: it.name, qty: 0, sales: 0 };
        pr.qty += it.qty; pr.sales += it.sales; products.set(pk, pr);
      }
    }
    return json({ data: {
      range: rg, profile: prof,
      totals: { ...t, has_sales: t.sales > 0 },
      trend: [...daily.values()].sort((a, b) => (a.day < b.day ? -1 : 1)),
      channels: [...channels.values()].sort((a, b) => b.sales - a.sales),
      products: [...products.values()].sort((a, b) => b.sales - a.sales).slice(0, 15),
      orders: mine.sort((a, b) => (a.day < b.day ? 1 : -1)).slice(0, 50).map(({ items, ...o }) => o),
    } }, 200, h);
  } catch (e) {
    return json({ error: `Gagal membaca detail affiliate: ${(e as Error).message}` }, 500, h);
  }
}

async function shopeeKolTrend(url: URL, h: Record<string, string>): Promise<Response> {
  const cid = url.searchParams.get('connection_id') ?? '';
  const rg = kolRangeOf(url);
  if (!/^[0-9a-f-]{36}$/.test(cid) || !rg) return json({ error: 'parameter tidak valid' }, 400, h);
  try {
    const mine = (await kolShopeeOrderList(cid)).filter((o) => kolInRange(o.day, rg.lo, rg.hi));
    const daily = new Map<string, { day: string; sales: number; orders: number; affiliates: Set<string> }>();
    for (const o of mine) {
      const d = daily.get(o.day) ?? { day: o.day, sales: 0, orders: 0, affiliates: new Set<string>() };
      d.sales += o.sales; d.orders += 1; d.affiliates.add(o.affiliate_id); daily.set(o.day, d);
    }
    const trend = [...daily.values()].sort((a, b) => (a.day < b.day ? -1 : 1)).map((d) => ({ day: d.day, sales: d.sales, orders: d.orders, affiliates: d.affiliates.size }));
    return json({ data: { range: rg, totals: { sales: trend.reduce((t, x) => t + x.sales, 0), orders: trend.reduce((t, x) => t + x.orders, 0) }, trend } }, 200, h);
  } catch (e) {
    return json({ error: `Gagal membaca tren affiliate: ${(e as Error).message}` }, 500, h);
  }
}

// Naik daun: penjualan periode terpilih dibanding periode sebelumnya dengan panjang yang sama
async function shopeeKolRising(url: URL, h: Record<string, string>): Promise<Response> {
  const cid = url.searchParams.get('connection_id') ?? '';
  const rg = kolRangeOf(url);
  if (!/^[0-9a-f-]{36}$/.test(cid) || !rg) return json({ error: 'parameter tidak valid' }, 400, h);
  try {
    const len = Math.round((Date.parse(rg.hi) - Date.parse(rg.lo)) / DAY_MS) + 1;
    const prevHi = new Date(Date.parse(rg.lo) - DAY_MS).toISOString().slice(0, 10);
    const prevLo = new Date(Date.parse(rg.lo) - len * DAY_MS).toISOString().slice(0, 10);
    const all = await kolShopeeOrderList(cid);
    const cur = kolAggregate(all.filter((o) => kolInRange(o.day, rg.lo, rg.hi)));
    const prev = kolAggregate(all.filter((o) => kolInRange(o.day, prevLo, prevHi)));
    const prof = await kolShopeeProfiles(cid);
    const rows = [...cur.keys()].map((id) => {
      const c = cur.get(id)!; const pv = prev.get(id) ?? { sales: 0, orders: 0 };
      return {
        affiliate_id: id, name: prof.get(id)?.name ?? null, username: prof.get(id)?.username ?? null, thumbnail: prof.get(id)?.thumbnail ?? null,
        sales: c.sales, orders: c.orders, prev_sales: pv.sales, prev_orders: pv.orders,
        gain: c.sales - pv.sales, growth_pct: pv.sales > 0 ? ((c.sales - pv.sales) / pv.sales) * 100 : null,
      };
    }).filter((r) => r.sales > 0 && r.gain > 0).sort((a, b) => b.gain - a.gain).slice(0, 10);
    return json({ data: { range: rg, previous: { from: prevLo, to: prevHi }, affiliates: rows } }, 200, h);
  } catch (e) {
    return json({ error: `Gagal membaca affiliate naik daun: ${(e as Error).message}` }, 500, h);
  }
}

async function shopeeKolChannels(url: URL, h: Record<string, string>): Promise<Response> {
  const cid = url.searchParams.get('connection_id') ?? '';
  const rg = kolRangeOf(url);
  if (!/^[0-9a-f-]{36}$/.test(cid) || !rg) return json({ error: 'parameter tidak valid' }, 400, h);
  try {
    const mine = (await kolShopeeOrderList(cid)).filter((o) => kolInRange(o.day, rg.lo, rg.hi));
    const m = new Map<string, { key: string; label: string; orders: number; sales: number; commission: number; sources: Set<string> }>();
    for (const k of [...Object.keys(KOL_CHANNELS), 'lainnya']) m.set(k, { key: k, label: KOL_CHANNEL_LABEL[k], orders: 0, sales: 0, commission: 0, sources: new Set() });
    for (const o of mine) {
      const c = m.get(o.channel_key)!;
      c.orders += 1; c.sales += o.sales; c.commission += o.commission; c.sources.add(o.channel);
    }
    const channels = [...m.values()].map((c) => ({ key: c.key, label: c.label, orders: c.orders, sales: c.sales, commission: c.commission, sources: [...c.sources] }));
    return json({ data: { range: rg, marketplace: 'shopee', channels, total_sales: channels.reduce((t, c) => t + c.sales, 0) } }, 200, h);
  } catch (e) {
    return json({ error: `Gagal membaca channel Shopee: ${(e as Error).message}` }, 500, h);
  }
}

// Video dan live Shopee affiliate (konten AMS). Data ini snapshot dari API, tidak punya tanggal per item.
async function shopeeKolContents(url: URL, h: Record<string, string>): Promise<Response> {
  const cid = url.searchParams.get('connection_id') ?? '';
  const filter = url.searchParams.get('sales') ?? 'all';
  const rg = kolRangeOf(url);
  if (!/^[0-9a-f-]{36}$/.test(cid) || !rg || !['all', 'with', 'without'].includes(filter)) return json({ error: 'parameter tidak valid' }, 400, h);
  try {
    const agg = amsAggregate(await amsDaysInRange(cid, rg.lo, rg.hi));
    let rows = agg.contents;
    if (filter === 'with') rows = rows.filter((r) => r.has_sales);
    if (filter === 'without') rows = rows.filter((r) => !r.has_sales);
    return json({ data: { range: rg, total: agg.contents.length, with_sales: agg.contents.filter((r) => r.has_sales).length, contents: rows.slice(0, 300) } }, 200, h);
  } catch (e) {
    return json({ error: `Gagal membaca konten Shopee: ${(e as Error).message}` }, 500, h);
  }
}

// ---- TikTok: creator affiliate dari sesi live akun affiliate, video, pesanan, dan permintaan sampel ----
async function ttKolLives(cid: string, rg: { lo: string; hi: string } | null): Promise<any[]> {
  const rows: any[] = await fetchAll('tiktok_live_sessions',
    'live_id,creator_open_id,creator_user_name,creator_nick_name,live_attributed_gmv,live_attributed_items_sold,attributed_customers,views,start_time,currency',
    cid, 'live_id', (q) => q.eq('account_type', 'AFFILIATE_ACCOUNTS'));
  return rows.map((r) => ({ ...r, day: kolDay(r.start_time) })).filter((r) => !rg || kolInRange(r.day, rg.lo, rg.hi));
}

async function ttKolCreators(url: URL, h: Record<string, string>): Promise<Response> {
  const cid = url.searchParams.get('connection_id') ?? '';
  const rg = kolRangeOf(url);
  if (!/^[0-9a-f-]{36}$/.test(cid) || !rg) return json({ error: 'parameter tidak valid' }, 400, h);
  try {
    const m = new Map<string, any>();
    for (const r of await ttKolLives(cid, rg)) {
      const id = String(r.creator_open_id ?? ''); if (!id) continue;
      const c = m.get(id) ?? { creator_open_id: id, username: r.creator_user_name ?? null, nick_name: r.creator_nick_name ?? null, lives: 0, gmv: 0, items: 0, customers: 0, views: 0, last_live: null, currency: r.currency ?? 'IDR' };
      c.lives += 1; c.gmv += amsN(r.live_attributed_gmv); c.items += amsN(r.live_attributed_items_sold); c.customers += amsN(r.attributed_customers); c.views += amsN(r.views);
      if (!c.last_live || r.day > c.last_live) c.last_live = r.day;
      m.set(id, c);
    }
    const creators = [...m.values()].sort((a, b) => b.gmv - a.gmv).slice(0, 200);
    return json({ data: { range: rg, total: m.size, creators } }, 200, h);
  } catch (e) {
    return json({ error: `Gagal membaca creator TikTok: ${(e as Error).message}` }, 500, h);
  }
}

async function ttKolCreatorDetail(url: URL, h: Record<string, string>): Promise<Response> {
  const cid = url.searchParams.get('connection_id') ?? '';
  const oid = url.searchParams.get('creator_open_id') ?? '';
  const rg = kolRangeOf(url);
  if (!/^[0-9a-f-]{36}$/.test(cid) || !oid || oid.length > 200 || !rg) return json({ error: 'parameter tidak valid' }, 400, h);
  try {
    const lives = (await ttKolLives(cid, rg)).filter((r) => String(r.creator_open_id) === oid);
    const daily = new Map<string, { day: string; gmv: number; lives: number }>();
    for (const r of lives) { const d = daily.get(r.day) ?? { day: r.day, gmv: 0, lives: 0 }; d.gmv += amsN(r.live_attributed_gmv); d.lives += 1; daily.set(r.day, d); }
    const videos: any[] = (await ttVideoAgg(cid, rg.lo, rg.hi, oid)).map((v) => ({ id: v.id, title: v.title, gmv: v.gmv, currency: v.currency, views: v.views, likes: v.likes, shares: v.shares, items_sold: v.items_sold, product_clicks: v.product_clicks, thumbnail: null }));
    const profile = lives[0] ? { creator_open_id: oid, username: lives[0].creator_user_name ?? null, nick_name: lives[0].creator_nick_name ?? null } : (videos.length ? { creator_open_id: oid, username: null, nick_name: null } : null);
    return json({ data: {
      range: rg, profile,
      totals: { lives: lives.length, gmv: lives.reduce((t, r) => t + amsN(r.live_attributed_gmv), 0), items: lives.reduce((t, r) => t + amsN(r.live_attributed_items_sold), 0), views: lives.reduce((t, r) => t + amsN(r.views), 0), videos: videos.length },
      trend: [...daily.values()].sort((a, b) => (a.day < b.day ? -1 : 1)),
      lives: lives.sort((a, b) => (a.day < b.day ? 1 : -1)).slice(0, 50).map((r) => ({ live_id: r.live_id, day: r.day, gmv: amsN(r.live_attributed_gmv), items: amsN(r.live_attributed_items_sold), customers: amsN(r.attributed_customers), views: amsN(r.views), currency: r.currency })),
      videos: videos.sort((a, b) => b.gmv - a.gmv).slice(0, 50),
      snapshot_videos: false,
    } }, 200, h);
  } catch (e) {
    return json({ error: `Gagal membaca detail creator: ${(e as Error).message}` }, 500, h);
  }
}

async function ttKolTrend(url: URL, h: Record<string, string>): Promise<Response> {
  const cid = url.searchParams.get('connection_id') ?? '';
  const rg = kolRangeOf(url);
  if (!/^[0-9a-f-]{36}$/.test(cid) || !rg) return json({ error: 'parameter tidak valid' }, 400, h);
  try {
    const daily = new Map<string, { day: string; live_gmv: number; lives: number; orders: number }>();
    const get = (d: string) => daily.get(d) ?? { day: d, live_gmv: 0, lives: 0, orders: 0 };
    for (const r of await ttKolLives(cid, rg)) { const d = get(r.day); d.live_gmv += amsN(r.live_attributed_gmv); d.lives += 1; daily.set(r.day, d); }
    const seenOrd = new Set<string>();
    for (const r of await apiRowsKeyed(cid, 'tt.affiliate_orders', (k) => keyWinOverlaps(k, rg.lo, rg.hi, 30))) for (const o of (r.payload?.orders ?? [])) {
      if (!o?.id || seenOrd.has(String(o.id))) continue;
      seenOrd.add(String(o.id));
      const day = o.create_time ? new Date((Number(o.create_time) + 7 * 3600) * 1000).toISOString().slice(0, 10) : '';
      if (!kolInRange(day, rg.lo, rg.hi)) continue;
      const d = get(day); d.orders += 1; daily.set(day, d);
    }
    const trend = [...daily.values()].sort((a, b) => (a.day < b.day ? -1 : 1));
    return json({ data: { range: rg, totals: { live_gmv: trend.reduce((t, x) => t + x.live_gmv, 0), lives: trend.reduce((t, x) => t + x.lives, 0), orders: trend.reduce((t, x) => t + x.orders, 0) }, trend } }, 200, h);
  } catch (e) {
    return json({ error: `Gagal membaca tren TikTok: ${(e as Error).message}` }, 500, h);
  }
}

async function ttKolRising(url: URL, h: Record<string, string>): Promise<Response> {
  const cid = url.searchParams.get('connection_id') ?? '';
  const rg = kolRangeOf(url);
  if (!/^[0-9a-f-]{36}$/.test(cid) || !rg) return json({ error: 'parameter tidak valid' }, 400, h);
  try {
    const len = Math.round((Date.parse(rg.hi) - Date.parse(rg.lo)) / DAY_MS) + 1;
    const prevHi = new Date(Date.parse(rg.lo) - DAY_MS).toISOString().slice(0, 10);
    const prevLo = new Date(Date.parse(rg.lo) - len * DAY_MS).toISOString().slice(0, 10);
    const all = await ttKolLives(cid, null);
    const agg = (lo: string, hi: string) => {
      const m = new Map<string, { gmv: number; lives: number; name: string | null; username: string | null }>();
      for (const r of all) {
        if (!kolInRange(r.day, lo, hi)) continue;
        const id = String(r.creator_open_id ?? ''); if (!id) continue;
        const c = m.get(id) ?? { gmv: 0, lives: 0, name: r.creator_nick_name ?? null, username: r.creator_user_name ?? null };
        c.gmv += amsN(r.live_attributed_gmv); c.lives += 1; m.set(id, c);
      }
      return m;
    };
    const cur = agg(rg.lo, rg.hi), prev = agg(prevLo, prevHi);
    const rows = [...cur.entries()].map(([id, c]) => {
      const pv = prev.get(id) ?? { gmv: 0, lives: 0 };
      return { creator_open_id: id, name: c.name, username: c.username, gmv: c.gmv, lives: c.lives, prev_gmv: pv.gmv, gain: c.gmv - pv.gmv, growth_pct: pv.gmv > 0 ? ((c.gmv - pv.gmv) / pv.gmv) * 100 : null };
    }).filter((r) => r.gmv > 0 && r.gain > 0).sort((a, b) => b.gain - a.gain).slice(0, 10);
    return json({ data: { range: rg, previous: { from: prevLo, to: prevHi }, creators: rows } }, 200, h);
  } catch (e) {
    return json({ error: `Gagal membaca creator naik daun: ${(e as Error).message}` }, 500, h);
  }
}

// Channel TikTok: video affiliate (snapshot dari API) dan live affiliate (periode terpilih).
// Link share, showcase, dan social media belum tersedia dari API TikTok.
async function ttKolChannels(url: URL, h: Record<string, string>): Promise<Response> {
  const cid = url.searchParams.get('connection_id') ?? '';
  const rg = kolRangeOf(url);
  if (!/^[0-9a-f-]{36}$/.test(cid) || !rg) return json({ error: 'parameter tidak valid' }, 400, h);
  try {
    const lives = await ttKolLives(cid, rg);
    const vids = (await ttVideoAgg(cid, rg.lo, rg.hi)).filter((v) => v.scope === 'affiliate');
    const videoGmv = vids.reduce((t, v) => t + v.gmv, 0), videoCount = vids.length;
    const liveGmv = lives.reduce((t, r) => t + amsN(r.live_attributed_gmv), 0);
    return json({ data: { range: rg, marketplace: 'tiktok', channels: [
      { key: 'video', label: 'Video', sales: videoGmv, count: videoCount, snapshot: false },
      { key: 'live', label: 'Live', sales: liveGmv, count: lives.length, snapshot: false },
      { key: 'link_share', label: 'Link share', unavailable: true },
      { key: 'showcase', label: 'Showcase', unavailable: true },
      { key: 'social_media', label: 'Social media', unavailable: true },
    ], total_sales: videoGmv + liveGmv } }, 200, h);
  } catch (e) {
    return json({ error: `Gagal membaca channel TikTok: ${(e as Error).message}` }, 500, h);
  }
}

// Video affiliate dan brand (snapshot dari API), dengan filter sales. Thumbnail belum tersedia dari endpoint ini.
async function ttKolVideos(url: URL, h: Record<string, string>): Promise<Response> {
  const cid = url.searchParams.get('connection_id') ?? '';
  const scope = url.searchParams.get('scope') ?? 'all';
  const sales = url.searchParams.get('sales') ?? 'all';
  // Tanpa rentang, pakai 30 hari terakhir (dashboard lama belum mengirim rentang)
  const rg = kolRangeOf(url) ?? { lo: bfAddDays(bfYesterday(), -29), hi: bfYesterday() };
  if (!/^[0-9a-f-]{36}$/.test(cid) || !['all', 'brand', 'affiliate'].includes(scope) || !['all', 'with', 'without'].includes(sales)) return json({ error: 'parameter tidak valid' }, 400, h);
  try {
    const all = await ttVideoAgg(cid, rg.lo, rg.hi);
    let rows = all;
    if (scope !== 'all') rows = rows.filter((r) => r.scope === scope);
    if (sales === 'with') rows = rows.filter((r) => r.has_sales);
    if (sales === 'without') rows = rows.filter((r) => !r.has_sales);
    rows.sort((a, b) => b.gmv - a.gmv);
    return json({ data: { range: rg, counts: { all: all.length, brand: all.filter((r) => r.scope === 'brand').length, affiliate: all.filter((r) => r.scope === 'affiliate').length, with_sales: all.filter((r) => r.has_sales).length }, videos: rows.slice(0, 300) } }, 200, h);
  } catch (e) {
    return json({ error: `Gagal membaca video: ${(e as Error).message}` }, 500, h);
  }
}

// Permintaan sampel dari creator (TikTok). Disinkron tiap jam; status dan tinjauan memakai endpoint TikTok.
const SAMPLE_EVERY_MS = 60 * 60 * 1000;
async function ttSampleSync(conn: any): Promise<void> {
  const secret = conn.app_secret_vault_name ? await readSecret(conn.app_secret_vault_name) : null;
  if (!secret) throw new Error('App Secret belum diisi');
  const token = await tiktokAccessToken(conn, secret);
  // Dilanjutkan dari halaman terakhir tiap jam (maks 40 halaman per run), supaya tidak melebihi batas waktu fungsi
  let cursor = (await getState(`samples:${conn.id}:cursor`)) ?? '';
  let page = Number((await getState(`samples:${conn.id}:page`)) ?? 0) || 0;
  for (let i = 0; i < 40; i++) {
    const d = await tiktokApi(conn, secret, token, '/affiliate_seller/202508/sample_applications/search', { page_size: '50', ...(cursor ? { page_token: cursor } : {}) }, {}, 'POST');
    page += 1;
    await affPullSave(conn.id, 'tt.sample_applications', `p${page}`, { list: d?.sample_applications ?? [], total_count: d?.total_count ?? null });
    cursor = d?.next_page_token ?? '';
    if (!cursor) { page = 0; break; }
    await new Promise((r) => setTimeout(r, 800));
  }
  await setState(`samples:${conn.id}:cursor`, cursor);
  await setState(`samples:${conn.id}:page`, String(page));
}

async function ttSampleSafe(conn: any): Promise<void> {
  try {
    const next = Number(await getState(`samples:${conn.id}:next_at`)) || 0;
    if (Date.now() < next) return;
    await setState(`samples:${conn.id}:next_at`, String(Date.now() + SAMPLE_EVERY_MS));
    await ttSampleSync(conn);
    await setState(`samples:${conn.id}:last_error`, '');
  } catch (e) {
    await logSyncFail(conn, 'ttSample', e);
    await setState(`samples:${conn.id}:last_error`, (e as Error).message.slice(0, 400));
  }
}

async function ttKolSamples(url: URL, h: Record<string, string>): Promise<Response> {
  const cid = url.searchParams.get('connection_id') ?? '';
  const status = url.searchParams.get('status') ?? '';
  if (!/^[0-9a-f-]{36}$/.test(cid)) return json({ error: 'parameter tidak valid' }, 400, h);
  try {
    const m = new Map<string, any>();
    for (const r of await amsRows(cid, 'tt.sample_applications')) for (const x of (r.payload?.list ?? [])) {
      const id = String(x.id ?? ''); if (!id || m.has(id)) continue;
      m.set(id, { ...x, id, status: String(x.status ?? '') });
    }
    const all = [...m.values()];
    const byStatus: Record<string, number> = {};
    for (const x of all) byStatus[x.status] = (byStatus[x.status] ?? 0) + 1;
    const rows = status ? all.filter((x) => x.status === status) : all;
    const last = await getState(`samples:${cid}:last_error`);
    return json({ data: { total: all.length, by_status: byStatus, last_error: last || null, samples: rows.slice(0, 200) } }, 200, h);
  } catch (e) {
    return json({ error: `Gagal membaca permintaan sampel: ${(e as Error).message}` }, 500, h);
  }
}

// Tinjauan permintaan sampel: APPROVE atau REJECT. Dipanggil dari dashboard setelah konfirmasi.
async function ttSampleReview(req: Request, h: Record<string, string>): Promise<Response> {
  const b = await req.json().catch(() => null);
  const cid = typeof b?.connection_id === 'string' ? b.connection_id : '';
  const aid = typeof b?.application_id === 'string' ? b.application_id : '';
  const result = typeof b?.review_result === 'string' ? b.review_result : '';
  const reason = typeof b?.reject_reason === 'string' ? b.reject_reason : null;
  if (!/^[0-9a-f-]{36}$/.test(cid) || !/^\d{1,30}$/.test(aid)) return json({ error: 'parameter tidak valid' }, 400, h);
  if (!['APPROVE', 'REJECT'].includes(result)) return json({ error: 'review_result harus APPROVE atau REJECT' }, 400, h);
  if (result === 'REJECT' && !['NOT_MATCH', 'OFFLINE', 'OUT_OF_STOCK', 'OTHER'].includes(reason ?? '')) return json({ error: 'reject_reason wajib untuk REJECT' }, 400, h);
  const { data: conn } = await db.from('marketplace_connections').select('*').eq('id', cid).eq('label', 'tiktok_shop').maybeSingle();
  if (!conn) return json({ error: 'Koneksi TikTok Shop tidak ditemukan' }, 404, h);
  const secret = conn.app_secret_vault_name ? await readSecret(conn.app_secret_vault_name) : null;
  if (!secret) return json({ error: 'App Secret belum diisi' }, 409, h);
  try {
    const token = await tiktokAccessToken(conn, secret);
    const body: Record<string, string> = { review_result: result };
    if (result === 'REJECT') body.reject_reason = reason!;
    const d = await tiktokApi(conn, secret, token, `/affiliate_seller/202507/sample_applications/${aid}/review`, {}, body, 'POST');
    return json({ data: { application_id: aid, review_result: result, response: d ?? null } }, 200, h);
  } catch (e) {
    return json({ error: `Gagal mengirim tinjauan: ${(e as Error).message}` }, 500, h);
  }
}

// ---------- Shopee AMS per hari: data performa diambil per hari (period_type=Day) lalu dijumlahkan sesuai rentang ----------
const AMS_DAY_WINDOW = 90;
const AMS_RUN_BUDGET_MS = 100000;
const AMS_DAY_EVERY_MS = 60 * 60 * 1000;
const amsYmdDash = (c: string) => c.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');

async function amsDayFetch(conn: any, partnerKey: string, token: string, day: string): Promise<any> {
  const period = { period_type: 'Day', start_date: day.replace(/-/g, ''), end_date: day.replace(/-/g, '') };
  const pause = () => new Promise((r) => setTimeout(r, 300));
  const shop = await shopeeGet(conn, partnerKey, token, '/api/v2/ams/get_shop_performance', { ...period, channel: 'AllChannel', order_type: 'ConfirmedOrder' });
  await pause();
  const campaign = await shopeeGet(conn, partnerKey, token, '/api/v2/ams/get_campaign_key_metrics_performance', period);
  await pause();
  const products: any[] = [];
  for (let page = 1; page <= 20; page++) {
    const d = await shopeeGet(conn, partnerKey, token, '/api/v2/ams/get_product_performance', { ...period, channel: 'AllChannel', order_type: 'ConfirmedOrder', page_no: page, page_size: 20 });
    products.push(...(d?.list ?? []));
    if (!d?.has_more || !(d?.list ?? []).length) break;
    await pause();
  }
  const contents: any[] = [];
  // Konten wajib dipanggil per channel: ShopeeVideo dan LiveStreaming
  for (const channel of ['ShopeeVideo', 'LiveStreaming']) {
    for (let page = 1; page <= 20; page++) {
      const d = await shopeeGet(conn, partnerKey, token, '/api/v2/ams/get_content_performance', { ...period, channel, order_type: 'ConfirmedOrder', page_no: page, page_size: 20 });
      contents.push(...(d?.list ?? []));
      if (!d?.has_more || !(d?.list ?? []).length) break;
      await pause();
    }
    await pause();
  }
  return { day, shop: shop ?? null, campaign: campaign ?? null, products, contents };
}

// Mengisi data harian yang belum ada (dan menyegarkan 3 hari terakhir). Dilanjutkan di run berikutnya bila waktunya habis.
async function amsDailySync(conn: any): Promise<void> {
  const partnerKey = conn.app_secret_vault_name ? await readSecret(conn.app_secret_vault_name) : null;
  if (!partnerKey) throw new Error('Partner Key belum diisi');
  const token = await shopeeAccessToken(conn, partnerKey);
  // Tanggal data terakhir yang sudah siap dari Shopee; hari setelahnya belum bisa ditarik
  const upd = await shopeeGet(conn, partnerKey, token, '/api/v2/ams/get_performance_data_update_time', { marker_type: 'AmsMarker' });
  const latest = String(upd?.last_report_date ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(latest)) throw new Error('last_report_date tidak valid');
  await setState(`amsd:${conn.id}:latest`, latest);
  const started = Date.now();
  const errors: string[] = [];
  for (let i = 1; i <= AMS_DAY_WINDOW; i++) {
    const day = amsYmdDash(wibYmd(-i));
    if (day > latest || day < shopeeThreeMonthFloor()) continue;
    const { data: ex } = await db.from('affiliate_api_data').select('fetched_at').eq('connection_id', conn.id).eq('api', 'shopee.ams_day').eq('item_key', day).maybeSingle();
    const age = ex ? Date.now() - Date.parse(ex.fetched_at) : Infinity;
    const refresh = i <= 3 && age > 6 * 3600 * 1000;
    if (ex && !refresh) continue;
    if (Date.now() - started > AMS_RUN_BUDGET_MS) break;
    try {
      const row = await amsDayFetch(conn, partnerKey, token, day);
      await affPullSave(conn.id, 'shopee.ams_day', day, row);
    } catch (e) {
      errors.push(`${day}: ${(e as Error).message}`);
    }
  }
  if (errors.length) throw new Error(errors.slice(0, 3).join(' | ').slice(0, 400));
}

async function amsDailySafe(conn: any): Promise<void> {
  try {
    const next = Number(await getState(`amsd:${conn.id}:next_at`)) || 0;
    if (Date.now() < next) return;
    await setState(`amsd:${conn.id}:next_at`, String(Date.now() + AMS_DAY_EVERY_MS));
    await amsDailySync(conn);
    await setState(`amsd:${conn.id}:last_error`, '');
  } catch (e) {
    await logSyncFail(conn, 'amsDaily', e);
    await setState(`amsd:${conn.id}:last_error`, (e as Error).message.slice(0, 400));
    await setState(`amsd:${conn.id}:next_at`, String(Date.now() + 10 * 60 * 1000)); // coba lagi 10 menit
  }
}

// Baris harian AMS dalam rentang tanggal (YYYY-MM-DD, WIB)
async function amsDaysInRange(cid: string, lo: string, hi: string): Promise<any[]> {
  const out: any[] = [];
  for (let f = 0; ; f += 1000) {
    const { data, error } = await db.from('affiliate_api_data').select('item_key,payload')
      .eq('connection_id', cid).eq('api', 'shopee.ams_day').gte('item_key', lo).lte('item_key', hi).range(f, f + 999);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []).map((r) => r.payload));
    if (!data || data.length < 1000) break;
  }
  return out.sort((a, b) => (a.day < b.day ? -1 : 1));
}

// Penjumlahan performa AMS untuk rentang: toko per hari, kampanye, produk, dan konten
function amsAggregate(days: any[]) {
  const shopDaily: any[] = [];
  const shop = { sales: 0, orders: 0, clicks: 0, est_commission: 0, items_sold: 0, total_buyers: 0, new_buyers: 0, roi_weighted: 0 };
  const camp = { open: { sales: 0, affiliates: 0, items_sold: 0, est_commission: 0 }, targeted: { sales: 0, affiliates: 0, items_sold: 0, est_commission: 0 } };
  const prod = new Map<string, any>();
  const cont = new Map<string, any>();
  for (const d of days) {
    const s = d.shop;
    if (s) {
      const v = { day: d.day, sales: amsN(s.sales), orders: amsN(s.orders), clicks: amsN(s.clicks), est_commission: amsN(s.est_commission), items_sold: amsN(s.gross_item_sold), total_buyers: amsN(s.total_buyers), new_buyers: amsN(s.new_buyers), roi: amsN(s.roi) };
      shopDaily.push(v);
      shop.sales += v.sales; shop.orders += v.orders; shop.clicks += v.clicks; shop.est_commission += v.est_commission;
      shop.items_sold += v.items_sold; shop.total_buyers += v.total_buyers; shop.new_buyers += v.new_buyers; shop.roi_weighted += v.roi * v.sales;
    }
    const c = d.campaign;
    if (c) for (const k of ['open', 'targeted'] as const) {
      const m = c[`${k}_campaign_key_metrics`] ?? c[`${k}_campaign_key_metircs`]; // dokumen Shopee memakai ejaan 'metircs'
      if (!m) continue;
      camp[k].sales += amsN(m.sales); camp[k].affiliates += amsN(m.affiliates); camp[k].items_sold += amsN(m.items_sold); camp[k].est_commission += amsN(m.est_commission);
    }
    for (const it of d.products ?? []) {
      const id = String(it.item_id ?? ''); if (!id) continue;
      const cur = prod.get(id) ?? { item_id: id, name: it.item_name ?? null, sales: 0, clicks: 0, orders: 0, items_sold: 0, est_commission: 0 };
      cur.sales += amsN(it.sales); cur.clicks += amsN(it.clicks); cur.orders += amsN(it.orders); cur.items_sold += amsN(it.items_sold); cur.est_commission += amsN(it.est_commission);
      prod.set(id, cur);
    }
    for (const x of d.contents ?? []) {
      const id = String(x.content_id ?? ''); if (!id) continue;
      const cur = cont.get(id) ?? { content_id: id, title: x.content_title ?? null, channel: x.channel ?? null, sales: 0, orders: 0, items_sold: 0, views: 0, likes: 0, comments: 0, post_time: x.post_time ? new Date(Number(x.post_time) * 1000).toISOString() : null };
      cur.sales += amsN(x.sales); cur.orders += amsN(x.orders); cur.items_sold += amsN(x.items_sold); cur.views += amsN(x.views); cur.likes += amsN(x.likes); cur.comments += amsN(x.comments);
      cont.set(id, cur);
    }
  }
  return {
    shop: { ...shop, roi: shop.sales ? shop.roi_weighted / shop.sales : null, roi_weighted: undefined },
    shop_daily: shopDaily,
    campaigns: camp,
    products: [...prod.values()].sort((a, b) => b.sales - a.sales),
    contents: [...cont.values()].map((c) => ({ ...c, type: c.channel === 'LiveStreaming' ? 'live' : 'video', has_sales: c.sales > 0 })).sort((a, b) => b.sales - a.sales),
  };
}

// Tanggal hari ini (WIB) dalam format YYYY-MM-DD, untuk kunci pencatatan harian
const todayDash = (): string => amsYmdDash(wibYmd(0));
// Dari baris yang punya kunci d{YYYY-MM-DD}..., ambil hanya hari terbaru. Baris lama tanpa tanggal dibiarkan.
function latestDayOnly(rows: any[]): any[] {
  const days = rows.map((r) => /^d(\d{4}-\d{2}-\d{2})/.exec(String(r.item_key ?? ''))?.[1]).filter(Boolean) as string[];
  if (!days.length) return rows;
  const max = days.sort().at(-1)!;
  return rows.filter((r) => String(r.item_key ?? '').startsWith(`d${max}`));
}
async function apiRowsRaw(cid: string, api: string): Promise<{ data: any[] | null; error: any }> {
  return apiRows(cid, api);
}

// Membaca hanya kunci yang lolos filter (berdasarkan tanggal di kunci), supaya ringkasan tidak memuat seluruh histori
async function apiRowsKeyed(cid: string, api: string, keep: (key: string) => boolean): Promise<any[]> {
  const keys: string[] = [];
  for (let f = 0; ; f += 1000) {
    const { data, error } = await db.from('affiliate_api_data').select('item_key').eq('connection_id', cid).eq('api', api).range(f, f + 999);
    if (error) throw new Error(error.message);
    for (const r of data ?? []) if (keep(String(r.item_key))) keys.push(String(r.item_key));
    if (!data || data.length < 1000) break;
  }
  const out: any[] = [];
  for (let i = 0; i < keys.length; i += 100) {
    const { data, error } = await db.from('affiliate_api_data').select('item_key,payload').eq('connection_id', cid).eq('api', api).in('item_key', keys.slice(i, i + 100));
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
  }
  return out;
}
// Kunci w{awal}:... (jendela) relevan bila jendelanya beririsan dengan rentang; kunci tanpa tanggal selalu relevan
const keyWinOverlaps = (key: string, lo: string, hi: string, winDays: number): boolean => {
  const m = /^w(\d{4}-\d{2}-\d{2}):/.exec(key);
  if (!m) return true;
  return m[1] <= hi && bfAddDays(m[1], winDays - 1) >= lo;
};
// Kunci d{tanggal}:... relevan bila tanggalnya di dalam rentang
const keyDayIn = (key: string, lo: string, hi: string): boolean => {
  const m = /^d(\d{4}-\d{2}-\d{2})/.exec(key);
  return !!m && m[1] >= lo && m[1] <= hi;
};

// Membaca seluruh baris satu jenis data untuk satu koneksi (berhalaman, tanpa batas 1000 baris)
async function apiRows(cid: string, api: string): Promise<{ data: any[] | null; error: any }> {
  try {
    return { data: await amsRows(cid, api), error: null };
  } catch (e) {
    return { data: null, error: { message: (e as Error).message } };
  }
}

// ---------- Backfill histori: per jendela tanggal, bisa dilanjutkan, berhenti saat API tidak punya data lagi ----------
const BF_FLOOR = '2024-01-01';
const BF_WIN = 30;
const BF_BUDGET_MS = 90000;
const BF_MAX_PAGES = 80;
const BF_EMPTY_STOP = 4;
const bfAddDays = (d: string, n: number): string => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
const bfYesterday = (): string => amsYmdDash(wibYmd(-1));

async function bfGet(cid: string, src: string): Promise<any> {
  const v = await getState(`bf:${cid}:${src}`);
  return v ? JSON.parse(v) : { end: null, streak: 0, done: false, windows: 0, records: 0 };
}
async function bfSet(cid: string, src: string, st: any): Promise<void> {
  await setState(`bf:${cid}:${src}`, JSON.stringify(st));
}

// Pesanan affiliate TikTok pada satu jendela (create_time dalam detik, WIB)
async function bfTtOrders(conn: any, secret: string, token: string, start: string, end: string): Promise<number> {
  const ge = Math.floor(Date.parse(`${start}T00:00:00+07:00`) / 1000), lt = Math.floor(Date.parse(`${end}T23:59:59+07:00`) / 1000);
  let pageToken = '', total = 0;
  for (let i = 1; i <= BF_MAX_PAGES; i++) {
    const d: any = await tiktokApi(conn, secret, token, '/affiliate_seller/202410/orders/search', { page_size: '50', ...(pageToken ? { page_token: pageToken } : {}) }, { create_time_ge: ge, create_time_lt: lt }, 'POST');
    const orders = d?.orders ?? [];
    total += orders.length;
    await affPullSave(conn.id, 'tt.affiliate_orders', `w${start}:p${i}`, { orders, window: { start, end } });
    pageToken = d?.next_page_token ?? '';
    if (!pageToken || !orders.length) break;
    await new Promise((r) => setTimeout(r, 800));
  }
  return total;
}

// Konversi affiliate Shopee pada satu jendela (place_order_time, maksimal 3 bulan per permintaan)
async function bfShopeeConv(conn: any, partnerKey: string, token: string, start: string, end: string): Promise<number> {
  const s = Math.floor(Date.parse(`${start}T00:00:00+07:00`) / 1000), e = Math.floor(Date.parse(`${end}T23:59:59+07:00`) / 1000);
  let total = 0;
  for (let p = 1; p <= BF_MAX_PAGES; p++) {
    const d: any = await shopeeGet(conn, partnerKey, token, '/api/v2/ams/get_conversion_report', { page_no: p, page_size: 200, place_order_time_start: s, place_order_time_end: e });
    const list: any[] = d?.list ?? [];
    total += list.length;
    await affPullSave(conn.id, 'shopee.conversion', `w${start}:p${p}`, { list, total_count: d?.total_count ?? null, window: { start, end } });
    if (!d?.has_more || !list.length) break;
    await new Promise((r) => setTimeout(r, 800));
  }
  return total;
}

// Awal tiga bulan kalender terakhir (bulan berjalan + 2 bulan sebelumnya), tanggal 1
function shopeeThreeMonthFloor(): string {
  const d = new Date();
  d.setUTCMonth(d.getUTCMonth() - 2);
  d.setUTCDate(1);
  return d.toISOString().slice(0, 10);
}

// Backfill kampanye TikTok Ads per jendela 30 hari untuk setiap akun iklan (baris per kampanye per hari)
const BF_ADS_WIN = 30;
async function backfillAdsSafe(conn: any): Promise<void> {
  // Jeda antar run supaya beban CPU per menit tidak melampaui batas Edge Function
  const thrKey = `thr:${conn.id}:bf_ads`;
  if (Date.now() < (Number(await getState(thrKey)) || 0)) return;
  await setState(thrKey, String(Date.now() + 5 * 60 * 1000));
  try {
    const st = await bfGet(conn.id, 'tt_ads');
    if (st.done) return;
    const token = await readSecret(secretName(conn.id, 'access_token'));
    if (!token) throw new Error('Akses TikTok Ads belum ada. Hubungkan ulang akun.');
    const ids: string[] = JSON.parse((await getState(`ads:${conn.id}:advertisers`)) || '[]');
    if (!ids.length) throw new Error('Tidak ada akun iklan yang terhubung');
    const floor = BF_FLOOR;
    const started = Date.now();
    let cur = st;
    while (!cur.done && Date.now() - started < BF_BUDGET_MS) {
      const end = cur.end ?? bfYesterday();
      let start = bfAddDays(end, -(BF_ADS_WIN - 1));
      if (start < floor) start = floor;
      if (end < floor) { cur = { ...cur, done: true }; break; }
      let n = 0;
      for (const id of ids) {
        for (let page = 1; page <= 30; page++) {
          const d: any = await adsGet(token, '/report/integrated/get/', { advertiser_id: id, service_type: 'AUCTION', report_type: 'BASIC', data_level: 'AUCTION_CAMPAIGN',
            dimensions: ['campaign_id', 'stat_time_day'], metrics: ['spend', 'impressions', 'clicks', 'conversion', 'total_onsite_shopping_value', 'onsite_shopping_roas', 'total_purchase_value', 'complete_payment_roas'], start_date: start, end_date: end, page, page_size: 200 });
          const list = d.list ?? [];
          n += list.length;
          await affPullSave(conn.id, 'tt_ads.campaign_daily', `w${start}:${id}:p${page}`, { list, page_info: d.page_info ?? null, window: { start, end } });
          if (Number(d.page_info?.total_page ?? 1) <= page || !list.length) break;
        }
      }
      cur = {
        end: bfAddDays(start, -1),
        streak: n === 0 ? cur.streak + 1 : 0,
        windows: cur.windows + 1,
        records: cur.records + n,
        done: (n === 0 ? cur.streak + 1 : 0) >= BF_EMPTY_STOP || bfAddDays(start, -1) < floor,
        last: { start, end, records: n, at: new Date().toISOString() },
      };
      await bfSet(conn.id, 'tt_ads', cur);
    }
    await bfSet(conn.id, 'tt_ads', cur);
    await setState(`bf:${conn.id}:tt_ads:last_error`, '');
  } catch (e) {
    await logSyncFail(conn, 'backfillAds', e);
    await setState(`bf:${conn.id}:tt_ads:last_error`, (e as Error).message.slice(0, 400));
  }
}

async function backfillSafe(conn: any): Promise<void> {
  // Jeda antar run supaya beban CPU per menit tidak melampaui batas Edge Function
  const thrKey = `thr:${conn.id}:bf_orders`;
  if (Date.now() < (Number(await getState(thrKey)) || 0)) return;
  await setState(thrKey, String(Date.now() + 5 * 60 * 1000));
  const src = conn.label === 'tiktok_shop' ? 'tt_orders' : conn.label === 'shopee_affiliate' ? 'shopee_conv' : null;
  if (!src) return;
  try {
    const st = await bfGet(conn.id, src);
    if (st.done) return;
    const secret = conn.label === 'tiktok_shop' && conn.app_secret_vault_name ? await readSecret(conn.app_secret_vault_name) : null;
    const partnerKey = conn.label === 'shopee_affiliate' && conn.app_secret_vault_name ? await readSecret(conn.app_secret_vault_name) : null;
    if (src === 'tt_orders' && !secret) throw new Error('App Secret belum diisi');
    if (src === 'shopee_conv' && !partnerKey) throw new Error('Partner Key belum diisi');
    const token = src === 'tt_orders' ? await tiktokAccessToken(conn, secret!) : await shopeeAccessToken(conn, partnerKey!);
    const started = Date.now();
    let cur = st;
    // Batas awal: konversi Shopee hanya bisa diminta untuk tiga bulan kalender terakhir (aturan API)
    const floor = src === 'shopee_conv' ? shopeeThreeMonthFloor() : BF_FLOOR;
    while (!cur.done && Date.now() - started < BF_BUDGET_MS) {
      const end = cur.end ?? bfYesterday();
      let start = bfAddDays(end, -(BF_WIN - 1));
      if (start < floor) start = floor;
      if (end < floor) { cur = { ...cur, done: true }; break; }
      const n = src === 'tt_orders' ? await bfTtOrders(conn, secret!, token, start, end) : await bfShopeeConv(conn, partnerKey!, token, start, end);
      cur = {
        end: bfAddDays(start, -1),
        streak: n === 0 ? cur.streak + 1 : 0,
        windows: cur.windows + 1,
        records: cur.records + n,
        done: (n === 0 ? cur.streak + 1 : 0) >= BF_EMPTY_STOP || bfAddDays(start, -1) < floor,
        last: { start, end, records: n, at: new Date().toISOString() },
      };
      await bfSet(conn.id, src, cur);
    }
    await bfSet(conn.id, src, cur);
    await setState(`bf:${conn.id}:${src}:last_error`, '');
  } catch (e) {
    await logSyncFail(conn, 'backfill', e);
    await setState(`bf:${conn.id}:${src}:last_error`, (e as Error).message.slice(0, 400));
  }
}

// ---------- Video TikTok per hari: histori penuh, satu tarikan per hari (start = end - 1 hari) ----------
const BF_EMPTY_DAYS = 30;
// Video satu hari, dipaging dan bisa dilanjutkan: token halaman disimpan per hari, berhenti saat batas waktu run habis
async function ttVideosDayResume(conn: any, secret: string, token: string, day: string, deadline: number): Promise<{ done: boolean; total: number }> {
  const k = `vday:${conn.id}:${day}`;
  let st = JSON.parse((await getState(k)) ?? '{"token":"","idx":0,"total":0,"done":false,"at":0}');
  while (!st.done && Date.now() < deadline) {
    const q: Record<string, string> = { start_date_ge: day, end_date_lt: bfAddDays(day, 1), currency: 'USD', page_size: '50', ...(st.token ? { page_token: st.token } : {}) };
    const d: any = await tiktokApi(conn, secret, token, '/analytics/202605/shop_videos/performance', q, null, 'GET');
    const videos: any[] = d?.videos ?? [];
    const idx = st.idx + 1;
    await affPullSave(conn.id, 'tt.videos_daily', `d${day}:p${idx}`, { day, videos });
    const next = d?.next_page_token ?? '';
    st = { token: next, idx, total: st.total + videos.length, done: !next || !videos.length, at: Date.now() };
    await setState(k, JSON.stringify(st));
    if (st.done) break;
    await new Promise((r) => setTimeout(r, 600));
  }
  return { done: st.done, total: st.total };
}

async function backfillVideosSafe(conn: any): Promise<void> {
  // Jeda antar run supaya beban CPU per menit tidak melampaui batas Edge Function
  const thrKey = `thr:${conn.id}:bf_videos`;
  if (Date.now() < (Number(await getState(thrKey)) || 0)) return;
  await setState(thrKey, String(Date.now() + 5 * 60 * 1000));
  try {
    const st = await bfGet(conn.id, 'tt_videos');
    if (st.done) return;
    const secret = conn.app_secret_vault_name ? await readSecret(conn.app_secret_vault_name) : null;
    if (!secret) throw new Error('App Secret belum diisi');
    const token = await tiktokAccessToken(conn, secret);
    const deadline = Date.now() + BF_BUDGET_MS;
    let cur = st;
    while (!cur.done && Date.now() < deadline) {
      const day = cur.end ?? bfYesterday();
      if (day < BF_FLOOR) { cur = { ...cur, done: true }; break; }
      let res;
      try { res = await ttVideosDayResume(conn, secret, token, day, deadline); } catch (e) {
        if (/36009002/.test((e as Error).message)) break;
        // 28001022 pada backfill = tanggal di luar batas riwayat TikTok (±180 hari): backfill selesai, jangan diulang terus
        if (/28001022/.test((e as Error).message)) { cur = { ...cur, done: true, last: { start: day, end: day, records: 0, at: new Date().toISOString() } }; break; }
        throw e;
      }
      if (!res.done) break; // hari ini belum selesai, lanjut di run berikutnya
      const n = res.total;
      const streak = n === 0 ? cur.streak + 1 : 0;
      cur = {
        end: bfAddDays(day, -1), streak, windows: cur.windows + 1, records: cur.records + n,
        done: streak >= BF_EMPTY_DAYS || bfAddDays(day, -1) < BF_FLOOR,
        last: { start: day, end: day, records: n, at: new Date().toISOString() },
      };
      await bfSet(conn.id, 'tt_videos', cur);
    }
    await bfSet(conn.id, 'tt_videos', cur);
    await setState(`bf:${conn.id}:tt_videos:last_error`, '');
  } catch (e) {
    await logSyncFail(conn, 'backfillVideos', e);
    await setState(`bf:${conn.id}:tt_videos:last_error`, (e as Error).message.slice(0, 400));
  }
}

// Tiga hari terakhir dicatat ulang: setelah 55 menit dari penarikan terakhir, halaman dimulai dari awal lagi
async function refreshVideosRecentSafe(conn: any): Promise<void> {
  try {
    const next = Number(await getState(`vidd:${conn.id}:next_at`)) || 0;
    if (Date.now() < next) return;
    await setState(`vidd:${conn.id}:next_at`, String(Date.now() + 10 * 60 * 1000));
    const secret = conn.app_secret_vault_name ? await readSecret(conn.app_secret_vault_name) : null;
    if (!secret) throw new Error('App Secret belum diisi');
    const token = await tiktokAccessToken(conn, secret);
    const deadline = Date.now() + BF_BUDGET_MS;
    for (const k of [1, 2, 3]) {
      const day = bfAddDays(bfYesterday(), -(k - 1));
      const sk = `vday:${conn.id}:${day}`;
      const st = JSON.parse((await getState(sk)) ?? '{"done":false,"at":0}');
      if (st.done && Date.now() - (st.at ?? 0) > 55 * 60 * 1000) await setState(sk, '{"token":"","idx":0,"total":0,"done":false,"at":0}');
      if (Date.now() >= deadline) break;
      await ttVideosDayResume(conn, secret, token, day, deadline);
    }
    await setState(`vidd:${conn.id}:last_error`, '');
  } catch (e) {
    await logSyncFail(conn, 'refreshVideosRecent', e);
    await setState(`vidd:${conn.id}:last_error`, (e as Error).message.slice(0, 400));
  }
}

// Video affiliate dan brand dalam rentang tanggal: satu baris per video, dijumlahkan dari baris harian (tanpa dobel per hari)
async function ttVideoAgg(cid: string, lo: string, hi: string, creatorId?: string): Promise<any[]> {
  const rows = await apiRowsKeyed(cid, 'tt.videos_daily', (k) => keyDayIn(k, lo, hi));
  const seenDay = new Set<string>();
  const m = new Map<string, any>();
  for (const r of rows) {
    const day = /^d(\d{4}-\d{2}-\d{2})/.exec(String(r.item_key ?? ''))?.[1] ?? '';
    if (!kolInRange(day, lo, hi)) continue;
    for (const v of (r.payload?.videos ?? [])) {
      const id = String(v.id ?? '');
      if (!id) continue;
      if (creatorId && String(v.creator?.open_id ?? '') !== creatorId) continue;
      const dk = `${id}|${day}`;
      if (seenDay.has(dk)) continue;
      seenDay.add(dk);
      const uname = String(v.creator?.user_name ?? '');
      const cur = m.get(id) ?? {
        id, title: v.title ?? null, creator: { open_id: v.creator?.open_id ?? null, username: uname || null, nick_name: v.creator?.nick_name ?? null },
        is_brand: KOL_BRAND_USERNAMES.includes(uname.toLowerCase()), scope: KOL_BRAND_USERNAMES.includes(uname.toLowerCase()) ? 'brand' : 'affiliate',
        gmv: 0, currency: v.gmv?.currency ?? 'USD', views: 0, likes: 0, shares: 0, items_sold: 0, product_clicks: 0, days: 0, thumbnail: null,
      };
      cur.gmv += amsN(v.gmv?.amount); cur.views += amsN(v.views); cur.likes += amsN(v.likes); cur.shares += amsN(v.shares);
      cur.items_sold += amsN(v.items_sold); cur.product_clicks += amsN(v.product_clicks); cur.days += 1;
      m.set(id, cur);
    }
  }
  return [...m.values()].map((v) => ({ ...v, has_sales: v.gmv > 0 }));
}

// ---------- Logistik TikTok: paket (histori per jendela 30 hari) dan gudang (dicatat harian) ----------
async function bfTtPackages(conn: any, secret: string, token: string, start: string, end: string): Promise<number> {
  const ge = Math.floor(Date.parse(`${start}T00:00:00+07:00`) / 1000), lt = Math.floor(Date.parse(`${end}T23:59:59+07:00`) / 1000);
  let cur = '', total = 0;
  for (let i = 1; i <= BF_MAX_PAGES; i++) {
    const d: any = await tiktokApi(conn, secret, token, '/fulfillment/202309/packages/search', { page_size: '50', ...(cur ? { page_token: cur } : {}) }, { create_time_ge: ge, create_time_lt: lt }, 'POST');
    const packages: any[] = d?.packages ?? [];
    total += packages.length;
    await affPullSave(conn.id, 'tt.packages', `w${start}:p${i}`, { packages, window: { start, end } });
    cur = d?.next_page_token ?? '';
    if (!cur || !packages.length) break;
    await new Promise((r) => setTimeout(r, 800));
  }
  return total;
}

async function backfillPackagesSafe(conn: any): Promise<void> {
  // Jeda antar run supaya beban CPU per menit tidak melampaui batas Edge Function
  const thrKey = `thr:${conn.id}:bf_packages`;
  if (Date.now() < (Number(await getState(thrKey)) || 0)) return;
  await setState(thrKey, String(Date.now() + 5 * 60 * 1000));
  try {
    const st = await bfGet(conn.id, 'tt_pkg7');
    if (st.done) return;
    const secret = conn.app_secret_vault_name ? await readSecret(conn.app_secret_vault_name) : null;
    if (!secret) throw new Error('App Secret belum diisi');
    const token = await tiktokAccessToken(conn, secret);
    const started = Date.now();
    let cur = st;
    while (!cur.done && Date.now() - started < BF_BUDGET_MS) {
      const end = cur.end ?? bfYesterday();
      const start = bfAddDays(end, -6); // 7 hari per jendela: batas 4.000 paket per jendela tidak terlampaui
      if (end < BF_FLOOR) { cur = { ...cur, done: true }; break; }
      let n = 0;
      try { n = await bfTtPackages(conn, secret, token, start, end); } catch (e) {
        if (/36009002/.test((e as Error).message)) break;
        throw e;
      }
      const streak = n === 0 ? cur.streak + 1 : 0;
      cur = { end: bfAddDays(start, -1), streak, windows: cur.windows + 1, records: cur.records + n, done: streak >= BF_EMPTY_STOP || bfAddDays(start, -1) < BF_FLOOR, last: { start, end, records: n, at: new Date().toISOString() } };
      await bfSet(conn.id, 'tt_pkg7', cur);
    }
    await bfSet(conn.id, 'tt_pkg7', cur);
    await setState(`bf:${conn.id}:tt_pkg7:last_error`, '');
  } catch (e) {
    await logSyncFail(conn, 'backfillPackages', e);
    await setState(`bf:${conn.id}:tt_pkg7:last_error`, (e as Error).message.slice(0, 400));
  }
}

// Paket maju: backfill di atas hanya berjalan mundur (selesai sampai 2023), jadi paket baru sejak 2 Des 2026
// tidak pernah ditarik (audit 17 Des). Isi celah per 7 hari tiap 5 menit, lalu tarik ulang 7 hari terakhir tiap jam.
const PKG_FWD_START = '2026-12-02';
async function forwardPackagesSafe(conn: any): Promise<void> {
  const key = `pkgfwd:${conn.id}`;
  const st = JSON.parse((await getState(key)) || '{}') as { cur?: string; next_at?: number };
  if (Date.now() < (st.next_at ?? 0)) return;
  const today = todayDash();
  const recentStart = bfAddDays(today, -6);
  const cur = st.cur ?? PKG_FWD_START;
  const catchingUp = cur < recentStart;
  const start = catchingUp ? cur : recentStart;
  const end = catchingUp ? bfAddDays(cur, 6) : today;
  await setState(key, JSON.stringify({ ...st, next_at: Date.now() + (catchingUp ? 5 : 60) * 60 * 1000 }));
  try {
    const secret = conn.app_secret_vault_name ? await readSecret(conn.app_secret_vault_name) : null;
    if (!secret) throw new Error('App Secret belum diisi');
    const token = await tiktokAccessToken(conn, secret);
    const n = await bfTtPackages(conn, secret, token, start, end);
    await setState(key, JSON.stringify({ cur: catchingUp ? bfAddDays(cur, 7) : cur, next_at: Date.now() + (catchingUp ? 5 : 60) * 60 * 1000, last: { start, end, records: n, at: new Date().toISOString() } }));
  } catch (e) {
    if (/36009002/.test((e as Error).message)) return; // batas laju: coba di jadwal berikutnya
    await logSyncFail(conn, 'forwardPackages', e);
  }
}

// Gudang: tidak punya parameter tanggal, jadi dicatat harian (kunci d{tanggal})
async function warehousesDailySafe(conn: any): Promise<void> {
  try {
    const next = Number(await getState(`wh:${conn.id}:next_at`)) || 0;
    if (Date.now() < next) return;
    await setState(`wh:${conn.id}:next_at`, String(Date.now() + 60 * 60 * 1000));
    const secret = conn.app_secret_vault_name ? await readSecret(conn.app_secret_vault_name) : null;
    if (!secret) throw new Error('App Secret belum diisi');
    const token = await tiktokAccessToken(conn, secret);
    const d: any = await tiktokApi(conn, secret, token, '/logistics/202309/warehouses', {}, null, 'GET');
    await affPullSave(conn.id, 'tt.warehouses', `d${todayDash()}`, { warehouses: d?.warehouses ?? d?.warehouse_list ?? [], raw_keys: Object.keys(d ?? {}) });
    await setState(`wh:${conn.id}:last_error`, '');
  } catch (e) {
    await logSyncFail(conn, 'warehousesDaily', e);
    await setState(`wh:${conn.id}:last_error`, (e as Error).message.slice(0, 400));
  }
}

// Paket dalam rentang (create_time), satu baris per ID paket
async function ttPackagesInRange(cid: string, lo: string, hi: string): Promise<any[]> {
  const loS = Math.floor(Date.parse(`${lo}T00:00:00+07:00`) / 1000), hiS = Math.floor(Date.parse(`${hi}T23:59:59+07:00`) / 1000);
  const m = new Map<string, any>();
  for (const r of await apiRowsKeyed(cid, 'tt.packages', (k) => keyWinOverlaps(k, lo, hi, 7))) for (const p of (r.payload?.packages ?? [])) {
    const id = String(p.id ?? ''); if (!id) continue;
    const ct = Number(p.create_time ?? 0);
    if (ct < loS || ct > hiS) continue;
    // Paket bisa muncul di beberapa jendela (sync maju menarik ulang 7 hari): pakai versi dengan update_time terbaru
    const prev = m.get(id);
    if (prev && prev.update_time && (!p.update_time || new Date(Number(p.update_time) * 1000).toISOString() <= prev.update_time)) continue;
    m.set(id, { id, status: String(p.status ?? ''), create_time: new Date(ct * 1000).toISOString(), update_time: p.update_time ? new Date(Number(p.update_time) * 1000).toISOString() : null, order_ids: (p.orders ?? []).map((o: any) => String(o.id ?? '')) });
  }
  return [...m.values()];
}

// Pesanan affiliate TikTok (affiliate seller): 28 hari terakhir, dipaging, diulang tiap jam.
const AFF_ORDERS_EVERY_MS = 60 * 60 * 1000;
async function affOrdersSync(conn: any): Promise<void> {
  const secret = conn.app_secret_vault_name ? await readSecret(conn.app_secret_vault_name) : null;
  if (!secret) throw new Error('App Secret belum diisi');
  const token = await tiktokAccessToken(conn, secret);
  const nowS = Math.floor(Date.now() / 1000);
  const body = { create_time_ge: nowS - 28 * 86400, create_time_lt: nowS };
  let pageToken = '';
  let page = 0;
  for (let i = 1; i <= 40; i++) {
    const params: Record<string, string> = { page_size: '50', ...(pageToken ? { page_token: pageToken } : {}) };
    const d: any = await tiktokApi(conn, secret, token, '/affiliate_seller/202410/orders/search', params, body, 'POST');
    page = i;
    await affPullSave(conn.id, 'tt.affiliate_orders', `p${i}`, { orders: d?.orders ?? [], total_count: d?.total_count ?? null });
    pageToken = d?.next_page_token ?? '';
    if (!pageToken || !(d?.orders ?? []).length) break;
    await new Promise((r) => setTimeout(r, 800));
  }
  await setState(`affo:${conn.id}:last`, JSON.stringify({ pages: page, at: new Date().toISOString() }));
}

async function affOrdersSafe(conn: any): Promise<void> {
  try {
    const next = Number(await getState(`affo:${conn.id}:next_at`)) || 0;
    if (Date.now() < next) return;
    await setState(`affo:${conn.id}:next_at`, String(Date.now() + AFF_ORDERS_EVERY_MS));
    await affOrdersSync(conn);
  } catch (e) {
    await logSyncFail(conn, 'affOrders', e);
    await setState(`affo:${conn.id}:last_error`, (e as Error).message.slice(0, 400));
  }
}

// Ringkasan pesanan affiliate untuk rentang tanggal (WIB): pesanan, item, GMV, komisi, creator, dan produk teratas
async function affOrdersSummary(url: URL, h: Record<string, string>): Promise<Response> {
  const cid = url.searchParams.get('connection_id') ?? '';
  const from = url.searchParams.get('from') ?? '';
  const to = url.searchParams.get('to') ?? '';
  if (!/^[0-9a-f-]{36}$/.test(cid) || !/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
    return json({ error: 'parameter tidak valid' }, 400, h);
  }
  const lo = from <= to ? from : to, hi = from <= to ? to : from;
  const loS = Math.floor(Date.parse(`${lo}T00:00:00+07:00`) / 1000), hiS = Math.floor(Date.parse(`${hi}T23:59:59+07:00`) / 1000);
  try {
    const { data, error } = { data: await apiRowsKeyed(cid, 'tt.affiliate_orders', (k) => keyWinOverlaps(k, lo, hi, 30)), error: null as any };
    if (error) throw new Error(error.message);
    const orders = new Map<string, any>();
    for (const r of data ?? []) for (const o of (r.payload?.orders ?? [])) {
      if (o?.id && o.create_time >= loS && o.create_time <= hiS) orders.set(String(o.id), o);
    }
    const num = (v: any) => Number(v?.amount ?? 0);
    const t = { orders: 0, items: 0, gmv: 0, commission: 0, currency: 'IDR' };
    const creators = new Map<string, any>();
    const products = new Map<string, any>();
    for (const o of orders.values()) {
      t.orders += 1;
      for (const s of (o.skus ?? [])) {
        const qty = Number(s.quantity ?? 0);
        const gmv = num(s.price) * qty;
        const comm = num(s.actual_paid_commission) || num(s.estimated_paid_commission);
        t.items += qty; t.gmv += gmv; t.commission += comm;
        const c = s.creator_username ?? '-';
        const cc = creators.get(c) ?? { creator: c, orders: 0, gmv: 0, commission: 0 };
        cc.orders += 1; cc.gmv += gmv; cc.commission += comm; creators.set(c, cc);
        const pid = String(s.product_id ?? '-');
        const pp = products.get(pid) ?? { product_id: pid, items: 0, gmv: 0, commission: 0 };
        pp.items += qty; pp.gmv += gmv; pp.commission += comm; products.set(pid, pp);
      }
    }
    // Nama produk diambil dari katalog produk toko (order hanya membawa product_id)
    const { data: catalog } = await db.from('tiktok_products').select('product_id,title').eq('connection_id', cid).limit(5000);
    const names = new Map((catalog ?? []).map((p: any) => [String(p.product_id), p.title ?? null]));
    const topProducts = [...products.values()].map((p) => ({ ...p, name: names.get(p.product_id) ?? null }))
      .sort((a, b) => b.gmv - a.gmv).slice(0, 15);
    return json({ data: {
      totals: t,
      creators: [...creators.values()].sort((a, b) => b.gmv - a.gmv).slice(0, 15),
      products: topProducts,
    } }, 200, h);
  } catch (e) {
    return json({ error: `Gagal membaca pesanan affiliate: ${(e as Error).message}` }, 500, h);
  }
}

// Uji izin dan parameter tahap 2 (sekali per versi): affiliate TikTok (POST search) dan Shopee Affiliate.
// Hasil per endpoint disimpan di sync_state dengan kunci probe4:{conn}:{nama}.
const AFF_PROBE_VERSION = 'v12';

// ID afiliasi dari daftar affiliate yang sudah tersimpan (untuk uji query_affiliate_list)
async function affIdsForProbe(conn: any): Promise<string> {
  const { data } = await db.from('affiliate_api_data').select('payload')
    .eq('connection_id', conn.id).eq('api', 'shopee.managed_affiliates').limit(1);
  const ids: string[] = [];
  for (const r of data ?? []) for (const a of (r.payload?.affiliate_list ?? [])) {
    const id = a?.affiliate_id ?? a?.id;
    if (id !== undefined && id !== null && ids.length < 20) ids.push(String(id));
  }
  return ids.join(',');
}
async function affiliateProbeV6(conn: any): Promise<void> {
  const doneKey = `probe4:${conn.id}:done:${AFF_PROBE_VERSION}`;
  if (await getState(doneKey)) return;
  await setState(doneKey, 'running');
  const secret = conn.app_secret_vault_name ? await readSecret(conn.app_secret_vault_name) : null;
  if (!secret) { await setState(doneKey, ''); return; }
  const isShopee = conn.marketplace === 'shopee';
  const token = isShopee ? await shopeeAccessToken(conn, secret) : await tiktokAccessToken(conn, secret);
  const sp = { channel: 'AllChannel', order_type: 'ConfirmedOrder', period_type: 'Last30d', start_date: wibYmd(-30), end_date: wibYmd(-1) };
  // Akhir rentang laporan konversi: akhir hari kemarin (WIB), karena data hari ini belum tersedia
  const yesterdayEndS = Math.floor(Date.parse(`${wibYmd(-1).slice(0, 4)}-${wibYmd(-1).slice(4, 6)}-${wibYmd(-1).slice(6, 8)}T23:59:59+07:00`) / 1000);
  const tests: { name: string; path: string; method: 'GET' | 'POST'; params?: Record<string, any>; body?: any }[] = isShopee
    ? [
        { name: 'optimization_doc_v12', path: '/api/v2/ams/get_optimization_suggestion_product', method: 'GET', params: { rcmd_reason_filter: 'product_opportunities', page_no: 1, page_size: 20 } },
        { name: 'query_affiliate_by_name', path: '/api/v2/ams/query_affiliate_list', method: 'GET', params: { query_type: 2, name: 'a' } },
        { name: 'query_affiliate_by_ids', path: '/api/v2/ams/query_affiliate_list', method: 'GET', params: { query_type: 1, affiliate_id_list: await affIdsForProbe(conn) } },
        { name: 'conversion_report_place_order', path: '/api/v2/ams/get_conversion_report', method: 'GET', params: { page_no: 1, page_size: 20, place_order_time_start: yesterdayEndS - 29 * 86400, place_order_time_end: yesterdayEndS } },
        { name: 'conversion_report_order_completed', path: '/api/v2/ams/get_conversion_report', method: 'GET', params: { page_no: 1, page_size: 20, order_completed_time_start: yesterdayEndS - 29 * 86400, order_completed_time_end: yesterdayEndS } },
      ]
    : [
        { name: 'orders_search_a', path: '/affiliate_seller/202410/orders/search', method: 'POST', params: { page_size: 20 }, body: {} },
        { name: 'orders_search_b', path: '/affiliate_seller/202410/orders/search', method: 'POST', params: { page_size: 20 }, body: { create_time_ge: Math.floor(Date.now() / 1000) - 30 * 86400, create_time_lt: Math.floor(Date.now() / 1000) } },
        { name: 'open_collab_search', path: '/affiliate_seller/202412/open_collaborations/search', method: 'POST', params: { page_size: 20 }, body: {} },
        { name: 'sample_apps_search', path: '/affiliate_seller/202508/sample_applications/search', method: 'POST', params: { page_size: 20 }, body: {} },
        { name: 'target_collab_search', path: '/affiliate_seller/202508/target_collaborations/search', method: 'POST', params: { page_size: 20 }, body: { collaboration_status: 'ONGOING' } },
        { name: 'marketplace_creators_search', path: '/affiliate_seller/202608/marketplace_creators/search', method: 'POST', params: { page_size: 20 }, body: {} },
        { name: 'creator_outreach_records', path: '/affiliate_seller/202608/creator_outreach/records/query', method: 'POST', params: { page_size: 20, page_index: 1 }, body: {} },
      ];
  for (const t of tests) {
    try {
      const d: any = isShopee
        ? await shopeeGet(conn, secret, token, t.path, t.params ?? {})
        : await tiktokApi(conn, secret, token, t.path, Object.fromEntries(Object.entries(t.params ?? {}).map(([k, v]) => [k, String(v)])), t.body ?? {}, 'POST');
      await setState(`probe4:${conn.id}:${t.name}`, JSON.stringify({ ok: true, path: t.path, keys: Object.keys(d ?? {}), head: JSON.stringify(d ?? {}).slice(0, 1000), at: new Date().toISOString() }));
    } catch (e) {
      await setState(`probe4:${conn.id}:${t.name}`, JSON.stringify({ ok: false, path: t.path, error: (e as Error).message.slice(0, 600), at: new Date().toISOString() }));
    }
    await new Promise((r) => setTimeout(r, 800));
  }
  await setState(doneKey, 'done');
}

// Produk per video TikTok: untuk 40 video teratas (GMV 28 hari), performa per produk disimpan tiap jam.
const VIDEO_PRODUCTS_EVERY_MS = 60 * 60 * 1000;
const VIDEO_PRODUCTS_TOP = 40;
async function videoProductsSync(conn: any): Promise<void> {
  const secret = conn.app_secret_vault_name ? await readSecret(conn.app_secret_vault_name) : null;
  if (!secret) throw new Error('App Secret belum diisi');
  const token = await tiktokAccessToken(conn, secret);
  const { data: pages } = await db.from('affiliate_api_data').select('payload')
    .eq('connection_id', conn.id).eq('api', 'tt.shop_videos_performance').limit(100);
  const videos: any[] = [];
  for (const r of pages ?? []) for (const v of (r.payload?.videos ?? [])) videos.push(v);
  videos.sort((a, b) => Number(b.gmv?.amount ?? 0) - Number(a.gmv?.amount ?? 0));
  const sd = wibYmd(-28), ed = wibYmd(1);
  const rng = { start_date_ge: `${sd.slice(0, 4)}-${sd.slice(4, 6)}-${sd.slice(6, 8)}`, end_date_lt: `${ed.slice(0, 4)}-${ed.slice(4, 6)}-${ed.slice(6, 8)}`, currency: 'USD', page_size: '20' };
  for (const v of videos.slice(0, VIDEO_PRODUCTS_TOP)) {
    if (!v?.id) continue;
    await new Promise((r) => setTimeout(r, 800));
    const d: any = await tiktokApi(conn, secret, token, `/analytics/202509/shop_videos/${v.id}/products/performance`, rng, null, 'GET');
    await affPullSave(conn.id, 'tt.video_products', String(v.id), {
      video: { id: String(v.id), title: v.title ?? null, username: v.username ?? null, gmv: v.gmv ?? null, views: v.views ?? null },
      products: d?.products ?? [], total_count: d?.total_count ?? null,
    });
  }
}

async function videoProductsSafe(conn: any): Promise<void> {
  try {
    const next = Number(await getState(`vidprod:${conn.id}:next_at`)) || 0;
    if (Date.now() < next) return;
    await setState(`vidprod:${conn.id}:next_at`, String(Date.now() + VIDEO_PRODUCTS_EVERY_MS));
    await videoProductsSync(conn);
  } catch (e) {
    await logSyncFail(conn, 'videoProducts', e);
    await setState(`vidprod:${conn.id}:last_error`, (e as Error).message.slice(0, 400));
  }
}

// Ringkasan produk per video TikTok: per produk, total GMV, pembeli, klik, dan jumlah video yang mempromosikannya
async function videoProductsSummary(url: URL, h: Record<string, string>): Promise<Response> {
  const cid = url.searchParams.get('connection_id') ?? '';
  if (!/^[0-9a-f-]{36}$/.test(cid)) return json({ error: 'connection_id tidak valid' }, 400, h);
  try {
    const { data, error } = await apiRows(cid, 'tt.video_products');
    if (error) throw new Error(error.message);
    const byProduct = new Map<string, any>();
    const videos: any[] = [];
    for (const r of data ?? []) {
      videos.push(r.payload?.video ?? null);
      for (const p of (r.payload?.products ?? [])) {
        const id = String(p.id ?? '');
        if (!id) continue;
        const cur = byProduct.get(id) ?? { id, name: p.name ?? null, gmv: 0, customers: 0, product_clicks: 0, videos: 0 };
        cur.gmv += Number(p.gmv?.amount ?? 0);
        cur.customers += Number(p.customers ?? 0);
        cur.product_clicks += Number(p.product_clicks ?? 0);
        cur.videos += 1;
        byProduct.set(id, cur);
      }
    }
    const products = [...byProduct.values()].sort((a, b) => b.gmv - a.gmv).slice(0, 50);
    return json({ data: { videos: (data ?? []).length, products } }, 200, h);
  } catch (e) {
    return json({ error: `Gagal membaca produk per video: ${(e as Error).message}` }, 500, h);
  }
}

// Ads Shopee per jam (semua kampanye manual dijumlahkan), untuk rentang tanggal (from/to YYYY-MM-DD)
async function shopeeAdsHourly(url: URL, h: Record<string, string>): Promise<Response> {
  const cid = url.searchParams.get('connection_id') ?? '';
  const from = url.searchParams.get('from') ?? '';
  const to = url.searchParams.get('to') ?? '';
  if (!/^[0-9a-f-]{36}$/.test(cid) || !/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
    return json({ error: 'parameter tidak valid' }, 400, h);
  }
  const lo = from <= to ? from : to, hi = from <= to ? to : from;
  try {
    const { data, error } = await db.from('affiliate_api_data').select('payload')
      .eq('connection_id', cid).eq('api', 'shopee.ads_product_hourly').limit(5000);
    if (error) throw new Error(error.message);
    // Satu baris per (kampanye, tanggal, jam); baris yang sama tidak dihitung dua kali
    const seen = new Map<string, any>();
    for (const r of data ?? []) for (const c of (r.payload?.campaign_list ?? [])) for (const m of (c.metrics_list ?? [])) {
      const [dd, mm, yyyy] = String(m.date ?? '').split('-');
      const iso = yyyy && mm && dd ? `${yyyy}-${mm}-${dd}` : '';
      if (!iso || iso < lo || iso > hi) continue;
      seen.set(`${c.campaign_id}|${iso}|${m.hour}`, { iso, hour: Number(m.hour ?? 0), m });
    }
    const byHour = new Map<string, any>();
    for (const { iso, hour, m } of seen.values()) {
      const key = `${iso}|${hour}`;
      const cur = byHour.get(key) ?? { date: iso, hour, impression: 0, clicks: 0, expense: 0, direct_order: 0, broad_order: 0, broad_gmv: 0 };
      cur.impression += Number(m.impression ?? 0); cur.clicks += Number(m.clicks ?? 0); cur.expense += Number(m.expense ?? 0);
      cur.direct_order += Number(m.direct_order ?? 0); cur.broad_order += Number(m.broad_order ?? 0); cur.broad_gmv += Number(m.broad_gmv ?? 0);
      byHour.set(key, cur);
    }
    const rows = [...byHour.values()].sort((a, b) => (a.date === b.date ? a.hour - b.hour : (a.date < b.date ? -1 : 1)))
      .map((x) => ({ ...x, roas: x.expense ? x.broad_gmv / x.expense : null }));
    return json({ data: { rows } }, 200, h);
  } catch (e) {
    return json({ error: `Gagal membaca Ads per jam: ${(e as Error).message}` }, 500, h);
  }
}

// Ads Shopee per kampanye produk (manual), dijumlahkan untuk rentang tanggal (from/to YYYY-MM-DD)
async function shopeeAdsProducts(url: URL, h: Record<string, string>): Promise<Response> {
  const cid = url.searchParams.get('connection_id') ?? '';
  const from = url.searchParams.get('from') ?? '';
  const to = url.searchParams.get('to') ?? '';
  if (!/^[0-9a-f-]{36}$/.test(cid) || !/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
    return json({ error: 'parameter tidak valid' }, 400, h);
  }
  const lo = from <= to ? from : to, hi = from <= to ? to : from;
  try {
    const { data, error } = await db.from('affiliate_api_data').select('payload')
      .eq('connection_id', cid).eq('api', 'shopee.ads_product_daily').limit(5000);
    if (error) throw new Error(error.message);
    // Satu baris per (kampanye, tanggal); baris yang sama tidak dihitung dua kali
    const seen = new Map<string, any>();
    for (const r of data ?? []) {
      for (const c of (r.payload?.campaign_list ?? [])) {
        for (const m of (c.metrics_list ?? [])) {
          const [dd, mm, yyyy] = String(m.date ?? '').split('-');
          const iso = yyyy && mm && dd ? `${yyyy}-${mm}-${dd}` : '';
          if (!iso || iso < lo || iso > hi) continue;
          const key = `${c.campaign_id}|${iso}`;
          if (!seen.has(key)) seen.set(key, { campaign_id: c.campaign_id, name: c.ad_name ?? null, ad_type: c.ad_type ?? null, m });
        }
      }
    }
    const agg = new Map<string, any>();
    for (const { campaign_id, name, ad_type, m } of seen.values()) {
      const cur = agg.get(String(campaign_id)) ?? { campaign_id, name, ad_type, days: 0, impression: 0, clicks: 0, expense: 0, direct_order: 0, broad_order: 0, direct_gmv: 0, broad_gmv: 0 };
      cur.days += 1;
      cur.impression += Number(m.impression ?? 0); cur.clicks += Number(m.clicks ?? 0); cur.expense += Number(m.expense ?? 0);
      cur.direct_order += Number(m.direct_order ?? 0); cur.broad_order += Number(m.broad_order ?? 0);
      cur.direct_gmv += Number(m.direct_gmv ?? 0); cur.broad_gmv += Number(m.broad_gmv ?? 0);
      agg.set(String(campaign_id), cur);
    }
    const products = [...agg.values()].map((p) => ({
      ...p,
      ctr: p.impression ? p.clicks / p.impression : null,
      cpc: p.clicks ? p.expense / p.clicks : null,
      roas: p.expense ? p.broad_gmv / p.expense : null,
    })).sort((a, b) => b.expense - a.expense);
    const totals = products.reduce((t, p) => ({
      expense: t.expense + p.expense, impression: t.impression + p.impression, clicks: t.clicks + p.clicks,
      broad_gmv: t.broad_gmv + p.broad_gmv, broad_order: t.broad_order + p.broad_order,
    }), { expense: 0, impression: 0, clicks: 0, broad_gmv: 0, broad_order: 0 });
    return json({ data: { products, totals: { ...totals, roas: totals.expense ? totals.broad_gmv / totals.expense : null } } }, 200, h);
  } catch (e) {
    return json({ error: `Gagal membaca data Ads: ${(e as Error).message}` }, 500, h);
  }
}

// Ringkasan data live Shopee untuk dashboard: total, per bulan, top sesi, dan sesi terbaru (dari shopee_live_sessions)
async function shopeeLiveSummary(url: URL, h: Record<string, string>): Promise<Response> {
  const cid = url.searchParams.get('connection_id') ?? '';
  if (!/^[0-9a-f-]{36}$/.test(cid)) return json({ error: 'connection_id tidak valid' }, 400, h);
  try {
    const cols = 'session_id,title,start_time,end_time,status,viewers,comments,add_to_cart,orders,gmv,orders_placed,orders_confirmed,items_placed,items_confirmed,sales_placed,sales_confirmed';
    const range = dateRange(url);
    const fetched: any[] = await fetchAll('shopee_live_sessions', cols, cid, 'start_time', (q) => applyRange(q.not('start_time', 'is', null), 'start_time', range));
    // Penjualan dan pesanan diambil dari laporan bila ada, kalau tidak dari metrik API
    const rows: any[] = fetched.map((r) => ({ ...r, sales_placed: r.sales_placed ?? r.gmv, orders_placed: r.orders_placed ?? r.orders }));
    const num = (v: any) => (v === null || v === undefined ? 0 : Number(v));
    const wibMonth = (iso: string) => new Date(Date.parse(iso) + 7 * 3600 * 1000).toISOString().slice(0, 7);
    const totals = { sessions: rows.length, sales_placed: 0, sales_confirmed: 0, orders_placed: 0, orders_confirmed: 0, viewers: 0, comments: 0, add_to_cart: 0, with_sales: 0 };
    const months = new Map<string, any>();
    for (const r of rows) {
      const sp = num(r.sales_placed), sc = num(r.sales_confirmed);
      totals.sales_placed += sp; totals.sales_confirmed += sc;
      totals.orders_placed += num(r.orders_placed); totals.orders_confirmed += num(r.orders_confirmed);
      totals.viewers += num(r.viewers); totals.comments += num(r.comments); totals.add_to_cart += num(r.add_to_cart);
      if (r.sales_placed !== null) totals.with_sales += 1;
      const m = wibMonth(r.start_time);
      const cur = months.get(m) ?? { month: m, sessions: 0, sales_placed: 0, sales_confirmed: 0, orders_placed: 0, viewers: 0 };
      cur.sessions += 1; cur.sales_placed += sp; cur.sales_confirmed += sc; cur.orders_placed += num(r.orders_placed); cur.viewers += num(r.viewers);
      months.set(m, cur);
    }
    const dur = (r: any) => (r.end_time && r.start_time ? Math.max(0, Math.round((Date.parse(r.end_time) - Date.parse(r.start_time)) / 1000)) : null);
    const pick = (r: any) => ({ session_id: r.session_id, title: r.title, start_time: r.start_time, duration_s: dur(r), status: r.status, viewers: r.viewers, orders_placed: r.orders_placed, orders_confirmed: r.orders_confirmed, sales_placed: r.sales_placed, sales_confirmed: r.sales_confirmed });
    const top = [...rows].filter((r) => r.sales_placed !== null).sort((a, b) => num(b.sales_placed) - num(a.sales_placed)).slice(0, 15).map(pick);
    const recent = [...rows].sort((a, b) => (a.start_time < b.start_time ? 1 : -1)).slice(0, 30).map(pick);
    const { count: wTotal } = await db.from('shopee_live_watch').select('session_id', { count: 'exact', head: true }).eq('connection_id', cid);
    const { count: wPulled } = await db.from('shopee_live_watch').select('session_id', { count: 'exact', head: true }).eq('connection_id', cid).not('last_pulled_at', 'is', null);
    const { count: wErr } = await db.from('shopee_live_watch').select('session_id', { count: 'exact', head: true }).eq('connection_id', cid).not('last_error', 'is', null);
    return json({ data: { totals, by_month: [...months.values()].sort((a, b) => (a.month < b.month ? -1 : 1)), top, recent, watch: { total: wTotal ?? 0, pulled: wPulled ?? 0, errors: wErr ?? 0 } } }, 200, h);
  } catch (e) {
    return json({ error: `Gagal membaca data live: ${(e as Error).message}` }, 500, h);
  }
}

// Uji endpoint tahap 1 (sekali per versi): Shopee Ads per produk/jam dan TikTok performa per jam.
// Hasil (ok, error, potongan respons) disimpan di sync_state dengan kunci probe3:{nama}.
const ENDPOINT_PROBE_VERSION = 'v5';

// Shopee Ads: ambil daftar ID kampanye produk dulu, lalu uji endpoint performa dengan parameter yang diminta.
async function shopeeAdsProbeV2(conn: any, secret: string, token: string, day: string): Promise<void> {
  const record = async (name: string, path: string, params: Record<string, string | number>): Promise<any> => {
    try {
      const d: any = await shopeeGet(conn, secret, token, path, params);
      await setState(`probe3:${conn.id}:${name}`, JSON.stringify({ ok: true, path, params, keys: Object.keys(d ?? {}), head: JSON.stringify(d ?? {}).slice(0, 1200), at: new Date().toISOString() }));
      return d;
    } catch (e) {
      await setState(`probe3:${conn.id}:${name}`, JSON.stringify({ ok: false, path, params, error: (e as Error).message.slice(0, 600), at: new Date().toISOString() }));
      return null;
    } finally {
      await new Promise((r) => setTimeout(r, 800));
    }
  };
  // Shopee Ads memakai format tanggal DD-MM-YYYY
  const dmy = `${day.slice(8, 10)}-${day.slice(5, 7)}-${day.slice(0, 4)}`;
  await record('all_cpc_hourly_v3', '/api/v2/ads/get_all_cpc_ads_hourly_performance', { performance_date: dmy });
  const list = await record('product_campaign_ids', '/api/v2/ads/get_product_level_campaign_id_list', { page_no: 1, page_size: 50 });
  const raw: any[] = (list?.campaign_id_list ?? list?.campaign_list ?? []) as any[];
  // Endpoint performa per produk hanya menerima kampanye manual (ad_type = manual)
  const ids = raw.filter((x: any) => x && typeof x === 'object' && x.ad_type === 'manual').map((x: any) => x.campaign_id).filter((x: any) => x !== null && x !== undefined).slice(0, 20);
  await setState(`probe3:${conn.id}:campaign_ids`, JSON.stringify({ count: ids.length, sample: ids.slice(0, 5) }));
  if (!ids.length) return;
  const idList = ids.join(',');
  await record('product_campaign_daily_v3', '/api/v2/ads/get_product_campaign_daily_performance', { campaign_id_list: idList, start_date: dmy, end_date: dmy });
  await record('product_campaign_hourly_v3', '/api/v2/ads/get_product_campaign_hourly_performance', { campaign_id_list: idList, performance_date: dmy });
}
async function endpointProbe(conn: any): Promise<void> {
  const doneKey = `probe3:${conn.id}:done:${ENDPOINT_PROBE_VERSION}`;
  try {
    if (await getState(doneKey)) return;
    await setState(doneKey, 'running');
    const secret = conn.app_secret_vault_name ? await readSecret(conn.app_secret_vault_name) : null;
    if (!secret) return;
    const dayCompact = wibYmd(-1);
    const day = `${dayCompact.slice(0, 4)}-${dayCompact.slice(4, 6)}-${dayCompact.slice(6, 8)}`;
    await setState(`probe3:${conn.id}:started`, new Date().toISOString());
    const isShopee = conn.marketplace === 'shopee';
    const token = isShopee ? await shopeeAccessToken(conn, secret) : await tiktokAccessToken(conn, secret);
    if (isShopee) {
      await shopeeAdsProbeV2(conn, secret, token, day);
      await setState(doneKey, 'done');
      return;
    }
    // Uji video: performa per produk untuk satu video, dan ringkasan video per jam
    const vidRow = await db.from('affiliate_api_data').select('payload').eq('connection_id', conn.id).eq('api', 'tt.shop_videos_performance').eq('item_key', 'p1').maybeSingle();
    const vid = String(vidRow.data?.payload?.videos?.[0]?.id ?? '');
    const sd = wibYmd(-28), ed = wibYmd(1);
    const rng = { start_date_ge: `${sd.slice(0, 4)}-${sd.slice(4, 6)}-${sd.slice(6, 8)}`, end_date_lt: `${ed.slice(0, 4)}-${ed.slice(4, 6)}-${ed.slice(6, 8)}`, currency: 'USD' };
    const probes: { name: string; path: string; params: Record<string, string | number> }[] = [
          { name: 'video_products', path: `/analytics/202509/shop_videos/${vid}/products/performance`, params: rng },
          { name: 'video_single', path: `/analytics/202509/shop_videos/${vid}/performance`, params: { ...rng, granularity: '1D' } },
          { name: 'video_overview_1h', path: '/analytics/202609/shop_videos/overview_performance', params: { ...rng, granularity: '1H' } },
        ];
    for (const p of probes) {
      try {
        const d: any = isShopee
          ? await shopeeGet(conn, secret, token, p.path, p.params)
          : await tiktokApi(conn, secret, token, p.path, Object.fromEntries(Object.entries(p.params).map(([k, v]) => [k, String(v)])), null, 'GET');
        const text = JSON.stringify(d ?? {});
        await setState(`probe3:${conn.id}:${p.name}`, JSON.stringify({ ok: true, path: p.path, keys: Object.keys(d ?? {}), head: text.slice(0, 1200), at: new Date().toISOString() }));
        if (!isShopee) await affPullSave(conn.id, `probe3.${p.name}`, day, d);
      } catch (e) {
        await setState(`probe3:${conn.id}:${p.name}`, JSON.stringify({ ok: false, path: p.path, error: (e as Error).message.slice(0, 600), at: new Date().toISOString() }));
      }
      await new Promise((r) => setTimeout(r, 800));
    }
    await setState(doneKey, 'done');
  } catch (e) {
    await setState(`probe3:${conn.id}:fatal`, (e as Error).message.slice(0, 400));
    await setState(doneKey, '');
  }
}

// Uji mandiri endpoint performa video toko (sekali): mencoba beberapa kombinasi parameter, hasil disimpan per kombinasi
async function videoPerfProbe(conn: any): Promise<void> {
  const key = 'affpull:videoprobe:done';
  try {
    if (await getState(key)) return;
    await setState(key, 'running');
    const secret = conn.app_secret_vault_name ? await readSecret(conn.app_secret_vault_name) : null;
    if (!secret) return;
    const token = await tiktokAccessToken(conn, secret);
    const s30 = isoDay(Date.now() - 28 * DAY_MS), eNext = isoDay(Date.now() + 1 * DAY_MS);
    const variants: [string, Record<string, string>][] = [
      ['range_ge_lt_size50', { start_date_ge: s30, end_date_lt: eNext, currency: 'USD', page_size: '50' }],
      ['range_ge_lt_size10', { start_date_ge: s30, end_date_lt: eNext, currency: 'USD', page_size: '10' }],
      ['range_only', { start_date_ge: s30, end_date_lt: eNext, currency: 'USD' }],
      ['no_range_size20', { currency: 'USD', page_size: '20' }],
      ['start_end', { start_date: s30, end_date: eNext, currency: 'USD', page_size: '20' }],
    ];
    for (const [name, q] of variants) {
      try {
        const d: any = await tiktokApi(conn, secret, token, '/analytics/202605/shop_videos/performance', q, null, 'GET');
        const raw = JSON.stringify(d ?? {});
        await setState(`affpull:videoprobe:${name}`, JSON.stringify({ ok: true, bytes: raw.length, keys: Object.keys(d ?? {}), head: raw.slice(0, 1500) }));
        await affPullSave(conn.id, `tt.shop_videos_probe_${name}`, 'all', d);
      } catch (e) {
        await setState(`affpull:videoprobe:${name}`, JSON.stringify({ ok: false, error: (e as Error).message.slice(0, 600) }));
      }
    }
    await setState(key, 'done');
  } catch (e) {
    await setState(key, '');
    await setState('affpull:videoprobe:fatal', (e as Error).message.slice(0, 400));
  }
}

async function authorizeConnection(id: string, h: Record<string, string>, statePrefix = ''): Promise<Response> {
  const { data: conn } = await db.from('marketplace_connections').select('*').eq('id', id).maybeSingle();
  if (!conn) return json({ error: 'Koneksi tidak ditemukan' }, 404, h);
  if (conn.marketplace === 'tiktok') return authorizeTiktok(conn, h, statePrefix);
  if (conn.marketplace === 'tiktok_ads') return authorizeTiktokAds(conn, h, statePrefix);
  // Shopee Video juga API level akun seller: token toko yang di-refresh ditolak (invalid_acceess_token sejak 9 Des),
  // jadi otorisasinya lewat alur seller seperti Livestream (refresh memakai user_id).
  if (conn.marketplace === 'shopee' && (conn.label === 'shopee_live' || conn.label === 'shopee_video')) return authorizeShopeeLive(conn, h, statePrefix);
  if (conn.marketplace !== 'shopee') return json({ error: 'Otorisasi untuk marketplace ini belum tersedia' }, 400, h);
  if (!conn.partner_id || !conn.app_secret_vault_name) return json({ error: 'Partner ID atau Partner Key belum diisi' }, 400, h);
  const partnerKey = await readSecret(conn.app_secret_vault_name);
  if (!partnerKey) return json({ error: 'Partner Key tidak ditemukan di Vault' }, 400, h);

  const state = statePrefix + randomToken(24);
  const { error: stErr } = await db.from('oauth_states').insert({
    state,
    connection_id: conn.id,
    expires_at: new Date(Date.now() + STATE_TTL_MS).toISOString(),
  });
  if (stErr) return json({ error: 'Gagal membuat state otorisasi' }, 500, h);

  const apiPath = '/api/v2/shop/auth_partner';
  const ts = Math.floor(Date.now() / 1000);
  const sign = await hmacHex(partnerKey, conn.partner_id + apiPath + ts);
  const redirect = callbackBase() + '/shopee/callback?state=' + state;
  const host = SHOPEE_HOSTS[conn.environment] ?? SHOPEE_HOSTS.sandbox;
  const url =
    host + apiPath + '?partner_id=' + conn.partner_id + '&timestamp=' + ts + '&sign=' + sign +
    '&redirect=' + encodeURIComponent(redirect);

  if (conn.status !== 'aktif') await db.from('marketplace_connections').update({ status: 'menunggu_otorisasi', last_error: null }).eq('id', conn.id);
  return json({ url }, 200, h);
}

// Basis callback: domain publik bila sudah ada, jika belum pakai alamat fungsi ini sendiri.
function callbackBase(): string {
  return PUBLIC_BASE_URL || FUNCTION_BASE;
}

async function deleteConnection(id: string, h: Record<string, string>): Promise<Response> {
  const { data: conn } = await db.from('marketplace_connections').select('id').eq('id', id).maybeSingle();
  if (!conn) return json({ error: 'Koneksi tidak ditemukan' }, 404, h);
  // Hapus semua secret koneksi di Vault, lalu baris koneksinya
  for (const kind of ['partner_key', 'refresh_token', 'access_token'] as const) {
    const { error } = await db.rpc('admin_delete_secret', { p_name: secretName(id, kind) });
    if (error) return json({ error: 'Gagal menghapus secret di Vault' }, 500, h);
  }
  const { error } = await db.from('marketplace_connections').delete().eq('id', id);
  if (error) return json({ error: 'Gagal menghapus koneksi' }, 500, h);
  return json({ ok: true }, 200, h);
}

async function currentAdminId(req: Request): Promise<string | null> {
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token) return null;
  const { data } = await db.from('admin_sessions').select('admin_id').eq('token_hash', await sha256Hex(token)).maybeSingle();
  return (data?.admin_id as string | undefined) ?? null;
}

async function deleteAdminUser(req: Request, id: string, h: Record<string, string>): Promise<Response> {
  if ((await currentAdminId(req)) === id) return json({ error: 'Tidak bisa menghapus akun yang sedang dipakai' }, 400, h);
  const me = await adminFromReq(req);
  const { data: target } = await db.from('admin_users').select('role').eq('id', id).maybeSingle();
  if (target?.role === 'developer' && me?.role !== 'developer') return json({ error: 'Akun Developer hanya bisa dihapus oleh Developer' }, 403, h);
  const { count } = await db.from('admin_users').select('id', { count: 'exact', head: true });
  if ((count ?? 0) <= 1) return json({ error: 'Tidak bisa menghapus admin terakhir' }, 400, h);
  const { error } = await db.from('admin_users').delete().eq('id', id);
  if (error) return json({ error: 'Gagal menghapus akun' }, 500, h);
  return json({ ok: true }, 200, h);
}

// ---------- webhook Shopee ----------

// Pembandingan waktu konstan agar signature tidak bocor lewat selisih waktu respons
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function shopeeWebhook(req: Request, h: Record<string, string>): Promise<Response> {
  // Body dibaca mentah karena signature dihitung dari byte yang sama persis
  const raw = await req.text();
  const pushKey = await readSecret('shopee:push_key');
  if (!pushKey) return json({ error: 'Push key Shopee belum diatur' }, 503, h);

  // Signature Shopee = HMAC-SHA256(push key, "<URL callback>|<body>"). URL callback bisa domain Vercel
  // (rewrite /webhooks/*) atau URL function Supabase langsung, jadi keduanya dicoba.
  const got = (req.headers.get('authorization') ?? '').trim().toLowerCase();
  const urls = [...new Set([
    PUBLIC_BASE_URL && `${PUBLIC_BASE_URL}/webhooks/shopee`,
    'https://integrasi-pusat.vercel.app/webhooks/shopee',
    `${FUNCTION_BASE}/webhooks/shopee`,
  ].filter(Boolean) as string[])];
  // Kunci utama: Live Push Partner Key. Partner key aplikasi toko hanya dicoba bila push key tidak cocok,
  // supaya jalur normal cepat (Shopee mengukur waktu balas dari area deployment).
  const tryKey = async (kn: string, k: string) => {
    for (const u of urls) if (safeEqual(got, await hmacHex(k, `${u}|${raw}`))) return `${kn} @ ${u}`;
    return '';
  };
  let matched = await tryKey('push_key', pushKey);
  if (!matched) {
    const { data: shopConn } = await db.from('marketplace_connections').select('app_secret_vault_name')
      .eq('marketplace', 'shopee').eq('label', SHOPEE_DATA_LABEL).limit(1).maybeSingle();
    const appKey = shopConn?.app_secret_vault_name ? await readSecret(shopConn.app_secret_vault_name) : null;
    if (appKey) matched = await tryKey('partner_key', appKey);
  }
  if (!matched) {
    // Diagnosa tanpa rahasia (aman dihapus setelah push stabil)
    await setState('shopee_push_debug', JSON.stringify({ at: new Date().toISOString(), ok: false, auth_len: got.length, body_len: raw.length, ...(Date.now() < Date.parse('2026-12-19T00:00:00Z') ? { sig: got, body: raw.slice(0, 1000) } : {}), tried: urls })).catch(() => {});
    return json({ error: 'Signature tidak valid' }, 401, h);
  }

  let body: any;
  try {
    body = JSON.parse(raw);
  } catch {
    return json({ error: 'JSON tidak valid' }, 400, h);
  }

  // Balas 2xx secepatnya (body kosong, juga saat verifikasi URL); penyimpanan event jalan di latar.
  // Duplikat diabaikan; kalau simpan gagal, Shopee tetap mengirim ulang event berikutnya dan sync rutin menutup celah.
  const save = (async () => {
    const { error } = await db.from('webhook_events').insert({
      provider: 'shopee',
      event_hash: await sha256Hex(raw),
      event_code: body?.code != null ? String(body.code) : null,
      shop_id: body?.shop_id != null ? String(body.shop_id) : null,
      payload: body,
    });
    if (error && !/duplicate key/i.test(error.message)) console.error('shopee webhook simpan gagal', error.message);
  })();
  try { (globalThis as any).EdgeRuntime?.waitUntil(save); } catch { await save; }
  return new Response(null, { status: 200, headers: h });
}

// Webhook TikTok Shop. Signature: HMAC-SHA256(App Secret, body mentah), dikirim di header Authorization.
// App Secret diambil dari koneksi TikTok di Vault; salah satu koneksi harus cocok.
async function tiktokWebhook(req: Request, h: Record<string, string>): Promise<Response> {
  const raw = await req.text();
  const got = (req.headers.get('authorization') ?? '').trim().toLowerCase();
  if (!got) return json({ error: 'Signature tidak ada' }, 401, h);

  const { data: conns } = await db
    .from('marketplace_connections')
    .select('app_key,app_secret_vault_name')
    .eq('marketplace', 'tiktok')
    .not('app_secret_vault_name', 'is', null);

  // TikTok Shop: signature = HMAC-SHA256(app_secret, app_key + raw_body), hex huruf kecil.
  // Bentuk tanpa app_key dicoba sebagai cadangan.
  let verified = false;
  for (const c of conns ?? []) {
    const secret = await readSecret(c.app_secret_vault_name as string);
    if (!secret) continue;
    const candidates = [c.app_key ? String(c.app_key) + raw : null, raw].filter(Boolean) as string[];
    for (const msg of candidates) {
      if (safeEqual(got, await hmacHex(secret, msg))) { verified = true; break; }
    }
    if (verified) break;
  }
  if (!verified) return json({ error: 'Signature tidak valid' }, 401, h);

  let body: any;
  try {
    body = JSON.parse(raw);
  } catch {
    return json({ error: 'JSON tidak valid' }, 400, h);
  }

  const { error } = await db.from('webhook_events').insert({
    provider: 'tiktok',
    event_hash: await sha256Hex(raw),
    event_code: body?.type != null ? String(body.type) : null,
    shop_id: body?.shop_id != null ? String(body.shop_id) : null,
    payload: body,
  });
  if (error && !/duplicate key/i.test(error.message)) return json({ error: 'Gagal menyimpan event' }, 500, h);
  return json({ ok: true }, 200, h);
}

async function setShopeePushKey(req: Request, h: Record<string, string>): Promise<Response> {
  const b = await req.json().catch(() => null);
  const secret = typeof b?.secret === 'string' ? b.secret.trim() : '';
  if (!secret) return json({ error: 'Push key wajib diisi' }, 400, h);
  await storeSecret('shopee:push_key', secret, 'Push key webhook Shopee');
  return json({ ok: true }, 200, h);
}

// ---------- sinkronisasi data Shopee ----------

const chunks = <T>(arr: T[], n: number): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
};
const isoFromUnix = (s: unknown) => (s ? new Date(Number(s) * 1000).toISOString() : null);

// Access token dipakai dari Vault. Bila sisa masa berlakunya di bawah marginMs, diperbarui lewat refresh token.
// ---- Kunci refresh token (audit 17 Des #3/#4) ----
// Satu refresh per koneksi dalam satu waktu: refresh token marketplace hanya berlaku sekali, jadi refresh paralel
// bisa saling membatalkan. Worker lain menunggu sebentar lalu memakai token baru. Kegagalan yang jelas karena
// refresh token ditolak (bukan jaringan/batas laju) menandai koneksi token_kedaluwarsa agar terlihat & diotorisasi ulang.
const TOKEN_LOCK_TTL_S = 60;
const TOKEN_REFRESH_TIMEOUT_MS = 15000;
const tokenLockKey = (connId: string) => `tokenlock:${connId}`;
async function tokenLock(connId: string): Promise<boolean> {
  const { data, error } = await db.rpc('sync_try_lock', { p_key: tokenLockKey(connId), p_ttl_s: TOKEN_LOCK_TTL_S });
  return !error && data === true;
}
async function tokenUnlock(connId: string): Promise<void> {
  await db.from('sync_state').delete().eq('key', tokenLockKey(connId));
}
// Tunggu worker lain selesai refresh (maks ~10 dtk); kembalikan access token yang masih berlaku, atau null.
async function waitFreshToken(conn: any, marginMs: number): Promise<string | null> {
  for (let i = 0; i < 10; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    const { data: c } = await db.from('marketplace_connections').select('token_expires_at').eq('id', conn.id).maybeSingle();
    if (c?.token_expires_at && new Date(c.token_expires_at).getTime() - Date.now() > marginMs) {
      const cur = await readSecret(secretName(conn.id, 'access_token'));
      if (cur) return cur;
    }
  }
  return null;
}
// Penolakan yang pasti (refresh token tidak sah/kedaluwarsa), bukan gangguan sementara
const isDeadRefresh = (msg: string) =>
  /auth|refresh|invalid|expired|kedaluwarsa/i.test(msg) && !/too.?many|rate|limit|busy|timeout|server|network|abort/i.test(msg);
async function markTokenDead(conn: any, msg: string): Promise<void> {
  await db.from('marketplace_connections').update({ status: 'token_kedaluwarsa', last_error: msg.slice(0, 500) }).eq('id', conn.id);
}

async function shopeeAccessToken(conn: any, partnerKey: string, marginMs = 5 * 60 * 1000): Promise<string> {
  const expires = conn.token_expires_at ? new Date(conn.token_expires_at).getTime() : 0;
  if (expires - Date.now() > marginMs) {
    const current = await readSecret(secretName(conn.id, 'access_token'));
    if (current) return current;
  }
  if (!(await tokenLock(conn.id))) {
    const fresh = await waitFreshToken(conn, marginMs);
    if (fresh) return fresh;
    const cur = await readSecret(secretName(conn.id, 'access_token'));
    if (cur && expires > Date.now()) return cur;
    throw new Error('Refresh token sedang diproses job lain, coba lagi.');
  }
  try {
    // Job lain mungkin baru saja selesai refresh sebelum kunci didapat
    const { data: c } = await db.from('marketplace_connections').select('token_expires_at').eq('id', conn.id).maybeSingle();
    if (c?.token_expires_at && new Date(c.token_expires_at).getTime() - Date.now() > marginMs) {
      const cur = await readSecret(secretName(conn.id, 'access_token'));
      if (cur) return cur;
    }
    return await shopeeRefreshLocked(conn, partnerKey);
  } finally {
    await tokenUnlock(conn.id);
  }
}

async function shopeeRefreshLocked(conn: any, partnerKey: string): Promise<string> {
  const refresh = await readSecret(secretName(conn.id, 'refresh_token'));
  if (!refresh) throw new Error('Refresh token tidak ditemukan. Hubungkan toko ulang.');

  const path = '/api/v2/auth/access_token/get';
  const refreshOnce = async (rt: string): Promise<any> => {
    const ts = Math.floor(Date.now() / 1000);
    const sign = await hmacHex(partnerKey, `${conn.partner_id}${path}${ts}`);
    const qs = new URLSearchParams({ partner_id: String(conn.partner_id), timestamp: String(ts), sign });
    const res = await fetch(`${SHOPEE_HOSTS[conn.environment]}${path}?${qs}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ refresh_token: rt, shop_id: Number(conn.shop_id), partner_id: Number(conn.partner_id) }),
      signal: AbortSignal.timeout(TOKEN_REFRESH_TIMEOUT_MS),
    });
    const b = await res.json();
    return { ok: res.ok && !b.error && !!b.access_token, status: res.status, b };
  };
  let r = await refreshOnce(refresh);
  if (!r.ok) {
    // Proses lain (job atau panggilan bersamaan) mungkin sudah memutar refresh token. Pakai yang terbaru.
    const latest = await readSecret(secretName(conn.id, 'refresh_token'));
    const current = await readSecret(secretName(conn.id, 'access_token'));
    if (latest && latest !== refresh) r = await refreshOnce(latest);
    if (!r.ok && current && latest !== refresh) return current;
  }
  const body = r.b;
  if (!r.ok) {
    const msg = 'Refresh token gagal: ' + (body.message ?? body.error ?? r.status);
    if (isDeadRefresh(`${body.error ?? ''} ${body.message ?? ''}`)) await markTokenDead(conn, `${msg} — otorisasi ulang toko`);
    throw new Error(msg);
  }
  // Refresh token disimpan lebih dulu: yang lama sudah mati, jadi inilah yang tidak tergantikan
  await storeSecret(secretName(conn.id, 'refresh_token'), body.refresh_token, 'Refresh token Shopee');
  await storeSecret(secretName(conn.id, 'access_token'), body.access_token, 'Access token Shopee');
  await db.from('marketplace_connections').update({
    token_expires_at: new Date(Date.now() + Number(body.expire_in ?? 14400) * 1000).toISOString(),
    status: 'aktif',
    last_error: null,
  }).eq('id', conn.id);
  return body.access_token;
}

// Penjaga token toko Shopee: refresh saat sisa < 30 menit, tanpa menunggu job berikutnya memakai token.
// Access token Shopee hanya 4 jam; tanpa ini token sempat lewat masa berlaku di sela job dan memicu peringatan needs_reauth.
// Koneksi akun seller (Livestream, Video) memakai token sendiri (shopeeLiveToken), jadi tidak ikut di sini.
const SHOPEE_TOKEN_MARGIN_MS = 30 * 60 * 1000;
// Jeda bersama setelah kena batas laju Shopee (lihat shopeeGet dan syncAll)
const SHOPEE_RL_KEY = (connId: string) => `shopee_rl:${connId}:until`;
const SHOPEE_RL_PAUSE_MS = 15 * 60 * 1000;
async function shopeeTokenKeeperSafe(conn: any): Promise<void> {
  try {
    if (conn.marketplace !== 'shopee' || ['shopee_live', 'shopee_video'].includes(conn.label) || !conn.app_secret_vault_name || !conn.token_expires_at) return;
    if (new Date(conn.token_expires_at).getTime() - Date.now() > SHOPEE_TOKEN_MARGIN_MS) return;
    const partnerKey = await readSecret(conn.app_secret_vault_name);
    if (!partnerKey) return;
    await shopeeAccessToken(conn, partnerKey, SHOPEE_TOKEN_MARGIN_MS);
  } catch (e) {
    await logSyncFail(conn, 'shopeeTokenKeeper', e);
    await db.from('marketplace_connections').update({ last_error: `Refresh token: ${(e as Error).message}`.slice(0, 500) }).eq('id', conn.id);
  }
}

async function shopeeGet(conn: any, partnerKey: string, token: string, path: string, params: Record<string, string | number>): Promise<any> {
  const ts = Math.floor(Date.now() / 1000);
  const sign = await hmacHex(partnerKey, `${conn.partner_id}${path}${ts}${token}${conn.shop_id}`);
  const qs = new URLSearchParams({
    partner_id: String(conn.partner_id),
    timestamp: String(ts),
    access_token: token,
    shop_id: String(conn.shop_id),
    sign,
  });
  for (const [k, v] of Object.entries(params)) qs.set(k, String(v));
  const res = await fetch(`${SHOPEE_HOSTS[conn.environment]}${path}?${qs}`);
  const body = await res.json();
  rawLog('shopee', conn.id, path, params, res.status, body);
  if (!res.ok || body.error) {
    // Batas laju Shopee berlaku per aplikasi: catat jeda bersama supaya semua job koneksi ini ikut berhenti sebentar
    if (res.status === 429 || /rate_limit|too_many|error_frequent/i.test(String(body.error ?? ''))) {
      await setState(SHOPEE_RL_KEY(conn.id), String(Date.now() + SHOPEE_RL_PAUSE_MS)).catch(() => {});
    }
    throw new Error(`Shopee ${path}: ${body.error ?? res.status} ${body.message ?? ''}`.trim());
  }
  return body.response ?? body;
}

async function syncShopee(conn: any, h: Record<string, string>): Promise<Response> {
  if (conn.marketplace !== 'shopee') return json({ error: 'Sinkronisasi untuk marketplace ini belum tersedia' }, 400, h);
  if (conn.status !== 'aktif' || !conn.shop_id) return json({ error: 'Toko belum terhubung' }, 409, h);
  if (!conn.app_secret_vault_name) return json({ error: 'Partner Key belum diisi' }, 409, h);

  try {
    const partnerKey = await readSecret(conn.app_secret_vault_name);
    if (!partnerKey) throw new Error('Partner Key tidak ditemukan');
    const token = await shopeeAccessToken(conn, partnerKey);
    const now = new Date().toISOString();

    // Produk
    const ids: number[] = [];
    let offset = 0;
    while (true) {
      const r = await shopeeGet(conn, partnerKey, token, '/api/v2/product/get_item_list', {
        offset, page_size: 50, item_status: 'NORMAL',
      });
      ids.push(...(r.item ?? []).map((i: any) => i.item_id));
      if (!r.has_next_page) break;
      offset = r.next_offset ?? offset + 50;
    }
    let products = 0;
    for (const chunk of chunks(ids, 50)) {
      const r = await shopeeGet(conn, partnerKey, token, '/api/v2/product/get_item_base_info', { item_id_list: chunk.join(',') });
      const rows = (r.item_list ?? []).map((it: any) => ({
        connection_id: conn.id,
        item_id: it.item_id,
        sku: it.item_sku ?? '',
        name: it.item_name ?? '',
        status: it.item_status ?? '',
        stock: it.stock_info_v2?.summary_info?.total_available_stock ?? null,
        update_time: isoFromUnix(it.update_time),
        synced_at: now,
      }));
      if (rows.length) {
        const { error } = await db.from('shopee_products').upsert(rows, { onConflict: 'connection_id,item_id' });
        if (error) throw new Error('Gagal menyimpan produk');
        products += rows.length;
      }
    }

    // Pesanan 7 hari terakhir (ganti jendela ini bila perlu)
    const nowSec = Math.floor(Date.now() / 1000);
    const from = nowSec - 7 * 86400;
    const sns: string[] = [];
    let cursor = '';
    while (true) {
      const params: Record<string, string | number> = { time_range_field: 'update_time', time_from: from, time_to: nowSec, page_size: 50 };
      if (cursor) params.cursor = cursor;
      const r = await shopeeGet(conn, partnerKey, token, '/api/v2/order/get_order_list', params);
      sns.push(...(r.order_list ?? []).map((o: any) => o.order_sn));
      if (!r.more || !r.next_cursor) break;
      cursor = r.next_cursor;
    }
    let orders = 0;
    // Detail diambil 5 batch sekaligus agar selesai sebelum batas waktu function
    const detailParams = chunks(sns, 50).map((chunk) => ({
      order_sn_list: chunk.join(','),
      // total_amount harus diminta eksplisit; tanpa ini Shopee tidak mengembalikannya
      response_optional_fields: 'item_list,total_amount',
    }));
    for (let i = 0; i < detailParams.length; i += 5) {
      const results = await Promise.all(detailParams.slice(i, i + 5).map((params) =>
        shopeeGet(conn, partnerKey, token, '/api/v2/order/get_order_detail', params)));
      for (const r of results) {
      const rows = (r.order_list ?? []).map((o: any) => ({
        connection_id: conn.id,
        order_sn: o.order_sn,
        status: o.order_status ?? '',
        update_time: isoFromUnix(o.update_time),
        currency: o.currency ?? null,
        total: Number(o.total_amount ?? 0),
        items: (o.item_list ?? []).map((it: any) => ({
          sku: it.model_sku || it.item_sku || '',
          name: it.item_name ?? '',
          qty: it.model_quantity_purchased ?? 0,
          price: it.model_discounted_price ?? it.model_original_price ?? 0,
        })),
        synced_at: now,
      }));
      if (rows.length) {
        const { error } = await db.from('shopee_orders').upsert(rows, { onConflict: 'connection_id,order_sn' });
        if (error) throw new Error('Gagal menyimpan pesanan');
        orders += rows.length;
      }
      }
    }

    await db.from('marketplace_connections').update({ last_error: null }).eq('id', conn.id);
    return json({ data: { products, orders, window_days: 7 } }, 200, h);
  } catch (e) {
    const msg = (e as Error).message ?? 'Sinkronisasi gagal';
    await db.from('marketplace_connections').update({ last_error: msg }).eq('id', conn.id);
    return json({ error: msg }, 502, h);
  }
}

// ---------- sinkronisasi data TikTok Shop ----------

async function tiktokAccessToken(conn: any, appSecret: string): Promise<string> {
  const expires = conn.token_expires_at ? new Date(conn.token_expires_at).getTime() : 0;
  if (expires - Date.now() > 5 * 60 * 1000) {
    const current = await readSecret(secretName(conn.id, 'access_token'));
    if (current) return current;
  }
  const margin = 5 * 60 * 1000;
  if (!(await tokenLock(conn.id))) {
    const fresh = await waitFreshToken(conn, margin);
    if (fresh) return fresh;
    const cur = await readSecret(secretName(conn.id, 'access_token'));
    if (cur && expires > Date.now()) return cur;
    throw new Error('Refresh token TikTok sedang diproses job lain, coba lagi.');
  }
  try {
    const { data: c } = await db.from('marketplace_connections').select('token_expires_at').eq('id', conn.id).maybeSingle();
    if (c?.token_expires_at && new Date(c.token_expires_at).getTime() - Date.now() > margin) {
      const cur = await readSecret(secretName(conn.id, 'access_token'));
      if (cur) return cur;
    }
    return await tiktokRefreshLocked(conn, appSecret);
  } finally {
    await tokenUnlock(conn.id);
  }
}

async function tiktokRefreshLocked(conn: any, appSecret: string): Promise<string> {
  const refresh = await readSecret(secretName(conn.id, 'refresh_token'));
  if (!refresh) throw new Error('Refresh token TikTok tidak ditemukan. Hubungkan ulang.');
  const qs = new URLSearchParams({ app_key: conn.app_key, app_secret: appSecret, refresh_token: refresh, grant_type: 'refresh_token' });
  const res = await fetch(`${TIKTOK_AUTH_BASE}/api/v2/token/refresh?${qs}`, { signal: AbortSignal.timeout(TOKEN_REFRESH_TIMEOUT_MS) });
  const body = await res.json();
  if (!res.ok || body.code !== 0 || !body.data?.access_token) {
    const msg = 'Refresh token TikTok gagal: ' + (body.message ?? res.status);
    if (res.status < 500 && isDeadRefresh(String(body.message ?? ''))) await markTokenDead(conn, `${msg} — otorisasi ulang toko`);
    throw new Error(msg);
  }
  const d = body.data;
  const now = Math.floor(Date.now() / 1000);
  const expIn = Number(d.access_token_expire_in ?? 0);
  if (d.refresh_token) await storeSecret(secretName(conn.id, 'refresh_token'), d.refresh_token, 'Refresh token TikTok');
  await storeSecret(secretName(conn.id, 'access_token'), d.access_token, 'Access token TikTok');
  await db.from('marketplace_connections').update({
    token_expires_at: new Date((expIn > 1e9 ? expIn : now + expIn) * 1000).toISOString(),
    last_error: null,
    ...(Array.isArray(d.granted_scopes) ? { granted_scopes: d.granted_scopes, scopes_checked_at: new Date().toISOString() } : {}),
  }).eq('id', conn.id);
  return d.access_token;
}

// bigIds: angka ≥16 digit di respons dibaca sebagai string (ID produk analytics dikirim sebagai number dan
// rusak oleh JSON.parse). Opt-in saja: ID lama yang sudah tersimpan dari job lain tidak boleh berubah bentuk.
async function tiktokApi(conn: any, appSecret: string, token: string, path: string, query: Record<string, string>, body: any = null, method = 'POST', bigIds = false): Promise<any> {
  const params: Record<string, string> = { app_key: conn.app_key, timestamp: String(Math.floor(Date.now() / 1000)), ...query };
  if (conn.shop_cipher) params.shop_cipher = conn.shop_cipher;
  const bodyStr = method === 'GET' ? '' : (body ? JSON.stringify(body) : '{}');
  params.sign = await tiktokSign(appSecret, path, params, bodyStr);
  const res = await fetch(`${TIKTOK_API_BASE}${path}?${new URLSearchParams(params)}`, {
    method,
    headers: { 'x-tts-access-token': token, 'content-type': 'application/json' },
    body: method === 'GET' ? undefined : bodyStr,
    signal: AbortSignal.timeout(20000), // panggilan yang menggantung tidak boleh menghentikan seluruh job
  });
  const j = bigIds
    ? JSON.parse((await res.text()).replace(/([:\[,]\s*)(-?\d{16,})(?=\s*[,}\]])/g, '$1"$2"'))
    : await res.json();
  rawLog('tiktok_shop', conn.id, path, { ...query, ...(body && method !== 'GET' ? { body } : {}) }, res.status, j);
  if (!res.ok || j.code !== 0) throw new Error(`TikTok ${path}: code=${j.code} ${j.message ?? ''}`.trim());
  return j.data ?? {};
}

async function syncTiktok(conn: any, h: Record<string, string>): Promise<Response> {
  if (!conn.shop_cipher) return json({ error: 'Shop cipher belum ada. Hubungkan ulang toko TikTok.' }, 409, h);
  if (!conn.app_secret_vault_name) return json({ error: 'App Secret belum diisi' }, 409, h);
  try {
    const appSecret = await readSecret(conn.app_secret_vault_name);
    if (!appSecret) throw new Error('App Secret tidak ditemukan');
    const token = await tiktokAccessToken(conn, appSecret);
    const now = new Date().toISOString();

    // Produk
    let pageToken = '';
    let products = 0;
    do {
      const d = await tiktokApi(conn, appSecret, token, '/product/202502/products/search',
        { page_size: '50', ...(pageToken ? { page_token: pageToken } : {}) }, {});
      // Contoh satu produk disimpan mentah untuk memverifikasi bentuk field stok (SKU inventory)
      if (!pageToken && d.products?.[0]) await setState(`products:${conn.id}:sample`, JSON.stringify(d.products[0]).slice(0, 2500));
      const rows = (d.products ?? []).map((p: any) => {
        const sku0 = p.skus?.[0] ?? {};
        const stock = (p.skus ?? []).reduce((sum: number, s: any) => sum + (s.inventory ? (s.inventory as any[]).reduce((t: number, v: any) => t + Number(v.quantity ?? 0), 0) : Number(s.stock_infos?.[0]?.available_stock ?? 0)), 0);
        return {
          connection_id: conn.id,
          product_id: String(p.id),
          title: p.title ?? '',
          sku: sku0.seller_sku ?? '',
          status: p.status ?? '',
          stock,
          price: sku0.price?.sale_price ? Number(sku0.price.sale_price) : null,
          currency: sku0.price?.currency ?? null,
          update_time: isoFromUnix(p.update_time),
          synced_at: now,
        };
      });
      if (rows.length) {
        const { error } = await db.from('tiktok_products').upsert(rows, { onConflict: 'connection_id,product_id' });
        if (error) throw new Error('Gagal menyimpan produk TikTok');
        products += rows.length;
      }
      pageToken = d.next_page_token ?? '';
    } while (pageToken);

    // Pesanan 7 hari terakhir
    const nowSec = Math.floor(Date.now() / 1000);
    let orders = 0;
    pageToken = '';
    do {
      const d = await tiktokApi(conn, appSecret, token, '/order/202309/orders/search',
        { page_size: '50', ...(pageToken ? { page_token: pageToken } : {}) },
        { update_time_ge: nowSec - 7 * 86400, update_time_lt: nowSec });
      const rows = (d.orders ?? []).map((o: any) => ({
        connection_id: conn.id,
        order_id: String(o.id),
        status: o.status ?? '',
        update_time: isoFromUnix(o.update_time),
        currency: o.payment?.currency ?? null,
        total: Number(o.payment?.total_amount ?? 0),
        items: (o.line_items ?? []).map((li: any) => ({
          sku: li.seller_sku ?? '',
          name: li.product_name ?? '',
          qty: 1,
          price: Number(li.sale_price ?? 0),
        })),
        synced_at: now,
      }));
      if (rows.length) {
        const { error } = await db.from('tiktok_orders').upsert(rows, { onConflict: 'connection_id,order_id' });
        if (error) throw new Error('Gagal menyimpan pesanan TikTok');
        orders += rows.length;
      }
      pageToken = d.next_page_token ?? '';
    } while (pageToken);

    // Pengembalian 7 hari terakhir. Payload disimpan utuh karena bentuk field belum diverifikasi.
    pageToken = '';
    let returns = 0;
    do {
      const d = await tiktokApi(conn, appSecret, token, '/return_refund/202602/returns/search',
        { page_size: '50', ...(pageToken ? { page_token: pageToken } : {}) },
        { update_time_ge: nowSec - 7 * 86400, update_time_lt: nowSec });
      const rows = (d.return_orders ?? d.returns ?? []).map((r: any) => ({
        connection_id: conn.id,
        return_id: String(r.return_id ?? r.id ?? ''),
        order_id: r.order_id ? String(r.order_id) : null,
        status: r.return_status ?? r.status ?? '',
        update_time: isoFromUnix(r.update_time),
        payload: r,
        synced_at: now,
      })).filter((r: any) => r.return_id);
      if (rows.length) {
        const { error } = await db.from('tiktok_returns').upsert(rows, { onConflict: 'connection_id,return_id' });
        if (error) throw new Error('Gagal menyimpan pengembalian TikTok');
        returns += rows.length;
      }
      pageToken = d.next_page_token ?? '';
    } while (pageToken);

    // Transaksi keuangan per pesanan untuk 50 pesanan terbaru
    const { data: recent } = await db.from('tiktok_orders').select('order_id')
      .eq('connection_id', conn.id).order('update_time', { ascending: false, nullsFirst: false }).limit(50);
    let finance = 0;
    for (const row of recent ?? []) {
      const d = await tiktokApi(conn, appSecret, token,
        `/finance/202501/orders/${row.order_id}/statement_transactions`, {}, null, 'GET');
      const { error } = await db.from('tiktok_finance').upsert(
        { connection_id: conn.id, order_id: row.order_id, payload: d, synced_at: now },
        { onConflict: 'connection_id,order_id' });
      if (error) throw new Error('Gagal menyimpan data keuangan TikTok');
      finance++;
    }

    await db.from('marketplace_connections').update({ last_error: null }).eq('id', conn.id);
    return json({ data: { products, orders, returns, finance, window_days: 7 } }, 200, h);
  } catch (e) {
    const msg = (e as Error).message ?? 'Sinkronisasi gagal';
    await db.from('marketplace_connections').update({ last_error: msg }).eq('id', conn.id);
    return json({ error: msg }, 502, h);
  }
}

// Sinkronisasi bisa lebih lama dari batas waktu proxy, jadi berjalan di background.
// Hasilnya terlihat dari jumlah data dan kolom last_error di koneksi.
declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void } | undefined;

async function syncConnection(id: string, h: Record<string, string>): Promise<Response> {
  const { data: conn } = await db.from('marketplace_connections').select('*').eq('id', id).maybeSingle();
  if (!conn) return json({ error: 'Koneksi tidak ditemukan' }, 404, h);
  if (conn.marketplace === 'meta_ads') return metaAdsTest(conn, h);
  if (!['shopee', 'tiktok', 'wacommerce'].includes(conn.marketplace)) return json({ error: 'Sinkronisasi untuk marketplace ini belum tersedia' }, 400, h);
  if (conn.marketplace === 'shopee' && conn.label !== SHOPEE_DATA_LABEL) return json({ error: 'Koneksi ini hanya untuk aplikasi affiliate/ads. Data pesanan diambil dari shopee_shop.' }, 400, h);
  if (conn.marketplace === 'wacommerce') {
    if (conn.status !== 'aktif') return json({ error: 'Koneksi belum aktif. Isi Partner Key lalu klik Tes koneksi.' }, 409, h);
    const wjob = runWaSyncSafe(conn, false);
    if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(wjob);
    else await wjob;
    return json({ data: { status: 'started', message: 'Penarikan data WhatsApp Commerce berjalan di background.' } }, 202, h);
  }
  if (conn.status !== 'aktif' || !conn.shop_id) return json({ error: 'Toko belum terhubung' }, 409, h);
  const job = Promise.all([runJobSafe(conn, 45000), runProductsSyncSafe(conn, false)]);
  if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(job);
  else job.catch(() => {});
  return json({ data: { status: 'started', message: 'Sinkronisasi berjalan di background. Cek lagi beberapa menit.' } }, 202, h);
}

// Daftar produk atau pesanan Shopee yang sudah tersinkron, dengan paging dan filter koneksi
const DATA_COLUMNS: Record<string, string> = {
  shopee_products: 'connection_id,item_id,sku,name,status,stock,update_time',
  shopee_orders: 'connection_id,order_sn,status,create_time,pay_time,update_time,buyer_username,city,province,qty,currency,subtotal,shipping_fee,actual_shipping_fee,total,buyer_total_amount,escrow_amount,commission_fee,service_fee,transaction_fee,shopee_voucher,seller_voucher,coins,payment_method,shipping_carrier,tracking_number,cancel_by,cancel_reason,cod,items',
  tiktok_products: 'connection_id,product_id,title,sku,status,stock,price,currency,update_time',
  tiktok_orders: 'connection_id,order_id,status,create_time,pay_time,shipped_time,delivered_time,cancel_time,update_time,currency,subtotal,shipping_fee,platform_discount,seller_discount,total,payment_method,shipping_provider,tracking_number,fulfillment_type,order_channel,cancel_by,cancel_reason,qty,items',
};

async function listShopeeData(table: string, url: URL, h: Record<string, string>): Promise<Response> {
  const limit = Math.min(Math.max(Number(url.searchParams.get('limit') ?? 50) || 50, 1), 200);
  const offset = Math.max(Number(url.searchParams.get('offset') ?? 0) || 0, 0);
  const cid = url.searchParams.get('connection_id') ?? '';
  const columns = DATA_COLUMNS[table];
  if (!columns) return json({ error: 'Tidak ditemukan' }, 404, h);
  let q: any = db.from(table).select(columns, { count: 'estimated' }); // exact pada jutaan baris terlalu lambat
  if (table.endsWith('_orders')) q = applyRange(q, 'create_time', dateRange(url));
  if (/^[0-9a-f-]{36}$/.test(cid)) q = q.eq('connection_id', cid);
  const { data, count, error } = await q.order('update_time', { ascending: false, nullsFirst: false }).range(offset, offset + limit - 1);
  if (error) {
    console.error(`listShopeeData ${table}: ${error.code ?? ''} ${error.message ?? ''}`);
    return json({ error: 'Gagal membaca data', code: error.code ?? null }, 500, h);
  }
  return json({ data, total: count ?? 0, limit, offset }, 200, h);
}

// ---------- sinkronisasi terjadwal: incremental per hari, bisa dilanjutkan ----------

const SHOPEE_ORDER_FIELDS = 'item_list,pay_time,recipient_address,buyer_user_id,buyer_username,payment_method,total_amount,shipping_carrier,cancel_by,cancel_reason,estimated_shipping_fee,actual_shipping_fee,ship_by_date,package_list,cod';

const num = (v: unknown): number | null => (v === null || v === undefined || v === '' ? null : Number(v));

async function getState(key: string): Promise<string | null> {
  const { data } = await db.from('sync_state').select('value').eq('key', key).maybeSingle();
  return (data?.value as string | undefined) ?? null;
}

async function setState(key: string, value: string): Promise<void> {
  const { error } = await db.from('sync_state').upsert({ key, value, updated_at: new Date().toISOString() }, { onConflict: 'key' });
  if (error) throw new Error('Gagal menyimpan progres sync: ' + error.message);
}

// Catat kegagalan job sync ke ops_sync_runs agar terlihat di Sync & Data Health (audit 17 Des #1).
// Dibatasi 1 baris per job+koneksi tiap 15 menit; token/signature di pesan disensor; pencatatan tidak boleh menggagalkan sync.
const SYNC_FAIL_EVERY_MS = 15 * 60 * 1000;
async function logSyncFail(conn: any, job: string, e: unknown): Promise<void> {
  try {
    const key = `syncfail:${job}:${conn?.id ?? '-'}`;
    const last = Number(await getState(key));
    if (last && Date.now() - last < SYNC_FAIL_EVERY_MS) return;
    await setState(key, String(Date.now()));
    const msg = String((e as Error)?.message ?? e)
      .replace(/(access_token|refresh_token|token|sign|signature|secret|key)=([^&\s"']+)/gi, '$1=***').slice(0, 500);
    const now = new Date().toISOString();
    await db.from('ops_sync_runs').insert({
      connection_id: conn?.id ?? null, source: 'integrasi', module: conn?.marketplace ?? 'integrasi', job, mode: 'cron',
      started_at: now, finished_at: now, status: 'failed', error: msg, details: { label: conn?.label ?? null },
    });
  } catch { /* abaikan */ }
}

// Data pembeli/penerima disimpan di tabel terpisah order_buyer_details (hanya service role), bukan di tabel order.
function shopeeBuyerRow(connId: string, o: any) {
  const a = o.recipient_address ?? {};
  return {
    platform: 'shopee', connection_id: connId, order_id: String(o.order_sn ?? ''),
    buyer_user_id: o.buyer_user_id != null ? String(o.buyer_user_id) : null, buyer_username: o.buyer_username ?? null, buyer_email: o.buyer_email ?? null,
    recipient_name: a.name ?? null, recipient_phone: a.phone ?? null, full_address: a.full_address ?? null,
    district: a.district ?? null, city: a.city ?? null, province: a.state ?? null, region: a.region ?? null, zipcode: a.zipcode ?? null,
    recipient_raw: o.recipient_address ?? null,
  };
}
function tiktokBuyerRow(connId: string, o: any) {
  const a = o.recipient_address ?? {};
  // district_info: L1 provinsi, L2 kota/kabupaten (city/regency), L3 kecamatan (Sub-district)
  const lvl = (code: string) => (a.district_info ?? []).find((x: any) => x.address_level === code)?.address_name ?? null;
  return {
    platform: 'tiktok', connection_id: connId, order_id: String(o.id ?? ''),
    buyer_user_id: o.user_id != null ? String(o.user_id) : null, buyer_username: null, buyer_email: o.buyer_email ?? null,
    recipient_name: a.name ?? ([a.first_name, a.last_name].filter(Boolean).join(' ') || null), recipient_phone: a.phone_number ?? null,
    full_address: a.full_address ?? a.address_detail ?? null,
    district: lvl('L3'), city: lvl('L2'), province: lvl('L1'), region: a.region_code ?? null, zipcode: a.postal_code ?? null,
    recipient_raw: o.recipient_address ?? null,
  };
}
async function saveBuyers(rows: any[]): Promise<void> {
  const list = rows.filter((r) => r.order_id && (r.recipient_raw || r.buyer_email || r.buyer_user_id));
  if (!list.length) return;
  const { error } = await db.rpc('upsert_order_buyers', { p_rows: list });
  if (error) console.error(`saveBuyers ${list[0].platform}: ${error.code ?? ''} ${error.message ?? ''}`);
}

// Data penerima lengkap disimpan di order_buyer_details; tabel order hanya menyimpan kota dan provinsi.
function shopeeOrderRow(connId: string, o: any, now: string) {
  // Data pribadi (alamat, email, telepon) disimpan terpisah di order_buyer_details, tidak di kolom raw tabel order
  const { recipient_address: _addr, buyer_email: _email, ...safe } = o;
  const items = o.item_list ?? [];
  const pkg = (o.package_list ?? [])[0] ?? {};
  const addr = o.recipient_address ?? {};
  return {
    connection_id: connId,
    order_sn: String(o.order_sn),
    status: o.order_status ?? '',
    update_time: isoFromUnix(o.update_time),
    create_time: isoFromUnix(o.create_time),
    pay_time: isoFromUnix(o.pay_time),
    ship_by_date: isoFromUnix(o.ship_by_date),
    currency: o.currency ?? null,
    total: num(o.total_amount) ?? 0,
    subtotal: items.reduce((s: number, i: any) => s + (num(i.model_original_price) ?? 0) * Number(i.model_quantity_purchased ?? 0), 0),
    shipping_fee: num(o.actual_shipping_fee ?? o.estimated_shipping_fee),
    qty: items.reduce((s: number, i: any) => s + Number(i.model_quantity_purchased ?? 0), 0),
    buyer_username: o.buyer_username ?? null,
    payment_method: o.payment_method ?? null,
    shipping_carrier: o.shipping_carrier ?? null,
    tracking_number: pkg.tracking_number ?? null,
    cancel_by: o.cancel_by ?? null,
    cancel_reason: o.cancel_reason ?? null,
    city: addr.city ?? null,
    province: addr.state ?? null,
    cod: typeof o.cod === 'boolean' ? o.cod : null,
    items: items.map((i: any) => ({
      sku: i.model_sku || i.item_sku || '',
      name: i.item_name ?? '',
      variation: i.model_name ?? '',
      qty: Number(i.model_quantity_purchased ?? 0),
      price: num(i.model_discounted_price) ?? 0,
      original_price: num(i.model_original_price) ?? 0,
    })),
    raw: safe,
    synced_at: now,
  };
}

function tiktokOrderRow(connId: string, o: any, now: string) {
  // Data pribadi (alamat, email, telepon) disimpan terpisah di order_buyer_details, tidak di kolom raw tabel order
  const { recipient_address: _addr, buyer_email: _email, ...safe } = o;
  const p = o.payment ?? {};
  const lines = o.line_items ?? [];
  const pkg = (o.packages ?? [])[0] ?? {};
  return {
    connection_id: connId,
    order_id: String(o.id),
    status: o.status ?? '',
    update_time: isoFromUnix(o.update_time),
    create_time: isoFromUnix(o.create_time),
    pay_time: isoFromUnix(o.paid_time),
    shipped_time: isoFromUnix(o.shipped_time),
    delivered_time: isoFromUnix(o.delivered_time),
    cancel_time: isoFromUnix(o.cancel_time),
    currency: p.currency ?? null,
    total: num(p.total_amount) ?? 0,
    subtotal: num(p.sub_total),
    shipping_fee: num(p.shipping_fee),
    platform_discount: num(p.platform_discount),
    seller_discount: num(p.seller_discount),
    original_total_price: num(p.original_total_product_price),
    original_shipping_fee: num(p.original_shipping_fee),
    shipping_fee_platform_discount: num(p.shipping_fee_platform_discount),
    shipping_fee_seller_discount: num(p.shipping_fee_seller_discount),
    buyer_service_fee: num(p.buyer_service_fee),
    handling_fee: num(p.handling_fee),
    tax: num(p.tax),
    payment_method: o.payment_method_name ?? null,
    shipping_provider: o.shipping_provider_name ?? null,
    tracking_number: o.tracking_number ?? pkg.tracking_number ?? null,
    fulfillment_type: o.fulfillment_type ?? null,
    cancel_by: o.cancellation_initiator ?? null,
    cancel_reason: o.cancel_reason ?? null,
    // Sumber pesanan (LIVE, Videos, Product cards) belum diverifikasi dari API; disimpan dari field yang tersedia
    order_channel: o.order_channel ?? o.order_source ?? null,
    qty: lines.length,
    items: lines.map((l: any) => ({
      sku: l.seller_sku ?? '',
      name: l.product_name ?? '',
      variation: l.sku_name ?? '',
      qty: 1,
      price: num(l.sale_price) ?? 0,
      original_price: num(l.original_price) ?? 0,
    })),
    raw: safe,
    synced_at: now,
  };
}

// Rincian escrow per pesanan (komisi, biaya layanan, voucher, ongkir aktual). Dibatasi per jalan.
async function shopeeEscrow(conn: any, partnerKey: string, token: string, sns: string[], now: string, limit = 300): Promise<number> {
  // Lebih dari `limit` pesanan: sisanya diambil job susulan shopeeEscrowCatchup (audit 17 Des #8)
  const targets = sns.slice(0, limit);
  let n = 0;
  let failed = 0;
  let lastErr = '';
  for (let i = 0; i < targets.length; i += 5) {
    const group = targets.slice(i, i + 5);
    const results = await Promise.all(group.map((sn) =>
      shopeeGet(conn, partnerKey, token, '/api/v2/payment/get_escrow_detail', { order_sn: sn })
        .then((r) => ({ sn, r }))
        .catch((e) => { failed++; lastErr = (e as Error).message; return null; })));
    const rows = results.filter((x): x is { sn: string; r: any } => x !== null).map(({ sn, r }) => {
      const oi = r.order_income ?? {};
      const bp = r.buyer_payment_info ?? {};
      return {
        connection_id: conn.id,
        order_sn: sn,
        escrow: r,
        escrow_amount: num(oi.escrow_amount),
        commission_fee: num(oi.commission_fee),
        service_fee: num(oi.service_fee),
        transaction_fee: num(oi.buyer_transaction_fee),
        actual_shipping_fee: num(oi.actual_shipping_fee),
        shopee_voucher: num(bp.shopee_voucher),
        seller_voucher: num(bp.seller_voucher),
        coins: num(bp.shopee_coins_redeemed),
        merchant_subtotal: num(bp.merchant_subtotal),
        buyer_total_amount: num(bp.buyer_total_amount ?? oi.buyer_total_amount),
        escrow_fetched_at: now,
      };
    });
    if (rows.length) {
      const { error } = await db.from('shopee_orders').upsert(rows, { onConflict: 'connection_id,order_sn' });
      if (error) throw new Error('Gagal menyimpan escrow Shopee');
      n += rows.length;
    }
  }
  if (failed) await logSyncFail(conn, 'shopeeEscrow', new Error(`${failed}/${targets.length} escrow gagal: ${lastErr}`));
  return n;
}

// Susulan escrow: pesanan 30 hari terakhir (selain UNPAID) yang belum punya escrow, maks 20 per 30 menit.
async function shopeeEscrowCatchup(conn: any, partnerKey: string, token: string, now: string): Promise<void> {
  const key = `escrow_catchup:${conn.id}:next_at`;
  if (Date.now() < (Number(await getState(key)) || 0)) return;
  await setState(key, String(Date.now() + 30 * 60 * 1000));
  const { data } = await db.from('shopee_orders').select('order_sn')
    .eq('connection_id', conn.id).is('escrow_fetched_at', null).neq('status', 'UNPAID')
    .gte('create_time', new Date(Date.now() - 30 * 86400 * 1000).toISOString())
    .order('create_time', { ascending: false }).limit(20);
  const sns = (data ?? []).map((r: any) => String(r.order_sn));
  if (sns.length) await shopeeEscrow(conn, partnerKey, token, sns, now, 20);
}

async function shopeeWindow(conn: any, partnerKey: string, token: string, from: number, to: number, now: string): Promise<number> {
  const sns: string[] = [];
  let cursor = '';
  while (true) {
    const params: Record<string, string | number> = { time_range_field: 'update_time', time_from: from, time_to: to, page_size: 50 };
    if (cursor) params.cursor = cursor;
    const r = await shopeeGet(conn, partnerKey, token, '/api/v2/order/get_order_list', params);
    sns.push(...(r.order_list ?? []).map((o: any) => o.order_sn));
    if (!r.more || !r.next_cursor) break;
    cursor = r.next_cursor;
  }
  const detailParams = chunks(sns, 50).map((c) => ({ order_sn_list: c.join(','), response_optional_fields: SHOPEE_ORDER_FIELDS }));
  let n = 0;
  for (let i = 0; i < detailParams.length; i += 5) {
    const results = await Promise.all(detailParams.slice(i, i + 5).map((p) =>
      shopeeGet(conn, partnerKey, token, '/api/v2/order/get_order_detail', p)));
    for (const r of results) {
      const rows = (r.order_list ?? []).map((o: any) => shopeeOrderRow(conn.id, o, now));
      if (rows.length) {
        const { error } = await db.from('shopee_orders').upsert(rows, { onConflict: 'connection_id,order_sn' });
        if (error) throw new Error('Gagal menyimpan pesanan Shopee');
        n += rows.length;
        await saveBuyers((r.order_list ?? []).map((o: any) => shopeeBuyerRow(conn.id, o)));
      }
    }
  }
  await shopeeEscrow(conn, partnerKey, token, sns, now);
  return n;
}

const RETURNS_IN_ORDER_JOB = false;
async function tiktokWindow(conn: any, appSecret: string, token: string, from: number, to: number, now: string): Promise<{ orders: number; returns: number }> {
  let orders = 0;
  let pageToken = '';
  do {
    const d = await tiktokApi(conn, appSecret, token, '/order/202309/orders/search',
      { page_size: '50', ...(pageToken ? { page_token: pageToken } : {}) },
      { update_time_ge: from, update_time_lt: to });
    const rows = (d.orders ?? []).map((o: any) => tiktokOrderRow(conn.id, o, now));
    if (rows.length) {
      const { error } = await db.from('tiktok_orders').upsert(rows, { onConflict: 'connection_id,order_id' });
      if (error) throw new Error('Gagal menyimpan pesanan TikTok');
      orders += rows.length;
      await saveBuyers((d.orders ?? []).map((o: any) => tiktokBuyerRow(conn.id, o)));
    }
    pageToken = d.next_page_token ?? '';
  } while (pageToken);

  let returns = 0;
  pageToken = '';
  // Retur ditarik oleh job retur tersendiri (lebih pelan, menghindari batas laju TikTok)
  if (RETURNS_IN_ORDER_JOB) try {
  do {
    const d = await tiktokApi(conn, appSecret, token, '/return_refund/202602/returns/search',
      { page_size: '50', ...(pageToken ? { page_token: pageToken } : {}) },
      { update_time_ge: from, update_time_lt: to });
    const rows = (d.return_orders ?? d.returns ?? []).map((r: any) => ({
      connection_id: conn.id,
      return_id: String(r.return_id ?? r.id ?? ''),
      order_id: r.order_id ? String(r.order_id) : null,
      status: r.return_status ?? r.status ?? '',
      update_time: isoFromUnix(r.update_time),
      payload: r,
      synced_at: now,
    })).filter((r: any) => r.return_id);
    if (rows.length) {
      const { error } = await db.from('tiktok_returns').upsert(rows, { onConflict: 'connection_id,return_id' });
      if (error) throw new Error('Gagal menyimpan pengembalian TikTok');
      returns += rows.length;
    }
    pageToken = d.next_page_token ?? '';
  } while (pageToken);
  } catch (e) {
    // Batas laju TikTok (36009002): retur untuk jendela ini dilewati, pesanan tetap diproses.
    if (!/36009002/.test((e as Error).message)) throw e;
  }

  return { orders, returns };
}

// Memproses pesanan dari titik terakhir yang berhasil, per hari, sampai batas waktu habis.
// Titik terakhir disimpan setelah tiap hari selesai, jadi jalan berikutnya melanjutkan dari situ.
const ORDER_OVERLAP_S = 600;
async function runOrderJob(conn: any, budgetMs: number): Promise<Record<string, unknown>> {
  const started = Date.now();
  const nowSec = Math.floor(Date.now() / 1000);
  const key = `orders:${conn.id}`;
  let wm = Number(await getState(key)) || nowSec - 7 * 86400;
  const secret = conn.app_secret_vault_name ? await readSecret(conn.app_secret_vault_name) : null;
  if (!secret) throw new Error('Partner Key / App Secret belum diisi');
  const token = conn.marketplace === 'tiktok'
    ? await tiktokAccessToken(conn, secret)
    : await shopeeAccessToken(conn, secret);

  const nowIso = new Date().toISOString();
  let orders = 0, returns = 0, windows = 0;
  while (wm < nowSec && Date.now() - started < budgetMs) {
    const to = Math.min(nowSec, wm + 6 * 3600);
    if (conn.marketplace === 'tiktok') {
      const r = await tiktokWindow(conn, secret, token, wm, to, nowIso);
      orders += r.orders;
      returns += r.returns;
    } else {
      orders += await shopeeWindow(conn, secret, token, wm, to, nowIso);
    }
    // Simpan watermark mundur ORDER_OVERLAP_S dari sekarang: indeks update_time marketplace bisa telat,
    // jadi 10 menit terakhir selalu ditarik ulang (upsert idempoten) (audit 17 Des #5).
    await setState(key, String(Math.min(to, nowSec - ORDER_OVERLAP_S)));
    wm = to;
    windows++;
  }
  if (conn.marketplace !== 'tiktok') await shopeeEscrowCatchup(conn, secret, token, nowIso).catch((e) => logSyncFail(conn, 'shopeeEscrowCatchup', e));
  await db.from('marketplace_connections').update({ last_error: null }).eq('id', conn.id);
  return { windows, orders, returns, caught_up: wm >= nowSec, watermark: new Date(wm * 1000).toISOString() };
}

async function runJobSafe(conn: any, budgetMs: number): Promise<Record<string, unknown>> {
  try {
    return await runOrderJob(conn, budgetMs);
  } catch (e) {
    await logSyncFail(conn, 'runJob', e);
    const msg = (e as Error).message ?? 'Sinkronisasi gagal';
    await db.from('marketplace_connections').update({ last_error: msg }).eq('id', conn.id);
    return { error: msg };
  }
}

// Dipanggil oleh pg_cron setiap 5 menit. Dilindungi header x-cron-secret.
async function syncAll(req: Request, h: Record<string, string>): Promise<Response> {
  const expected = await readSecret('cron_secret');
  const got = req.headers.get('x-cron-secret') ?? '';
  if (!expected || !safeEqual(got, expected)) return json({ error: 'Tidak diizinkan' }, 401, h);
  const { data: conns } = await db.from('marketplace_connections').select('*')
    .in('marketplace', ['shopee', 'tiktok', 'tiktok_ads', 'wacommerce', 'meta_ads']).eq('status', 'aktif');
  const whJob = Promise.all([processWebhookEvents().catch(() => 0), processShopeeWebhooks().catch(() => 0)]);
  if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(whJob);
  // Pesanan & produk Shopee hanya diambil dari toko utama (satu toko bisa diotorisasi ke beberapa aplikasi,
  // jadi tanpa filter ini data yang sama akan tersimpan berkali-kali).
  const isSecondaryShopee = (c: any) => c.marketplace === 'shopee' && c.label !== SHOPEE_DATA_LABEL;
  for (const c of conns ?? []) {
    // Koneksi Shopee yang baru kena batas laju: lewati semua job sampai jeda habis (penjaga token tetap jalan)
    if (c.marketplace === 'shopee' && Number(await getState(SHOPEE_RL_KEY(c.id))) > Date.now()) {
      const tk = shopeeTokenKeeperSafe(c);
      if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(tk); else await tk;
      continue;
    }
    const job = isSecondaryShopee(c) || c.marketplace === 'tiktok_ads' ? Promise.resolve() : c.marketplace === 'meta_ads' ? runMetaAdsSafe(c, true) : c.marketplace === 'wacommerce' ? runWaSyncSafe(c, true) : runJobSafe(c, 45000);
    const adsJob = c.marketplace === 'tiktok_ads' ? runAdsSafe(c, true) : c.label === 'shopee_ads' ? runShopeeAdsSafe(c, true) : null;
    const liveJob = c.marketplace === 'tiktok' ? runLiveIncrementalSafe(c, 60000) : null;
    const prodJob = c.marketplace === 'wacommerce' || c.marketplace === 'tiktok_ads' || c.marketplace === 'meta_ads' || isSecondaryShopee(c) ? null : runProductsSyncSafe(c, true);
    const retJob = c.marketplace === 'tiktok' ? runReturnsSafe(c, true) : null;
    const affJob = c.label === 'shopee_affiliate' ? runShopeeAffiliateSafe(c, true) : null;
    const finJob = c.marketplace === 'tiktok' ? runFinanceSafe(c, true) : null;
    const phJob = c.marketplace === 'tiktok' ? liveHourlySafe(c) : null;
    const apJob = (c.label === 'shopee_affiliate' || (c.marketplace === 'tiktok' && c.label === 'tiktok_shop')) ? affiliateApiPull(c) : null;
    const tcJob = (c.marketplace === 'tiktok' && c.label === 'tiktok_shop') ? testCampaignProbe(c) : null;
    const slJob = c.label === 'shopee_live' ? shopeeLiveSafe(c) : null;
    const svJob = c.label === 'shopee_video' ? shopeeVideoSafe(c) : null;
    const tkJob = c.marketplace === 'shopee' ? shopeeTokenKeeperSafe(c) : null;
    const vpJob = (c.marketplace === 'tiktok' && c.label === 'tiktok_shop') ? videoPerfProbe(c) : null;
    const epJob = (c.label === 'shopee_ads' || (c.marketplace === 'tiktok' && c.label === 'tiktok_shop')) ? endpointProbe(c) : null;
    const vdJob = (c.marketplace === 'tiktok' && c.label === 'tiktok_shop') ? videoProductsSafe(c) : null;
    const apv6Job = (c.marketplace === 'tiktok' && c.label === 'tiktok_shop') || c.label === 'shopee_affiliate'
      ? affiliateProbeV6(c).catch((e) => setState(`probe4:${c.id}:fatal`, String((e as Error)?.message ?? e).slice(0, 400)))
      : null;
    const affoJob = (c.marketplace === 'tiktok' && c.label === 'tiktok_shop') ? affOrdersSafe(c) : null;
    const adsCampJob = c.label === 'tiktok_ads' ? Promise.all([adsCampaignSafe(c), gmvMaxSafe(c), backfillGmvMaxSafe(c)]) : null;
    const convJob = c.label === 'shopee_affiliate' ? shopeeAffConversionSafe(c) : null;
    const sampleJob = c.label === 'tiktok_shop' ? ttSampleSafe(c) : null;
    const vidJob = c.label === 'tiktok_shop' ? Promise.all([backfillVideosSafe(c), refreshVideosRecentSafe(c)]) : null;
    const logJob = c.label === 'tiktok_shop' ? Promise.all([backfillPackagesSafe(c), forwardPackagesSafe(c), warehousesDailySafe(c)]) : null;
    const amsDayJob = c.label === 'shopee_affiliate' ? amsDailySafe(c) : null;
    const liveMetJob = c.label === 'shopee_live' ? liveSessionLiveSafe(c) : null;
    const bfJob = (c.label === 'tiktok_shop' || c.label === 'shopee_affiliate') ? backfillSafe(c) : c.label === 'tiktok_ads' ? backfillAdsSafe(c) : null;
    const optJob = c.label === 'shopee_affiliate' ? shopeeAffOptimizationSafe(c) : null;
    const finJob2 = (c.marketplace === 'tiktok' && c.label === 'tiktok_shop') ? finSafe(c) : null;
    const liveItemsJob = c.label === 'shopee_live' ? Promise.all([liveItemsSafe(c), liveExtrasProbe(c).catch((e) => setState(`probe9:${c.id}:fatal`, String((e as Error)?.message ?? e).slice(0, 300)))]) : null;
    const outreachJob = (c.marketplace === 'tiktok' && c.label === 'tiktok_shop') ? Promise.all([outreachSafe(c), outreachTimeProbe(c).catch((e) => setState(`probe8:${c.id}:fatal`, String((e as Error)?.message ?? e).slice(0, 300)))]) : null;
    const extra = [liveMetJob, vidJob, logJob, bfJob, sampleJob, amsDayJob, liveJob, prodJob, retJob, affJob, finJob, adsJob, phJob, apJob, tcJob, slJob, vpJob, epJob, vdJob, apv6Job, affoJob, convJob, optJob, finJob2, outreachJob, liveItemsJob, adsCampJob, svJob, tkJob].filter(Boolean) as Promise<unknown>[];
    if (typeof EdgeRuntime !== 'undefined') {
      EdgeRuntime.waitUntil(job);
      for (const x of extra) EdgeRuntime.waitUntil(x);
    } else {
      await job;
      for (const x of extra) await x;
    }
  }
  return json({ data: { started: conns?.length ?? 0 } }, 202, h);
}

// Probe: memanggil satu endpoint marketplace dengan token toko yang tersambung, untuk mengecek scope dan bentuk respons.
// Hanya untuk admin. Respons dipotong agar tidak membocorkan data pembeli dalam jumlah besar.
async function probeConnection(conn: any, body: any, h: Record<string, string>): Promise<Response> {
  const path = typeof body?.path === 'string' ? body.path : '';
  const params: Record<string, string> = body?.params && typeof body.params === 'object' ? body.params : {};
  const PROBE_PREFIXES = ['/api/', '/order/', '/finance/', '/product/', '/return_refund/', '/authorization/', '/analytics/', '/affiliate_creator/', '/affiliate_partner/', '/affiliate_seller/', '/fulfillment/', '/logistics/', '/livestream/', '/promotion/'];
  if (!PROBE_PREFIXES.some((x) => path.startsWith(x))) {
    return json({ error: 'Path tidak diizinkan untuk probe' }, 400, h);
  }
  // Probe hanya untuk membaca: endpoint tulis Video tidak pernah dipanggil dari sini
  if (/\/api\/v2\/video\/(post_video|edit_video_info|delete_video)/.test(path)) return json({ error: 'Endpoint tulis tidak boleh dipanggil lewat probe' }, 400, h);
  // POST hanya untuk endpoint baca (TikTok memakai POST untuk search/query). Tulis ke marketplace wajib lewat
  // /admin/mp-write (cek leader + mp_write_log), bukan probe (audit 17 Des #7).
  if (body?.method === 'POST') {
    const last = path.split('?')[0].replace(/\/+$/, '').split('/').pop() ?? '';
    if (!/^(get_|search|query|list|detail|report|performance|overview|stat)|(search|_list|_detail|_report|_performance|_stats?)$/i.test(last)) {
      return json({ error: 'Probe hanya untuk membaca: POST ke endpoint ini ditolak (pakai mp-write untuk aksi tulis)' }, 400, h);
    }
  }
  if (!conn.app_secret_vault_name) return json({ error: 'Partner Key / App Secret belum diisi' }, 409, h);
  try {
    const secret = await readSecret(conn.app_secret_vault_name);
    if (!secret) throw new Error('Partner Key / App Secret tidak ditemukan');
    let data: any;
    if (conn.marketplace === 'tiktok') {
      const token = await tiktokAccessToken(conn, secret);
      const method = body?.method === 'POST' ? 'POST' : 'GET';
      data = await tiktokApi(conn, secret, token, path, params, method === 'POST' ? (body?.body ?? {}) : null, method);
    } else {
      if (body?.user_level || conn.label === 'shopee_video') {
        const auth = await shopeeVideoAuth(conn, secret);
        data = body?.method === 'POST'
          ? await shopeeLivePost(conn, secret, auth.token, auth.userId, path, body?.body ?? {})
          : await shopeeLiveGet(conn, secret, auth.token, auth.userId, path, params);
        data = { auth_mode: auth.mode, data };
      } else {
        const token = await shopeeAccessToken(conn, secret);
        data = await shopeeGet(conn, secret, token, path, params);
      }
    }
    const text = JSON.stringify(data);
    return json({ ok: true, path, response: text.length > 6000 ? text.slice(0, 6000) + '…(dipotong)' : data }, 200, h);
  } catch (e) {
    return json({ ok: false, path, error: (e as Error).message }, 200, h);
  }
}

async function listAdminUsers(h: Record<string, string>): Promise<Response> {
  const { data, error } = await db.from('admin_users').select('id,username,email,created_at').order('created_at');
  if (error) return json({ error: 'Gagal membaca data' }, 500, h);
  return json({ data }, 200, h);
}

async function createAdminUser(req: Request, h: Record<string, string>): Promise<Response> {
  const b = await req.json().catch(() => null);
  const username = typeof b?.username === 'string' ? b.username : '';
  const email = typeof b?.email === 'string' ? b.email : '';
  const password = typeof b?.password === 'string' ? b.password : '';
  if (password.length > 200) return json({ error: 'Password terlalu panjang' }, 400, h);
  const { data, error } = await db.rpc('admin_create_user', {
    p_username: username,
    p_email: email,
    p_password: password,
  });
  if (error) {
    // Pesan validasi dari fungsi database aman untuk ditampilkan; sisanya pesan umum
    const msg = /duplicate key/i.test(error.message)
      ? 'Username atau email sudah dipakai'
      : /minimal/i.test(error.message)
        ? error.message
        : 'Gagal membuat akun';
    return json({ error: msg }, 400, h);
  }
  return json({ data: { id: data, username: username.trim().toLowerCase(), email: email.trim().toLowerCase() || null } }, 201, h);
}

async function listApiClients(h: Record<string, string>): Promise<Response> {
  const { data, error } = await db
    .from('api_clients')
    .select('id,name,key_prefix,scopes,active,created_at,last_used_at')
    .order('created_at');
  if (error) return json({ error: 'Gagal membaca data' }, 500, h);
  return json({ data }, 200, h);
}

async function createApiClient(req: Request, h: Record<string, string>): Promise<Response> {
  const b = await req.json().catch(() => null);
  const name = typeof b?.name === 'string' ? b.name.trim() : '';
  if (!name) return json({ error: 'Nama wajib diisi' }, 400, h);
  const scopes = Array.isArray(b?.scopes)
    ? b.scopes.filter((s: unknown) => typeof s === 'string' && s.length > 0)
    : ['connections:read'];
  const raw = 'pi_' + randomToken(32);
  const { data, error } = await db
    .from('api_clients')
    .insert({ name, key_prefix: raw.slice(0, 10), key_hash: await sha256Hex(raw), scopes })
    .select('id,name,key_prefix,scopes')
    .single();
  if (error) return json({ error: 'Gagal membuat klien' }, 400, h);
  // Kunci hanya dikembalikan sekali di respons ini
  return json({ data, api_key: raw }, 201, h);
}

// ---------- ringkasan order lintas marketplace (dashboard Utama & Penjualan omnichannel) ----------
const CANCEL_RE = /CANCEL|BATAL/i;

// Mengembalikan agregat per hari (WIB), marketplace, dan mata uang. Konversi ke Rupiah dilakukan di tampilan dengan kurs harian.
// Agregat pesanan per hari/status/mata uang. Dihitung di database (fungsi agg_orders, migrasi 0009).
// Bila fungsi belum ada, dipakai pembacaan biasa agar dashboard tetap berjalan.
async function aggOrders(table: string, dateCol: string, r: { from: string; to: string } | null, cid: string): Promise<any[]> {
  const from = r?.from ?? '1900-01-01T00:00:00+07:00';
  const to = r?.to ?? '9999-12-31T23:59:59+07:00';
  const conn = /^[0-9a-f-]{36}$/.test(cid) ? cid : null;
  const { data, error } = await db.rpc('agg_orders', { p_table: table, p_date_col: dateCol, p_conn: conn, p_from: from, p_to: to });
  if (!error && Array.isArray(data)) {
    return data.map((x: any) => ({ day: String(x.day), status: x.status ?? '-', currency: x.currency ?? 'IDR', n: Number(x.n), amount: Number(x.amount) }));
  }
  const orderCol = table === 'shopee_orders' ? 'order_sn' : 'order_id';
  const rows: any[] = await fetchAll(table, `d:${dateCol},status,currency,total`, cid, orderCol, (q) => applyRange(q, dateCol, { from, to }));
  const map = new Map<string, any>();
  for (const x of rows) {
    if (!x.d) continue;
    const day = new Date(Date.parse(x.d) + 7 * 3600 * 1000).toISOString().slice(0, 10);
    const cur = x.currency ?? 'IDR';
    const st = x.status ?? '-';
    const key = `${day}|${st}|${cur}`;
    const a = map.get(key) ?? { day, status: st, currency: cur, n: 0, amount: 0 };
    a.n += 1;
    a.amount += Number(x.total ?? 0);
    map.set(key, a);
  }
  return [...map.values()];
}

async function overviewData(url: URL, h: Record<string, string>): Promise<Response> {
  const days = Math.min(Math.max(Number(url.searchParams.get('days') ?? 30) || 30, 1), 365);
  const since = new Date(Date.now() - days * DAY_MS).toISOString();
  const rr = dateRange(url) ?? { from: since, to: '9999-12-31T23:59:59Z' };
  const agg = new Map<string, any>();
  const addRows = (mp: string, rows: any[]) => {
    for (const r of rows) {
      if (!r.create_time) continue;
      const day = new Date(Date.parse(r.create_time) + 7 * 3600 * 1000).toISOString().slice(0, 10);
      const cur = r.currency ?? 'IDR';
      const key = `${day}|${mp}|${cur}`;
      const a = agg.get(key) ?? { day, mp, cur, orders: 0, cancelled: 0, revenue: 0 };
      a.orders += 1;
      if (CANCEL_RE.test(String(r.status ?? ''))) a.cancelled += 1;
      else a.revenue += Number(r.total ?? 0);
      agg.set(key, a);
    }
  };
  try {
    const addAgg = (mp: string, rows: any[]) => {
      for (const r of rows) {
        const key = `${r.day}|${mp}|${r.currency}`;
        const a = agg.get(key) ?? { day: r.day, mp, cur: r.currency, orders: 0, cancelled: 0, revenue: 0 };
        a.orders += r.n;
        if (CANCEL_RE.test(String(r.status))) a.cancelled += r.n; else a.revenue += r.amount;
        agg.set(key, a);
      }
    };
    addAgg('shopee', await aggOrders('shopee_orders', 'create_time', rr, ''));
    addAgg('tiktok', await aggOrders('tiktok_orders', 'create_time', rr, ''));
    // WhatsApp Commerce: tanggal order = tanggal bayar (paid_at). Pesanan tanpa tanggal bayar tidak dihitung.
    addAgg('wacommerce', await aggOrders('wa_orders', 'paid_at', rr, ''));
    return json({ data: { days, since, rows: [...agg.values()] } }, 200, h);
  } catch { return json({ error: 'Gagal membaca data' }, 500, h); }
}

// ---------- WhatsApp Commerce (Wacommerce, Public REST API) ----------
// Kunci per koneksi (marketplace = 'wacommerce'), disimpan di Vault lewat Partner Key koneksi.
const WA_BASE = 'https://dashboard.wacommerce.id/api/public/v1';

// Panggil Public API Wacommerce untuk satu koneksi. Hanya path tertentu yang diizinkan, respons dipotong.
// Jika /me berhasil, koneksi ditandai aktif.
async function waProbe(req: Request, h: Record<string, string>): Promise<Response> {
  const body = await req.json().catch(() => null);
  const cid = typeof body?.connection_id === 'string' ? body.connection_id : '';
  const path = typeof body?.path === 'string' ? body.path : '';
  if (!/^[0-9a-f-]{36}$/.test(cid)) return json({ error: 'connection_id tidak valid' }, 400, h);
  if (!['/me', '/chats', '/orders'].includes(path) && !/^\/chats\/[^/]+$/.test(path) && !/^\/metrics\/(cs-points|cs-breakdown|outbound|closing|total-leads)$/.test(path)) {
    return json({ error: 'Path tidak diizinkan' }, 400, h);
  }
  const { data: conn } = await db.from('marketplace_connections').select('*').eq('id', cid).eq('marketplace', 'wacommerce').maybeSingle();
  if (!conn) return json({ error: 'Koneksi WhatsApp Commerce tidak ditemukan' }, 404, h);
  const key = await readSecret(conn.app_secret_vault_name ?? secretName(cid, 'partner_key'));
  if (!key) return json({ error: 'API key belum diisi. Isi Partner Key untuk koneksi ini.' }, 409, h);
  const params: Record<string, string> = {};
  if (body?.params && typeof body.params === 'object') for (const [k, v] of Object.entries(body.params)) params[k] = String(v);
  const qs = Object.keys(params).length ? `?${new URLSearchParams(params)}` : '';
  try {
    const res = await fetch(`${WA_BASE}${path}${qs}`, { headers: { authorization: `Bearer ${key}`, accept: 'application/json' } });
    const text = await res.text();
    let parsed: unknown = text;
    try { parsed = JSON.parse(text); } catch { /* biarkan teks */ }
    if (res.ok && path === '/me') {
      await db.from('marketplace_connections').update({ status: 'aktif', last_error: null }).eq('id', cid);
    } else if (!res.ok) {
      await db.from('marketplace_connections').update({ last_error: `Wacommerce ${path}: HTTP ${res.status}` }).eq('id', cid);
    }
    const out = JSON.stringify(parsed);
    return json({ ok: res.ok, status: res.status, path, response: out.length > 20000 ? out.slice(0, 20000) + '…(dipotong)' : parsed }, 200, h);
  } catch (e) {
    return json({ ok: false, path, error: (e as Error).message }, 200, h);
  }
}

// ---------- WhatsApp Commerce: sinkronisasi ke database ----------
// API Wacommerce mengembalikan seluruh data dalam satu panggilan (parameter paging diabaikan).
const WA_SYNC_EVERY_MS = 15 * 60 * 1000;

async function waFetch(conn: any, path: string): Promise<any[]> {
  const key = await readSecret(conn.app_secret_vault_name ?? secretName(conn.id, 'partner_key'));
  if (!key) throw new Error('API key Wacommerce belum diisi');
  const res = await fetch(`${WA_BASE}${path}`, { headers: { authorization: `Bearer ${key}`, accept: 'application/json' } });
  if (!res.ok) { rawLog('whatsapp', conn.id, path, {}, res.status, { error: `HTTP ${res.status}` }); throw new Error(`Wacommerce ${path}: HTTP ${res.status}`); }
  const j: any = await res.json();
  rawLog('whatsapp', conn.id, path, {}, res.status, j);
  if (!Array.isArray(j?.data)) throw new Error(`Wacommerce ${path}: format respons tidak dikenali`);
  return j.data;
}

const waNum = (v: any): number | null => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
// Angka ms epoch atau string tanggal ISO -> ISO string (null jika tidak valid)
function waIso(v: any): string | null {
  if (v === null || v === undefined || v === '') return null;
  const ms = /^\d+$/.test(String(v)) ? Number(v) : Date.parse(String(v));
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
}

function waOrderRow(connId: string, o: any) {
  return {
    connection_id: connId,
    order_id: String(o.id),
    billing_type: o.billingType ?? null,
    status: o.status ?? null,
    payment_status: o.payment?.status ?? null,
    payment_method: o.payment?.method ?? null,
    customer_name: o.customer?.name ?? null,
    customer_phone: o.customer?.phone ?? null,
    subtotal: waNum(o.summary?.subtotal),
    shipping_fee: waNum(o.summary?.shipping),
    discount: waNum(o.summary?.discount),
    total: waNum(o.summary?.totalPayment),
    currency: 'IDR',
    shipping_provider: o.shipping?.provider ?? null,
    shipping_service: o.shipping?.service ?? null,
    tracking_number: o.shipping?.trackingNumber ?? o.shipment?.trackingNumber ?? null,
    source: o.source ?? null,
    source_label: o.attribution?.sourceLabel ?? null,
    campaign_name: o.attribution?.campaignName ?? null,
    paid_at: waIso(o.payment?.paidAt),
    items: (o.items ?? []).map((it: any) => ({ name: it.name ?? null, sku: it.sku ?? null, qty: it.quantity ?? 1, price: waNum(it.price) })),
    raw: o,
  };
}

function waChatRow(connId: string, c: any) {
  return {
    connection_id: connId,
    wa_id: String(c.waId),
    name: c.name ?? null,
    status: c.status ?? null,
    msg_count: waNum(c.msgCount),
    unread_count: waNum(c.unreadCount),
    updated_at: waIso(c.updatedAt),
    raw: c,
  };
}

// Kunci → updatedAt yang sudah tersimpan, supaya sync hanya menulis baris yang berubah.
// Menulis ulang seluruh tabel tiap 15 menit (5 rb order + 86 rb chat, kolom raw jsonb) memicu statement timeout.
async function waStoredStamps(table: string, connId: string, key: string, stamp: string): Promise<Map<string, string>> {
  const m = new Map<string, string>();
  for (let f = 0; ; f += 1000) {
    const { data, error } = await db.from(table).select(`${key}, stamp:${stamp}`).eq('connection_id', connId).range(f, f + 999);
    if (error) throw new Error(`${table}: ${error.message}`);
    for (const r of (data ?? []) as any[]) m.set(String(r[key]), String(r.stamp ?? ''));
    if (!data || data.length < 1000) break;
  }
  return m;
}

async function runWaSync(conn: any): Promise<Record<string, unknown>> {
  const orders = await waFetch(conn, '/orders');
  const oStored = await waStoredStamps('wa_orders', conn.id, 'order_id', 'raw->>updatedAt');
  const oRows = orders.filter((o) => o?.id && (!o.updatedAt || oStored.get(String(o.id)) !== String(o.updatedAt))).map((o) => waOrderRow(conn.id, o));
  await upsertLive('wa_orders', oRows, 'connection_id,order_id');
  const chats = await waFetch(conn, '/chats');
  const cStored = await waStoredStamps('wa_chats', conn.id, 'wa_id', 'raw->>updatedAt');
  const cRows = chats.filter((c) => c?.waId && (!c.updatedAt || cStored.get(String(c.waId)) !== String(c.updatedAt))).map((c) => waChatRow(conn.id, c));
  await upsertLive('wa_chats', cRows, 'connection_id,wa_id');
  const metrics = await runWaMetricsSync(conn).catch((e) => ({ error: (e as Error).message }));
  const result = { orders: oRows.length, chats: cRows.length, metrics, finished_at: new Date().toISOString() };
  await setState(`wa:${conn.id}:last_sync`, JSON.stringify(result));
  await db.from('marketplace_connections').update({ last_error: null }).eq('id', conn.id);
  return result;
}

// Metrik CS per bulan kalender WIB (endpoint /metrics/*, periode [from,to)) untuk modul CRM › Komisi CS.
// Tiap sinkron: bulan berjalan dan bulan lalu. Sekali di awal: semua bulan sejak WA_METRICS_START.
const WA_METRICS_START = '2026-07';

async function waMetric(key: string, conn: any, metric: string, month: string): Promise<any> {
  const [y, m] = month.split('-').map(Number);
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
  const path = `/metrics/${metric}?from=${month}-01&to=${next}-01`;
  const res = await fetch(`${WA_BASE}${path}`, { headers: { authorization: `Bearer ${key}`, accept: 'application/json' } });
  const j: any = await res.json().catch(() => null);
  rawLog('whatsapp', conn.id, path, {}, res.status, j ?? { error: `HTTP ${res.status}` });
  if (!res.ok || !j?.ok || !j?.data) throw new Error(`Wacommerce ${path}: HTTP ${res.status}`);
  return j.data;
}

async function waMetricsMonth(key: string, conn: any, month: string): Promise<number> {
  const [bd, ob, cl, tl] = await Promise.all(['cs-breakdown', 'outbound', 'closing', 'total-leads'].map((mt) => waMetric(key, conn, mt, month)));
  const outBy = new Map<number, number>((ob.byCs ?? []).map((r: any) => [Number(r.userId), Number(r.count) || 0]));
  const fetched_at = new Date().toISOString();
  const rows = (bd.pipeline ?? []).filter((r: any) => r?.userId != null).map((r: any) => ({
    month, user_id: Number(r.userId), name: r.name ?? null, role: r.role ?? null, counts: r.counts ?? null, points: r.points ?? null,
    total_points: waNum(r.totalPoints), outbound: outBy.get(Number(r.userId)) ?? 0, fetched_at,
  }));
  // CS yang mengirim outbound tetapi tidak muncul di pipeline tetap dicatat (poin 0)
  for (const [uid, cnt] of outBy) if (!rows.some((r: any) => r.user_id === uid)) rows.push({ month, user_id: uid, name: null, role: null, counts: null, points: null, total_points: 0, outbound: cnt, fetched_at });
  if (rows.length) await upsertLive('crm_cs_metrics', rows, 'month,user_id');
  await upsertLive('crm_team_metrics', [{ month, closing: waNum(cl.count), total_leads: waNum(tl.count), outbound: waNum(ob.count), conversations: waNum(ob.conversations), weights: bd.weights ?? null, fetched_at }], 'month');
  return rows.length;
}

async function runWaMetricsSync(conn: any): Promise<Record<string, number>> {
  const key = await readSecret(conn.app_secret_vault_name ?? secretName(conn.id, 'partner_key'));
  if (!key) throw new Error('API key Wacommerce belum diisi');
  const wib = new Date(Date.now() + 7 * 3600_000);
  const cur = wib.toISOString().slice(0, 7);
  const months: string[] = [];
  const backfilled = (await getState(`wa:${conn.id}:metrics_backfill`)) === 'done';
  for (let d = new Date(`${backfilled ? cur : WA_METRICS_START}-01T00:00:00Z`); ; d.setUTCMonth(d.getUTCMonth() + 1)) {
    const mo = d.toISOString().slice(0, 7);
    if (mo > cur) break;
    months.push(mo);
  }
  const prev = new Date(`${cur}-01T00:00:00Z`); prev.setUTCMonth(prev.getUTCMonth() - 1);
  const prevMo = prev.toISOString().slice(0, 7);
  if (prevMo >= WA_METRICS_START && !months.includes(prevMo)) months.unshift(prevMo);
  const out: Record<string, number> = {};
  for (const mo of months) out[mo] = await waMetricsMonth(key, conn, mo);
  if (!backfilled) await setState(`wa:${conn.id}:metrics_backfill`, 'done');
  return out;
}

// onlyIfDue = true saat dipanggil dari job terjadwal: hanya jalan jika sudah lewat WA_SYNC_EVERY_MS.
async function runWaSyncSafe(conn: any, onlyIfDue: boolean): Promise<void> {
  try {
    const next = Number(await getState(`wa:${conn.id}:next_at`)) || 0;
    if (onlyIfDue && Date.now() < next) return;
    await setState(`wa:${conn.id}:next_at`, String(Date.now() + WA_SYNC_EVERY_MS));
    await runWaSync(conn);
  } catch (e) {
    await logSyncFail(conn, 'runWaSync', e);
    await db.from('marketplace_connections').update({ last_error: (e as Error).message }).eq('id', conn.id);
  }
}

async function waOrdersList(url: URL, h: Record<string, string>): Promise<Response> {
  const limit = Math.min(Math.max(Number(url.searchParams.get('limit') ?? 50) || 50, 1), 200);
  const offset = Math.max(Number(url.searchParams.get('offset') ?? 0) || 0, 0);
  const cid = url.searchParams.get('connection_id') ?? '';
  if (!/^[0-9a-f-]{36}$/.test(cid)) return json({ error: 'connection_id tidak valid' }, 400, h);
  let q: any = db.from('wa_orders')
    .select('order_id,billing_type,status,payment_status,payment_method,customer_name,customer_phone,subtotal,shipping_fee,discount,total,currency,shipping_provider,shipping_service,tracking_number,source,source_label,campaign_name,paid_at,items,fetched_at', { count: 'exact' })
    .eq('connection_id', cid);
  q = applyRange(q, 'paid_at', dateRange(url));
  const { data, count, error } = await q.order('paid_at', { ascending: false, nullsFirst: false }).range(offset, offset + limit - 1);
  if (error) return json({ error: 'Gagal membaca data' }, 500, h);
  return json({ data, total: count ?? 0, limit, offset }, 200, h);
}

async function waChatsList(url: URL, h: Record<string, string>): Promise<Response> {
  const limit = Math.min(Math.max(Number(url.searchParams.get('limit') ?? 50) || 50, 1), 200);
  const offset = Math.max(Number(url.searchParams.get('offset') ?? 0) || 0, 0);
  const cid = url.searchParams.get('connection_id') ?? '';
  if (!/^[0-9a-f-]{36}$/.test(cid)) return json({ error: 'connection_id tidak valid' }, 400, h);
  let q: any = db.from('wa_chats')
    .select('wa_id,name,status,msg_count,unread_count,updated_at', { count: 'exact' })
    .eq('connection_id', cid);
  q = applyRange(q, 'updated_at', dateRange(url));
  const { data, count, error } = await q.order('updated_at', { ascending: false, nullsFirst: false }).range(offset, offset + limit - 1);
  if (error) return json({ error: 'Gagal membaca data' }, 500, h);
  return json({ data, total: count ?? 0, limit, offset }, 200, h);
}

async function waChatsSummary(url: URL, h: Record<string, string>): Promise<Response> {
  const cid = url.searchParams.get('connection_id') ?? '';
  if (!/^[0-9a-f-]{36}$/.test(cid)) return json({ error: 'connection_id tidak valid' }, 400, h);
  const r = dateRange(url);
  // Hitungan langsung di database (count), tidak membaca seluruh baris.
  const count = async (extra?: (q: any) => any): Promise<number> => {
    let q: any = db.from('wa_chats').select('wa_id', { count: 'exact', head: true }).eq('connection_id', cid);
    q = applyRange(q, 'updated_at', r);
    if (extra) q = extra(q);
    const { count: n, error } = await q;
    if (error) throw new Error(error.message);
    return n ?? 0;
  };
  try {
    const [total, needsReply, leadBaru, unreadChats] = await Promise.all([
      count(),
      count((q: any) => q.eq('status', 'NEEDS_REPLY')),
      count((q: any) => q.eq('status', 'LEAD_BARU')),
      count((q: any) => q.gt('unread_count', 0)),
    ]);
    return json({ data: { count: total, needs_reply: needsReply, lead_baru: leadBaru, unread_chats: unreadChats } }, 200, h);
  } catch { return json({ error: 'Gagal membaca data' }, 500, h); }
}

// ---------- produk: sinkronisasi terjadwal (Shopee & TikTok) ----------
const PRODUCT_SYNC_EVERY_MS = 5 * 60 * 1000;

async function shopeeProductsSync(conn: any): Promise<number> {
  const partnerKey = conn.app_secret_vault_name ? await readSecret(conn.app_secret_vault_name) : null;
  if (!partnerKey) throw new Error('Partner Key belum diisi');
  const token = await shopeeAccessToken(conn, partnerKey);
  const ids: number[] = [];
  let offset = 0;
  while (true) {
    const r = await shopeeGet(conn, partnerKey, token, '/api/v2/product/get_item_list', { offset, page_size: 50, item_status: 'NORMAL' });
    ids.push(...(r.item ?? []).map((i: any) => i.item_id));
    if (!r.has_next_page) break;
    offset = r.next_offset ?? offset + 50;
  }
  let n = 0;
  for (const chunk of chunks(ids, 50)) {
    const r = await shopeeGet(conn, partnerKey, token, '/api/v2/product/get_item_base_info', { item_id_list: chunk.join(',') });
    const rows = (r.item_list ?? []).map((it: any) => ({
      connection_id: conn.id,
      item_id: it.item_id,
      sku: it.item_sku ?? '',
      name: it.item_name ?? '',
      status: it.item_status ?? '',
      stock: it.stock_info_v2?.summary_info?.total_available_stock ?? null,
      update_time: isoFromUnix(it.update_time),
      synced_at: new Date().toISOString(),
    }));
    if (rows.length) { await upsertLive('shopee_products', rows, 'connection_id,item_id'); n += rows.length; }
  }
  return n;
}

async function tiktokProductsSync(conn: any): Promise<number> {
  const appSecret = conn.app_secret_vault_name ? await readSecret(conn.app_secret_vault_name) : null;
  if (!appSecret) throw new Error('App Secret belum diisi');
  if (!conn.shop_cipher) throw new Error('Shop cipher belum ada. Hubungkan ulang toko TikTok.');
  const token = await tiktokAccessToken(conn, appSecret);
  let pageToken = '';
  let n = 0;
  do {
    const d = await tiktokApi(conn, appSecret, token, '/product/202502/products/search',
      { page_size: '50', ...(pageToken ? { page_token: pageToken } : {}) }, {});
    // Contoh satu produk disimpan mentah untuk memverifikasi bentuk field stok (SKU inventory)
    if (!pageToken && d.products?.[0]) await setState(`products:${conn.id}:sample`, JSON.stringify(d.products[0]).slice(0, 2500));
    const rows = (d.products ?? []).map((p: any) => {
      const sku0 = p.skus?.[0] ?? {};
      const stock = (p.skus ?? []).reduce((sum: number, s: any) => sum + (s.inventory ? (s.inventory as any[]).reduce((t: number, v: any) => t + Number(v.quantity ?? 0), 0) : Number(s.stock_infos?.[0]?.available_stock ?? 0)), 0);
      return {
        connection_id: conn.id,
        product_id: String(p.id),
        title: p.title ?? '',
        sku: sku0.seller_sku ?? '',
        status: p.status ?? '',
        stock,
        price: sku0.price?.sale_price ? Number(sku0.price.sale_price) : null,
        currency: sku0.price?.currency ?? null,
        update_time: isoFromUnix(p.update_time),
        synced_at: new Date().toISOString(),
      };
    });
    if (rows.length) { await upsertLive('tiktok_products', rows, 'connection_id,product_id'); n += rows.length; }
    pageToken = d.next_page_token ?? '';
  } while (pageToken);
  return n;
}

// onlyIfDue = true dari job terjadwal (tiap 5 menit, dibatasi PRODUCT_SYNC_EVERY_MS).
async function runProductsSyncSafe(conn: any, onlyIfDue: boolean): Promise<void> {
  try {
    const next = Number(await getState(`products:${conn.id}:next_at`)) || 0;
    if (onlyIfDue && Date.now() < next) return;
    await setState(`products:${conn.id}:next_at`, String(Date.now() + PRODUCT_SYNC_EVERY_MS));
    const n = conn.marketplace === 'shopee' ? await shopeeProductsSync(conn) : await tiktokProductsSync(conn);
    await setState(`products:${conn.id}:last_sync`, JSON.stringify({ products: n, finished_at: new Date().toISOString() }));
  } catch (e) {
    await logSyncFail(conn, 'runProductsSync', e);
    await db.from('marketplace_connections').update({ last_error: `Produk: ${(e as Error).message}` }).eq('id', conn.id);
  }
}

// ---------- status sinkronisasi (realtime di dashboard) ----------
const SYNC_HISTORY_START_S = Date.parse('2024-01-01T00:00:00+07:00') / 1000;

const fmtNum = (n: number) => Number(n || 0).toLocaleString('id-ID');
async function syncStatus(h: Record<string, string>): Promise<Response> {
  const nowMs = Date.now();
  const { data: conns, error } = await db.from('marketplace_connections').select('id,marketplace,label,status,last_error,environment');
  if (error) return json({ error: 'Gagal membaca koneksi' }, 500, h);
  const { data: states } = await db.from('sync_state').select('key,value,updated_at').limit(5000);
  const st = new Map<string, { value: string; updated_at: string }>();
  for (const r of states ?? []) st.set(r.key, { value: r.value, updated_at: r.updated_at });
  const val = (k: string): string | null => st.get(k)?.value ?? null;
  const num = (k: string): number | null => { const v = val(k); return v === null || v === '' ? null : Number(v); };
  const obj = (k: string): any => { const v = val(k); if (!v) return null; try { return JSON.parse(v); } catch { return null; } };
  const iso = (ms: number | null) => (ms ? new Date(ms).toISOString() : null);
  const countOf = async (table: string, cid: string): Promise<number> => {
    const { count } = await db.from(table).select('*', { count: 'exact', head: true }).eq('connection_id', cid);
    return count ?? 0;
  };

  const connections: any[] = [];
  for (const c of conns ?? []) {
    const id = c.id as string;
    const tables: Record<string, string> = c.marketplace === 'shopee'
      ? { pesanan: 'shopee_orders', produk: 'shopee_products' }
      : c.marketplace === 'tiktok'
        ? { pesanan: 'tiktok_orders', produk: 'tiktok_products', live_sesi: 'tiktok_live_sessions', live_menit: 'tiktok_live_minutes', live_produk: 'tiktok_live_products' }
        : { pesanan: 'wa_orders', chat: 'wa_chats' };
    const counts: Record<string, number> = {};
    await Promise.all(Object.entries(tables).map(async ([k, t]) => { counts[k] = await countOf(t, id); }));

    const jobs: any = {};
    const isStore = c.label === 'shopee_shop' || c.label === 'tiktok_shop';
    if (isStore) {
      const wm = num(`orders:${id}`);
      const nowS = nowMs / 1000;
      jobs.pesanan = {
        posisi: wm ? iso(wm * 1000) : null,
        updated_at: st.get(`orders:${id}`)?.updated_at ?? null,
        progress: wm ? Math.min(100, Math.max(0, ((wm - SYNC_HISTORY_START_S) / (nowS - SYNC_HISTORY_START_S)) * 100)) : null,
        sudah_terkini: wm ? wm >= nowS - 900 : false,
      };
      const pr = obj(`products:${id}:last_sync`);
      jobs.produk = { jumlah: pr?.products ?? counts.produk ?? 0, terakhir: pr?.finished_at ?? null, berikutnya: iso(num(`products:${id}:next_at`)) };
    }
    if (c.label === 'tiktok_shop') {
      const inc = obj(`live:${id}:last_incremental`);
      jobs.live_inkremental = { terakhir: inc?.finished_at ?? inc?.started_at ?? null, error_count: inc?.error_count ?? 0, berikutnya: iso(num(`live:${id}:inc_next_at`)) };
      const total = counts.live_sesi ?? 0;
      const mpos = num(`live:${id}:minutes_pos`) ?? 0;
      const ppos = num(`live:${id}:products_pos`) ?? 0;
      jobs.live_backfill = {
        minutes: { pos: Math.min(mpos, total), total, done: total > 0 && mpos >= total },
        products: { pos: Math.min(ppos, total), total, done: total > 0 && ppos >= total },
      };
    }
    if (c.marketplace === 'wacommerce') {
      const w = obj(`wa:${id}:last_sync`);
      jobs.wa = { orders: w?.orders ?? counts.pesanan ?? 0, chats: w?.chats ?? counts.chat ?? 0, terakhir: w?.finished_at ?? null, berikutnya: iso(num(`wa:${id}:next_at`)) };
    }
    // Baris status khusus per modul (hanya untuk tugas yang memang dijalankan untuk koneksi itu)
    const custom: any[] = [];
    const add = (title: string, status: string, detail: string | null, time: string | null, opts: { progress?: number | null; error?: string | null } = {}) =>
      custom.push({ title, status, detail, time, progress: opts.progress ?? null, error: opts.error ?? null });
    if (c.label === 'shopee_ads') {
      const a = obj(`shopee_ads:${id}:last_sync`);
      add('Performa harian', a ? 'OK' : 'Belum berjalan', a ? `${a.days ?? 0} hari` : null, a?.finished_at ?? null);
      const pc = obj(`shopee_ads:${id}:product_campaigns`);
      const he = val(`shopee_ads:${id}:hourly_error`);
      add('Per jam & per kampanye', he ? 'Error' : (pc ? 'OK' : 'Belum berjalan'), pc ? `${pc.manual ?? 0} kampanye manual` : null, pc?.at ?? null, { error: he || null });
    }
    if (c.label === 'tiktok_ads') {
      const a = obj(`ads:${id}:last_sync`);
      add('Iklan harian', a ? 'OK' : 'Belum berjalan', null, val(`ads:${id}:last_attempt`));
    }
    if (c.label === 'shopee_live') {
      const a = obj(`shopee_live:${id}:last_sync`);
      add('Sesi & metrik', a ? 'OK' : 'Belum berjalan', null, a?.finished_at ?? null, { error: val(`probe9:${id}:fatal`) || null });
      const li = obj(`liveitems:${id}:last`);
      const total = li?.total_sessions ?? 0, rem = li?.remaining ?? 0;
      add('Daftar produk per sesi', li ? (rem > 0 ? 'Berjalan' : 'Selesai') : 'Belum berjalan', li ? `${fmtNum(total - rem)} dari ${fmtNum(total)} sesi` : null, li?.at ?? null, { progress: total ? ((total - rem) / total) * 100 : null, error: val(`liveitems:${id}:last_error`) || null });
    }
    if (c.label === 'shopee_affiliate') {
      const err = val(`shopeeconv:${id}:last_error`);
      add('Konversi pesanan', err ? 'Error' : (num(`shopeeconv:${id}:next_at`) ? 'OK' : 'Belum berjalan'), null, iso(num(`shopeeconv:${id}:next_at`)), { error: err || null });
      const af = obj(`affpull:${id}:last`);
      add('Performa & affiliate', af ? (af.partial ? 'Berjalan' : 'OK') : 'Belum berjalan', null, af?.finished_at ?? null);
    }
    if (c.label === 'tiktok_shop') {
      const ao = obj(`affo:${id}:last`);
      add('Pesanan affiliate', ao ? 'OK' : 'Belum berjalan', ao ? `${ao.pages ?? 0} halaman` : null, ao?.at ?? null, { error: val(`affo:${id}:last_error`) || null });
      add('Produk per video', val(`vidprod:${id}:last_error`) ? 'Error' : 'OK', null, iso(num(`vidprod:${id}:next_at`)), { error: val(`vidprod:${id}:last_error`) || null });
      const fe = val(`fin:${id}:last_error`);
      add('Keuangan (settlement, penarikan)', fe ? 'Error' : 'OK', null, iso(num(`fin:${id}:next_at`)), { error: fe || null });
      add('Creator outreach', 'OK', null, iso(num(`outreach:${id}:next_at`)));
      const hl = obj(`live:${id}:hourly_last`);
      add('Performa toko per jam', hl ? 'OK' : 'Belum berjalan', hl ? `${hl.rows ?? 0} baris` : null, hl?.finished_at ?? null);
    }
    jobs.custom = custom;
    connections.push({ id, marketplace: c.marketplace, label: c.label, status: c.status, last_error: c.last_error, counts, jobs });
  }
  return json({ data: { now: new Date(nowMs).toISOString(), connections } }, 200, h);
}

// ---------- retur TikTok: history bertahap (tiap 15 menit, batas laju TikTok) ----------
const RETURNS_EVERY_MS = 15 * 60 * 1000;
const RETURNS_HISTORY_START_S = Math.floor(Date.parse('2024-01-01T00:00:00+07:00') / 1000);

async function runReturnsJob(conn: any, budgetMs: number): Promise<Record<string, unknown>> {
  const started = Date.now();
  const key = `returns:${conn.id}`;
  const tokenKey = `returns:${conn.id}:cursor`;
  let wm = Number(await getState(key)) || RETURNS_HISTORY_START_S;
  // Posisi halaman di dalam jendela (token TikTok) disimpan, supaya run berikutnya lanjut dari situ
  let resume: { wm: number; to: number; token: string } | null = null;
  try { const raw = await getState(tokenKey); if (raw) resume = JSON.parse(raw); } catch { resume = null; }
  const secret = conn.app_secret_vault_name ? await readSecret(conn.app_secret_vault_name) : null;
  if (!secret) throw new Error('App Secret belum diisi');
  const token = await tiktokAccessToken(conn, secret);
  const nowSec = Math.floor(Date.now() / 1000);
  const now = new Date().toISOString();
  const MAX_CALLS = 8; // batas panggilan per run, supaya kuota TikTok tidak habis
  let rows = 0, windows = 0, calls = 0, rateLimited = false;
  while (wm < nowSec && Date.now() - started < budgetMs && calls < MAX_CALLS) {
    const resuming = resume !== null && resume.wm === wm;
    const to = resuming ? resume!.to : Math.min(nowSec, wm + 30 * 86400); // jendela 30 hari
    let pageToken = resuming ? resume!.token : '';
    resume = null;
    let stoppedEarly = false;
    do {
      if (calls >= MAX_CALLS || Date.now() - started >= budgetMs) { stoppedEarly = true; break; }
      if (calls > 0) await new Promise((r) => setTimeout(r, 3000)); // jeda antar panggilan agar tidak kena batas laju
      calls += 1;
      let d: any;
      try {
        d = await tiktokApi(conn, secret, token, '/return_refund/202602/returns/search',
          { page_size: '50', ...(pageToken ? { page_token: pageToken } : {}) },
          { update_time_ge: wm, update_time_lt: to });
      } catch (e) {
        if (/36009002/.test((e as Error).message)) { rateLimited = true; stoppedEarly = true; break; }
        throw e;
      }
      // TikTok mengembalikan daftar di key 'return_orders' (dulu dibaca 'returns', sehingga kosong)
      const batch = (d.return_orders ?? d.returns ?? []).map((r: any) => ({
        connection_id: conn.id,
        return_id: String(r.return_id ?? r.id ?? ''),
        order_id: r.order_id ? String(r.order_id) : null,
        status: r.return_status ?? r.status ?? '',
        update_time: isoFromUnix(r.update_time),
        payload: r,
        synced_at: now,
      })).filter((r: any) => r.return_id);
      if (batch.length) { await upsertLive('tiktok_returns', batch, 'connection_id,return_id'); rows += batch.length; }
      pageToken = d.next_page_token ?? '';
    } while (pageToken);
    if (stoppedEarly || pageToken) {
      // Jendela belum selesai: simpan token halaman untuk run berikutnya
      await setState(tokenKey, JSON.stringify({ wm, to, token: pageToken }));
      break;
    }
    await setState(tokenKey, '');
    await setState(key, String(to));
    wm = to;
    windows += 1;
  }
  const result = { rows, windows, calls, rate_limited: rateLimited, caught_up: wm >= nowSec, watermark: new Date(wm * 1000).toISOString(), finished_at: new Date().toISOString() };
  await setState(`returns:${conn.id}:last_run`, JSON.stringify(result));
  return result;
}

async function runReturnsSafe(conn: any, onlyIfDue: boolean): Promise<void> {
  try {
    const next = Number(await getState(`returns:${conn.id}:next_at`)) || 0;
    if (onlyIfDue && Date.now() < next) return;
    await setState(`returns:${conn.id}:next_at`, String(Date.now() + RETURNS_EVERY_MS));
    await runReturnsJob(conn, 40000);
  } catch (e) {
    await logSyncFail(conn, 'runReturns', e);
    await setState(`returns:${conn.id}:last_run`, JSON.stringify({ error: (e as Error).message, finished_at: new Date().toISOString() }));
  }
}

// Webhook TikTok: event diproses (ditandai processed). Pesanan sendiri diperbarui oleh job pesanan tiap menit.
// Proses webhook TikTok (audit 17 Des): event terkait pesanan (1 status, 2 reverse, 3 alamat, 11 pembatalan,
// 12 retur) memicu tarik detail pesanan lalu upsert ke tiktok_orders, jadi status terbaru masuk dalam ~1 menit
// tanpa menunggu jendela sync. Event lain (chat 14, produk 5/15) cukup ditandai: produk disinkron berkala.
// Gagal tarik detail: tetap pending dan dicoba lagi; lebih dari 1 jam ditandai failed.
const WEBHOOK_ORDER_TYPES = new Set(['1', '2', '3', '11', '12']);
async function processWebhookEvents(): Promise<number> {
  const { data, error } = await db.from('webhook_events').select('id, event_code, shop_id, payload, received_at')
    .eq('provider', 'tiktok').eq('status', 'pending').order('received_at').limit(500);
  if (error) throw new Error('Webhook: ' + error.message);
  const evs = data ?? [];
  if (!evs.length) return 0;
  const nowIso = new Date().toISOString();
  const done: string[] = [];
  const failed: string[] = [];
  const byShop = new Map<string, Map<string, string[]>>(); // shop_id -> order_id -> event ids
  for (const e of evs as any[]) {
    const oid = e.payload?.data?.order_id ? String(e.payload.data.order_id) : '';
    if (!WEBHOOK_ORDER_TYPES.has(String(e.event_code)) || !oid || !e.shop_id) { done.push(e.id); continue; }
    const m = byShop.get(e.shop_id) ?? new Map<string, string[]>();
    m.set(oid, [...(m.get(oid) ?? []), e.id]);
    byShop.set(e.shop_id, m);
  }
  for (const [shopId, orders] of byShop) {
    const { data: conn } = await db.from('marketplace_connections').select('*')
      .eq('marketplace', 'tiktok').eq('shop_id', shopId).eq('status', 'aktif').maybeSingle();
    const ids = [...orders.keys()];
    if (!conn) { for (const id of ids) done.push(...orders.get(id)!); continue; } // toko tidak dikenal/aktif
    try {
      const secret = conn.app_secret_vault_name ? await readSecret(conn.app_secret_vault_name) : null;
      if (!secret) throw new Error('App Secret belum diisi');
      const token = await tiktokAccessToken(conn, secret);
      for (let i = 0; i < ids.length; i += 50) {
        const chunk = ids.slice(i, i + 50);
        const d: any = await tiktokApi(conn, secret, token, '/order/202309/orders', { ids: chunk.join(',') }, null, 'GET');
        const list: any[] = d?.orders ?? [];
        const rows = list.map((o: any) => tiktokOrderRow(conn.id, o, nowIso));
        if (rows.length) {
          const { error: e2 } = await db.from('tiktok_orders').upsert(rows, { onConflict: 'connection_id,order_id' });
          if (e2) throw new Error('Gagal menyimpan pesanan TikTok: ' + e2.message);
          await saveBuyers(list.map((o: any) => tiktokBuyerRow(conn.id, o)));
        }
        for (const id of chunk) done.push(...orders.get(id)!);
      }
    } catch (e) {
      // Biarkan pending untuk dicoba lagi; yang sudah >1 jam ditandai failed
      const old = Date.now() - 3600 * 1000;
      for (const ev of evs as any[]) if (ev.shop_id === shopId && orders.has(String(ev.payload?.data?.order_id)) && !done.includes(ev.id) && Date.parse(ev.received_at) < old) failed.push(ev.id);
      if (!/36009002/.test((e as Error).message)) await logSyncFail(conn, 'webhookOrders', e);
    }
  }
  for (let i = 0; i < done.length; i += 200) {
    const { error: upErr } = await db.from('webhook_events').update({ status: 'processed', processed_at: nowIso }).in('id', done.slice(i, i + 200));
    if (upErr) throw new Error('Webhook: ' + upErr.message);
  }
  if (failed.length) await db.from('webhook_events').update({ status: 'failed', processed_at: nowIso }).in('id', failed);
  return done.length;
}

// Push Shopee: kode 3 (order_status_push) dan 4 (order_trackingno_push) membawa data.ordersn. Pesanan ditarik
// ulang lewat get_order_detail lalu di-upsert ke shopee_orders; escrow ikut ditarik untuk yang COMPLETED.
// Kode lain dicatat saja. Gagal: tetap pending, >1 jam ditandai failed.
const SHOPEE_PUSH_ORDER_CODES = new Set(['3', '4']);
async function processShopeeWebhooks(): Promise<number> {
  const { data, error } = await db.from('webhook_events').select('id, event_code, shop_id, payload, received_at')
    .eq('provider', 'shopee').eq('status', 'pending').order('received_at').limit(500);
  if (error) throw new Error('Webhook Shopee: ' + error.message);
  const evs = (data ?? []) as any[];
  if (!evs.length) return 0;
  const nowIso = new Date().toISOString();
  const done: string[] = []; const failed: string[] = [];
  const byShop = new Map<string, Map<string, string[]>>();
  for (const e of evs) {
    const sn = e.payload?.data?.ordersn ?? e.payload?.data?.order_sn;
    if (!SHOPEE_PUSH_ORDER_CODES.has(String(e.event_code)) || !sn || !e.shop_id) { done.push(e.id); continue; }
    const m = byShop.get(e.shop_id) ?? new Map<string, string[]>();
    m.set(String(sn), [...(m.get(String(sn)) ?? []), e.id]);
    byShop.set(e.shop_id, m);
  }
  for (const [shopId, orders] of byShop) {
    const { data: conn } = await db.from('marketplace_connections').select('*')
      .eq('marketplace', 'shopee').eq('label', SHOPEE_DATA_LABEL).eq('shop_id', shopId).eq('status', 'aktif').maybeSingle();
    const sns = [...orders.keys()];
    if (!conn) { for (const sn of sns) done.push(...orders.get(sn)!); continue; }
    try {
      const key = conn.app_secret_vault_name ? await readSecret(conn.app_secret_vault_name) : null;
      if (!key) throw new Error('Partner Key belum diisi');
      const token = await shopeeAccessToken(conn, key);
      const completed: string[] = [];
      for (const c of chunks(sns, 50)) {
        const r = await shopeeGet(conn, key, token, '/api/v2/order/get_order_detail', { order_sn_list: c.join(','), response_optional_fields: SHOPEE_ORDER_FIELDS });
        const list: any[] = r.order_list ?? [];
        const rows = list.map((o: any) => shopeeOrderRow(conn.id, o, nowIso));
        if (rows.length) {
          const { error: e2 } = await db.from('shopee_orders').upsert(rows, { onConflict: 'connection_id,order_sn' });
          if (e2) throw new Error('Gagal menyimpan pesanan Shopee: ' + e2.message);
          await saveBuyers(list.map((o: any) => shopeeBuyerRow(conn.id, o)));
        }
        completed.push(...list.filter((o: any) => o.order_status === 'COMPLETED').map((o: any) => String(o.order_sn)));
        for (const sn of c) done.push(...orders.get(sn)!);
      }
      if (completed.length) await shopeeEscrow(conn, key, token, completed, nowIso, 50);
    } catch (e) {
      const old = Date.now() - 3600 * 1000;
      for (const ev of evs) if (ev.shop_id === shopId && !done.includes(ev.id) && Date.parse(ev.received_at) < old) failed.push(ev.id);
      await logSyncFail(conn, 'webhookShopee', e);
    }
  }
  for (let i = 0; i < done.length; i += 200) {
    const { error: upErr } = await db.from('webhook_events').update({ status: 'processed', processed_at: nowIso }).in('id', done.slice(i, i + 200));
    if (upErr) throw new Error('Webhook Shopee: ' + upErr.message);
  }
  if (failed.length) await db.from('webhook_events').update({ status: 'failed', processed_at: nowIso }).in('id', failed);
  return done.length;
}

// Probe internal (dilindungi cron secret): menguji satu endpoint marketplace untuk satu koneksi.
async function internalProbe(req: Request, h: Record<string, string>): Promise<Response> {
  const expected = await readSecret('cron_secret');
  const got = req.headers.get('x-cron-secret') ?? '';
  if (!expected || !safeEqual(got, expected)) return json({ error: 'Tidak diizinkan' }, 401, h);
  const body = await req.json().catch(() => null);
  const cid = typeof body?.connection_id === 'string' ? body.connection_id : '';
  if (!/^[0-9a-f-]{36}$/.test(cid)) return json({ error: 'connection_id tidak valid' }, 400, h);
  const { data: conn } = await db.from('marketplace_connections').select('*').eq('id', cid).maybeSingle();
  if (!conn) return json({ error: 'Koneksi tidak ditemukan' }, 404, h);
  return probeConnection(conn, body, h);
}


// ---------- Promo & campaign toko (kalender Live): hanya membaca dari API marketplace ----------
async function promoSave(platform: string, kind: string, rows: any[], idKey: (r: any) => string | null) {
  // Halaman API bisa mengulang item yang sama: simpan satu baris per ID
  const byId = new Map<string, any>();
  for (const r of rows) { const id = idKey(r); if (id) byId.set(id, { platform, kind, promo_id: id, row: r, synced_at: new Date().toISOString() }); }
  const up = [...byId.values()];
  for (let i = 0; i < up.length; i += 500) {
    const { error } = await db.from('promo_raw').upsert(up.slice(i, i + 500), { onConflict: 'platform,kind,promo_id' });
    if (error) throw new Error(`simpan promo ${kind}: ${error.message}`);
  }
  return up.length;
}
const asObj = (d: any) => (typeof d === 'string' ? JSON.parse(d) : d) ?? {};

async function promoSyncShopee(conn: any): Promise<Record<string, unknown>> {
  const key = conn.app_secret_vault_name ? await readSecret(conn.app_secret_vault_name) : null;
  if (!key) throw new Error('Partner Key belum diisi');
  const token = await shopeeAccessToken(conn, key);
  const out: Record<string, unknown> = {};
  const paged = async (kind: string, path: string, params: Record<string, string | number>, listKey: string, idKey: (r: any) => string | null, offsetMode = false) => {
    const all: any[] = [];
    for (let page = 1; page <= 40; page++) {
      const prm = offsetMode ? { ...params, offset: (page - 1) * 100, limit: 100 } : { ...params, page_no: page, page_size: 100 };
      const d = asObj(await shopeeGet(conn, key, token, path, prm));
      const list: any[] = d?.[listKey] ?? [];
      all.push(...list);
      if (!list.length || (!offsetMode && d?.more === false) || list.length < (offsetMode ? 100 : 100)) break;
    }
    out[kind] = await promoSave('shopee', kind, all, idKey);
  };
  for (const [kind, fn] of [
    ['discount', () => paged('discount', '/api/v2/discount/get_discount_list', { discount_status: 'all' }, 'discount_list', (r) => r.discount_id && String(r.discount_id))],
    ['flash_sale', () => paged('flash_sale', '/api/v2/shop_flash_sale/get_shop_flash_sale_list', { type: 0 }, 'flash_sale_list', (r) => r.flash_sale_id && String(r.flash_sale_id), true)],
    ['voucher', () => paged('voucher', '/api/v2/voucher/get_voucher_list', { status: 'all' }, 'voucher_list', (r) => r.voucher_id && String(r.voucher_id))],
    ['bundle', () => paged('bundle', '/api/v2/bundle_deal/get_bundle_deal_list', { time_status: 1 }, 'bundle_deal_list', (r) => r.bundle_deal_id && String(r.bundle_deal_id))],
    ['add_on', () => paged('add_on', '/api/v2/add_on_deal/get_add_on_deal_list', { promotion_status: 'all' }, 'add_on_deal_list', (r) => r.add_on_deal_id && String(r.add_on_deal_id))],
  ] as const) {
    try { await fn(); } catch (e) { out[kind] = `gagal: ${(e as Error).message.slice(0, 200)}`; }
  }
  return out;
}

async function promoSyncTiktok(conn: any): Promise<Record<string, unknown>> {
  const secret = conn.app_secret_vault_name ? await readSecret(conn.app_secret_vault_name) : null;
  if (!secret) throw new Error('App Secret belum diisi');
  const token = await tiktokAccessToken(conn, secret);
  const out: Record<string, unknown> = {};
  for (const [kind, path, listKey] of [['activity', '/promotion/202309/activities/search', 'activities'], ['coupon', '/promotion/202406/coupons/search', 'coupons']] as const) {
    try {
      const all: any[] = []; let pageToken = '';
      for (let page = 1; page <= 40; page++) {
        const d = asObj(await tiktokApi(conn, secret, token, path, {}, { page_size: 100, ...(pageToken ? { page_token: pageToken } : {}) }, 'POST'));
        all.push(...(d?.[listKey] ?? []));
        pageToken = d?.next_page_token ?? '';
        if (!pageToken) break;
      }
      out[kind] = await promoSave('tiktok', kind, all, (r) => r.id && String(r.id));
    } catch (e) { out[kind] = `gagal: ${(e as Error).message.slice(0, 200)}`; }
  }
  return out;
}

// ---------- Traffic produk & listing (audit Final Sale tim Marketplace) ----------
// Shopee tidak punya API pengunjung toko: snapshot views kumulatif per produk tiap jam (selisih = page views).
// TikTok: performa per produk harian (analytics) + listing (status, stok, harga per SKU).
const wibNow = () => { const d = new Date(Date.now() + 7 * 3600 * 1000); return { date: d.toISOString().slice(0, 10), hour: d.getUTCHours() }; };
const dashYmd = (off: number) => { const v = wibYmd(off); return `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}`; };

async function trafficSyncShopee(conn: any): Promise<Record<string, unknown>> {
  const key = conn.app_secret_vault_name ? await readSecret(conn.app_secret_vault_name) : null;
  if (!key) throw new Error('Partner Key belum diisi');
  const token = await shopeeAccessToken(conn, key);
  const ids: number[] = [];
  for (const status of ['NORMAL', 'UNLIST']) {
    let offset = 0;
    for (let page = 0; page < 40; page++) {
      const r = asObj(await shopeeGet(conn, key, token, '/api/v2/product/get_item_list', { offset, page_size: 100, item_status: status }));
      ids.push(...(r.item ?? []).map((i: any) => Number(i.item_id)));
      if (!r.has_next_page) break;
      offset = r.next_offset ?? offset + 100;
    }
  }
  const { date, hour } = wibNow();
  const now = new Date().toISOString();
  const snaps: any[] = [];
  const listings: any[] = [];
  for (const chunk of chunks(ids, 50)) {
    const ex = asObj(await shopeeGet(conn, key, token, '/api/v2/product/get_item_extra_info', { item_id_list: chunk.join(',') }));
    for (const it of ex.item_list ?? []) {
      snaps.push({ item_id: it.item_id, stat_date: date, stat_hour: hour, connection_id: conn.id, views: waNum(it.views), likes: waNum(it.likes), sale: waNum(it.sale), comment_count: waNum(it.comment_count), rating: waNum(it.rating_star), snapshot_at: now });
    }
    const base = asObj(await shopeeGet(conn, key, token, '/api/v2/product/get_item_base_info', { item_id_list: chunk.join(',') }));
    for (const it of base.item_list ?? []) {
      const row = { platform: 'shopee', product_id: String(it.item_id), title: it.item_name ?? null, product_status: it.item_status ?? null, synced_at: now };
      if (!it.has_model) {
        const p = it.price_info?.[0] ?? {};
        listings.push({ ...row, sku_id: '-', seller_sku: it.item_sku || null, sku_status: it.item_status ?? null, stock: waNum(it.stock_info_v2?.summary_info?.total_available_stock), price: waNum(p.current_price), original_price: waNum(p.original_price) });
        continue;
      }
      const m = asObj(await shopeeGet(conn, key, token, '/api/v2/product/get_model_list', { item_id: it.item_id }));
      for (const md of m.model ?? []) {
        const p = md.price_info?.[0] ?? {};
        listings.push({ ...row, sku_id: String(md.model_id), seller_sku: md.model_sku || null, sku_status: md.model_status ?? null, stock: waNum(md.stock_info_v2?.summary_info?.total_available_stock), price: waNum(p.current_price), original_price: waNum(p.original_price) });
      }
    }
  }
  if (snaps.length) await upsertLive('shopee_item_snapshots', snaps, 'item_id,stat_date,stat_hour');
  if (listings.length) await upsertLive('mp_listings', listings, 'platform,product_id,sku_id');
  return { items: ids.length, snapshots: snaps.length, listings: listings.length };
}

const ttFlat = (bd: any[] | undefined, pick: (x: any) => any) => (bd ?? []).reduce((acc: Record<string, any>, x: any) => ({ ...acc, [x.content_type ?? x.type]: pick(x) }), {});

async function trafficSyncTiktok(conn: any, withDaily: boolean): Promise<Record<string, unknown>> {
  const secret = conn.app_secret_vault_name ? await readSecret(conn.app_secret_vault_name) : null;
  if (!secret) throw new Error('App Secret belum diisi');
  const token = await tiktokAccessToken(conn, secret);
  const out: Record<string, unknown> = {};
  const now = new Date().toISOString();

  // Listing: semua produk (aktif & nonaktif), per SKU
  const listings: any[] = [];
  let pageToken = '';
  for (let page = 0; page < 30; page++) {
    const d = asObj(await tiktokApi(conn, secret, token, '/product/202502/products/search', { page_size: '100', ...(pageToken ? { page_token: pageToken } : {}) }, {}, 'POST', true));
    for (const p of d.products ?? []) {
      for (const s of p.skus ?? []) {
        listings.push({
          platform: 'tiktok_shop', product_id: String(p.id), sku_id: String(s.id), seller_sku: s.seller_sku?.trim() || null,
          title: p.title ?? null, product_status: p.status ?? null, sku_status: s.status_info?.status ?? null,
          stock: (s.inventory ?? []).reduce((a: number, i: any) => a + (Number(i.quantity) || 0), 0),
          price: waNum(s.price?.sale_price ?? s.price?.tax_exclusive_price), original_price: waNum(s.price?.tax_exclusive_price), synced_at: now,
        });
      }
    }
    pageToken = d.next_page_token ?? '';
    if (!pageToken) break;
  }
  if (listings.length) await upsertLive('mp_listings', listings, 'platform,product_id,sku_id');
  out.listings = listings.length;
  if (!withDaily) return out;

  // Performa harian per produk: H-1 dan H-2 (data TikTok baru lengkap sehari kemudian)
  const rows = new Map<string, any>();
  for (const off of [-2, -1]) {
    const day = dashYmd(off);
    let tok = '';
    for (let page = 0; page < 20; page++) {
      const d = asObj(await tiktokApi(conn, secret, token, '/analytics/202405/shop_products/performance', { start_date_ge: day, end_date_lt: dashYmd(off + 1), page_size: '100', currency: 'LOCAL', ...(tok ? { page_token: tok } : {}) }, null, 'GET', true));
      for (const p of d.products ?? []) {
        rows.set(`${day}|${p.id}`, { stat_date: day, product_id: String(p.id), ctr: waNum(p.click_through_rate), orders: waNum(p.orders), units_sold: waNum(p.units_sold), gmv: waNum(p.gmv?.amount), synced_at: now });
      }
      tok = d.next_page_token ?? '';
      if (!tok) break;
    }
  }
  // Detail impresi & page views untuk 40 produk ber-GMV tertinggi H-1 (satu panggilan mencakup H-2..H-1)
  const top = [...rows.values()].filter((r) => r.stat_date === dashYmd(-1) && (r.gmv ?? 0) > 0).sort((a, b) => (b.gmv ?? 0) - (a.gmv ?? 0)).slice(0, 40);
  let detailed = 0;
  for (const t of top) {
    try {
      const d = asObj(await tiktokApi(conn, secret, token, `/analytics/202509/shop_products/${t.product_id}/performance`, { start_date_ge: dashYmd(-2), end_date_lt: dashYmd(0), granularity: '1D', currency: 'LOCAL' }, null, 'GET', true));
      for (const iv of d.performance?.intervals ?? []) {
        const bd = iv.traffic?.breakdowns ?? [];
        const sum = (f: string) => bd.reduce((a: number, x: any) => a + (Number(x.traffic?.[f]) || 0), 0);
        const imp = sum('impressions'), pv = sum('page_views'), upv = sum('avg_unique_page_views');
        const k = `${iv.start_date}|${t.product_id}`;
        const base = rows.get(k) ?? { stat_date: iv.start_date, product_id: t.product_id, orders: waNum(iv.sales?.orders), units_sold: waNum(iv.sales?.items_sold), gmv: waNum(iv.sales?.gmv?.amount), synced_at: now };
        rows.set(k, {
          ...base, impressions: imp, page_views: pv, unique_page_views: upv,
          conversion_rate: upv ? (Number(iv.sales?.items_sold) || 0) / upv : null,
          breakdown: { traffic: ttFlat(bd, (x) => x.traffic), sales: ttFlat(iv.sales?.breakdowns, (x) => x.sales) },
        });
      }
      detailed++;
      await new Promise((r) => setTimeout(r, 150));
    } catch (e) { out.detail_error = (e as Error).message.slice(0, 200); }
  }
  // Baris tanpa detail tidak boleh menimpa kolom impresi yang sudah ada: kirim hanya kolom yang dimiliki
  const full = [...rows.values()].filter((r) => 'impressions' in r);
  const part = [...rows.values()].filter((r) => !('impressions' in r));
  if (full.length) await upsertLive('tiktok_product_daily', full, 'stat_date,product_id');
  if (part.length) await upsertLive('tiktok_product_daily', part, 'stat_date,product_id');
  out.products = rows.size; out.detailed = detailed;
  return out;
}

// Dipanggil pg_cron tiap jam (menit 55): snapshot Shopee mewakili akhir jam berjalan.
// Performa harian TikTok sekali sehari (setelah 09.00 WIB, data H-1 sudah tersedia).
async function trafficSyncRoute(req: Request, h: Record<string, string>): Promise<Response> {
  const expected = await readSecret('cron_secret');
  const got = req.headers.get('x-cron-secret') ?? '';
  if (!expected || !safeEqual(got, expected)) return json({ error: 'Tidak diizinkan' }, 401, h);
  const { data: conns } = await db.from('marketplace_connections').select('*').in('label', [SHOPEE_DATA_LABEL, 'tiktok_shop']).eq('status', 'aktif');
  const out: Record<string, unknown> = {};
  const { date, hour } = wibNow();
  const dailyKey = 'traffic:tiktok_daily_last';
  const withDaily = hour >= 9 && (await getState(dailyKey)) !== date;
  let ok = true;
  for (const c of conns ?? []) {
    try {
      out[c.label] = c.marketplace === 'tiktok' ? await trafficSyncTiktok(c, withDaily) : await trafficSyncShopee(c);
      if (c.marketplace === 'tiktok' && withDaily) await setState(dailyKey, date);
    } catch (e) { ok = false; out[c.label] = `gagal: ${(e as Error).message.slice(0, 300)}`; }
  }
  await db.from('ops_sync_runs').insert({ source: 'traffic', module: 'shop', job: 'traffic-sync', mode: 'mirror', status: ok ? 'success' : 'partial', finished_at: new Date().toISOString(), details: out });
  return json(out, 200, h);
}

// Dipanggil pg_cron tiap 3 jam (header x-cron-secret)
async function promoSyncRoute(req: Request, h: Record<string, string>): Promise<Response> {
  const expected = await readSecret('cron_secret');
  const got = req.headers.get('x-cron-secret') ?? '';
  if (!expected || !safeEqual(got, expected)) return json({ error: 'Tidak diizinkan' }, 401, h);
  const { data: conns } = await db.from('marketplace_connections').select('*').in('label', [SHOPEE_DATA_LABEL, 'tiktok_shop']).eq('status', 'aktif');
  const out: Record<string, unknown> = {};
  for (const c of conns ?? []) {
    try { out[c.label] = c.marketplace === 'tiktok' ? await promoSyncTiktok(c) : await promoSyncShopee(c); } catch (e) { out[c.label] = `gagal: ${(e as Error).message}`; }
  }
  // Status jujur: gagal semua = failed, sebagian = partial (dibaca dash_health) (audit 17 Des, Tahap 3)
  const vals = Object.values(out);
  const nFail = vals.filter((v) => typeof v === 'string' && v.startsWith('gagal:')).length;
  const status = vals.length && nFail === vals.length ? 'failed' : nFail ? 'partial' : 'success';
  await db.from('ops_sync_runs').insert({ source: 'promo', module: 'live', job: 'promo-sync', mode: 'mirror', status, finished_at: new Date().toISOString(), details: out, error: nFail ? `${nFail}/${vals.length} toko gagal` : null });
  return json(out, 200, h);
}

// ---------- Web Push: notifikasi portal host ke perangkat (ponsel/desktop) ----------
// Dipanggil pg_cron tiap menit (header x-cron-secret). Mengirim notifikasi host yang belum di-push (≤ 30 menit)
// ke semua subscription host itu. Kunci VAPID dari env function (VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT).
function isPushEndpoint(endpoint: string): boolean {
  try {
    const u = new URL(endpoint); const host = u.hostname.toLowerCase().replace(/\.$/, '');
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return false;
    return ['fcm.googleapis.com', 'updates.push.services.mozilla.com', 'web.push.apple.com'].includes(host) || host.endsWith('.push.apple.com') || host.endsWith('.notify.windows.com');
  } catch { return false; }
}

async function pushDispatchRoute(req: Request, h: Record<string, string>): Promise<Response> {
  const expected = await readSecret('cron_secret');
  const got = req.headers.get('x-cron-secret') ?? '';
  if (!expected || !safeEqual(got, expected)) return json({ error: 'Tidak diizinkan' }, 401, h);
  const pub = Deno.env.get('VAPID_PUBLIC_KEY'); const priv = Deno.env.get('VAPID_PRIVATE_KEY');
  if (!pub || !priv) return json({ skipped: 'VAPID belum diset' }, 200, h);
  const webpush = (await import('npm:web-push@3.6.7')).default;
  webpush.setVapidDetails(Deno.env.get('VAPID_SUBJECT') || 'https://integrasi-pusat.vercel.app', pub, priv);
  const since = new Date(Date.now() - 30 * 60 * 1000).toISOString();
  const { data: notes } = await db.from('app_notifications').select('id, host_code, kind, title, body, link')
    .eq('audience', 'host').is('pushed_at', null).gte('created_at', since).order('id').limit(200);
  if (!notes?.length) return json({ sent: 0 }, 200, h);
  const hosts = [...new Set(notes.map((n) => n.host_code).filter(Boolean))];
  const { data: rawSubs } = await db.from('push_subscriptions').select('id, admin_id, host_code, endpoint, p256dh, auth').in('host_code', hosts);
  // Hanya subscription yang akunnya masih terikat ke host itu (kode host akun bisa berubah / akun dihapus)
  const { data: owners } = await db.from('admin_users').select('id, host_code').in('id', [...new Set((rawSubs ?? []).map((x) => x.admin_id))]);
  const ownerHost = new Map((owners ?? []).map((o) => [o.id, o.host_code]));
  const subs = (rawSubs ?? []).filter((x) => ownerHost.get(x.admin_id) === x.host_code);
  let sent = 0; let failed = 0; const dead: number[] = []; const ok: number[] = [];
  const retryNotes = new Set<number>(); // gagal sementara: jangan tandai pushed, dicoba lagi menit berikutnya (≤30 mnt)
  for (const n of notes) {
    for (const s of subs.filter((x) => x.host_code === n.host_code)) {
      if (dead.includes(s.id)) continue;
      if (!isPushEndpoint(s.endpoint)) { dead.push(s.id); continue; }
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          JSON.stringify({ title: n.title, body: n.body ?? '', url: n.link || '/saya', tag: `n${n.id}` }), { TTL: 3600 });
        sent++; ok.push(s.id);
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) dead.push(s.id); else { failed++; retryNotes.add(n.id); }
      }
    }
  }
  const done = notes.map((n) => n.id).filter((id) => !retryNotes.has(id));
  if (done.length) await db.from('app_notifications').update({ pushed_at: new Date().toISOString() }).in('id', done);
  if (dead.length) await db.from('push_subscriptions').delete().in('id', dead);
  if (ok.length) await db.from('push_subscriptions').update({ last_ok_at: new Date().toISOString(), fail_count: 0 }).in('id', [...new Set(ok)]);
  return json({ notes: notes.length, sent, failed, removed: dead.length }, 200, h);
}

// ---------- Wild Series: sinkron Google Spreadsheet (baca saja) ----------
// Dipanggil pg_cron tiap 15 menit dan tombol "Sinkron spreadsheet" (header x-cron-secret). Kredensial: env function
// GOOGLE_SERVICE_ACCOUNT_JSON (isi file key JSON service account); spreadsheet di-share ke email service account itu
// sebagai Viewer. Baris disaring ke SKU Wild (DOMW/SIDEFW) sebelum disimpan. Lazada: hanya 6 kolom non-pribadi.
const WILD_SKU_RE = /DOMW|SIDEFW/i;
const LAZADA_COLS = ['orderItemId', 'orderNumber', 'sellerSku', 'createTime', 'paidPrice', 'status'];

function b64urlBytes(b: Uint8Array): string {
  let s = ''; for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function googleAccessToken(scope: string): Promise<string> {
  const raw = Deno.env.get('GOOGLE_SERVICE_ACCOUNT_JSON');
  if (!raw) throw new Error('GOOGLE_SERVICE_ACCOUNT_JSON belum diset');
  const sa = JSON.parse(raw) as { client_email: string; private_key: string; token_uri?: string };
  const now = Math.floor(Date.now() / 1000);
  const enc = (o: unknown) => b64urlBytes(new TextEncoder().encode(JSON.stringify(o)));
  const aud = sa.token_uri || 'https://oauth2.googleapis.com/token';
  const unsigned = `${enc({ alg: 'RS256', typ: 'JWT' })}.${enc({ iss: sa.client_email, scope, aud, iat: now, exp: now + 3600 })}`;
  const der = Uint8Array.from(atob(sa.private_key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(unsigned)));
  const r = await fetch(aud, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${b64urlBytes(sig)}` }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error(`Token Google gagal (${r.status}): ${j.error_description ?? j.error ?? ''}`);
  return j.access_token as string;
}

async function sheetValues(token: string, spreadsheetId: string, range: string, formatted = false): Promise<unknown[][]> {
  const u = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}`
    + (formatted ? '?valueRenderOption=FORMATTED_VALUE' : '?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER') + '&majorDimension=ROWS';
  const r = await fetch(u, { headers: { authorization: `Bearer ${token}` } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Sheets ${r.status}: ${j?.error?.message ?? 'gagal membaca'}`);
  return (j.values ?? []) as unknown[][];
}

async function sheetTitles(token: string, spreadsheetId: string): Promise<string[]> {
  const r = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=sheets.properties.title`,
    { headers: { authorization: `Bearer ${token}` } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Sheets ${r.status}: ${j?.error?.message ?? 'gagal membaca daftar tab'}`);
  return ((j.sheets ?? []) as { properties: { title: string } }[]).map((s) => s.properties.title);
}

const quoteTab = (t: string) => `'${t.replace(/'/g, "''")}'`;

async function wildSheetsRoute(req: Request, h: Record<string, string>): Promise<Response> {
  const expected = await readSecret('cron_secret');
  const got = req.headers.get('x-cron-secret') ?? '';
  if (!expected || !safeEqual(got, expected)) return json({ error: 'Tidak diizinkan' }, 401, h);
  const { data: sources, error } = await db.from('ws_sheet_sources').select('*').eq('enabled', true).order('sort');
  if (error) return json({ error: error.message }, 500, h);
  let token: string;
  try { token = await googleAccessToken('https://www.googleapis.com/auth/spreadsheets.readonly'); }
  catch (e) {
    const msg = (e as Error).message;
    await db.from('ws_sheet_sources').update({ last_fetch_at: new Date().toISOString(), last_status: 'error', last_error: msg }).eq('enabled', true);
    return json({ error: msg }, 200, h);
  }
  const ok: string[] = []; const result: Record<string, unknown> = {};
  for (const s of sources ?? []) {
    try {
      let rows: { row_no: number; cells: unknown[] }[] = [];
      if (s.key === 'lazada') {
        const tabs = (await sheetTitles(token, s.spreadsheet_id)).filter((t) => new RegExp(`^${s.sheet}\\d{4}_\\d{2}$`).test(t)).sort();
        let n = 0;
        for (const tab of tabs) {
          const v = await sheetValues(token, s.spreadsheet_id, `${quoteTab(tab)}!${s.cols}`);
          if (!v.length) continue;
          const head = (v[0] ?? []).map((x) => String(x ?? '').trim());
          const idx = LAZADA_COLS.map((c) => head.indexOf(c));
          if (idx.some((i) => i < 0)) throw new Error(`Tab ${tab}: kolom ${LAZADA_COLS.filter((_, k) => idx[k] < 0).join(', ')} tidak ditemukan`);
          for (const row of v.slice(1)) {
            if (!WILD_SKU_RE.test(String(row[idx[2]] ?? ''))) continue;
            rows.push({ row_no: ++n, cells: [tab, ...idx.map((i) => row[i] ?? null)] });   // data pribadi tidak diambil
          }
        }
      } else {
        const v = await sheetValues(token, s.spreadsheet_id, `${quoteTab(s.sheet)}!${s.cols}`, s.render === 'formatted');
        // Filter baris: regex sumber (mis. rekening CV NAI di sheet master) atau SKU Wild. Baris lain tidak disimpan.
        const re = s.filter_re ? new RegExp(s.filter_re, 'i') : null;
        rows = v.map((cells, i) => ({ row_no: i + 1, cells }))
          .filter((r) => (re ? r.row_no === s.header_rows : r.row_no <= s.header_rows)   // sheet master: hanya baris judul kolom
            || (re ? re.test(String(r.cells[s.filter_col ?? 0] ?? '')) : s.sku_col == null || WILD_SKU_RE.test(String(r.cells[s.sku_col] ?? ''))))
          .filter((r) => r.cells.some((c) => c !== '' && c != null));
      }
      if (!rows.length) throw new Error('Sheet kosong atau tidak terbaca');
      // Hapus + sisip dalam satu transaksi (RPC 0130): gagal di tengah tidak meninggalkan sumber kosong (audit 17 Des)
      const rep = await db.rpc('ws_sheet_rows_replace', { p_source: s.key, p_rows: rows.map((r) => ({ row_no: r.row_no, cells: r.cells })) });
      if (rep.error) throw new Error(rep.error.message);
      await db.from('ws_sheet_sources').update({ last_fetch_at: new Date().toISOString() }).eq('key', s.key);
      ok.push(s.key); result[s.key] = rows.length;
    } catch (e) {
      const msg = (e as Error).message;
      result[s.key] = `error: ${msg}`;
      await db.from('ws_sheet_sources').update({ last_fetch_at: new Date().toISOString(), last_status: 'error', last_error: msg }).eq('key', s.key);
    }
  }
  const { data: applied, error: aerr } = ok.length ? await db.rpc('ws_sheets_apply', { p_sources: ok }) : { data: null, error: null };
  const masterOk = ok.filter((k) => k.startsWith('master_'));
  const { data: appliedMaster, error: merr } = masterOk.length ? await db.rpc('ws_sheets_apply_master', { p_sources: masterOk }) : { data: null, error: null };
  return json({ fetched: result, applied: aerr ? `error: ${aerr.message}` : applied, master: merr ? `error: ${merr.message}` : appliedMaster }, 200, h);
}

// ---------- Shopee Affiliate: performa per affiliate (AMS) ----------
const SHOPEE_AFF_EVERY_MS = 60 * 60 * 1000;

function wibYmd(offsetDays: number): string {
  return new Date(Date.now() + 7 * 3600 * 1000 + offsetDays * DAY_MS).toISOString().slice(0, 10).replace(/-/g, '');
}

async function shopeeAffiliateSync(conn: any): Promise<number> {
  const partnerKey = conn.app_secret_vault_name ? await readSecret(conn.app_secret_vault_name) : null;
  if (!partnerKey) throw new Error('Partner Key belum diisi');
  const token = await shopeeAccessToken(conn, partnerKey);
  // Tanggal data terbaru: kemarin (WIB). Periode Last30d = 29 hari sebelumnya..kemarin.
  const end = wibYmd(-1);
  const start = wibYmd(-30);
  const channel = 'AllChannel';
  const orderType = 'ConfirmedOrder';
  // Snapshot performa toko (ringkasan 30 hari) untuk kartu ringkasan di tab KOL & Affiliate
  try {
    const sp = await shopeeGet(conn, partnerKey, token, '/api/v2/ams/get_shop_performance', {
      period_type: 'Last30d', start_date: start, end_date: end, order_type: orderType, channel,
    });
    await setState(`ams:shop:${conn.id}`, JSON.stringify({ ...sp, period: 'Last30d', start_date: start, end_date: end, fetched_at: new Date().toISOString() }));
  } catch (e) {
    await setState(`ams:shop:${conn.id}`, JSON.stringify({ error: (e as Error).message, fetched_at: new Date().toISOString() }));
  }
  let n = 0;
  const pageKey = `affiliate:${conn.id}:page`;
  let page = Number(await getState(pageKey)) || 1;
  const t0 = Date.now();
  while (page <= 50 && Date.now() - t0 < 90000) {
    // Jeda antar halaman agar tidak kena error_rate_limit dari Shopee
    if (page > 1 || n > 0) await new Promise((r) => setTimeout(r, 1500));
    const r = await shopeeGet(conn, partnerKey, token, '/api/v2/ams/get_affiliate_performance', {
      period_type: 'Last30d', start_date: start, end_date: end, page_no: page, page_size: 20, order_type: orderType, channel,
    });
    const list = r.list ?? [];
    const rows = list.map((a: any) => ({
      connection_id: conn.id,
      period_type: 'Last30d',
      channel,
      order_type: orderType,
      affiliate_id: String(a.affiliate_id),
      affiliate_name: a.affiliate_name ?? null,
      affiliate_username: a.affiliate_username ?? null,
      sales: waNum(a.sales),
      items_sold: waNum(a.items_sold),
      orders: waNum(a.orders),
      clicks: waNum(a.clicks),
      est_commission: waNum(a.est_commission),
      roi: waNum(a.roi),
      total_buyers: waNum(a.total_buyers),
      new_buyers: waNum(a.new_buyers),
      start_date: start,
      end_date: end,
      raw: a,
      fetched_at: new Date().toISOString(),
    }));
    if (rows.length) { await upsertLive('shopee_affiliate_performance', rows, 'connection_id,period_type,channel,order_type,affiliate_id'); n += rows.length; }
    if (!r.has_more || !list.length) { await setState(pageKey, '1'); break; }
    page += 1;
    await setState(pageKey, String(page));
  }
  return n;
}

async function runShopeeAffiliateSafe(conn: any, onlyIfDue: boolean): Promise<void> {
  try {
    const next = Number(await getState(`affiliate:${conn.id}:next_at`)) || 0;
    if (onlyIfDue && Date.now() < next) return;
    await setState(`affiliate:${conn.id}:next_at`, String(Date.now() + SHOPEE_AFF_EVERY_MS));
    const n = await shopeeAffiliateSync(conn);
    await setState(`affiliate:${conn.id}:last_sync`, JSON.stringify({ rows: n, finished_at: new Date().toISOString() }));
    // Masih ada halaman tersisa: lanjut 10 menit lagi. Sudah selesai: 1 jam lagi.
    const pending = (Number(await getState(`affiliate:${conn.id}:page`)) || 1) > 1;
    await setState(`affiliate:${conn.id}:next_at`, String(Date.now() + (pending ? 10 * 60 * 1000 : SHOPEE_AFF_EVERY_MS)));
    await db.from('marketplace_connections').update({ last_error: null }).eq('id', conn.id);
  } catch (e) {
    await logSyncFail(conn, 'runShopeeAffiliate', e);
    const msg = (e as Error).message;
    // Kena batas laju Shopee: coba lagi 15 menit kemudian
    if (/rate_limit/i.test(msg)) await setState(`affiliate:${conn.id}:next_at`, String(Date.now() + 15 * 60 * 1000));
    await db.from('marketplace_connections').update({ last_error: `Affiliate: ${msg}` }).eq('id', conn.id);
  }
}

async function shopeeAffiliateList(url: URL, h: Record<string, string>): Promise<Response> {
  const cid = url.searchParams.get('connection_id') ?? '';
  if (!/^[0-9a-f-]{36}$/.test(cid)) return json({ error: 'connection_id tidak valid' }, 400, h);
  try {
    const rows: any[] = await fetchAll('shopee_affiliate_performance',
      'affiliate_id,affiliate_name,affiliate_username,sales,items_sold,orders,clicks,est_commission,roi,total_buyers,new_buyers,period_type,end_date,fetched_at', cid, 'affiliate_id');
    rows.sort((a, b) => Number(b.sales ?? 0) - Number(a.sales ?? 0));
    const totals = rows.reduce((t, r) => ({
      sales: t.sales + Number(r.sales ?? 0), orders: t.orders + Number(r.orders ?? 0),
      clicks: t.clicks + Number(r.clicks ?? 0), commission: t.commission + Number(r.est_commission ?? 0),
    }), { sales: 0, orders: 0, clicks: 0, commission: 0 });
    const shopRaw = await getState(`ams:shop:${cid}`);
    let shop: any = null;
    try { shop = shopRaw ? JSON.parse(shopRaw) : null; } catch { shop = null; }
    return json({ data: { affiliates: rows, count: rows.length, totals, period: rows[0]?.period_type ?? null, end_date: rows[0]?.end_date ?? null, fetched_at: rows[0]?.fetched_at ?? null, shop } }, 200, h);
  } catch { return json({ error: 'Gagal membaca data' }, 500, h); }
}

// ---------- TikTok keuangan: statement (sekali per jam) ----------
const FINANCE_SYNC_EVERY_MS = 60 * 60 * 1000;

async function tiktokFinanceSync(conn: any): Promise<number> {
  const secret = conn.app_secret_vault_name ? await readSecret(conn.app_secret_vault_name) : null;
  if (!secret) throw new Error('App Secret belum diisi');
  const token = await tiktokAccessToken(conn, secret);
  const now = new Date().toISOString();
  let pageToken = '';
  let n = 0;
  let pages = 0;
  do {
    const d = await tiktokApi(conn, secret, token, '/finance/202309/statements',
      { sort_field: 'statement_time', sort_order: 'DESC', page_size: '100', ...(pageToken ? { page_token: pageToken } : {}) }, null, 'GET');
    const rows = (d.statements ?? []).filter((x: any) => x?.id).map((x: any) => ({
      connection_id: conn.id, order_id: 'stmt:' + String(x.id), payload: x, synced_at: now,
    }));
    if (rows.length) { await upsertLive('tiktok_finance', rows, 'connection_id,order_id'); n += rows.length; }
    pageToken = d.next_page_token ?? '';
    pages += 1;
  } while (pageToken && pages < 30);
  return n;
}

async function runFinanceSafe(conn: any, onlyIfDue: boolean): Promise<void> {
  try {
    const next = Number(await getState(`finance:${conn.id}:next_at`)) || 0;
    if (onlyIfDue && Date.now() < next) return;
    await setState(`finance:${conn.id}:next_at`, String(Date.now() + FINANCE_SYNC_EVERY_MS));
    const n = await tiktokFinanceSync(conn);
    await setState(`finance:${conn.id}:last_sync`, JSON.stringify({ statements: n, finished_at: new Date().toISOString() }));
  } catch (e) {
    await logSyncFail(conn, 'runFinance', e);
    await setState(`finance:${conn.id}:last_sync`, JSON.stringify({ error: (e as Error).message, finished_at: new Date().toISOString() }));
  }
}

// ---------- kurs USD -> IDR (diisi manual) ----------

async function fxList(h: Record<string, string>): Promise<Response> {
  const { data, error } = await db.from('fx_rates').select('rate_date,usd_idr,note,updated_at').order('rate_date', { ascending: false }).limit(400);
  if (error) return json({ error: 'Gagal membaca kurs' }, 500, h);
  return json({ data }, 200, h);
}

async function fxUpsert(req: Request, h: Record<string, string>): Promise<Response> {
  const body = await req.json().catch(() => null);
  const day = typeof body?.rate_date === 'string' ? body.rate_date : '';
  const rate = Number(body?.usd_idr);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(rate) || rate <= 0 || rate > 100000) {
    return json({ error: 'Tanggal (YYYY-MM-DD) dan kurs (> 0) wajib diisi' }, 400, h);
  }
  const note = typeof body?.note === 'string' ? body.note.slice(0, 200) : null;
  const { error } = await db.from('fx_rates').upsert({ rate_date: day, usd_idr: rate, note, updated_at: new Date().toISOString() }, { onConflict: 'rate_date' });
  if (error) return json({ error: 'Gagal menyimpan kurs' }, 500, h);
  return json({ data: { rate_date: day, usd_idr: rate } }, 200, h);
}

// Rentang tanggal dari query (?from=YYYY-MM-DD&to=YYYY-MM-DD), WIB, inklusif. Tanpa batas maksimal.
function dateRange(url: URL): { from: string; to: string } | null {
  const f = url.searchParams.get('from') ?? '';
  const t = url.searchParams.get('to') ?? '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f) || !/^\d{4}-\d{2}-\d{2}$/.test(t)) return null;
  const [a, b] = f <= t ? [f, t] : [t, f];
  return { from: `${a}T00:00:00+07:00`, to: `${b}T23:59:59.999+07:00` };
}
function applyRange(q: any, col: string, r: { from: string; to: string } | null): any {
  return r ? q.gte(col, r.from).lte(col, r.to) : q;
}

// ---------- Ringkasan Ads & live per jam (dashboard) ----------
// Membaca semua baris dalam rentang tanggal (kolom stat_date), dipaging per 1000 baris.
async function pagedByDate(table: string, cols: string, cid: string, r: { from: string; to: string } | null, orderCols: string[]): Promise<any[]> {
  const out: any[] = [];
  const f = r ? r.from.slice(0, 10) : null;
  const t = r ? r.to.slice(0, 10) : null;
  for (let from = 0; ; from += 1000) {
    let q: any = db.from(table).select(cols);
    if (/^[0-9a-f-]{36}$/.test(cid)) q = q.eq('connection_id', cid);
    if (f && t) q = q.gte('stat_date', f).lte('stat_date', t);
    for (const c of orderCols) q = q.order(c);
    const { data, error } = await q.range(from, from + 999);
    if (error) throw new Error(`${table}: ${error.message}`);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

const sumOf = (rows: any[], k: string) => rows.reduce((a, x) => a + Number(x[k] ?? 0), 0);

async function adsTiktokSummary(url: URL, h: Record<string, string>): Promise<Response> {
  const cid = url.searchParams.get('connection_id') ?? '';
  try {
    const r = dateRange(url);
    const rows = (await pagedByDate('tiktok_ads_daily', 'stat_date,advertiser_id,currency,spend,impressions,clicks,conversions,onsite_gmv,raw', cid, r, ['stat_date', 'advertiser_id'])).map((x: any) => {
      const rm = x.raw?.metrics ?? {};
      return { ...x, gross_revenue: Number(rm.gross_revenue ?? 0) || 0, total_purchase_value: Number(rm.total_purchase_value ?? 0) || 0, complete_payment_roas: Number(rm.complete_payment_roas ?? 0) || 0 };
    });
    const grossRevenue = rows.reduce((t: number, x: any) => t + Number(x.gross_revenue ?? 0), 0);
    const purchaseValue = rows.reduce((t: number, x: any) => t + Number(x.total_purchase_value ?? 0), 0);
    const spend = sumOf(rows, 'spend'), impressions = sumOf(rows, 'impressions'), clicks = sumOf(rows, 'clicks');
    const conversions = sumOf(rows, 'conversions'), gmv = sumOf(rows, 'onsite_gmv');
    const byDay: Record<string, any> = {}, byAdv: Record<string, any> = {};
    for (const x of rows) {
      const d = (byDay[x.stat_date] ??= { day: x.stat_date, spend: 0, impressions: 0, clicks: 0, conversions: 0, onsite_gmv: 0 });
      const a = (byAdv[x.advertiser_id] ??= { advertiser_id: x.advertiser_id, spend: 0, impressions: 0, clicks: 0, conversions: 0, onsite_gmv: 0 });
      for (const t of [d, a]) {
        t.spend += Number(x.spend ?? 0); t.impressions += Number(x.impressions ?? 0); t.clicks += Number(x.clicks ?? 0);
        t.conversions += Number(x.conversions ?? 0); t.onsite_gmv += Number(x.onsite_gmv ?? 0);
      }
    }
    const last = await getState(`ads:${cid}:last_sync`);
    let names: Record<string, string> = {}, campaigns: Record<string, number> = {};
    try { const j = JSON.parse(last || '{}'); names = j.advertiser_map ?? {}; campaigns = j.campaigns ?? {}; } catch { /* abaikan */ }
    const advertisers = Object.values(byAdv).map((a: any) => ({ ...a, name: names[a.advertiser_id] ?? a.advertiser_id, campaigns: campaigns[a.advertiser_id] ?? null }))
      .sort((x: any, y: any) => y.spend - x.spend);
    const currency = rows[0]?.currency ?? 'IDR';
    return json({ data: {
      currency,
      totals: { spend, impressions, clicks, conversions, onsite_gmv: gmv, gross_revenue: grossRevenue, total_purchase_value: purchaseValue, gross_roas: spend ? grossRevenue / spend : null,
        ctr: impressions ? clicks / impressions : null, cpc: clicks ? spend / clicks : null,
        cost_per_conversion: conversions ? spend / conversions : null, roas: spend ? gmv / spend : null,
        campaigns: Object.values(campaigns).reduce((a: number, b: any) => a + Number(b ?? 0), 0), advertisers: Object.keys(byAdv).length },
      daily: Object.values(byDay).sort((x: any, y: any) => (x.day < y.day ? -1 : 1)),
      advertisers,
    } }, 200, h);
  } catch (e) { return json({ error: (e as Error).message }, 500, h); }
}

async function adsShopeeSummary(url: URL, h: Record<string, string>): Promise<Response> {
  const cid = url.searchParams.get('connection_id') ?? '';
  try {
    const r = dateRange(url);
    const rows = await pagedByDate('shopee_ads_daily', 'stat_date,currency,impression,clicks,direct_order,broad_order,direct_gmv,broad_gmv,expense,direct_item_sold,broad_item_sold', cid, r, ['stat_date']);
    const expense = sumOf(rows, 'expense'), impression = sumOf(rows, 'impression'), clicks = sumOf(rows, 'clicks');
    const orders = sumOf(rows, 'direct_order') + sumOf(rows, 'broad_order');
    const directGmv = sumOf(rows, 'direct_gmv'), broadGmv = sumOf(rows, 'broad_gmv');
    const items = sumOf(rows, 'direct_item_sold') + sumOf(rows, 'broad_item_sold');
    const daily = rows.map((x: any) => ({
      day: x.stat_date, expense: Number(x.expense ?? 0), impression: Number(x.impression ?? 0), clicks: Number(x.clicks ?? 0),
      orders: Number(x.direct_order ?? 0) + Number(x.broad_order ?? 0),
      gmv: Number(x.direct_gmv ?? 0) + Number(x.broad_gmv ?? 0),
      direct_gmv: Number(x.direct_gmv ?? 0), broad_gmv: Number(x.broad_gmv ?? 0),
      direct_order: Number(x.direct_order ?? 0), broad_order: Number(x.broad_order ?? 0),
      direct_roas: Number(x.expense) ? Number(x.direct_gmv ?? 0) / Number(x.expense) : null,
      broad_roas: Number(x.expense) ? Number(x.broad_gmv ?? 0) / Number(x.expense) : null,
    }));
    return json({ data: {
      currency: rows[0]?.currency ?? 'IDR',
      totals: { expense, impression, clicks, orders, items, gmv: directGmv + broadGmv,
        direct_gmv: directGmv, broad_gmv: broadGmv,
        ctr: impression ? clicks / impression : null, cpc: clicks ? expense / clicks : null,
        cost_per_order: orders ? expense / orders : null, roas: expense ? (directGmv + broadGmv) / expense : null },
      daily,
    } }, 200, h);
  } catch (e) { return json({ error: (e as Error).message }, 500, h); }
}

async function liveHourlySummary(url: URL, h: Record<string, string>): Promise<Response> {
  const cid = url.searchParams.get('connection_id') ?? '';
  try {
    const r = dateRange(url);
    const rows = await pagedByDate('tiktok_live_hourly', 'stat_date,hour_index,currency,gmv,live_attributed_gmv,product_card_attributed_gmv,video_attributed_gmv,orders_count,items_sold,visitors,customers,unique_clicks,product_clicks,product_impressions', cid, r, ['stat_date', 'hour_index']);
    const keys = ['gmv', 'live_attributed_gmv', 'product_card_attributed_gmv', 'video_attributed_gmv', 'orders_count', 'items_sold', 'visitors', 'customers', 'unique_clicks', 'product_clicks', 'product_impressions'];
    const blank = () => Object.fromEntries(keys.map((k) => [k, 0]));
    const byHour: Record<number, any> = {}, byDay: Record<string, any> = {};
    const totals = blank();
    for (const x of rows) {
      const h2 = Number(x.hour_index);
      const hr = (byHour[h2] ??= { hour: h2, ...blank() });
      const dy = (byDay[x.stat_date] ??= { day: x.stat_date, ...blank() });
      for (const k of keys) {
        const v = Number(x[k] ?? 0);
        hr[k] += v; dy[k] += v; (totals as any)[k] += v;
      }
    }
    const withRatio = (o: any) => ({ ...o, avg_order_value: o.orders_count ? o.gmv / o.orders_count : null, live_share: o.gmv ? o.live_attributed_gmv / o.gmv : null });
    return json({ data: {
      currency: rows[0]?.currency ?? 'USD',
      totals: withRatio(totals),
      by_hour: Object.values(byHour).sort((a: any, b: any) => a.hour - b.hour).map(withRatio),
      by_day: Object.values(byDay).sort((a: any, b: any) => (a.day < b.day ? -1 : 1)).map(withRatio),
    } }, 200, h);
  } catch (e) { return json({ error: (e as Error).message }, 500, h); }
}

// Ringkasan retur TikTok per rentang tanggal (berdasarkan waktu update retur)
async function tiktokReturnsSummary(url: URL, h: Record<string, string>): Promise<Response> {
  const cid = url.searchParams.get('connection_id') ?? '';
  try {
    const r = dateRange(url);
    const out: any[] = [];
    for (let from = 0; ; from += 1000) {
      let q: any = db.from('tiktok_returns').select('return_id,status,update_time');
      if (/^[0-9a-f-]{36}$/.test(cid)) q = q.eq('connection_id', cid);
      q = applyRange(q, 'update_time', r);
      const { data, error } = await q.order('return_id').range(from, from + 999);
      if (error) throw new Error(error.message);
      out.push(...(data ?? []));
      if (!data || data.length < 1000) break;
    }
    const byStatus: Record<string, number> = {};
    for (const x of out) { const k = x.status || '-'; byStatus[k] = (byStatus[k] ?? 0) + 1; }
    return json({ data: { count: out.length, by_status: byStatus } }, 200, h);
  } catch (e) { return json({ error: (e as Error).message }, 500, h); }
}

// Ringkasan data API affiliate yang sudah ditarik (per endpoint)
async function affiliateApiSummary(url: URL, h: Record<string, string>): Promise<Response> {
  const cid = url.searchParams.get('connection_id') ?? '';
  if (!/^[0-9a-f-]{36}$/.test(cid)) return json({ error: 'connection_id tidak valid' }, 400, h);
  try {
    const out: any[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await db.from('affiliate_api_data').select('api,item_key,records,fetched_at').eq('connection_id', cid).order('api').order('item_key').range(from, from + 999);
      if (error) throw new Error(error.message);
      out.push(...(data ?? []));
      if (!data || data.length < 1000) break;
    }
    const byApi: Record<string, any> = {};
    for (const r of out) {
      const a = (byApi[r.api] ??= { api: r.api, pages: 0, records: 0, fetched_at: null, sample: null });
      a.pages += 1;
      a.records += Number(r.records ?? 0);
      if (!a.fetched_at || r.fetched_at > a.fetched_at) a.fetched_at = r.fetched_at;
    }
    return json({ data: Object.values(byApi).sort((x: any, y: any) => (x.api < y.api ? -1 : 1)) }, 200, h);
  } catch (e) { return json({ error: (e as Error).message }, 500, h); }
}

// ---------- Impor laporan live Shopee (CSV dari Seller Center) ----------
function parseCsvText(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], field = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') q = false;
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((x) => x.trim() !== '')) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((x) => x.trim() !== '')) rows.push(row);
  return rows;
}

// Angka: "1.352" = 1352 (titik ribuan), "184.5" = 184,5 bila tidak pola ribuan
const csvNum = (v: string): number | null => {
  const t = (v ?? '').trim();
  if (!t) return null;
  const clean = /^-?\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, '') : t.replace(',', '.');
  const n = Number(clean);
  return Number.isNaN(n) ? null : n;
};
// Durasi "h:mm:ss" atau "mm:ss" -> detik
const csvDur = (v: string): number | null => {
  const parts = (v ?? '').trim().split(':').map((x) => Number(x));
  if (!parts.length || parts.some((x) => Number.isNaN(x))) return null;
  return parts.reduce((a, x) => a * 60 + x, 0);
};
// Waktu "M/D/YYYY H:mm[:ss]" (WIB) -> ISO
const csvStart = (v: string): string | null => {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec((v ?? '').trim());
  if (!m) return null;
  const [, mo, d, y, hh, mi, ss] = m;
  const p = (x: string) => x.padStart(2, '0');
  return `${y}-${p(mo)}-${p(d)}T${p(hh)}:${mi}:${ss ?? '00'}+07:00`;
};

async function importShopeeLiveReport(req: Request, h: Record<string, string>): Promise<Response> {
  const b = await req.json().catch(() => null);
  const cid = typeof b?.connection_id === 'string' ? b.connection_id : '';
  const csv = typeof b?.csv === 'string' ? b.csv : '';
  if (!/^[0-9a-f-]{36}$/.test(cid)) return json({ error: 'connection_id tidak valid' }, 400, h);
  if (!csv) return json({ error: 'File CSV kosong' }, 400, h);
  const table = parseCsvText(csv);
  if (table.length < 2) return json({ error: 'File tidak berisi data' }, 400, h);
  const head = table[0].map((x) => x.trim());
  const col = (name: string) => head.indexOf(name);
  const C = {
    period: col('Periode Data'), user: col('User Id'), no: col('No.'), title: col('Nama Livestream'), host: col('Nama Host'),
    start: col('Start Time'), dur: col('Durasi'), peak: col('Penonton Aktif'), comments: col('Komentar'), atc: col('Tambah ke Keranjang'),
    avg: col('Durasi Rata-Rata Menonton'), viewers: col('Penonton'),
    ordC: col('Pesanan(Pesanan Dibuat)'), ordR: col('Pesanan(Pesanan Siap Dikirim)'),
    itemC: col('Produk Terjual(Pesanan Dibuat)'), itemR: col('Produk Terjual(Pesanan Siap Dikirim)'),
    salesC: col('Penjualan(Pesanan Dibuat)'), salesR: col('Penjualan(Pesanan Siap Dikirim)'),
  };
  if (C.title < 0 || C.start < 0) return json({ error: 'Kolom wajib tidak ditemukan (Nama Livestream, Start Time)' }, 400, h);
  const now = new Date().toISOString();
  const byKey = new Map<string, any>();
  let skipped = 0;
  for (const r of table.slice(1)) {
    const get = (i: number) => (i >= 0 ? (r[i] ?? '') : '');
    const start = csvStart(get(C.start));
    const title = get(C.title).trim();
    if (!start || !title) { skipped += 1; continue; }
    const rowNo = get(C.no).trim();
    const row = {
      connection_id: cid, start_time: start, title, row_no: rowNo,
      period: get(C.period).trim() || null, user_id: get(C.user).trim() || null, host: get(C.host).trim() || null,
      duration_s: csvDur(get(C.dur)), peak_viewers: csvNum(get(C.peak)), comments: csvNum(get(C.comments)),
      add_to_cart: csvNum(get(C.atc)), avg_watch_s: csvDur(get(C.avg)), viewers: csvNum(get(C.viewers)),
      orders_created: csvNum(get(C.ordC)), orders_ready_to_ship: csvNum(get(C.ordR)),
      items_created: csvNum(get(C.itemC)), items_ready_to_ship: csvNum(get(C.itemR)),
      sales_created: csvNum(get(C.salesC)), sales_ready_to_ship: csvNum(get(C.salesR)),
      raw: Object.fromEntries(head.map((k, i) => [k, get(i)])), imported_at: now,
    };
    byKey.set(`${start}|${title}|${rowNo}`, row); // baris kembar: ambil yang terakhir
  }
  const rows = [...byKey.values()];
  try {
    await upsertLive('shopee_live_report', rows, 'connection_id,start_time,title,row_no');
  } catch (e) {
    return json({ error: `Gagal menyimpan: ${(e as Error).message}` }, 500, h);
  }
  return json({ data: { imported: rows.length, skipped, total_lines: table.length - 1 } }, 200, h);
}

// Item data API affiliate (daftar record dari satu endpoint), untuk tampilan dashboard
async function affiliateApiItems(url: URL, h: Record<string, string>): Promise<Response> {
  const cid = url.searchParams.get('connection_id') ?? '';
  const api = url.searchParams.get('api') ?? '';
  if (!/^[0-9a-f-]{36}$/.test(cid) || !api) return json({ error: 'parameter tidak valid' }, 400, h);
  try {
    const pages = await affStored(cid, api);
    const items: any[] = [];
    for (const pg of pages) {
      const arr = Object.values(pg ?? {}).find((v: any) => Array.isArray(v)) as any[] | undefined;
      if (arr) items.push(...arr);
    }
    return json({ data: { count: items.length, items: items.slice(0, 500) } }, 200, h);
  } catch (e) { return json({ error: (e as Error).message }, 500, h); }
}

// ---------- dashboard admin: ringkasan, LIVE, affiliate ----------

const LIVE_SESSION_COLS = 'live_id,account_type,title,creator_user_name,creator_nick_name,author_type,start_time,end_time,currency,live_gmv,live_attributed_gmv,live_attributed_items_sold,live_attributed_sku_orders,attributed_customers,views,viewers,product_clicks,ctr,likes,comments,shares,new_followers,avg_viewing_duration';
const LIVE_DAILY_COLS = 'day,currency,live_gmv,live_attributed_gmv,live_attributed_items_sold,live_attributed_sku_orders,views,live_ctr,ctor_sku_order,avg_viewing_duration,show_gpm';
const LIVE_MINUTE_COLS = 'start_time,gmv,items_sold,customers,viewers,views,product_clicks,ctr,new_followers,likes';

// Baca semua baris per halaman (PostgREST membatasi 1000 baris per query). orderCol harus unik-ish agar halaman stabil.
async function fetchAll(table: string, columns: string, cid: string, orderCol: string, extra?: (q: any) => any): Promise<any[]> {
  const out: any[] = [];
  for (let from = 0; ; from += 1000) {
    let q: any = db.from(table).select(columns);
    if (/^[0-9a-f-]{36}$/.test(cid)) q = q.eq('connection_id', cid);
    if (extra) q = extra(q);
    const { data, error } = await q.order(orderCol).range(from, from + 999);
    if (error) throw new Error(`${table}: ${error.message}`);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

async function tableSummary(table: string, cid: string, sumCol: string, orderCol: string, h: Record<string, string>, r: { from: string; to: string } | null = null, dateCol = 'create_time'): Promise<Response> {
  const withCurrency = table.endsWith('_orders');
  if (withCurrency) {
    const agg = await aggOrders(table, dateCol, r, cid);
    const byStatus: Record<string, number> = {};
    let count = 0, sum = 0, currency: string | null = null;
    for (const x of agg) {
      byStatus[x.status] = (byStatus[x.status] ?? 0) + x.n;
      count += x.n;
      sum += x.amount;
      currency ??= x.currency;
    }
    return json({ data: { count, sum, sum_field: sumCol, currency, by_status: byStatus } }, 200, h);
  }
  const rows = await fetchAll(table, `status,${sumCol}${withCurrency ? ',currency' : ''}`, cid, orderCol, (q) => applyRange(q, dateCol, r));
  const byStatus: Record<string, number> = {};
  let sum = 0, sumActive = 0, currency: string | null = null;
  // Status yang dihitung sebagai aktif: TikTok ACTIVATE, Shopee NORMAL
  const ACTIVE = new Set(['ACTIVATE', 'NORMAL']);
  for (const r of rows as any[]) {
    const st = r.status ?? '-';
    byStatus[st] = (byStatus[st] ?? 0) + 1;
    sum += Number(r[sumCol] ?? 0);
    if (ACTIVE.has(st)) sumActive += Number(r[sumCol] ?? 0);
    currency ??= r.currency ?? null;
  }
  return json({ data: { count: rows.length, sum, sum_active: sumActive, sum_field: sumCol, currency, by_status: byStatus } }, 200, h);
}

// Daftar video per video (Dashboard Creative). Default: video brand TikTok, total per video dalam rentang tanggal WIB.
async function videoList(url: URL, h: Record<string, string>): Promise<Response> {
  const sp = url.searchParams;
  const r = dateRange(url);
  if (!r) return json({ error: 'from dan to wajib (YYYY-MM-DD)' }, 400, h);
  const from = r.from.slice(0, 10), to = r.to.slice(0, 10);
  if ((Date.parse(to) - Date.parse(from)) / 86400000 > 92) return json({ error: 'rentang maksimal 93 hari' }, 400, h);
  const pick = (k: string, ok: string[], d: string) => { const v = sp.get(k) ?? d; return ok.includes(v) ? v : null; };
  const platform = pick('platform', ['tiktok_shop', 'shopee', 'all'], 'tiktok_shop');
  const type = pick('type', ['brand', 'affiliate', 'all'], 'brand');
  const granularity = pick('granularity', ['total', 'daily'], 'total');
  const sort = pick('sort', ['gmv', 'views', 'orders', 'post_time'], 'gmv');
  if (!platform || !type || !granularity || !sort) return json({ error: 'parameter tidak valid' }, 400, h);
  const creator = (sp.get('creator') ?? '').trim().replace(/^@/, '') || null;
  const limit = Math.min(Math.max(Number(sp.get('limit') ?? 100) || 100, 1), 1000);
  const offset = Math.max(Number(sp.get('offset') ?? 0) || 0, 0);
  const { data, error } = await db.rpc('api_video_list', {
    p_from: from, p_to: to, p_platform: platform, p_type: type, p_creator: creator,
    p_granularity: granularity, p_sort: sort, p_limit: limit, p_offset: offset,
  });
  if (error) return json({ error: 'Gagal membaca data' }, 500, h);
  return json({ data: data?.data ?? [], totals: data?.totals ?? null, total: data?.total ?? 0, limit, offset,
    filters: { from, to, platform, type, creator, granularity, sort } }, 200, h);
}

async function liveSessionsList(url: URL, h: Record<string, string>): Promise<Response> {
  const limit = Math.min(Math.max(Number(url.searchParams.get('limit') ?? 50) || 50, 1), 200);
  const offset = Math.max(Number(url.searchParams.get('offset') ?? 0) || 0, 0);
  const cid = url.searchParams.get('connection_id') ?? '';
  const acct = url.searchParams.get('account_type') ?? '';
  let q: any = db.from('tiktok_live_sessions').select(LIVE_SESSION_COLS, { count: 'exact' });
  if (/^[0-9a-f-]{36}$/.test(cid)) q = q.eq('connection_id', cid);
  // Default: akun toko (resmi & marketing). Affiliate hanya jika diminta eksplisit.
  if (acct === 'AFFILIATE_ACCOUNTS' || acct === 'OFFICIAL_ACCOUNTS' || acct === 'MARKETING_ACCOUNTS') q = q.eq('account_type', acct);
  else q = q.in('account_type', ['OFFICIAL_ACCOUNTS', 'MARKETING_ACCOUNTS']);
  q = applyRange(q, 'start_time', dateRange(url));
  const { data, count, error } = await q.order('start_time', { ascending: false, nullsFirst: false }).range(offset, offset + limit - 1);
  if (error) return json({ error: 'Gagal membaca data' }, 500, h);
  return json({ data, total: count ?? 0, limit, offset }, 200, h);
}

const STORE_ACCOUNT_TYPES = ['OFFICIAL_ACCOUNTS', 'MARKETING_ACCOUNTS'];

// Harian LIVE toko (tanpa affiliate), dihitung dari sesi. Tanggal memakai WIB (UTC+7).
async function liveStoreDaily(url: URL, h: Record<string, string>): Promise<Response> {
  const cid = url.searchParams.get('connection_id') ?? '';
  try {
    const rows: any[] = await fetchAll('tiktok_live_sessions',
      'live_id,start_time,live_gmv,live_attributed_gmv,live_attributed_items_sold,live_attributed_sku_orders,currency',
      cid, 'live_id', (q) => applyRange(q.in('account_type', STORE_ACCOUNT_TYPES), 'start_time', dateRange(url)));
    const byDay = new Map<string, any>();
    const totals = { gmv: 0, items: 0, orders: 0, sessions: 0 };
    for (const r of rows) {
      if (!r.start_time) continue;
      const day = new Date(Date.parse(r.start_time) + 7 * 3600 * 1000).toISOString().slice(0, 10);
      const gmv = Number(r.live_gmv ?? r.live_attributed_gmv ?? 0);
      const items = Number(r.live_attributed_items_sold ?? 0);
      const orders = Number(r.live_attributed_sku_orders ?? 0);
      const d = byDay.get(day) ?? { day, sessions: 0, gmv: 0, items: 0, orders: 0, currency: r.currency ?? 'IDR' };
      d.sessions += 1; d.gmv += gmv; d.items += items; d.orders += orders;
      byDay.set(day, d);
      totals.gmv += gmv; totals.items += items; totals.orders += orders; totals.sessions += 1;
    }
    const days = [...byDay.values()].sort((a, b) => (a.day < b.day ? -1 : 1));
    return json({ data: { days, totals, currency: days.find((d) => d.currency)?.currency ?? 'IDR' } }, 200, h);
  } catch { return json({ error: 'Gagal membaca data' }, 500, h); }
}

async function liveDailyList(url: URL, h: Record<string, string>): Promise<Response> {
  const cid = url.searchParams.get('connection_id') ?? '';
  try {
    const data = await fetchAll('tiktok_live_daily', LIVE_DAILY_COLS, cid, 'day');
    return json({ data }, 200, h);
  } catch { return json({ error: 'Gagal membaca data' }, 500, h); }
}

async function liveSessionDetail(url: URL, h: Record<string, string>): Promise<Response> {
  const liveId = url.searchParams.get('live_id') ?? '';
  const cid = url.searchParams.get('connection_id') ?? '';
  if (!liveId || !/^[0-9a-f-]{36}$/.test(cid)) return json({ error: 'Parameter tidak lengkap' }, 400, h);
  try {
    const minutes = await fetchAll('tiktok_live_minutes', LIVE_MINUTE_COLS, cid, 'start_time', (q) => q.eq('live_id', liveId));
    const { data: products, error } = await db.from('tiktok_live_products')
      .select('product_id,product_name,direct_gmv,currency,items_sold,customers,sku_orders,product_impressions,product_clicks,ctr')
      .eq('connection_id', cid).eq('live_id', liveId).order('direct_gmv', { ascending: false, nullsFirst: false }).limit(100);
    if (error) throw new Error(error.message);
    return json({ data: { minutes, products: products ?? [] } }, 200, h);
  } catch { return json({ error: 'Gagal membaca data' }, 500, h); }
}

// Ringkasan KOL & affiliate: agregasi sesi affiliate per creator (diurutkan berdasarkan GMV LIVE terikat).
async function affiliateCreators(url: URL, h: Record<string, string>): Promise<Response> {
  const cid = url.searchParams.get('connection_id') ?? '';
  try {
    const rows: any[] = await fetchAll('tiktok_live_sessions',
      'live_id,creator_open_id,creator_user_name,creator_nick_name,live_attributed_gmv,live_attributed_items_sold,attributed_customers,views,start_time,currency',
      cid, 'live_id', (q) => applyRange(q.eq('account_type', 'AFFILIATE_ACCOUNTS'), 'start_time', dateRange(url)));
    const map = new Map<string, any>();
    for (const r of rows) {
      const key = r.creator_open_id ?? r.creator_user_name ?? 'tidak diketahui';
      const c = map.get(key) ?? { creator_open_id: r.creator_open_id, creator_user_name: r.creator_user_name, creator_nick_name: r.creator_nick_name, sessions: 0, gmv: 0, items: 0, customers: 0, views: 0, last_live: null as string | null, currency: r.currency ?? 'IDR' };
      c.sessions += 1;
      c.gmv += Number(r.live_attributed_gmv ?? 0);
      c.items += Number(r.live_attributed_items_sold ?? 0);
      c.customers += Number(r.attributed_customers ?? 0);
      c.views += Number(r.views ?? 0);
      if (r.start_time && (!c.last_live || r.start_time > c.last_live)) c.last_live = r.start_time;
      map.set(key, c);
    }
    const creators = [...map.values()].sort((a, b) => b.gmv - a.gmv);
    const totals = creators.reduce((t, c) => ({ gmv: t.gmv + c.gmv, sessions: t.sessions + c.sessions, items: t.items + c.items }), { gmv: 0, sessions: 0, items: 0 });
    return json({ data: { creators: creators.slice(0, 200), creator_count: creators.length, totals } }, 200, h);
  } catch { return json({ error: 'Gagal membaca data' }, 500, h); }
}

// ---------- Aksi tulis marketplace (voucher, diskon, flash sale, promo TikTok, kontrol iklan) ----------
// Hanya endpoint di daftar ini yang boleh dipanggil. Isi body dibentuk di dashboard (form + konfirmasi),
// fungsi ini menandatangani, mengirim, dan mencatat setiap panggilan di mp_write_log.
// Akses: akun akses penuh, atau leader divisi yang punya modul aksi (promo/ads).
type MpWriteAction = { mod: 'promo' | 'ads' | 'marketplace'; conn: string; kind: 'shopee' | 'shopee_video' | 'tiktok' | 'ttads'; method: 'POST' | 'PUT' | 'DELETE'; path: string; label: string };
const MP_WRITE_ACTIONS: Record<string, MpWriteAction> = {
  'shopee.voucher.add': { mod: 'promo', conn: SHOPEE_DATA_LABEL, kind: 'shopee', method: 'POST', path: '/api/v2/voucher/add_voucher', label: 'Buat voucher Shopee' },
  'shopee.voucher.update': { mod: 'promo', conn: SHOPEE_DATA_LABEL, kind: 'shopee', method: 'POST', path: '/api/v2/voucher/update_voucher', label: 'Ubah voucher Shopee' },
  'shopee.voucher.end': { mod: 'promo', conn: SHOPEE_DATA_LABEL, kind: 'shopee', method: 'POST', path: '/api/v2/voucher/end_voucher', label: 'Akhiri voucher Shopee' },
  'shopee.voucher.delete': { mod: 'promo', conn: SHOPEE_DATA_LABEL, kind: 'shopee', method: 'POST', path: '/api/v2/voucher/delete_voucher', label: 'Hapus voucher Shopee' },
  'shopee.discount.add': { mod: 'promo', conn: SHOPEE_DATA_LABEL, kind: 'shopee', method: 'POST', path: '/api/v2/discount/add_discount', label: 'Buat diskon Shopee' },
  'shopee.discount.update': { mod: 'promo', conn: SHOPEE_DATA_LABEL, kind: 'shopee', method: 'POST', path: '/api/v2/discount/update_discount', label: 'Ubah diskon Shopee' },
  'shopee.discount.add_item': { mod: 'promo', conn: SHOPEE_DATA_LABEL, kind: 'shopee', method: 'POST', path: '/api/v2/discount/add_discount_item', label: 'Tambah produk diskon Shopee' },
  'shopee.discount.update_item': { mod: 'promo', conn: SHOPEE_DATA_LABEL, kind: 'shopee', method: 'POST', path: '/api/v2/discount/update_discount_item', label: 'Ubah produk diskon Shopee' },
  'shopee.discount.delete_item': { mod: 'promo', conn: SHOPEE_DATA_LABEL, kind: 'shopee', method: 'POST', path: '/api/v2/discount/delete_discount_item', label: 'Hapus produk diskon Shopee' },
  'shopee.discount.end': { mod: 'promo', conn: SHOPEE_DATA_LABEL, kind: 'shopee', method: 'POST', path: '/api/v2/discount/end_discount', label: 'Akhiri diskon Shopee' },
  'shopee.discount.delete': { mod: 'promo', conn: SHOPEE_DATA_LABEL, kind: 'shopee', method: 'POST', path: '/api/v2/discount/delete_discount', label: 'Hapus diskon Shopee' },
  'shopee.flash_sale.create': { mod: 'promo', conn: SHOPEE_DATA_LABEL, kind: 'shopee', method: 'POST', path: '/api/v2/shop_flash_sale/create_shop_flash_sale', label: 'Buat flash sale Shopee' },
  'shopee.flash_sale.add_items': { mod: 'promo', conn: SHOPEE_DATA_LABEL, kind: 'shopee', method: 'POST', path: '/api/v2/shop_flash_sale/add_shop_flash_sale_items', label: 'Tambah produk flash sale Shopee' },
  'shopee.flash_sale.update': { mod: 'promo', conn: SHOPEE_DATA_LABEL, kind: 'shopee', method: 'POST', path: '/api/v2/shop_flash_sale/update_shop_flash_sale', label: 'Ubah status flash sale Shopee' },
  'shopee.flash_sale.update_items': { mod: 'promo', conn: SHOPEE_DATA_LABEL, kind: 'shopee', method: 'POST', path: '/api/v2/shop_flash_sale/update_shop_flash_sale_items', label: 'Ubah produk flash sale Shopee' },
  'shopee.flash_sale.delete_items': { mod: 'promo', conn: SHOPEE_DATA_LABEL, kind: 'shopee', method: 'POST', path: '/api/v2/shop_flash_sale/delete_shop_flash_sale_items', label: 'Hapus produk flash sale Shopee' },
  'shopee.flash_sale.delete': { mod: 'promo', conn: SHOPEE_DATA_LABEL, kind: 'shopee', method: 'POST', path: '/api/v2/shop_flash_sale/delete_shop_flash_sale', label: 'Hapus flash sale Shopee' },
  'shopee.ads.edit_manual': { mod: 'ads', conn: 'shopee_ads', kind: 'shopee', method: 'POST', path: '/api/v2/ads/edit_manual_product_ads', label: 'Ubah iklan manual Shopee' },
  // edit_auto_product_ads sudah deprecated oleh Shopee (uji izin 15 Des 2026)
  'shopee.ads.edit_gms': { mod: 'ads', conn: 'shopee_ads', kind: 'shopee', method: 'POST', path: '/api/v2/ads/edit_gms_product_campaign', label: 'Ubah iklan GMS Shopee' },
  'tiktok.activity.create': { mod: 'promo', conn: 'tiktok_shop', kind: 'tiktok', method: 'POST', path: '/promotion/202309/activities', label: 'Buat promo TikTok Shop' },
  'tiktok.activity.update': { mod: 'promo', conn: 'tiktok_shop', kind: 'tiktok', method: 'PUT', path: '/promotion/202309/activities/{id}', label: 'Ubah promo TikTok Shop' },
  'tiktok.activity.deactivate': { mod: 'promo', conn: 'tiktok_shop', kind: 'tiktok', method: 'POST', path: '/promotion/202309/activities/{id}/deactivate', label: 'Nonaktifkan promo TikTok Shop' },
  'tiktok.activity.products_update': { mod: 'promo', conn: 'tiktok_shop', kind: 'tiktok', method: 'PUT', path: '/promotion/202309/activities/{id}/products', label: 'Ubah produk promo TikTok Shop' },
  'tiktok.activity.products_remove': { mod: 'promo', conn: 'tiktok_shop', kind: 'tiktok', method: 'DELETE', path: '/promotion/202309/activities/{id}/products', label: 'Hapus produk promo TikTok Shop' },
  'ttads.campaign.status': { mod: 'ads', conn: 'tiktok_ads', kind: 'ttads', method: 'POST', path: '/campaign/status/update/', label: 'Ubah status campaign TikTok Ads' },
  'ttads.campaign.update': { mod: 'ads', conn: 'tiktok_ads', kind: 'ttads', method: 'POST', path: '/campaign/update/', label: 'Ubah campaign TikTok Ads' },
  'ttads.gmv_max.update': { mod: 'ads', conn: 'tiktok_ads', kind: 'ttads', method: 'POST', path: '/campaign/gmv_max/update/', label: 'Ubah campaign GMV Max TikTok Ads' },
  // Shopee Video (level akun seller). Video harus sudah diunggah lewat /admin/video/upload/*.
  'shopee.video.edit': { mod: 'marketplace', conn: 'shopee_video', kind: 'shopee_video', method: 'POST', path: '/api/v2/video/edit_video_info', label: 'Simpan draf Shopee Video' },
  'shopee.video.post': { mod: 'marketplace', conn: 'shopee_video', kind: 'shopee_video', method: 'POST', path: '/api/v2/video/post_video', label: 'Posting Shopee Video' },
  'shopee.video.delete': { mod: 'marketplace', conn: 'shopee_video', kind: 'shopee_video', method: 'POST', path: '/api/v2/video/delete_video', label: 'Hapus Shopee Video' },
};

function mpWriteAllowed(me: AdminMe, a: MpWriteAction): boolean {
  return me.full || (me.division_role === 'leader' && me.modules.includes(a.mod));
}

async function shopeePost(conn: any, partnerKey: string, token: string, path: string, body: Record<string, unknown>): Promise<any> {
  const ts = Math.floor(Date.now() / 1000);
  const sign = await hmacHex(partnerKey, `${conn.partner_id}${path}${ts}${token}${conn.shop_id}`);
  const qs = new URLSearchParams({ partner_id: String(conn.partner_id), timestamp: String(ts), access_token: token, shop_id: String(conn.shop_id), sign });
  const res = await fetch(`${SHOPEE_HOSTS[conn.environment]}${path}?${qs}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(20000) });
  const text = await res.text();
  let b: any;
  try { b = JSON.parse(text); } catch { rawLog('shopee', conn.id, path, body, res.status, { non_json: text.slice(0, 2000) }); throw new Error(`Shopee ${path}: HTTP ${res.status} respons bukan JSON`); }
  rawLog('shopee', conn.id, path, body, res.status, b);
  if (!res.ok || b.error) throw new Error(`Shopee ${path}: ${b.error ?? res.status} ${b.message ?? ''}`.trim());
  return b.response ?? b;
}

async function ttAdsPost(token: string, path: string, body: Record<string, unknown>): Promise<any> {
  const res = await fetch(`${TIKTOK_ADS_API}${path}`, { method: 'POST', headers: { 'Access-Token': token, 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(20000) });
  const j: any = await res.json().catch(() => ({ code: res.status, message: 'respons bukan JSON' }));
  rawLog('tiktok_ads', null, path, body, res.status, j);
  if (j.code !== 0) throw new Error(`TikTok Ads ${path}: code=${j.code} ${j.message ?? ''}`.trim());
  return j.data ?? {};
}

/** Kirim satu aksi tulis. `id` mengisi {id} di path TikTok (angka saja). */
async function mpWriteExec(a: MpWriteAction, params: Record<string, unknown>, id: string | null): Promise<{ conn: any; path: string; data: any }> {
  const { data: conn } = await db.from('marketplace_connections').select('*').eq('label', a.conn).eq('status', 'aktif').maybeSingle();
  if (!conn) throw new Error(`Koneksi ${a.conn} tidak aktif`);
  let path = a.path;
  if (path.includes('{id}')) {
    if (!id || !/^\d{1,25}$/.test(id)) throw new Error('ID promo tidak valid');
    path = path.replace('{id}', id);
  }
  if (a.kind === 'shopee') {
    const key = conn.app_secret_vault_name ? await readSecret(conn.app_secret_vault_name) : null;
    if (!key) throw new Error('Partner Key belum diisi');
    const token = await shopeeAccessToken(conn, key);
    return { conn, path, data: await shopeePost(conn, key, token, path, params) };
  }
  if (a.kind === 'shopee_video') {
    const key = conn.app_secret_vault_name ? await readSecret(conn.app_secret_vault_name) : null;
    if (!key) throw new Error('Partner Key belum diisi');
    return { conn, path, data: await shopeeVideoWrite(conn, key, path, params) };
  }
  if (a.kind === 'tiktok') {
    const secret = conn.app_secret_vault_name ? await readSecret(conn.app_secret_vault_name) : null;
    if (!secret) throw new Error('App Secret belum diisi');
    const token = await tiktokAccessToken(conn, secret);
    return { conn, path, data: await tiktokApi(conn, secret, token, path, {}, params, a.method) };
  }
  const token = await readSecret(secretName(conn.id, 'access_token'));
  if (!token) throw new Error('Akses TikTok Ads belum ada');
  return { conn, path, data: await ttAdsPost(token, path, params) };
}

async function mpWrite(req: Request, me: AdminMe, h: Record<string, string>): Promise<Response> {
  const b = await req.json().catch(() => null);
  const a = MP_WRITE_ACTIONS[String(b?.action ?? '')];
  if (!a) return json({ error: 'Aksi tidak dikenal' }, 400, h);
  if (!mpWriteAllowed(me, a)) return json({ error: 'Hanya leader divisi yang bisa menjalankan aksi ini' }, 403, h);
  const params = b?.params;
  if (!params || typeof params !== 'object' || Array.isArray(params)) return json({ error: 'Parameter tidak valid' }, 400, h);
  if (JSON.stringify(params).length > 60000) return json({ error: 'Parameter terlalu besar' }, 400, h);
  if (b?.confirm !== true) return json({ error: 'Aksi belum dikonfirmasi' }, 400, h);
  const id = b?.id == null ? null : String(b.id);
  const { data: u } = await db.from('admin_users').select('username').eq('id', me.id).maybeSingle();
  const { data: log } = await db.from('mp_write_log').insert({ admin_id: me.id, username: u?.username ?? null, action: b.action, method: a.method, path: a.path, request: { params, id } }).select('id').single();
  try {
    const r = await mpWriteExec(a, params, id);
    await db.from('mp_write_log').update({ status: 'ok', connection_id: r.conn.id, path: r.path, response: r.data ?? {}, finished_at: new Date().toISOString() }).eq('id', log?.id);
    // Segarkan data promo supaya halaman langsung menampilkan perubahan
    if (a.mod === 'promo') {
      try { if (a.kind === 'shopee') await promoSyncShopee(r.conn); else await promoSyncTiktok(r.conn); } catch { /* sinkron berikutnya tetap jalan */ }
    }
    if (a.kind === 'shopee_video') await videoAfterWrite(String(b.action), params, r.data ?? {});
    return json({ ok: true, label: a.label, data: r.data ?? {} }, 200, h);
  } catch (e) {
    const msg = (e as Error).message.slice(0, 500);
    await db.from('mp_write_log').update({ status: 'error', error: msg, finished_at: new Date().toISOString() }).eq('id', log?.id);
    return json({ error: msg }, 502, h);
  }
}

// ---------- Shopee Video: upload video & aksi tulis (koneksi shopee_video) ----------
// Alur resmi: media.init_video_upload → upload_video_part (per bagian, MD5) → complete_video_upload →
// get_video_upload_result (SUCCEEDED) → video.get_cover_list → video.edit_video_info (draf) → video.post_video.
// File dari browser masuk dulu ke bucket privat `video-upload` (signed upload URL, tidak lewat Vercel yang
// membatasi body 4,5 MB). /step membaca file per bagian dengan header Range lalu meneruskannya ke Shopee,
// sebanyak yang muat dalam SV_STEP_MS; browser memanggil /step berulang sampai semua bagian terkirim.
const SV_BUCKET = 'video-upload';
const SV_MAX_BYTES = 50 * 1024 * 1024;
const SV_STEP_MS = 90000;
const SV_MIME: Record<string, string> = { 'video/mp4': 'mp4', 'video/quicktime': 'mov' };

async function svConn(): Promise<{ conn: any; key: string }> {
  const { data: conn } = await db.from('marketplace_connections').select('*').eq('label', 'shopee_video').eq('status', 'aktif').maybeSingle();
  if (!conn) throw new Error('Koneksi Shopee Video tidak aktif');
  const key = conn.app_secret_vault_name ? await readSecret(conn.app_secret_vault_name) : null;
  if (!key) throw new Error('Partner Key Shopee Video belum diisi');
  return { conn, key };
}

// API media Shopee bertipe Public: sign = partner_id + path + timestamp (tanpa token, tanpa shop/user).
async function shopeePublic(conn: any, key: string, path: string, o: { method?: 'GET' | 'POST'; query?: Record<string, string>; json?: Record<string, unknown>; form?: FormData; log?: Record<string, unknown> }): Promise<any> {
  const ts = Math.floor(Date.now() / 1000);
  const sign = await hmacHex(key, `${conn.partner_id}${path}${ts}`);
  const qs = new URLSearchParams({ partner_id: String(conn.partner_id), timestamp: String(ts), sign, ...(o.query ?? {}) });
  const init: RequestInit = { method: o.method ?? 'POST', signal: AbortSignal.timeout(60000) };
  if (o.json) { init.headers = { 'content-type': 'application/json' }; init.body = JSON.stringify(o.json); }
  else if (o.form) init.body = o.form; // content-type multipart + boundary diisi otomatis oleh fetch
  const res = await fetch(`${SHOPEE_HOSTS[conn.environment]}${path}?${qs}`, init);
  const text = await res.text();
  const logged = o.log ?? o.json ?? o.query ?? {};
  let b: any;
  try { b = JSON.parse(text); } catch { rawLog('shopee', conn.id, path, logged, res.status, { non_json: text.slice(0, 2000) }); throw new Error(`Shopee ${path}: HTTP ${res.status} respons bukan JSON: ${text.slice(0, 160)}`); }
  rawLog('shopee', conn.id, path, logged, res.status, b);
  if (!res.ok || b.error) throw new Error(`Shopee ${path}: ${b.error ?? res.status} ${b.message ?? ''}`.trim());
  return b.response ?? b;
}

// Aksi tulis video (level akun seller). API ini batch: alasan gagal per video ada di failure_list, bukan di message.
async function shopeeVideoWrite(conn: any, key: string, path: string, body: Record<string, unknown>): Promise<any> {
  const auth = await shopeeVideoAuth(conn, key);
  const ts = Math.floor(Date.now() / 1000);
  const sign = await hmacHex(key, `${conn.partner_id}${path}${ts}${auth.token}${auth.userId}`);
  const qs = new URLSearchParams({ partner_id: String(conn.partner_id), timestamp: String(ts), access_token: auth.token, user_id: String(auth.userId), sign });
  const res = await fetch(`${SHOPEE_HOSTS[conn.environment]}${path}?${qs}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(30000) });
  const text = await res.text();
  let b: any;
  try { b = JSON.parse(text); } catch { rawLog('shopee', conn.id, path, body, res.status, { non_json: text.slice(0, 2000) }); throw new Error(`Shopee ${path}: HTTP ${res.status} respons bukan JSON`); }
  rawLog('shopee', conn.id, path, body, res.status, b);
  const fails: string[] = (b.response?.failure_list ?? []).map((f: any) => String(f.failed_reason ?? 'gagal'));
  const oks = (b.response?.success_list ?? []).length;
  if (!res.ok || b.error) throw new Error(`Shopee ${path}: ${b.error ?? res.status} ${fails.length ? fails.join('; ') : (b.message ?? '')}`.trim());
  if (fails.length && !oks) throw new Error(`Shopee ${path}: ${fails.join('; ')}`);
  return b.response ?? {};
}

function hexOf(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf), (x) => x.toString(16).padStart(2, '0')).join('');
}

async function svRow(req: Request): Promise<any> {
  const b = await req.json().catch(() => null);
  const id = String(b?.id ?? '');
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new Error('ID upload tidak valid');
  const { data } = await db.from('video_uploads').select('*').eq('id', id).maybeSingle();
  if (!data) throw new Error('Upload tidak ditemukan');
  return data;
}

async function videoUploadInit(req: Request, me: AdminMe, h: Record<string, string>): Promise<Response> {
  try {
    const b = await req.json().catch(() => null);
    const ext = SV_MIME[String(b?.mime ?? '')];
    const size = Number(b?.file_size);
    const duration = Math.round(Number(b?.duration));
    const fileName = String(b?.file_name ?? '').replace(/[^\w.\- ]+/g, '_').slice(0, 120) || `video.${ext}`;
    if (!ext) return json({ error: 'Format video harus MP4 atau MOV' }, 400, h);
    if (!Number.isFinite(size) || size <= 0 || size > SV_MAX_BYTES) return json({ error: 'Ukuran video maksimal 50 MB' }, 400, h);
    // Shopee: init menerima 1–180 detik, tetapi edit_video_info menolak video ≤ 3 detik
    if (!Number.isFinite(duration) || duration < 4 || duration > 180) return json({ error: 'Durasi video harus 4–180 detik' }, 400, h);
    const { conn, key } = await svConn();
    const r = await shopeePublic(conn, key, '/api/v2/media/init_video_upload', { json: { business: 3, scene: 1, file_name: fileName, file_size: size, duration } });
    if (!r.video_upload_id) throw new Error('Shopee tidak mengembalikan video_upload_id');
    const partSize = Number(r.part_size) > 0 ? Number(r.part_size) : size;
    const { data: u } = await db.from('admin_users').select('username').eq('id', me.id).maybeSingle();
    const { data: row, error } = await db.from('video_uploads').insert({
      admin_id: me.id, username: u?.username ?? null, connection_id: conn.id, video_upload_id: String(r.video_upload_id),
      file_name: fileName, file_size: size, duration, part_size: partSize, parts_total: Math.ceil(size / partSize),
    }).select('id, parts_total').single();
    if (error || !row) throw new Error(error?.message ?? 'Gagal mencatat upload');
    const storagePath = `${row.id}.${ext}`;
    await db.from('video_uploads').update({ storage_path: storagePath }).eq('id', row.id);
    const { data: up, error: upErr } = await db.storage.from(SV_BUCKET).createSignedUploadUrl(storagePath);
    if (upErr || !up) throw new Error(`Gagal membuat link upload: ${upErr?.message ?? ''}`);
    return json({ id: row.id, upload_url: up.signedUrl, parts_total: row.parts_total }, 200, h);
  } catch (e) {
    return json({ error: (e as Error).message.slice(0, 500) }, 502, h);
  }
}

async function videoUploadStep(req: Request, h: Record<string, string>): Promise<Response> {
  let row: any = null;
  try {
    row = await svRow(req);
    if (row.status !== 'uploading') return json({ status: row.status, parts_done: row.parts_done, parts_total: row.parts_total }, 200, h);
    const { conn, key } = await svConn();
    const { data: s, error: sErr } = await db.storage.from(SV_BUCKET).createSignedUrl(row.storage_path, 600);
    if (sErr || !s) throw new Error('File video belum ada di penyimpanan. Ulangi upload.');
    const started = Date.now();
    let done = Number(row.parts_done);
    while (done < row.parts_total && Date.now() - started < SV_STEP_MS) {
      const from = done * Number(row.part_size);
      const to = Math.min(from + Number(row.part_size), Number(row.file_size)) - 1;
      const res = await fetch(s.signedUrl, { headers: { Range: `bytes=${from}-${to}` }, signal: AbortSignal.timeout(60000) });
      const whole = res.status === 200 && from === 0 && to === Number(row.file_size) - 1;
      if (res.status !== 206 && !whole) throw new Error(`Gagal membaca file dari penyimpanan (HTTP ${res.status})`);
      const buf = new Uint8Array(await res.arrayBuffer());
      if (buf.length !== to - from + 1) throw new Error('Potongan file tidak lengkap. Ulangi upload.');
      const form = new FormData();
      form.set('video_upload_id', row.video_upload_id);
      form.set('part_seq', String(done));
      form.set('part_md5', hexOf(await stdCrypto.subtle.digest('MD5', buf)));
      form.set('part_content', new Blob([buf]), row.file_name);
      await shopeePublic(conn, key, '/api/v2/media/upload_video_part', { form, log: { video_upload_id: row.video_upload_id, part_seq: done, bytes: buf.length } });
      done++;
      await db.from('video_uploads').update({ parts_done: done, updated_at: new Date().toISOString() }).eq('id', row.id);
    }
    let status = 'uploading';
    if (done >= row.parts_total) {
      await shopeePublic(conn, key, '/api/v2/media/complete_video_upload', { json: { video_upload_id: row.video_upload_id } });
      status = 'processing';
      await db.from('video_uploads').update({ status, updated_at: new Date().toISOString() }).eq('id', row.id);
    }
    return json({ status, parts_done: done, parts_total: row.parts_total }, 200, h);
  } catch (e) {
    const msg = (e as Error).message.slice(0, 500);
    if (row?.id) await db.from('video_uploads').update({ error: msg, updated_at: new Date().toISOString() }).eq('id', row.id);
    return json({ error: msg }, 502, h);
  }
}

// Cek hasil transcode Shopee. Setelah SUCCEEDED ambil daftar frame untuk cover; file di bucket dihapus.
async function videoUploadStatus(req: Request, h: Record<string, string>): Promise<Response> {
  try {
    const row = await svRow(req);
    if (row.status !== 'processing') return json({ status: row.status, covers: row.covers ?? [] }, 200, h);
    const { conn, key } = await svConn();
    const r = await shopeePublic(conn, key, '/api/v2/media/get_video_upload_result', { method: 'GET', query: { video_upload_id: row.video_upload_id } });
    const st = String(r.status ?? '');
    const now = new Date().toISOString();
    if (st === 'FAILED' || st === 'CANCELLED') {
      await db.from('video_uploads').update({ status: 'failed', error: `Shopee: ${st} ${r.reason ?? ''}`.trim(), updated_at: now }).eq('id', row.id);
      if (row.storage_path) await db.storage.from(SV_BUCKET).remove([row.storage_path]);
      return json({ status: 'failed', error: r.reason ?? st }, 200, h);
    }
    if (st !== 'SUCCEEDED') return json({ status: 'processing', shopee_status: st }, 200, h);
    let covers: string[] = [];
    try {
      const auth = await shopeeVideoAuth(conn, key);
      const c = await shopeeLiveGet(conn, key, auth.token, auth.userId, '/api/v2/video/get_cover_list', { video_upload_id: row.video_upload_id });
      covers = (c.image_url_list ?? []).map(String).filter((x: string) => /^https:\/\//.test(x));
    } catch { /* frame cover belum siap (Shopee memprosesnya terpisah); coba lagi di cek berikutnya */ }
    if (!covers.length) return json({ status: 'processing', shopee_status: 'COVER_PENDING' }, 200, h);
    await db.from('video_uploads').update({
      status: 'ready', covers, video_url: r.video_info?.video_url ?? null, thumbnail_url: r.video_info?.video_thumbnail_url ?? null,
      cover_image_url: covers[0], error: null, updated_at: now,
    }).eq('id', row.id);
    if (row.storage_path) await db.storage.from(SV_BUCKET).remove([row.storage_path]);
    return json({ status: 'ready', covers }, 200, h);
  } catch (e) {
    return json({ error: (e as Error).message.slice(0, 500) }, 502, h);
  }
}

// Setelah aksi tulis video berhasil (sebagian atau semua), catat hasilnya per video di video_uploads.
async function videoAfterWrite(action: string, params: Record<string, any>, data: any): Promise<void> {
  const now = new Date().toISOString();
  const failed = new Map<string, string>();
  for (const f of data.failure_list ?? []) failed.set(String(f.fail_video_upload_id ?? f.fail_post_id ?? ''), String(f.failed_reason ?? 'gagal'));
  for (const [id, reason] of failed) {
    if (!id) continue;
    await db.from('video_uploads').update({ error: reason, updated_at: now }).eq('video_upload_id', id);
    await db.from('video_uploads').update({ error: reason, updated_at: now }).eq('post_id', id);
  }
  if (action === 'shopee.video.edit') {
    const ok = new Set((data.success_list ?? []).map(String));
    for (const v of params.video_upload_list ?? []) {
      if (!ok.has(String(v.video_upload_id))) continue;
      const sch = v.scheduled_info?.scheduled_post ? Number(v.scheduled_info.scheduled_post_time) : null;
      await db.from('video_uploads').update({
        status: 'draft', caption: v.caption ?? null, cover_image_url: v.cover_image_url, items: v.item_info ?? [],
        allow_duet: !!v.allow_info?.allow_duet, allow_stitch: !!v.allow_info?.allow_stitch, aigc_label: !!params.aigc_label,
        scheduled_post_time: sch ? new Date(sch).toISOString() : null, error: null, updated_at: now,
      }).eq('video_upload_id', String(v.video_upload_id));
    }
  } else if (action === 'shopee.video.post') {
    for (const s of data.success_list ?? []) {
      const id = String(s.success_video_upload_id ?? '');
      const { data: row } = await db.from('video_uploads').select('scheduled_post_time').eq('video_upload_id', id).maybeSingle();
      const later = row?.scheduled_post_time && Date.parse(row.scheduled_post_time) > Date.now();
      await db.from('video_uploads').update({ status: later ? 'scheduled' : 'posted', post_id: s.post_id ? String(s.post_id) : null, error: null, updated_at: now }).eq('video_upload_id', id);
    }
  } else if (action === 'shopee.video.delete') {
    for (const s of data.success_list ?? []) {
      if (s.success_video_upload_id) await db.from('video_uploads').update({ status: 'deleted', error: null, updated_at: now }).eq('video_upload_id', String(s.success_video_upload_id));
      if (s.success_post_id) await db.from('video_uploads').update({ status: 'deleted', error: null, updated_at: now }).eq('post_id', String(s.success_post_id));
    }
  }
}

// Uji izin tanpa mengubah apa pun: setiap endpoint dipanggil dengan body kosong/ID 0 sehingga gagal di
// validasi parameter. Pesan error menunjukkan apakah aplikasi punya izin (error parameter) atau tidak (error izin).
async function mpWriteProbe(me: AdminMe, h: Record<string, string>): Promise<Response> {
  if (!me.full) return json({ error: 'Hanya akses penuh' }, 403, h);
  const out: Record<string, { ok: boolean; message: string }> = {};
  let advertiser = '';
  const { data: adsConn } = await db.from('marketplace_connections').select('id').eq('label', 'tiktok_ads').maybeSingle();
  if (adsConn) advertiser = (JSON.parse((await getState(`ads:${adsConn.id}:advertisers`)) || '[]') as string[])[0] ?? '';
  for (const [key, a] of Object.entries(MP_WRITE_ACTIONS)) {
    const params: Record<string, unknown> = a.kind === 'ttads' && advertiser ? { advertiser_id: advertiser } : {};
    try {
      const r = await mpWriteExec(a, params, '0');
      out[key] = { ok: true, message: JSON.stringify(r.data ?? {}).slice(0, 200) };
    } catch (e) {
      out[key] = { ok: false, message: (e as Error).message.slice(0, 300) };
    }
    await db.from('mp_write_log').insert({ admin_id: me.id, action: key, method: a.method, path: a.path, request: { params, probe: true }, status: 'probe', response: out[key], finished_at: new Date().toISOString() });
  }
  return json({ data: out }, 200, h);
}

async function admin(req: Request, p: string, h: Record<string, string>): Promise<Response> {
  const me = await adminFromReq(req);
  if (!me) return json({ error: 'Tidak diizinkan' }, 401, h);
  if (!memberAllowed(me, req.method, p)) return json({ error: 'Akun kamu tidak punya akses ke data ini' }, 403, h);

  if (req.method === 'POST' && p === '/admin/mp-write') return mpWrite(req, me, h);
  if (req.method === 'POST' && p === '/admin/mp-write/probe') return mpWriteProbe(me, h);
  if (req.method === 'POST' && p === '/admin/video/upload/init') return await videoUploadInit(req, me, h);
  if (req.method === 'POST' && p === '/admin/video/upload/step') return await videoUploadStep(req, h);
  if (req.method === 'POST' && p === '/admin/video/upload/status') return await videoUploadStatus(req, h);
  if (req.method === 'GET' && p === '/admin/connections') return listConnections();
  if (req.method === 'POST' && p === '/admin/connections') return createConnection(req, h);

  let m = p.match(/^\/admin\/connections\/([0-9a-f-]{36})\/secret$/);
  if (m && req.method === 'PUT') return setSecret(req, m[1], h);

  m = p.match(/^\/admin\/connections\/([0-9a-f-]{36})\/authorize$/);
  if (m && req.method === 'POST') return authorizeConnection(m[1], h, new URL(req.url).searchParams.get('ui') === 'new' ? 'n_' : '');

  m = p.match(/^\/admin\/connections\/([0-9a-f-]{36})$/);
  if (m && req.method === 'DELETE') return deleteConnection(m[1], h);
  m = p.match(/^\/admin\/connections\/([0-9a-f-]{36})\/sync$/);
  if (m && req.method === 'POST') return syncConnection(m[1], h);
  m = p.match(/^\/admin\/connections\/([0-9a-f-]{36})\/probe$/);
  if (m && req.method === 'POST') {
    const { data: conn } = await db.from('marketplace_connections').select('*').eq('id', m[1]).maybeSingle();
    if (!conn) return json({ error: 'Koneksi tidak ditemukan' }, 404, h);
    return probeConnection(conn, await req.json().catch(() => null), h);
  }
  m = p.match(/^\/admin\/users\/([0-9a-f-]{36})$/);
  if (m && req.method === 'DELETE') return deleteAdminUser(req, m[1], h);

  if (req.method === 'PUT' && p === '/admin/shopee/push-key') return setShopeePushKey(req, h);

  if (req.method === 'GET' && p === '/admin/shopee/products') return listShopeeData('shopee_products', new URL(req.url), h);
  if (req.method === 'GET' && p === '/admin/shopee/orders') return listShopeeData('shopee_orders', new URL(req.url), h);
  if (req.method === 'GET' && p === '/admin/tiktok/products') return listShopeeData('tiktok_products', new URL(req.url), h);
  if (req.method === 'GET' && p === '/admin/tiktok/orders') return listShopeeData('tiktok_orders', new URL(req.url), h);

  let sm = p.match(/^\/admin\/(shopee|tiktok)\/(products|orders)\/summary$/);
  if (sm && req.method === 'GET') {
    const table = `${sm[1]}_${sm[2]}`;
    const cid = new URL(req.url).searchParams.get('connection_id') ?? '';
    const sumCol = sm[2] === 'orders' ? 'total' : 'stock';
    try { return await tableSummary(table, cid, sumCol, sm[2] === 'orders' ? 'order_' + (sm[1] === 'shopee' ? 'sn' : 'id') : 'update_time', h, dateRange(new URL(req.url)), 'create_time'); }
    catch { return json({ error: 'Gagal membaca data' }, 500, h); }
  }
  if (req.method === 'GET' && p === '/admin/tiktok/live/sessions') return liveSessionsList(new URL(req.url), h);
  if (req.method === 'GET' && p === '/admin/tiktok/live/daily') return liveDailyList(new URL(req.url), h);
  if (req.method === 'GET' && p === '/admin/tiktok/live/store-daily') return liveStoreDaily(new URL(req.url), h);
  if (req.method === 'GET' && p === '/admin/tiktok/live/session') return liveSessionDetail(new URL(req.url), h);
  if (req.method === 'GET' && p === '/admin/tiktok/affiliate/creators') return affiliateCreators(new URL(req.url), h);

  if (req.method === 'GET' && p === '/admin/overview') return overviewData(new URL(req.url), h);
  if (req.method === 'POST' && p === '/admin/wacommerce/probe') return waProbe(req, h);
  if (req.method === 'GET' && p === '/admin/wacommerce/orders') return waOrdersList(new URL(req.url), h);
  if (req.method === 'GET' && p === '/admin/wacommerce/orders/summary') {
    const cid = new URL(req.url).searchParams.get('connection_id') ?? '';
    try { return await tableSummary('wa_orders', cid, 'total', 'order_id', h, dateRange(new URL(req.url)), 'paid_at'); } catch { return json({ error: 'Gagal membaca data' }, 500, h); }
  }
  if (req.method === 'GET' && p === '/admin/wacommerce/chats') return waChatsList(new URL(req.url), h);
  if (req.method === 'GET' && p === '/admin/wacommerce/chats/summary') return waChatsSummary(new URL(req.url), h);
  if (req.method === 'GET' && p === '/admin/sync-status') return syncStatus(h);
  if (req.method === 'GET' && p === '/admin/shopee/affiliate') return shopeeAffiliateList(new URL(req.url), h);
  if (req.method === 'GET' && p === '/admin/ads/tiktok') return adsTiktokSummary(new URL(req.url), h);
  if (req.method === 'GET' && p === '/admin/ads/shopee') return adsShopeeSummary(new URL(req.url), h);
  if (req.method === 'GET' && p === '/admin/tiktok/live/hourly') return liveHourlySummary(new URL(req.url), h);
  if (req.method === 'GET' && p === '/admin/tiktok/returns/summary') return tiktokReturnsSummary(new URL(req.url), h);
  if (req.method === 'GET' && p === '/admin/affiliate/api-data') return affiliateApiSummary(new URL(req.url), h);
  if (req.method === 'GET' && p === '/admin/affiliate/api-items') return affiliateApiItems(new URL(req.url), h);
  if (req.method === 'POST' && p === '/admin/shopee-live/sessions') return shopeeLiveAddSessions(req, h);
  if (req.method === 'GET' && p === '/admin/shopee-live/summary') return shopeeLiveSummary(new URL(req.url), h);
  if (req.method === 'GET' && p === '/admin/shopee-ads/products') return shopeeAdsProducts(new URL(req.url), h);
  if (req.method === 'GET' && p === '/admin/tiktok/video-products') return videoProductsSummary(new URL(req.url), h);
  if (req.method === 'GET' && p === '/admin/tiktok/affiliate-orders') return affOrdersSummary(new URL(req.url), h);
  if (req.method === 'GET' && p === '/admin/shopee/affiliate-conversion') return shopeeAffConversionSummary(new URL(req.url), h);
  if (req.method === 'GET' && p === '/admin/shopee/affiliate-optimization') return shopeeAffOptimizationSummary(new URL(req.url), h);
  if (req.method === 'GET' && p === '/admin/shopee/ams') return shopeeAmsSummary(new URL(req.url), h);
  if (req.method === 'GET' && p === '/admin/shopee/kol/affiliates') return shopeeKolAffiliates(new URL(req.url), h);
  if (req.method === 'GET' && p === '/admin/shopee/kol/affiliate') return shopeeKolAffiliateDetail(new URL(req.url), h);
  if (req.method === 'GET' && p === '/admin/shopee/kol/trend') return shopeeKolTrend(new URL(req.url), h);
  if (req.method === 'GET' && p === '/admin/shopee/kol/rising') return shopeeKolRising(new URL(req.url), h);
  if (req.method === 'GET' && p === '/admin/shopee/kol/channels') return shopeeKolChannels(new URL(req.url), h);
  if (req.method === 'GET' && p === '/admin/shopee/kol/contents') return shopeeKolContents(new URL(req.url), h);
  if (req.method === 'GET' && p === '/admin/tiktok/kol/creators') return ttKolCreators(new URL(req.url), h);
  if (req.method === 'GET' && p === '/admin/tiktok/kol/creator') return ttKolCreatorDetail(new URL(req.url), h);
  if (req.method === 'GET' && p === '/admin/tiktok/kol/trend') return ttKolTrend(new URL(req.url), h);
  if (req.method === 'GET' && p === '/admin/tiktok/kol/rising') return ttKolRising(new URL(req.url), h);
  if (req.method === 'GET' && p === '/admin/tiktok/kol/channels') return ttKolChannels(new URL(req.url), h);
  if (req.method === 'GET' && p === '/admin/tiktok/kol/videos') return ttKolVideos(new URL(req.url), h);
  if (req.method === 'GET' && p === '/admin/tiktok/kol/samples') return ttKolSamples(new URL(req.url), h);
  if (req.method === 'POST' && p === '/admin/tiktok/kol/samples/review') return ttSampleReview(req, h);
  if (req.method === 'GET' && p === '/admin/shopee-ads/cpc-hourly') return shopeeAdsCpcHourly(new URL(req.url), h);
  if (req.method === 'GET' && p === '/admin/tiktok/videos-overview') return tiktokVideosOverview(new URL(req.url), h);
  if (req.method === 'GET' && p === '/admin/tiktok-ads/campaigns') return tiktokAdsCampaignsSummary(new URL(req.url), h);
  if (req.method === 'GET' && p === '/admin/tiktok/finance') return finSummary(new URL(req.url), h);
  if (req.method === 'GET' && p === '/admin/tiktok/creator-outreach') return outreachSummary(new URL(req.url), h);
  if (req.method === 'GET' && p === '/admin/shopee-live/items') return shopeeLiveItemsSummary(new URL(req.url), h);
  if (req.method === 'GET' && p === '/admin/shopee-ads/hourly') return shopeeAdsHourly(new URL(req.url), h);
  if (req.method === 'GET' && p === '/admin/fx-rates') return fxList(h);
  if (req.method === 'PUT' && p === '/admin/fx-rates') return fxUpsert(req, h);
  if (req.method === 'GET' && p === '/admin/users') return listAdminUsers(h);
  if (req.method === 'POST' && p === '/admin/users') return createAdminUser(req, h);

  if (req.method === 'GET' && p === '/admin/api-clients') return listApiClients(h);
  if (req.method === 'POST' && p === '/admin/api-clients') return createApiClient(req, h);

  return json({ error: 'Tidak ditemukan' }, 404, h);
}

// ---------- callback Shopee ----------

async function shopeeCallback(url: URL): Promise<Response> {
  const fail = callbackFail;
  // Catat hasil tiap langkah ke sync_state (key oauth:last) agar penyebab kegagalan terlihat.
  const trace = async (step: string, extra: Record<string, unknown> = {}) => {
    await setState('oauth:last', JSON.stringify({ at: new Date().toISOString(), step, shop_id: url.searchParams.get('shop_id'), state: (url.searchParams.get('state') ?? '').slice(0, 8), ...extra }));
  };
  const state = url.searchParams.get('state') ?? '';
  const code = url.searchParams.get('code') ?? '';
  const shopId = url.searchParams.get('shop_id') ?? '';
  if (!state || !code || !/^\d+$/.test(shopId)) { await trace('param_tidak_lengkap'); return fail('Parameter otorisasi tidak lengkap.'); }

  const { data: st } = await db.from('oauth_states').select('*').eq('state', state).maybeSingle();
  if (!st) { await trace('state_tidak_ditemukan'); return fail('State otorisasi tidak valid atau sudah dipakai.'); }
  await db.from('oauth_states').delete().eq('state', state); // sekali pakai
  if (new Date(st.expires_at).getTime() < Date.now()) { await trace('state_kedaluwarsa'); return fail('State sudah kedaluwarsa. Ulangi dari dashboard.'); }

  const { data: conn } = await db.from('marketplace_connections').select('*').eq('id', st.connection_id).maybeSingle();
  if (!conn || !conn.partner_id || !conn.app_secret_vault_name) { await trace('koneksi_tidak_lengkap', { connection_id: st.connection_id }); return fail('Koneksi tidak ditemukan.'); }
  await trace('token_mulai', { connection_id: conn.id, label: conn.label, partner_id: conn.partner_id });

  let tokUserId: string | null = null;
  try {
    const partnerKey = await readSecret(conn.app_secret_vault_name);
    if (!partnerKey) throw new Error('Partner Key tidak ditemukan');
    const apiPath = '/api/v2/auth/token/get';
    const ts = Math.floor(Date.now() / 1000);
    const sign = await hmacHex(partnerKey, conn.partner_id + apiPath + ts);
    const host = SHOPEE_HOSTS[conn.environment] ?? SHOPEE_HOSTS.sandbox;
    const res = await fetch(host + apiPath + '?partner_id=' + conn.partner_id + '&timestamp=' + ts + '&sign=' + sign, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code, shop_id: Number(shopId), partner_id: Number(conn.partner_id) }),
    });
    const tok = await res.json();
    if (!res.ok || tok.error || !tok.refresh_token) { await trace('token_gagal', { http: res.status, provider_error: tok.error ?? null, provider_message: tok.message ?? null, connection_id: conn.id }); throw new Error(tok.message ?? tok.error ?? 'Token gagal didapat'); }

    tokUserId = tok.user_id != null ? String(tok.user_id) : null;
    const refreshId = await storeSecret(secretName(conn.id, 'refresh_token'), tok.refresh_token, 'Refresh token Shopee');
    await storeSecret(secretName(conn.id, 'access_token'), tok.access_token, 'Access token Shopee');
    const { error: upErr } = await db
      .from('marketplace_connections')
      .update({
        shop_id: shopId,
        status: 'aktif',
        last_error: null,
        refresh_token_vault_id: refreshId,
        token_expires_at: new Date(Date.now() + Number(tok.expire_in ?? 14400) * 1000).toISOString(),
      })
      .eq('id', conn.id);
    if (upErr) throw new Error('Gagal menyimpan koneksi: ' + upErr.message);
  } catch (e) {
    // Pesan error dari provider boleh dicatat, tetapi tidak berisi rahasia
    const msg = (e as Error).message ?? 'Gagal';
    await db.from('marketplace_connections').update({ status: 'error', last_error: msg }).eq('id', conn.id);
    return fail(msg, 502);
  }

  // user_id akun seller dari respons token (dibutuhkan API livestream Shopee)
  if (tokUserId) await setState(`shopee:user_id:${conn.id}`, String(tokUserId));
  await trace('berhasil', { connection_id: conn.id, label: conn.label, user_id: tokUserId ?? null });
  if (PUBLIC_BASE_URL) return Response.redirect(PUBLIC_BASE_URL + (state.startsWith('n_') ? '/settings?connected=' : '/settings?connected=') + conn.id, 302);
  return htmlPage('Toko terhubung', 'Otorisasi Shopee berhasil. Anda bisa menutup halaman ini.');
}

// ---------- endpoint data ----------

// ---------- API data untuk sistem lain (/data/v1/...) ----------
// Setiap jenis data punya scope sendiri. Kunci dibuat di Pengaturan → Sistem konsumer.
const DATA_SCOPE_LIST = [
  'connections:read', 'overview:read', 'sync:read', 'fx:read',
  'seller:read', 'orders:read', 'products:read', 'returns:read',
  'ads:read', 'ams:read', 'video:read', 'live:read', 'affiliate:read', 'finance:read', 'chats:read', 'logistics:read',
  'buyers:read',
];

type DataRoute = { scope: string; run: (url: URL, h: Record<string, string>) => Promise<Response> };
const AMS_PARTS: Record<string, string> = {
  shop: 'shop', campaigns: 'campaigns', products: 'products', contents: 'contents',
  validation: 'validation', 'suggested-rate': 'suggested_rate', affiliates: 'affiliates',
};
const RETURN_COLS = 'connection_id,return_id,order_id,status,update_time,payload';

// Pemetaan path /data/v1/... ke scope dan handler. Path lama tetap berfungsi untuk kunci yang sudah ada.
function dataRoute(p: string): DataRoute | null {
  const exact: Record<string, DataRoute> = {
    '/data/v1/connections': { scope: 'connections:read', run: async (_u, h) => {
      const { data, error } = await db.from('marketplace_connections').select(PUBLIC_CONN_COLUMNS);
      if (error) return json({ error: 'Gagal membaca data' }, 500, h);
      return json({ data }, 200, h);
    } },
    '/data/v1/overview': { scope: 'overview:read', run: (u, h) => overviewData(u, h) },
    '/data/v1/seller/overview': { scope: 'seller:read', run: (u, h) => overviewData(u, h) },
    '/data/v1/sync-status': { scope: 'sync:read', run: (_u, h) => syncStatus(h) },
    '/data/v1/fx': { scope: 'fx:read', run: (_u, h) => fxList(h) },
    '/data/v1/chats': { scope: 'chats:read', run: (u, h) => waChatsList(u, h) },
    // CDP / Customer 360°: pesanan per invoice + item SKU & qty + data pembeli (nama, HP, buyer_user_id, wilayah)
    '/data/v1/customers/orders': { scope: 'buyers:read', run: async (u, h) => {
      const from = u.searchParams.get('from') ?? ''; const to = u.searchParams.get('to') ?? '';
      const ok = /^\d{4}-\d{2}-\d{2}$/;
      if (!ok.test(from) || !ok.test(to) || to < from) return json({ error: 'from dan to (YYYY-MM-DD) wajib' }, 400, h);
      if ((Date.parse(to) - Date.parse(from)) / DAY_MS > 31) return json({ error: 'Rentang maksimal 31 hari' }, 400, h);
      const platform = u.searchParams.get('platform');
      if (platform && !['shopee', 'tiktok_shop'].includes(platform)) return json({ error: 'platform: shopee atau tiktok_shop' }, 400, h);
      const cid = u.searchParams.get('connection_id');
      if (cid && !/^[0-9a-f-]{36}$/.test(cid)) return json({ error: 'connection_id tidak valid' }, 400, h);
      const { data, error } = await db.rpc('data_customer_orders', {
        p_from: from, p_to: to, p_platform: platform || null, p_connection: cid || null,
        p_limit: Math.min(Math.max(Number(u.searchParams.get('limit') ?? 200) || 200, 1), 500),
        p_offset: Math.max(Number(u.searchParams.get('offset') ?? 0) || 0, 0),
      });
      if (error) return json({ error: 'Gagal membaca data' }, 500, h);
      return json(data, 200, h);
    } },
    '/data/v1/returns': { scope: 'returns:read', run: (u, h) => dataTable('tiktok_returns', RETURN_COLS, 'update_time', u, h) },
    '/data/v1/seller/returns': { scope: 'seller:read', run: (u, h) => dataTable('tiktok_returns', RETURN_COLS, 'update_time', u, h) },
    '/data/v1/seller/returns/summary': { scope: 'seller:read', run: (u, h) => tiktokReturnsSummary(u, h) },
    '/data/v1/finance': { scope: 'finance:read', run: (u, h) => dataTable('tiktok_finance', '*', null, u, h) },
    '/data/v1/finance/tiktok': { scope: 'finance:read', run: (u, h) => finSummary(u, h) },
    '/data/v1/logistics/packages': { scope: 'logistics:read', run: async (u, h) => {
      const cid = u.searchParams.get('connection_id') ?? '';
      const rg = kolRangeOf(u);
      if (!/^[0-9a-f-]{36}$/.test(cid) || !rg) return json({ error: 'connection_id dan from/to wajib' }, 400, h);
      const pk = await ttPackagesInRange(cid, rg.lo, rg.hi);
      const byStatus: Record<string, number> = {};
      const byDay: Record<string, number> = {};
      for (const x of pk) { byStatus[x.status] = (byStatus[x.status] ?? 0) + 1; const d = x.create_time.slice(0, 10); byDay[d] = (byDay[d] ?? 0) + 1; }
      return json({ data: { range: rg, total: pk.length, by_status: byStatus, by_day: Object.entries(byDay).sort(([a], [b]) => (a < b ? -1 : 1)).map(([day, n]) => ({ day, packages: n })), packages: pk.slice(0, 200) } }, 200, h);
    } },
    '/data/v1/logistics/warehouses': { scope: 'logistics:read', run: async (u, h) => {
      const cid = u.searchParams.get('connection_id') ?? '';
      if (!/^[0-9a-f-]{36}$/.test(cid)) return json({ error: 'connection_id wajib' }, 400, h);
      const rows = await amsRows(cid, 'tt.warehouses');
      const latest = rows.filter((r) => /^d/.test(String(r.item_key))).sort((a, b) => (a.item_key < b.item_key ? 1 : -1))[0];
      return json({ data: { as_of: latest?.item_key?.slice(1) ?? null, warehouses: latest?.payload?.warehouses ?? [] } }, 200, h);
    } },
    '/data/v1/affiliate/creators': { scope: 'affiliate:read', run: (u, h) => affiliateCreators(u, h) },
    '/data/v1/affiliate/tiktok/orders': { scope: 'affiliate:read', run: (u, h) => affOrdersSummary(u, h) },
    '/data/v1/affiliate/shopee': { scope: 'affiliate:read', run: (u, h) => shopeeAffiliateList(u, h) },
    '/data/v1/affiliate/shopee/conversion': { scope: 'affiliate:read', run: (u, h) => shopeeAffConversionSummary(u, h) },
    '/data/v1/affiliate/shopee/optimization': { scope: 'affiliate:read', run: (u, h) => shopeeAffOptimizationSummary(u, h) },
    '/data/v1/ads/shopee': { scope: 'ads:read', run: (u, h) => adsShopeeSummary(u, h) },
    '/data/v1/ads/shopee/hourly': { scope: 'ads:read', run: (u, h) => shopeeAdsHourly(u, h) },
    '/data/v1/ads/shopee/cpc-hourly': { scope: 'ads:read', run: (u, h) => shopeeAdsCpcHourly(u, h) },
    '/data/v1/ads/shopee/products': { scope: 'ads:read', run: (u, h) => shopeeAdsProducts(u, h) },
    '/data/v1/ads/tiktok': { scope: 'ads:read', run: (u, h) => adsTiktokSummary(u, h) },
    '/data/v1/ads/tiktok/campaigns': { scope: 'ads:read', run: (u, h) => tiktokAdsCampaignsSummary(u, h) },
    '/data/v1/ads/campaign-daily': { scope: 'ads:read', run: (u, h) => adsCampaignDailyData(u, h) },
    '/data/v1/video/overview': { scope: 'video:read', run: (u, h) => tiktokVideosOverview(u, h) },
    '/data/v1/video/products': { scope: 'video:read', run: (u, h) => videoProductsSummary(u, h) },
    '/data/v1/video/videos': { scope: 'video:read', run: (u, h) => videoList(u, h) },
    '/data/v1/live/sessions': { scope: 'live:read', run: (u, h) => liveSessionsList(u, h) },
    '/data/v1/live/session': { scope: 'live:read', run: (u, h) => liveSessionDetail(u, h) },
    '/data/v1/live/daily': { scope: 'live:read', run: (u, h) => liveStoreDaily(u, h) },
    '/data/v1/live/store-daily': { scope: 'live:read', run: (u, h) => liveStoreDaily(u, h) },
    '/data/v1/live/hourly': { scope: 'live:read', run: (u, h) => liveHourlySummary(u, h) },
    '/data/v1/live/shopee': { scope: 'live:read', run: (u, h) => shopeeLiveSummary(u, h) },
    '/data/v1/live/shopee/items': { scope: 'live:read', run: (u, h) => shopeeLiveItemsSummary(u, h) },
  };
  if (exact[p]) return exact[p];
  let m = p.match(/^\/data\/v1\/ams\/([a-z-]+)$/);
  if (m && AMS_PARTS[m[1]]) {
    const part = AMS_PARTS[m[1]];
    return { scope: 'ams:read', run: async (u, h) => {
      const r = await shopeeAmsSummary(u, h);
      if (!r.ok) return r;
      const j = await r.json();
      return json({ data: j.data?.[part] ?? null }, 200, h);
    } };
  }
  m = p.match(/^\/data\/v1\/(seller\/)?orders\/(shopee|tiktok|wacommerce)$/);
  if (m) {
    const scope = m[1] ? 'seller:read' : 'orders:read';
    return { scope, run: (u, h) => (m![2] === 'wacommerce' ? waOrdersList(u, h) : listShopeeData(`${m![2]}_orders`, u, h)) };
  }
  m = p.match(/^\/data\/v1\/(seller\/)?products\/(shopee|tiktok)$/);
  if (m) {
    const scope = m[1] ? 'seller:read' : 'products:read';
    return { scope, run: (u, h) => listShopeeData(`${m![2]}_products`, u, h) };
  }
  return null;
}

// Tabel umum dengan paging dan filter connection_id (dan rentang tanggal bila dateCol diberikan)
async function dataTable(table: string, columns: string, dateCol: string | null, url: URL, h: Record<string, string>): Promise<Response> {
  const limit = Math.min(Math.max(Number(url.searchParams.get('limit') ?? 50) || 50, 1), 1000);
  const offset = Math.max(Number(url.searchParams.get('offset') ?? 0) || 0, 0);
  const cid = url.searchParams.get('connection_id') ?? '';
  let q: any = db.from(table).select(columns, { count: 'exact' });
  if (/^[0-9a-f-]{36}$/.test(cid)) q = q.eq('connection_id', cid);
  if (dateCol) q = applyRange(q, dateCol, dateRange(url));
  const { data, count, error } = await q.order(dateCol ?? 'connection_id', { ascending: false, nullsFirst: false }).range(offset, offset + limit - 1);
  if (error) return json({ error: 'Gagal membaca data' }, 500, h);
  return json({ data, total: count ?? 0, limit, offset }, 200, h);
}

async function dataApi(req: Request, p: string, h: Record<string, string>): Promise<Response> {
  if (req.method !== 'GET') return json({ error: 'Metode tidak diizinkan' }, 405, h);
  const route = dataRoute(p);
  if (!route) return json({ error: 'Tidak ditemukan' }, 404, h);
  if (!(await requireApiClient(req, route.scope))) return json({ error: 'Tidak diizinkan (kunci/scope tidak valid)' }, 401, h);
  return route.run(new URL(req.url), h);
}

// ---------- data LIVE TikTok (scope data.shop_analytics.public.read, token seller) ----------

const DAY_MS = 86400000;
const LIVE_ACCOUNT_TYPES = ['AFFILIATE_ACCOUNTS', 'OFFICIAL_ACCOUNTS', 'MARKETING_ACCOUNTS'];
const LIVE_START = '2025-01-01';

// Waktu TikTok: unix detik (angka/string) atau "YYYY-MM-DD HH:MM:SS" (diasumsikan WIB, zona toko Indonesia).
const liveTs = (v: unknown): string | null => {
  if (v === null || v === undefined || v === '') return null;
  if (/^\d+$/.test(String(v))) return new Date(Number(v) * 1000).toISOString();
  const d = new Date(String(v).replace(' ', 'T') + '+07:00');
  return isNaN(d.getTime()) ? null : d.toISOString();
};
// Angka atau objek { amount, currency } -> number
const liveNum = (v: any): number | null => (v && typeof v === 'object' ? num(v.amount) : num(v));
// Mata uang pertama yang ditemukan dalam objek respons
const curOf = (o: any): string | null => {
  for (const v of Object.values(o ?? {})) if (v && typeof v === 'object' && 'currency' in (v as any)) return (v as any).currency;
  return null;
};
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
function liveWindows(startDay: string, endDay: string, days: number): [string, string][] {
  const out: [string, string][] = [];
  let s = Date.parse(startDay + 'T00:00:00Z');
  const end = Date.parse(endDay + 'T00:00:00Z');
  while (s < end) {
    const e = Math.min(s + days * DAY_MS, end);
    out.push([isoDay(s), isoDay(e)]);
    s = e;
  }
  return out;
}

// Upsert per batch; baris duplikat (kunci sama) dalam satu batch dibuang agar tidak error ON CONFLICT.
async function upsertLive(table: string, rows: any[], onConflict: string): Promise<void> {
  const keys = onConflict.split(',');
  const uniq = new Map<string, any>();
  for (const r of rows) uniq.set(keys.map((k) => String(r[k])).join('|'), r);
  for (const part of chunks([...uniq.values()], 500)) {
    const { error } = await db.from(table).upsert(part, { onConflict });
    if (error) throw new Error(`${table}: ${error.message}`);
  }
}

const SESSION_NUM = ['live_gmv', 'live_attributed_gmv', 'live_indirect_gmv', 'gmv_with_tiktok_coupons',
  'live_attributed_items_sold', 'live_attributed_orders', 'live_attributed_sku_orders', 'created_sku_orders',
  'attributed_customers', 'products_sold', 'products_added', 'aov', 'avg_live_auction_price',
  'live_auction_attributed_gmv', 'payment_rate', 'gmv_per_hour', 'show_gpm', 'watch_gpm', 'impressions', 'views',
  'viewers', 'pcu', 'acu', 'product_impressions', 'product_clicks', 'ctr', 'live_ctr', 'tap_through_rate', 'ctor',
  'ctor_sku_order', 'order_rate_sku_orders', 'avg_viewing_duration', 'avg_viewing_duration_per_viewer',
  'over_1m_views', 'over_1m_live_viewing_rate', 'likes', 'comments', 'shares', 'new_followers', 'like_rate',
  'comment_rate', 'share_rate', 'follow_rate'];

function sessionRow(connId: string, acct: string, it: any) {
  const c = it.creator ?? {};
  // Semua grup (sales/traffic/interaksi) diratakan agar kunci unik
  const F: any = { ...it, ...(it.sales_performance ?? {}), ...(it.traffic ?? {}), ...(it.interaction_performance ?? {}) };
  const row: any = {
    connection_id: connId, live_id: String(it.id), account_type: acct,
    title: it.title ?? null, author_type: c.author_type ?? null, creator_open_id: c.open_id ?? null,
    creator_user_name: c.user_name ?? null, creator_nick_name: c.nick_name ?? null, creator_country: c.creator_country ?? null,
    start_time: liveTs(it.start_time), end_time: liveTs(it.end_time), currency: curOf(F) ?? 'USD',
    raw: it,
  };
  for (const k of SESSION_NUM) row[k] = liveNum(F[k]);
  return row;
}

// Progres disimpan di sync_state (key live:{conn}:{phase}_pos) agar run berikutnya melanjutkan.
async function liveSessions(conn: any, secret: string, token: string, budgetAt: number, errors: string[]) {
  let count = 0;
  const endDay = isoDay(Date.now() + 2 * DAY_MS);
  const combos: [string, string, string][] = [];
  for (const acct of LIVE_ACCOUNT_TYPES) for (const [s, e] of liveWindows(LIVE_START, endDay, 30)) combos.push([acct, s, e]);
  const posKey = `live:${conn.id}:sessions_pos`;
  let pos = Number(await getState(posKey)) || 0;
  for (; pos < combos.length; pos++) {
    const [acct, s, e] = combos[pos];
    let page = '';
    do {
      if (Date.now() > budgetAt) return { count, done: false, pos };
      const q: Record<string, string> = { start_date_ge: s, end_date_lt: e, account_type: acct, page_size: '100', currency: 'USD' };
      if (page) q.page_token = page;
      let data: any;
      try {
        data = await tiktokApi(conn, secret, token, '/analytics/202609/shop_lives/performance', q, null, 'GET');
      } catch (err) {
        errors.push(`sessions ${acct} ${s}: ${(err as Error).message}`);
        break;
      }
      const list = data.live_stream_sessions ?? [];
      if (list.length) {
        await upsertLive('tiktok_live_sessions', list.map((it: any) => sessionRow(conn.id, acct, it)), 'connection_id,live_id');
        count += list.length;
      }
      page = data.next_page_token ?? '';
    } while (page);
    await setState(posKey, String(pos + 1));
  }
  return { count, done: true, pos };
}

const DAILY_NUM = ['live_gmv', 'live_attributed_gmv', 'live_indirect_gmv', 'live_auction_attributed_gmv',
  'live_attributed_items_sold', 'live_attributed_sku_orders', 'live_auction_attributed_items_sold',
  'live_auction_attributed_sku_orders', 'views', 'product_impressions', 'live_ctr', 'ctor_sku_order',
  'avg_viewing_duration', 'avg_live_auction_price', 'show_gpm'];

async function liveDaily(conn: any, secret: string, token: string, budgetAt: number, errors: string[]) {
  let count = 0;
  const endDay = isoDay(Date.now() + 2 * DAY_MS);
  const wins = liveWindows(LIVE_START, endDay, 30);
  const posKey = `live:${conn.id}:daily_pos`;
  let pos = Number(await getState(posKey)) || 0;
  for (; pos < wins.length; pos++) {
    const [s, e] = wins[pos];
    if (Date.now() > budgetAt) return { count, done: false, pos };
    let data: any;
    try {
      data = await tiktokApi(conn, secret, token, '/analytics/202609/shop_lives/overview_performance',
        { start_date_ge: s, end_date_lt: e, granularity: '1D', currency: 'USD', account_type: 'ALL' }, null, 'GET');
    } catch (err) {
      errors.push(`daily ${s}: ${(err as Error).message}`);
      continue;
    }
    const rows = (data.performance?.intervals ?? []).filter((iv: any) => iv.start_date).map((iv: any) => {
      const row: any = { connection_id: conn.id, day: iv.start_date, currency: curOf(iv) ?? 'USD', source_updated_at: liveTs(data.updated_at), raw: iv };
      for (const k of DAILY_NUM) row[k] = liveNum(iv[k]);
      return row;
    });
    if (rows.length) {
      await upsertLive('tiktok_live_daily', rows, 'connection_id,day');
      count += rows.length;
    }
    await setState(posKey, String(pos + 1));
  }
  return { count, done: true, pos };
}

// Semua live_id sesi milik koneksi (PostgREST membatasi 1000 baris per query, jadi dibaca per halaman).
async function allSessionIds(connId: string): Promise<{ live_id: string }[]> {
  const out: { live_id: string }[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from('tiktok_live_sessions').select('live_id').eq('connection_id', connId)
      .order('live_id').range(from, from + 999);
    if (error) throw new Error(`tiktok_live_sessions: ${error.message}`);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

// Sesi diproses per batch paralel (LIVE_CONC). Posisi tersimpan per batch di sync_state.
const LIVE_CONC = 8;

function minuteRows(connId: string, liveId: string, data: any): any[] {
  return (data.performance?.intervals ?? []).filter((iv: any) => iv.start_time).map((iv: any) => {
    const F: any = { ...iv, ...(iv.sales ?? {}), ...(iv.traffic ?? {}), ...(iv.interactions ?? {}), ...(iv.conversion ?? {}) };
    return {
      connection_id: connId, live_id: liveId, start_time: liveTs(iv.start_time), end_time: liveTs(iv.end_time),
      gmv: liveNum(F.gmv), items_sold: liveNum(F.items_sold), customers: liveNum(F.customers), sku_orders: liveNum(F.sku_orders),
      main_orders: liveNum(F.main_orders), created_sku_orders: liveNum(F.created_sku_orders), viewers: liveNum(F.viewers),
      views: liveNum(F.views), impressions: liveNum(F.impressions), product_impressions: liveNum(F.product_impressions),
      product_clicks: liveNum(F.product_clicks), ctr: liveNum(F.ctr), enter_room_rate: liveNum(F.enter_room_rate),
      new_followers: liveNum(F.new_followers), shares: liveNum(F.shares), comments: liveNum(F.comments),
      likes: liveNum(F.likes), avg_price: liveNum(F.avg_price), gpm: liveNum(F.gpm?.watch_gpm), raw: iv,
    };
  });
}

async function minutesForSession(conn: any, secret: string, token: string, liveId: string, errors: string[]): Promise<number> {
  let rows = 0, page = '', pages = 0;
  do {
    pages += 1;
    const q: Record<string, string> = { currency: 'USD' };
    if (page) q.page_token = page;
    let data: any;
    try {
      data = await tiktokApi(conn, secret, token, `/analytics/202510/shop_lives/${liveId}/performance_per_minutes`, q, null, 'GET');
    } catch (err) {
      errors.push(`minutes ${liveId}: ${(err as Error).message}`);
      break;
    }
    const batch = minuteRows(conn.id, liveId, data);
    if (batch.length) {
      await upsertLive('tiktok_live_minutes', batch, 'connection_id,live_id,start_time');
      rows += batch.length;
    }
    const next = data.next_page_token ?? '';
    // Batasi halaman dan hentikan jika token tidak berubah, supaya loop tidak berjalan tanpa henti
    if (next && (next === page || pages >= 50)) { errors.push(`minutes ${liveId}: paginasi dihentikan (token berulang/terlalu banyak halaman)`); break; }
    page = next;
  } while (page);
  return rows;
}

// Backfill per sesi live dengan cursor live_id (stabil walau sesi baru masuk) dan daftar ulang untuk sesi
// yang gagal (maks 5 percobaan), supaya error tidak membuat sesi terlewat selamanya (audit 17 Des #9).
// `${kind}_pos` tetap ditulis sebagai jumlah sesi yang sudah dilewati, untuk tampilan status.
async function liveSessionBackfill(
  conn: any, kind: 'minutes' | 'products', budgetAt: number, errors: string[],
  fn: (liveId: string, errs: string[]) => Promise<number>,
) {
  const list = await allSessionIds(conn.id);
  const ids = list.map((s) => String(s.live_id));
  const posKey = `live:${conn.id}:${kind}_pos`;
  const curKey = `live:${conn.id}:${kind}_cursor`;
  const retryKey = `live:${conn.id}:${kind}_retry`;
  let cursor = (await getState(curKey)) ?? '';
  if (!cursor) {
    // Peralihan dari indeks lama: ambil live_id di posisi terakhir sebagai cursor awal
    const oldPos = Number(await getState(posKey)) || 0;
    cursor = oldPos > 0 ? ids[Math.min(oldPos, ids.length) - 1] ?? '' : '';
  }
  let retry: Record<string, number> = {};
  try { retry = JSON.parse((await getState(retryKey)) || '{}'); } catch { retry = {}; }
  let rows = 0;
  const runOne = async (id: string) => {
    const errs: string[] = [];
    rows += await fn(id, errs);
    if (errs.length) {
      errors.push(...errs);
      const n = (retry[id] ?? 0) + 1;
      if (n < 5) retry[id] = n; else delete retry[id];
    } else delete retry[id];
  };
  // Ulangi dulu sesi yang pernah gagal
  for (const id of Object.keys(retry).slice(0, LIVE_CONC * 2)) {
    if (Date.now() > budgetAt) break;
    await runOne(id);
  }
  let pending = ids.filter((id) => id > cursor);
  while (pending.length) {
    if (Date.now() > budgetAt) break;
    const batch = pending.slice(0, LIVE_CONC);
    await Promise.all(batch.map(runOne));
    cursor = batch[batch.length - 1];
    pending = pending.slice(batch.length);
    await setState(curKey, cursor);
    await setState(posKey, String(ids.length - pending.length));
  }
  await setState(retryKey, JSON.stringify(retry));
  const pos = ids.length - pending.length;
  return { rows, pos, total: ids.length, done: pending.length === 0, retry: Object.keys(retry).length };
}

async function liveMinutes(conn: any, secret: string, token: string, budgetAt: number, errors: string[]) {
  return liveSessionBackfill(conn, 'minutes', budgetAt, errors, (id, errs) => minutesForSession(conn, secret, token, id, errs));
}

function productRows(connId: string, liveId: string, data: any): any[] {
  return (data.products ?? []).filter((p: any) => p.id).map((p: any) => {
    const t = p.traffic ?? {};
    return {
      connection_id: connId, live_id: liveId, product_id: String(p.id), product_name: p.name ?? null,
      direct_gmv: liveNum(p.sales?.direct_gmv), currency: curOf(p.sales) ?? 'USD',
      items_sold: liveNum(p.sales?.items_sold), customers: liveNum(p.sales?.customers),
      created_sku_orders: liveNum(p.sales?.created_sku_orders), sku_orders: liveNum(p.sales?.sku_orders),
      main_orders: liveNum(p.sales?.main_orders), avg_price: liveNum(p.sales?.avg_price), payment_rate: liveNum(p.sales?.payment_rate),
      product_impressions: liveNum(t.product_impressions), product_clicks: liveNum(t.produt_clicks ?? t.product_clicks),
      ctr: liveNum(t.ctr), add_to_cart_count: liveNum(t.add_to_cart_count),
      sku_order_ctor: liveNum(t.click_to_order_rate?.sku_order_ctor), main_order_ctor: liveNum(t.click_to_order_rate?.main_order_ctor),
      watch_gpm: liveNum(t.gpm?.watch_gpm), raw: p,
    };
  });
}

async function productsForSession(conn: any, secret: string, token: string, liveId: string, errors: string[]): Promise<number> {
  let data: any;
  try {
    data = await tiktokApi(conn, secret, token, `/analytics/202512/shop/${liveId}/products_performance`, { currency: 'USD' }, null, 'GET');
  } catch (err) {
    errors.push(`products ${liveId}: ${(err as Error).message}`);
    return 0;
  }
  const batch = productRows(conn.id, liveId, data);
  if (batch.length) await upsertLive('tiktok_live_products', batch, 'connection_id,live_id,product_id');
  return batch.length;
}

async function liveProducts(conn: any, secret: string, token: string, budgetAt: number, errors: string[]) {
  return liveSessionBackfill(conn, 'products', budgetAt, errors, (id, errs) => productsForSession(conn, secret, token, id, errs));
}

// Tarik semua data LIVE satu koneksi TikTok. Idempoten: bisa dijalankan ulang untuk melanjutkan.
async function runLiveSync(conn: any, budgetMs: number): Promise<Record<string, unknown>> {
  const budgetAt = Date.now() + budgetMs;
  const secret = conn.app_secret_vault_name ? await readSecret(conn.app_secret_vault_name) : null;
  if (!secret) throw new Error('Partner Key / App Secret belum diisi');
  const token = await tiktokAccessToken(conn, secret);
  const errors: string[] = [];
  const sessions = await liveSessions(conn, secret, token, budgetAt, errors);
  const daily = await liveDaily(conn, secret, token, budgetAt, errors);
  const minutes = await liveMinutes(conn, secret, token, budgetAt, errors);
  const products = await liveProducts(conn, secret, token, budgetAt, errors);
  const result = { sessions, daily, minutes, products, error_count: errors.length, errors: errors.slice(0, 20), finished_at: new Date().toISOString() };
  await setState(`live:${conn.id}:last_run`, JSON.stringify(result));
  return result;
}

// Dipanggil manual (atau cron) dengan header x-cron-secret. Body opsional: { connection_id }.
async function liveSyncRoute(req: Request, h: Record<string, string>): Promise<Response> {
  const expected = await readSecret('cron_secret');
  const got = req.headers.get('x-cron-secret') ?? '';
  if (!expected || !safeEqual(got, expected)) return json({ error: 'Tidak diizinkan' }, 401, h);
  const body = await req.json().catch(() => ({} as any));
  const { data: conns } = await db.from('marketplace_connections').select('*').eq('marketplace', 'tiktok').eq('status', 'aktif');
  const targets = (conns ?? []).filter((c: any) => !body?.connection_id || c.id === body.connection_id);
  for (const c of targets) {
    const job = runLiveSync(c, 120000).catch((e) => setState(`live:${c.id}:last_run`, JSON.stringify({ error: (e as Error).message })));
    if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(job);
    else await job;
  }
  return json({ data: { started: targets.length } }, 202, h);
}

// ---------- LIVE inkremental (dipanggil job sync-all tiap 5 menit) ----------
// Menarik ulang 7 hari terakhir untuk sesi, harian, lalu menit & produk untuk sesi yang dimulai dalam 7 hari terakhir.
// Tidak memakai posisi backfill, jadi tidak mengganggu penarikan awal.
const INC_DAYS = 7;

async function recentSessionIds(connId: string, sinceIso: string): Promise<string[]> {
  const out: string[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from('tiktok_live_sessions').select('live_id,account_type').eq('connection_id', connId)
      .gte('start_time', sinceIso).order('live_id').range(from, from + 999);
    if (error) throw new Error(`tiktok_live_sessions: ${error.message}`);
    // Sesi live affiliate creator tidak bisa ditarik menit/produknya (TikTok 28001022), jadi tidak dipanggil
    out.push(...(data ?? []).filter((r: any) => r.account_type !== 'AFFILIATE_ACCOUNTS').map((r: any) => r.live_id));
    if (!data || data.length < 1000) break;
  }
  return out;
}

async function runLiveIncremental(conn: any, budgetMs: number): Promise<Record<string, unknown>> {
  const budgetAt = Date.now() + budgetMs;
  await setState(`live:${conn.id}:last_incremental`, JSON.stringify({ started_at: new Date().toISOString() }));
  const secret = conn.app_secret_vault_name ? await readSecret(conn.app_secret_vault_name) : null;
  if (!secret) throw new Error('Partner Key / App Secret belum diisi');
  const token = await tiktokAccessToken(conn, secret);
  const errors: string[] = [];
  const sinceDay = isoDay(Date.now() - INC_DAYS * DAY_MS);
  const endDay = isoDay(Date.now() + 2 * DAY_MS);
  let sessions = 0, daily = 0, minutes = 0, products = 0;

  const phase = (name: string) => setState(`live:${conn.id}:inc_phase`, JSON.stringify({ phase: name, at: new Date().toISOString() }));
  for (const acct of LIVE_ACCOUNT_TYPES) {
    await phase(`sessions:${acct}`);
    let page = '', pages = 0;
    do {
      if (Date.now() > budgetAt) break;
      pages += 1;
      if (pages > 50) break;
      const q: Record<string, string> = { start_date_ge: sinceDay, end_date_lt: endDay, account_type: acct, page_size: '100', currency: 'USD' };
      if (page) q.page_token = page;
      let data: any;
      try {
        data = await tiktokApi(conn, secret, token, '/analytics/202609/shop_lives/performance', q, null, 'GET');
      } catch (err) {
        errors.push(`inc sessions ${acct}: ${(err as Error).message}`);
        break;
      }
      const list = data.live_stream_sessions ?? [];
      if (list.length) {
        await upsertLive('tiktok_live_sessions', list.map((it: any) => sessionRow(conn.id, acct, it)), 'connection_id,live_id');
        sessions += list.length;
      }
      page = data.next_page_token ?? '';
    } while (page);
  }

  await phase('daily');
  try {
    const data: any = await tiktokApi(conn, secret, token, '/analytics/202609/shop_lives/overview_performance',
      { start_date_ge: sinceDay, end_date_lt: endDay, granularity: '1D', currency: 'USD', account_type: 'ALL' }, null, 'GET');
    const rows = (data.performance?.intervals ?? []).filter((iv: any) => iv.start_date).map((iv: any) => {
      const row: any = { connection_id: conn.id, day: iv.start_date, currency: curOf(iv) ?? 'USD', source_updated_at: liveTs(data.updated_at), raw: iv };
      for (const k of DAILY_NUM) row[k] = liveNum(iv[k]);
      return row;
    });
    if (rows.length) {
      await upsertLive('tiktok_live_daily', rows, 'connection_id,day');
      daily = rows.length;
    }
  } catch (err) {
    errors.push(`inc daily: ${(err as Error).message}`);
  }

  // Sesi yang ditolak TikTok secara permanen (28001022 izin, 28001006 perlu room_id) dicatat dan dilewati
  const deniedKey = `live:${conn.id}:denied`;
  let denied = new Set<string>();
  try { denied = new Set(JSON.parse((await getState(deniedKey)) || '[]')); } catch { denied = new Set(); }
  const ids = (await recentSessionIds(conn.id, new Date(Date.now() - INC_DAYS * DAY_MS).toISOString())).filter((id) => !denied.has(String(id)));
  const errStart = errors.length;
  await phase('minutes_products');
  const INC_CONC = 3; // lebih kecil dari LIVE_CONC agar tidak kena batas laju TikTok (36009037)
  for (let i = 0; i < ids.length && Date.now() < budgetAt; i += INC_CONC) {
    const batch = ids.slice(i, i + INC_CONC);
    const m = await Promise.all(batch.map((id) => minutesForSession(conn, secret, token, id, errors)));
    const pr = await Promise.all(batch.map((id) => productsForSession(conn, secret, token, id, errors)));
    minutes += m.reduce((a, b) => a + b, 0);
    products += pr.reduce((a, b) => a + b, 0);
  }
  // Hanya 28001022 (tanpa izin) yang permanen. 28001006 ("butuh room_id") muncul sementara saat sesi masih
  // berjalan/baru selesai; dulu ikut dicatat permanen sehingga 109 sesi official tak pernah ditarik ulang
  // (produk per sesi berhenti 28 Nov, menit 10 Des). Sesi seperti itu dicoba lagi selama masih dalam 7 hari.
  for (const e of errors.slice(errStart)) {
    const m = /^(?:minutes|products) (\d+): .*code=28001022/.exec(e);
    if (m) denied.add(m[1]);
  }
  await setState(deniedKey, JSON.stringify([...denied]));

  const result = { sessions, daily, minutes, products, recent_sessions: ids.length, error_count: errors.length, errors: errors.slice(0, 10), finished_at: new Date().toISOString() };
  await setState(`live:${conn.id}:last_incremental`, JSON.stringify(result));
  return result;
}

async function runLiveIncrementalSafe(conn: any, budgetMs: number): Promise<void> {
  try {
    // Job dijalankan tiap menit, LIVE inkremental cukup tiap 5 menit (menghindari beban panggilan TikTok).
    const next = Number(await getState(`live:${conn.id}:inc_next_at`)) || 0;
    if (Date.now() < next) return;
    await setState(`live:${conn.id}:inc_next_at`, String(Date.now() + 5 * 60 * 1000));
    await runLiveIncremental(conn, budgetMs);
  } catch (e) {
    await logSyncFail(conn, 'runLiveIncremental', e);
    await setState(`live:${conn.id}:last_incremental`, JSON.stringify({ error: (e as Error).message, finished_at: new Date().toISOString() }));
  }
}

// ---------- Pull API untuk project lain (dashboard performanceads) ----------
// Autentikasi: header x-api-key dibandingkan dengan Edge Function secret PERFADS_PULL_KEY.
// Dipanggil dari server (bukan dari browser), karena key tidak boleh terlihat di sisi klien.
function constEq(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

// Data kampanye harian (format campaign_daily) untuk scope ads:read. Kolom mengikuti tabel performanceads.
async function adsCampaignDailyData(url: URL, h: Record<string, string>): Promise<Response> {
  const range = await perfadsRange();
  const from = url.searchParams.get('from') ?? range.from;
  const to = url.searchParams.get('to') ?? range.to;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return json({ error: 'parameter tanggal tidak valid (YYYY-MM-DD)' }, 400, h);
  if (from > to || (Date.parse(to) - Date.parse(from)) / DAY_MS > 31) return json({ error: 'rentang maksimal 31 hari dan from <= to' }, 400, h);
  const platform = url.searchParams.get('platform');
  try {
    const ids = await perfadsConnIds();
    let rows = await perfadsBuild(ids.shopeeAds, ids.tiktokAds, from, to);
    if (platform) rows = rows.filter((r) => r.Platform === platform);
    return json({ data: rows, count: rows.length, from, to }, 200, h);
  } catch (e) {
    return json({ error: `Gagal menyiapkan data: ${(e as Error).message}` }, 500, h);
  }
}

// ---------- router ----------

Deno.serve(async (req) => {
  try {
    return await route(req);
  } finally {
    // Simpan log respons API yang tersisa tanpa menahan respons
    if (RAW_BUF.length) rawSchedule();
  }
});

async function route(req: Request): Promise<Response> {
  const h = corsHeaders(req);
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
  const url = new URL(req.url);
  const p = url.pathname.replace(/^.*\/integrasi/, '') || '/';
  try {
    if (req.method === 'GET' && p === '/shopee/callback') return await shopeeCallback(url);
    if (req.method === 'GET' && p === '/tiktok/callback') return await tiktokCallback(url);
    if (req.method === 'GET' && p === '/tiktok-ads/callback') return await tiktokAdsCallback(url);
    if (req.method === 'GET' && p === '/shopee-live/callback') return await shopeeLiveCallback(url);
    if (req.method === 'POST' && p === '/webhooks/shopee') return await shopeeWebhook(req, h);
    if (req.method === 'POST' && p === '/webhooks/tiktok') return await tiktokWebhook(req, h);
    if (req.method === 'POST' && p === '/internal/sync-all') return await syncAll(req, h);
    if (req.method === 'POST' && p === '/internal/probe') return await internalProbe(req, h);
    if (req.method === 'POST' && p === '/internal/live-sync') return await liveSyncRoute(req, h);
    if (req.method === 'POST' && p === '/internal/promo-sync') return await promoSyncRoute(req, h);
    if (req.method === 'POST' && p === '/internal/traffic-sync') return await trafficSyncRoute(req, h);
    if (req.method === 'POST' && p === '/internal/push-dispatch') return await pushDispatchRoute(req, h);
    if (req.method === 'POST' && p === '/internal/wild-sheets') return await wildSheetsRoute(req, h);
    if (req.method === 'POST' && p === '/auth/login') return await login(req, h);
    if (req.method === 'POST' && p === '/auth/logout') return await logout(req, h);
    if (p.startsWith('/admin/')) return await admin(req, p, h);
    if (p.startsWith('/data/')) return await dataApi(req, p, h);
    return json({ error: 'Tidak ditemukan' }, 404, h);
  } catch (e) {
    console.error('integrasi error:', (e as Error).message);
    return json({ error: 'Terjadi kesalahan internal' }, 500, h);
  }
}
