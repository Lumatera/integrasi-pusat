-- Data API yang tersimpan di affiliate_api_data tapi belum tampil (lanjutan audit 15 Des 2026).
--   dash_logistik_katalog : paket TikTok per bulan & status (tt.packages, 6 bulan terakhir), gudang TikTok (tt.warehouses,
--                           tanpa nomor telepon/kontak), katalog produk Shopee & TikTok (shopee_products, tiktok_products)
--   dash_shopee_ads_hourly: iklan Shopee per jam level toko (shopee.ads_cpc_hourly) + per iklan (shopee.ads_product_hourly)
--   dash_video_products   : produk per video TikTok (tt.video_products); GMV hanya bila IDR (aturan IDR saja)

create or replace function public.dash_logistik_katalog()
returns jsonb language sql stable security definer set search_path = public as $$
  with pk as (
    select distinct on (x->>'id') x
    from affiliate_api_data a, jsonb_array_elements(a.payload->'packages') x
    where a.api = 'tt.packages' and (a.payload->'window'->>'start')::date >= (current_date - 190)
    order by x->>'id', a.fetched_at desc
  ),
  wh as (
    select payload from affiliate_api_data where api = 'tt.warehouses' order by fetched_at desc limit 1
  )
  select jsonb_build_object(
    'packages', (select coalesce(jsonb_agg(r order by r.bulan desc, r.n desc), '[]') from (
      select to_char(to_timestamp((x->>'create_time')::numeric) at time zone 'Asia/Jakarta', 'YYYY-MM') as bulan,
        x->>'status' status, count(*) n,
        sum(jsonb_array_length(coalesce(x->'orders', '[]'))) orders
      from pk where x->>'create_time' is not null group by 1, 2) r),
    'packages_last', (select max(fetched_at) from affiliate_api_data where api = 'tt.packages'),
    'warehouses', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', w->>'id', 'name', w->>'name', 'type', w->>'type', 'sub_type', w->>'sub_type',
        'is_default', (w->>'is_default')::boolean, 'effect_status', w->>'effect_status',
        'city', w->'address'->>'city', 'state', w->'address'->>'state')), '[]')
      from wh, jsonb_array_elements(wh.payload->'warehouses') w),
    'shopee_products', (select coalesce(jsonb_agg(jsonb_build_object('id', item_id, 'sku', sku, 'name', name, 'status', status,
        'stock', stock, 'updated', update_time) order by name), '[]') from shopee_products),
    'tiktok_products', (select coalesce(jsonb_agg(jsonb_build_object('id', product_id, 'sku', sku, 'name', title, 'status', status,
        'stock', stock, 'price', case when coalesce(currency, 'IDR') = 'IDR' then price end, 'updated', update_time) order by title), '[]') from tiktok_products),
    'catalog_synced', (select greatest((select max(synced_at) from shopee_products), (select max(synced_at) from tiktok_products)))
  )
$$;

create or replace function public.dash_shopee_ads_hourly(p_date date default null)
returns jsonb language sql stable security definer set search_path = public as $$
  with d as (
    select coalesce(p_date, (select max(item_key)::date from affiliate_api_data where api = 'shopee.ads_cpc_hourly')) d
  ),
  shop as (
    select distinct on ((x->>'hour')::int) x from affiliate_api_data a, d, jsonb_array_elements(a.payload->'list') x
    where a.api = 'shopee.ads_cpc_hourly' and a.item_key = d.d::text order by (x->>'hour')::int, a.fetched_at desc
  ),
  ads as (
    select distinct on (c->>'campaign_id', (m->>'hour')::int) c->>'campaign_id' campaign_id, c->>'ad_name' ad_name, c->>'ad_type' ad_type, m
    from affiliate_api_data a, d, jsonb_array_elements(a.payload->'campaign_list') c, jsonb_array_elements(c->'metrics_list') m
    where a.api = 'shopee.ads_product_hourly' and split_part(a.item_key, ':', 1) = d.d::text
    order by c->>'campaign_id', (m->>'hour')::int, a.fetched_at desc
  )
  select jsonb_build_object(
    'date', (select d from d),
    'dates', (select coalesce(jsonb_agg(k order by k desc), '[]') from (
      select distinct item_key k from affiliate_api_data where api = 'shopee.ads_cpc_hourly' order by 1 desc limit 31) z),
    'hours', (select coalesce(jsonb_agg(jsonb_build_object(
        'hour', (x->>'hour')::int, 'expense', (x->>'expense')::numeric, 'impressions', (x->>'impression')::numeric,
        'clicks', (x->>'clicks')::numeric, 'ctr', (x->>'ctr')::numeric, 'direct_gmv', (x->>'direct_gmv')::numeric,
        'broad_gmv', (x->>'broad_gmv')::numeric, 'direct_orders', (x->>'direct_order')::numeric, 'broad_orders', (x->>'broad_order')::numeric,
        'direct_roas', (x->>'direct_roas')::numeric, 'broad_roas', (x->>'broad_roas')::numeric) order by (x->>'hour')::int), '[]') from shop),
    'ads', (select coalesce(jsonb_agg(r order by r.expense desc nulls last), '[]') from (
      select campaign_id, max(ad_name) ad_name, max(ad_type) ad_type, sum((m->>'expense')::numeric) expense,
        sum((m->>'impression')::numeric) impressions, sum((m->>'clicks')::numeric) clicks,
        sum((m->>'direct_gmv')::numeric) direct_gmv, sum((m->>'broad_gmv')::numeric) broad_gmv,
        sum((m->>'direct_order')::numeric) direct_orders, sum((m->>'broad_order')::numeric) broad_orders,
        (array_agg((m->>'hour')::int order by (m->>'expense')::numeric desc))[1] peak_hour
      from ads group by campaign_id having sum((m->>'expense')::numeric) > 0 or sum((m->>'broad_gmv')::numeric) > 0) r)
  )
$$;

create or replace function public.dash_video_products()
returns jsonb language sql stable security definer set search_path = public as $$
  with v as (
    select distinct on (item_key) item_key, payload, fetched_at from affiliate_api_data where api = 'tt.video_products'
    order by item_key, fetched_at desc
  )
  select jsonb_build_object(
    'rows', (select coalesce(jsonb_agg(r order by r.units_sold desc nulls last), '[]') from (
      select v.item_key video_id, v.payload->'video'->>'title' title, v.payload->'video'->>'username' username,
        (v.payload->'video'->>'views')::bigint views,
        case when v.payload->'video'->'gmv'->>'currency' = 'IDR' then (v.payload->'video'->'gmv'->>'amount')::numeric end video_gmv,
        p->>'name' product, (p->>'units_sold')::int units_sold, (p->>'customers')::int customers,
        (p->>'product_clicks')::int clicks, (p->>'ctr')::numeric ctr,
        case when p->'gmv'->>'currency' = 'IDR' then (p->'gmv'->>'amount')::numeric end product_gmv
      from v, jsonb_array_elements(coalesce(v.payload->'products', '[]')) p) r),
    'fetched_at', (select max(fetched_at) from v)
  )
$$;

revoke all on function public.dash_logistik_katalog() from public, anon, authenticated;
revoke all on function public.dash_shopee_ads_hourly(date) from public, anon, authenticated;
revoke all on function public.dash_video_products() from public, anon, authenticated;
