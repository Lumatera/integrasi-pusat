-- 1) Raw append-only: raw_api_responses & raw_csv_imports tidak boleh diubah atau dihapus.
-- 2) Scope yang diberikan per koneksi (granted_scopes) + scope wajib per aplikasi.
-- 3) Rekonsiliasi harian: angka dashboard vs sumber/platform → ops_reconciliation (+ alert bila selisih besar).

create or replace function public.raw_block_change() returns trigger language plpgsql as $$
begin
  raise exception 'Tabel % bersifat append-only: baris tidak boleh diubah atau dihapus', tg_table_name;
end $$;
create or replace trigger raw_api_responses_append_only before update or delete on public.raw_api_responses
  for each row execute function public.raw_block_change();
create or replace trigger raw_csv_imports_append_only before update or delete on public.raw_csv_imports
  for each row execute function public.raw_block_change();
create index if not exists raw_api_responses_conn_idx on public.raw_api_responses (connection_id, fetched_at desc);

-- ===== Scope =====
alter table public.marketplace_connections add column if not exists granted_scopes jsonb;
alter table public.marketplace_connections add column if not exists scopes_checked_at timestamptz;
alter table public.marketplace_connections add column if not exists authorized_at timestamptz;

-- Scope wajib per label aplikasi. Isi diatur di Settings; kosong = belum ditentukan (hanya ditampilkan, tidak dinilai).
insert into public.ops_settings (key, value) values ('required_scopes', '{}'::jsonb) on conflict (key) do nothing;

-- Izin yang ditolak API dalam 3 hari terakhir (dari raw log): bukti nyata scope kurang
create or replace view public.connection_permission_errors as
select connection_id, platform, endpoint, max(fetched_at) last_seen, count(*) hits,
  max(coalesce(body->>'message', body->>'msg', body->>'error')) message
from public.raw_api_responses
where fetched_at > now() - interval '3 days'
  and coalesce(body->>'message', '') not ilike '%too many requests%'
  and (
    (platform in ('tiktok_shop') and body->>'code' in ('105005','105001','36009003','36009004','105002'))
    or (platform = 'tiktok_ads' and body->>'code' in ('40001','40002','40105','51002'))
    or (platform = 'shopee' and body->>'error' in ('error_permission','error_auth','error_scope','invalid_access_token'))
    or body::text ilike '%permission%' or body::text ilike '%scope%not%'
  )
group by 1, 2, 3;
alter view public.connection_permission_errors set (security_invoker = true);

-- ===== Rekonsiliasi =====
alter table public.ops_reconciliation add column if not exists check_name text;
alter table public.ops_reconciliation add column if not exists note text;
create unique index if not exists ops_reconciliation_key on public.ops_reconciliation (date, module, platform, check_name);

