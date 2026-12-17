-- 0132: perbaiki dua halaman yang gagal dimuat (audit tampilan 17 Des 2026).
--
-- 1) /kol/campaign: dash_affiliate_campaigns() error "cannot extract elements from a scalar".
--    Sebab: Shopee kadang mengirim `list: null` (contoh shopee.open_campaign_performance), lalu
--    jsonb_array_elements(null-json) gagal. Semua daftar sekarang lewat jsonb_arr() yang mengubah
--    nilai bukan-array menjadi '[]'. Angka tidak berubah: daftar null memang tidak punya baris.
-- 2) /live/misi: live_videos_host() kena statement timeout (~16 dtk). Planner memakai
--    video_metrics_daily_creator_idx (date di kolom ke-3) dan menyaring 175 rb baris. Index parsial
--    khusus video brand membuat pencarian per tanggal langsung.

create or replace function public.jsonb_arr(p jsonb)
returns jsonb language sql immutable parallel safe set search_path to 'public'
as $$ select case when jsonb_typeof(p) = 'array' then p else '[]'::jsonb end $$;

revoke all on function public.jsonb_arr(jsonb) from public, anon, authenticated;

create or replace function public.dash_affiliate_campaigns()
 returns jsonb
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  with latest as (
    select distinct on (api, item_key) api, item_key, payload, fetched_at
    from affiliate_api_data
    where api in ('tt.partner_campaign', 'tt.partner_campaign_products', 'shopee.targeted_campaigns',
      'shopee.targeted_campaign_performance', 'shopee.targeted_campaign_settings', 'shopee.open_campaign_added_products',
      'shopee.open_campaign_performance', 'shopee.managed_affiliates', 'shopee.recommended_affiliates')
    order by api, item_key, fetched_at desc
  ),
  tt as (
    select c.item_key id, c.payload->'campaign_detail' d, p.payload pp
    from latest c left join latest p on p.api = 'tt.partner_campaign_products' and p.item_key = c.item_key
    where c.api = 'tt.partner_campaign'
  ),
  sp_list as (
    select distinct on ((x->>'campaign_id')) x from latest l, jsonb_array_elements(jsonb_arr(l.payload->'campaign_list')) x
    where l.api = 'shopee.targeted_campaigns' order by (x->>'campaign_id'), l.fetched_at desc
  ),
  sp_perf as (
    select distinct on ((x->>'campaign_id')) x from latest l, jsonb_array_elements(jsonb_arr(l.payload->'list')) x
    where l.api = 'shopee.targeted_campaign_performance' order by (x->>'campaign_id'), l.fetched_at desc
  ),
  open_items as (
    select distinct on ((x->>'item_id')) x from latest l, jsonb_array_elements(jsonb_arr(l.payload->'item_list')) x
    where l.api = 'shopee.open_campaign_added_products' order by (x->>'item_id'), l.fetched_at desc
  ),
  open_perf as (
    select distinct on ((x->>'item_id')) x from latest l, jsonb_array_elements(jsonb_arr(l.payload->'list')) x
    where l.api = 'shopee.open_campaign_performance' order by (x->>'item_id'), l.fetched_at desc
  ),
  rec_day as (select max(split_part(item_key, ':', 1)) d from latest where api = 'shopee.recommended_affiliates'),
  affs as (
    select distinct on (l.api, (x->>'affiliate_id')) l.api, x
    from latest l, jsonb_array_elements(jsonb_arr(l.payload->'affiliate_list')) x
    where l.api = 'shopee.managed_affiliates'
       or (l.api = 'shopee.recommended_affiliates' and split_part(l.item_key, ':', 1) = (select d from rec_day))
    order by l.api, (x->>'affiliate_id'), l.fetched_at desc
  ),
  perf as (
    select distinct on (affiliate_id) * from shopee_affiliate_performance order by affiliate_id, end_date desc, fetched_at desc
  )
  select jsonb_build_object(
    'tt_campaigns', (select coalesce(jsonb_agg(r order by r.is_registered desc, r.start_time desc nulls last), '[]') from (
      select id campaign_id, d->>'campaign_name' name, d->>'type' type, d->>'status' status,
        (d->>'is_registered')::boolean is_registered, (d->>'commission_rate')::numeric / 10000 commission_rate,
        to_timestamp((d->>'start_time')::numeric / 1000) start_time, to_timestamp(nullif((d->>'end_time')::numeric, 0) / 1000) end_time,
        to_timestamp(nullif((d->>'registration_end_time')::numeric, 0) / 1000) registration_end,
        (pp->>'ongoing_num')::int ongoing_products, (pp->>'pending_num')::int pending_products, (pp->>'total_num')::int total_products
      from tt where d is not null) r),
    'sp_targeted', (select coalesce(jsonb_agg(r order by r.sales desc nulls last, r.start_time desc nulls last), '[]') from (
      select l.x->>'campaign_id' campaign_id, l.x->>'campaign_name' name, l.x->>'campaign_status' status, l.x->>'campaign_source' source,
        (l.x->>'min_rate')::numeric / 100 min_rate, (l.x->>'max_rate')::numeric / 100 max_rate,
        (l.x->>'item_count')::int items, (l.x->>'affiliate_count')::int affiliates,
        to_timestamp((l.x->>'period_start_time')::numeric) start_time,
        case when (l.x->>'period_end_time')::numeric < 32503000000 then to_timestamp((l.x->>'period_end_time')::numeric) end end_time,
        (p.x->>'sales')::numeric sales, (p.x->>'item_sold')::int items_sold, (p.x->>'est_commission')::numeric est_commission,
        (s.payload->>'budget_cost')::numeric budget_cost, nullif((s.payload->>'budget')::numeric, 0) budget
      from sp_list l
      left join sp_perf p on p.x->>'campaign_id' = l.x->>'campaign_id'
      left join latest s on s.api = 'shopee.targeted_campaign_settings' and s.item_key = l.x->>'campaign_id') r),
    'sp_open', (select coalesce(jsonb_agg(r order by r.sales desc nulls last), '[]') from (
      select coalesce(i.x->>'item_id', p.x->>'item_id') item_id, coalesce(i.x->>'item_name', p.x->>'item_name') name,
        i.x->>'campaign_status' status, (i.x->>'commission_rate')::numeric / 100 commission_rate,
        (p.x->>'sales')::numeric sales, (p.x->>'item_sold')::int items_sold, (p.x->>'affiliates')::int affiliates,
        (p.x->>'est_commission')::numeric est_commission
      from open_items i full join open_perf p on p.x->>'item_id' = i.x->>'item_id') r),
    'sp_affiliates', (select coalesce(jsonb_agg(r order by r.kind, r.gmv_max desc nulls last), '[]') from (
      select case when api = 'shopee.managed_affiliates' then 'dikelola' else 'rekomendasi' end kind,
        x->>'affiliate_id' affiliate_id, x->>'user_name' username,
        (x->'gmv_range'->>0)::numeric gmv_min, (x->'gmv_range'->>1)::numeric gmv_max,
        (x->'order_range'->>0)::int orders_min, (x->'order_range'->>1)::int orders_max, (x->>'total_click')::int clicks,
        (select max((m->>'follower_count')::bigint) from jsonb_array_elements(jsonb_arr(x->'social_medias')) m) followers,
        (select string_agg(m->>'platform', ', ') from jsonb_array_elements(jsonb_arr(x->'social_medias')) m) channels
      from affs) r),
    'sp_performance', (select coalesce(jsonb_agg(r order by r.sales desc nulls last), '[]') from (
      select affiliate_id, affiliate_name name, affiliate_username username, sales, items_sold, orders, clicks, est_commission,
        roi, total_buyers, new_buyers, start_date, end_date from perf) r),
    'fetched_at', (select max(fetched_at) from latest)
  )
$function$;

create index if not exists video_metrics_daily_brand_date
  on public.video_metrics_daily (date, platform, video_id) include (post_time)
  where author_type = 'brand';
