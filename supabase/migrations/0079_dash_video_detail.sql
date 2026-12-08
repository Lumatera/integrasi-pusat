-- Detail satu video: total & tren harian dalam rentang (video_metrics_daily, lewat primary key),
-- plus atribut dari data mentah TikTok hari terakhir (durasi, finish rate, produk, hashtag, GPM, GMV langsung/tidak langsung).
create or replace function public.dash_video_detail(p_platform text, p_video_id text, p_from date, p_to date)
returns jsonb language sql stable security definer set search_path = public as $$
  with d as materialized (
    select * from video_metrics_daily where platform = p_platform and video_id = p_video_id and date between p_from and p_to
  ),
  meta as (
    select title, creator_username, creator_name, author_type, post_time, date last_date, normalized_at
    from video_metrics_daily where platform = p_platform and video_id = p_video_id order by date desc limit 1
  ),
  life as (
    select min(date) first_date, max(date) last_date, count(*) days, sum(views) views, sum(gmv) gmv
    from video_metrics_daily where platform = p_platform and video_id = p_video_id
  ),
  raw as (
    -- hari terbaru yang tersedia dalam 7 hari sebelum tanggal data terakhir
    select v, a.payload->>'day' as day from meta m
    join marketplace_connections c on true
    join affiliate_api_data a on a.connection_id = c.id and a.api = 'tt.videos_daily'
      and a.item_key >= 'd' || (m.last_date - 7)::text and a.item_key < 'd' || m.last_date::text || ';'
    cross join lateral jsonb_array_elements(coalesce(a.payload->'videos', '[]')) v
    where p_platform = 'tiktok_shop' and v->>'id' = p_video_id
    order by a.item_key desc
    limit 1
  )
  select case when not exists (select 1 from meta) then null else jsonb_build_object(
    'meta', (select to_jsonb(m) from meta m),
    'lifetime', (select to_jsonb(l) from life l),
    'totals', (select jsonb_build_object('days', count(*), 'views', coalesce(sum(views), 0), 'likes', coalesce(sum(likes), 0),
        'comments', coalesce(sum(comments), 0), 'shares', coalesce(sum(shares), 0), 'new_followers', sum(new_followers),
        'product_impressions', sum(product_impressions), 'product_clicks', sum(product_clicks),
        'items_sold', coalesce(sum(items_sold), 0), 'sku_orders', coalesce(sum(sku_orders), 0), 'gmv', coalesce(sum(gmv), 0)) from d),
    'daily', (select coalesce(jsonb_agg(jsonb_build_object('date', date, 'views', views, 'likes', likes, 'comments', comments, 'shares', shares,
        'product_clicks', product_clicks, 'items_sold', items_sold, 'gmv', gmv) order by date), '[]') from d),
    'extra', (select jsonb_build_object(
        'duration_sec', (v->>'duration')::numeric, 'finish_rate', (v->>'video_finish_rate')::numeric,
        'ctr', (v->>'click_through_rate')::numeric, 'ctor', (v->>'ctor')::numeric,
        'gpm', to_num(v->'gpm'->>'amount'), 'attributed_gmv', to_num(v->'attributed_gmv'->>'amount'), 'indirect_gmv', to_num(v->'indirect_gmv'->>'amount'),
        'products', coalesce(v->'products', '[]'), 'hashtags', coalesce(v->'hash_tags', '[]'), 'advertisable', (v->>'advertisable')::boolean, 'day', day
      ) from raw)
  ) end
$$;
revoke all on function public.dash_video_detail(text, text, date, date) from public, anon, authenticated;
