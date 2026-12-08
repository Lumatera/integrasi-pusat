// Sinkron SATU ARAH dari database sumber luar ke Integrasi (hanya baca di sumber, tidak pernah menulis ke sana).
//   perf_ads : Supabase "Performance Ads" (iklan Meta/Shopee/TikTok + target, sesi live dari spreadsheet host)
//   kol      : Supabase "wacommerce-kol" (CRM KOL), aktif bila kunci ext_kol_service_key ada di Vault
// Dipanggil pg_cron dengan header x-cron-secret.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
// Kunci server: utamakan secret key format baru (SUPABASE_SECRET_KEYS, JSON {nama: "sb_secret_..."}) yang disediakan
// otomatis untuk edge function; kunci JWT lama (SUPABASE_SERVICE_ROLE_KEY) hanya cadangan. Sejak 8 Des 2026 17:09 WIB
// kunci JWT lama ditolak PostgREST (401), sehingga semua RPC/sinkron dari edge function gagal.
const SECRET_KEY_NEW = (() => {
  try { const o = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}') as Record<string, string>; return o.default ?? Object.values(o)[0] ?? ''; }
  catch { return ''; }
})();
const SERVICE_KEY = SECRET_KEY_NEW || (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
const db = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

const SOURCES: Record<string, { url: string; secret: string; tables: { tbl: string; key: string; select: string; order: string }[] }> = {
  perf_ads: {
    url: 'https://pkcjdhxwyjgldkciplvs.supabase.co', secret: 'ext_perf_ads_key',
    tables: [
      { tbl: 'campaign_daily', key: 'source_row_number', select: '*', order: 'source_row_number' },
      { tbl: 'db_ads', key: 'business_key', select: '*', order: 'source_row_number' },
      { tbl: 'tiktok_live', key: 'id', select: 'id,room_id,nama_host,nama_livestream,start_time,end_time,gmv_direct,gmv_attributed,report_month', order: 'id' },
      { tbl: 'shopee_live', key: 'id', select: 'id,nomor,nama_host,nama_livestream,start_time,durasi_detik,penjualan_pesanan_dibuat,pesanan_dibuat,penonton,periode_data', order: 'id' },
    ],
  },
  kol: {
    url: 'https://ckpnghrilwgecewxgxgm.supabase.co', secret: 'ext_kol_service_key',
    tables: [
      { tbl: 'kols', key: 'id', select: 'id,brand_id,creator_code,full_name,stage_name,gender,domicile,tier,category,status,referral_code,source,pic_user_id,next_action,next_action_deadline,created_at,updated_at,archived_at,merged_into_kol_id', order: 'id' },
      { tbl: 'kol_social_accounts', key: 'id', select: 'id,brand_id,kol_id,platform,username,url,followers,engagement_rate,avg_views,marketplace_creator_id,updated_at', order: 'id' },
      { tbl: 'kol_campaigns', key: 'id', select: 'id,brand_id,name,product,objective,start_date,end_date,status,target_revenue,target_orders,target_content,target_creators,budget,fee,commission_rate,updated_at', order: 'id' },
      { tbl: 'kol_campaign_members', key: 'id', select: 'id,brand_id,campaign_id,kol_id,fee,commission_rate,deliverables,status,created_at', order: 'id' },
      { tbl: 'kol_contents', key: 'id', select: 'id,brand_id,kol_id,campaign_id,platform,content_type,url,title,publish_date,deadline,status,views,likes,comments,shares,saves,reach,engagement_rate,gmv,orders,metrics_updated_at,updated_at', order: 'id' },
      { tbl: 'kol_seedings', key: 'id', select: 'id,brand_id,kol_id,campaign_id,product_name,quantity,total_value,status,content_deadline,courier,tracking_no,status_changed_at,created_at', order: 'id' },
      { tbl: 'kol_payments', key: 'id', select: 'id,brand_id,kol_id,payment_type,amount,paid_at,status,requested_at,approved_at', order: 'id' },
      { tbl: 'kol_targets', key: 'id', select: 'id,brand_id,period_type,period_date,metric,target_value,campaign_id', order: 'id' },
      { tbl: 'brands', key: 'id', select: 'id,slug,name,active', order: 'id' },
    ],
  },
};

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
async function secret(name: string): Promise<string | null> {
  const { data } = await db.rpc('read_secret', { p_name: name });
  return (data as string | null) ?? null;
}

async function pullTable(src: string, url: string, key: string, t: { tbl: string; key: string; select: string; order: string }) {
  const started = new Date().toISOString();
  let total = 0;
  for (let offset = 0; offset < 200000; offset += 1000) {
    const res = await fetch(`${url}/rest/v1/${t.tbl}?select=${encodeURIComponent(t.select)}&order=${t.order}.asc&limit=1000&offset=${offset}`, {
      headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: 'application/json' },
    });
    if (!res.ok) throw new Error(`${src}.${t.tbl}: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
    const rows: any[] = await res.json();
    if (!rows.length) break;
    const up = rows.filter((r) => r[t.key] != null).map((r) => ({ source: src, tbl: t.tbl, row_key: String(r[t.key]), row: r, synced_at: new Date().toISOString() }));
    for (let i = 0; i < up.length; i += 500) {
      const { error } = await db.from('ext_source_rows').upsert(up.slice(i, i + 500), { onConflict: 'source,tbl,row_key' });
      if (error) throw new Error(`${src}.${t.tbl}: simpan gagal ${error.message}`);
    }
    total += rows.length;
    if (rows.length < 1000) break;
  }
  // Baris yang sudah tidak ada di sumber ikut dihapus dari salinan (hanya setelah tarikan penuh berhasil)
  await db.from('ext_source_rows').delete().eq('source', src).eq('tbl', t.tbl).lt('synced_at', started);
  return total;
}

Deno.serve(async (req) => {
  const expected = await secret('cron_secret');
  const got = req.headers.get('x-cron-secret') ?? '';
  if (!expected || !safeEqual(got, expected)) return new Response(JSON.stringify({ error: 'Tidak diizinkan' }), { status: 401 });
  const out: Record<string, unknown> = {};
  for (const [src, cfg] of Object.entries(SOURCES)) {
    const key = await secret(cfg.secret);
    if (!key) { out[src] = 'kunci belum ada di Vault'; continue; }
    const r: Record<string, unknown> = {};
    for (const t of cfg.tables) {
      try { r[t.tbl] = await pullTable(src, cfg.url, key, t); } catch (e) { r[t.tbl] = `gagal: ${(e as Error).message}`; }
    }
    out[src] = r;
  }
  const { data: norm, error } = await db.rpc('ext_normalize_all');
  out.normalize = error ? `gagal: ${error.message}` : norm;
  await db.from('ops_sync_runs').insert({ source: 'ext', module: 'ext', job: 'ext-sync', mode: 'mirror', status: 'success', finished_at: new Date().toISOString(), details: out });
  return new Response(JSON.stringify(out), { headers: { 'content-type': 'application/json' } });
});