create or replace function public.reconcile_run(p_from date, p_to date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare n int := 0; k int;
begin
  -- a. Integritas Shop: jumlah order ternormalisasi vs tabel sumber API (per tanggal order WIB)
  with src as (
    select 'shopee' platform, (create_time at time zone 'Asia/Jakarta')::date d, count(*) c from shopee_orders
      where create_time >= (p_from::timestamp at time zone 'Asia/Jakarta') and create_time < ((p_to + 1)::timestamp at time zone 'Asia/Jakarta') group by 2
    union all
    select 'tiktok_shop', (create_time at time zone 'Asia/Jakarta')::date, count(*) from tiktok_orders
      where create_time >= (p_from::timestamp at time zone 'Asia/Jakarta') and create_time < ((p_to + 1)::timestamp at time zone 'Asia/Jakarta') group by 2
  ), dash as (
    select platform, order_date d, count(*) c from shop_orders where order_date between p_from and p_to and platform in ('shopee','tiktok_shop') group by 1, 2
  )
  insert into ops_reconciliation (date, module, platform, check_name, dashboard_value, platform_value, diff_pct, note, checked_at)
  select coalesce(src.d, dash.d), 'shop', coalesce(src.platform, dash.platform), 'order_count_vs_source', coalesce(dash.c, 0), coalesce(src.c, 0),
    round(100.0 * (coalesce(dash.c, 0) - coalesce(src.c, 0)) / nullif(src.c, 0), 2), 'shop_orders vs tabel order API', now()
  from src full join dash on dash.platform = src.platform and dash.d = src.d
  on conflict (date, module, platform, check_name) do update set dashboard_value = excluded.dashboard_value, platform_value = excluded.platform_value,
    diff_pct = excluded.diff_pct, checked_at = now();
  get diagnostics k = row_count; n := n + k;

  -- b. Integritas mart: GMV mart_shop_daily vs jumlah shop_orders
  insert into ops_reconciliation (date, module, platform, check_name, dashboard_value, platform_value, diff_pct, note, checked_at)
  select o.order_date, 'mart', o.platform, 'mart_gmv_vs_orders', coalesce(m.gmv, 0), o.gmv,
    round(100.0 * (coalesce(m.gmv, 0) - o.gmv) / nullif(o.gmv, 0), 2), 'mart_shop_daily vs shop_orders', now()
  from (select order_date, platform, sum(gmv) filter (where status_group <> 'unpaid') gmv from shop_orders where order_date between p_from and p_to group by 1, 2) o
  left join (select date, platform, sum(gmv) gmv from mart_shop_daily where date between p_from and p_to group by 1, 2) m on m.date = o.order_date and m.platform = o.platform
  on conflict (date, module, platform, check_name) do update set dashboard_value = excluded.dashboard_value, platform_value = excluded.platform_value,
    diff_pct = excluded.diff_pct, checked_at = now();
  get diagnostics k = row_count; n := n + k;

  -- c. Platform: GMV TikTok Shop dashboard vs GMV dari TikTok Shop Analytics (performance_per_hour, IDR). Definisi berbeda: dicatat, bukan error.
  insert into ops_reconciliation (date, module, platform, check_name, dashboard_value, platform_value, diff_pct, note, checked_at)
  select h.stat_date, 'shop', 'tiktok_shop', 'gmv_vs_tiktok_analytics', coalesce(m.gmv, 0), h.gmv,
    round(100.0 * (coalesce(m.gmv, 0) - h.gmv) / nullif(h.gmv, 0), 2),
    'GMV dashboard (harga jual x qty, termasuk batal) vs GMV Shop Analytics', now()
  from (select stat_date, sum(gmv) gmv from tiktok_live_hourly where currency = 'IDR' and stat_date between p_from and p_to group by 1) h
  left join (select date, sum(gmv) gmv from mart_shop_daily where platform = 'tiktok_shop' and date between p_from and p_to group by 1) m on m.date = h.stat_date
  on conflict (date, module, platform, check_name) do update set dashboard_value = excluded.dashboard_value, platform_value = excluded.platform_value,
    diff_pct = excluded.diff_pct, checked_at = now();
  get diagnostics k = row_count; n := n + k;

  -- d. Ads TikTok: total spend per kampanye vs spend level akun (dua laporan API yang berbeda)
  insert into ops_reconciliation (date, module, platform, check_name, dashboard_value, platform_value, diff_pct, note, checked_at)
  select a.date, 'ads', 'tiktok_ads', 'campaign_sum_vs_account', coalesce(c.spend, 0), a.spend,
    round(100.0 * (coalesce(c.spend, 0) - a.spend) / nullif(a.spend, 0), 2), 'jumlah spend per kampanye vs laporan level akun', now()
  from (select date, sum(spend) spend from ads_campaign_daily where platform = 'tiktok_ads' and campaign_id = '_account' and date between p_from and p_to group by 1) a
  left join (select date, sum(spend) spend from ads_campaign_daily where platform = 'tiktok_ads' and campaign_id <> '_account' and date between p_from and p_to group by 1) c on c.date = a.date
  on conflict (date, module, platform, check_name) do update set dashboard_value = excluded.dashboard_value, platform_value = excluded.platform_value,
    diff_pct = excluded.diff_pct, checked_at = now();
  get diagnostics k = row_count; n := n + k;

  -- e. KOL Shopee: GMV affiliate (conversion report) vs penjualan AMS level toko (dua endpoint Shopee Affiliate)
  insert into ops_reconciliation (date, module, platform, check_name, dashboard_value, platform_value, diff_pct, note, checked_at)
  select a.d, 'kol', 'shopee', 'conversion_vs_ams_shop', coalesce(k2.gmv, 0), a.sales,
    round(100.0 * (coalesce(k2.gmv, 0) - a.sales) / nullif(a.sales, 0), 2), 'conversion report vs AMS shop performance (definisi atribusi bisa berbeda)', now()
  from (select (payload->>'day')::date d, to_num(payload->'shop'->>'sales') sales from affiliate_api_data where api = 'shopee.ams_day' and (payload->>'day')::date between p_from and p_to) a
  left join (select order_date, sum(gmv) gmv from kol_affiliate_orders where platform = 'shopee' and order_date between p_from and p_to group by 1) k2 on k2.order_date = a.d
  where a.sales is not null
  on conflict (date, module, platform, check_name) do update set dashboard_value = excluded.dashboard_value, platform_value = excluded.platform_value,
    diff_pct = excluded.diff_pct, checked_at = now();
  get diagnostics k = row_count; n := n + k;

  return jsonb_build_object('rows', n);
end $$;
revoke all on function public.reconcile_run(date, date) from public, anon, authenticated;
