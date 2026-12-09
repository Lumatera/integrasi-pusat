-- Shopee Video (app shopee_video, Go-Live 9 Des 2026): video BRAND toko Shopee kini tersedia dari API.
-- Edge function menyimpan detail + tren harian per video di affiliate_api_data (api 'shopee.video_detail', item_key = post_id).
-- Blok ketiga di bawah memasukkan tren harian itu ke video_metrics_daily sebagai platform 'shopee', author_type 'brand',
-- video_id = post_id. Dua blok lama tidak berubah.
create or replace function public.video_normalize(p_since timestamp with time zone default (now() - '3 days'::interval))
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare n1 int; n2 int; n3 int; run_id bigint;
begin
  insert into ops_sync_runs (source, module, job, mode) values ('normalize', 'video', 'normalize:video', 'restatement') returning id into run_id;
  insert into video_metrics_daily (platform, video_id, date, title, creator_username, creator_name, author_type, post_time, views, likes, comments, shares,
    new_followers, product_impressions, product_clicks, items_sold, sku_orders, gmv, source_endpoint)
  select distinct on (v->>'id', (a.payload->>'day')::date)
    'tiktok_shop', v->>'id', (a.payload->>'day')::date, v->>'title', coalesce(v->'creator'->>'user_name', v->>'username'), v->'creator'->>'nick_name',
    case when v->'creator'->>'author_type' ilike '%affiliate%' then 'affiliate' else 'brand' end,
    ((v->>'video_post_time') || '+07')::timestamptz,
    coalesce((v->>'views')::numeric, 0)::bigint, coalesce((v->>'likes')::numeric, 0)::bigint, coalesce((v->>'comments')::numeric, 0)::bigint,
    coalesce((v->>'shares')::numeric, 0)::bigint, (v->>'new_followers')::numeric::int, (v->>'product_impressions')::numeric::bigint,
    (v->>'product_clicks')::numeric::bigint, coalesce((v->>'items_sold')::numeric, 0)::int, coalesce((v->>'sku_orders')::numeric, 0)::int,
    coalesce(to_num(v->'gmv'->>'amount'), 0), 'analytics/shop_videos/performance (per hari)'
  from affiliate_api_data a
  cross join lateral jsonb_array_elements(coalesce(a.payload->'videos', '[]')) v
  where a.api = 'tt.videos_daily' and a.fetched_at >= p_since and a.payload ? 'day' and coalesce(v->'gmv'->>'currency', 'IDR') = 'IDR'
  order by v->>'id', (a.payload->>'day')::date, a.fetched_at desc
  on conflict (platform, video_id, date) do update set title = excluded.title, creator_username = excluded.creator_username,
    creator_name = excluded.creator_name, author_type = excluded.author_type, views = excluded.views, likes = excluded.likes,
    comments = excluded.comments, shares = excluded.shares, new_followers = excluded.new_followers,
    product_impressions = excluded.product_impressions, product_clicks = excluded.product_clicks, items_sold = excluded.items_sold,
    sku_orders = excluded.sku_orders, gmv = excluded.gmv, normalized_at = now();
  get diagnostics n1 = row_count;

  insert into video_metrics_daily (platform, video_id, date, title, creator_username, creator_name, author_type, post_time, views, likes, comments, shares,
    items_sold, sku_orders, gmv, source_endpoint)
  select distinct on (c->>'content_id', (a.payload->>'day')::date)
    'shopee', c->>'content_id', (a.payload->>'day')::date, c->>'content_title', c->>'affiliate_username', c->>'affiliate_name', 'affiliate',
    to_timestamp((c->>'post_time')::bigint), coalesce((c->>'views')::numeric, 0)::bigint, coalesce((c->>'likes')::numeric, 0)::bigint,
    coalesce((c->>'comments')::numeric, 0)::bigint, 0, coalesce((c->>'items_sold')::numeric, 0)::int, coalesce((c->>'orders')::numeric, 0)::int,
    coalesce(to_num(c->>'sales'), 0), 'ams/get_content_performance (ShopeeVideo, per hari)'
  from affiliate_api_data a
  cross join lateral jsonb_array_elements(coalesce(a.payload->'contents', '[]')) c
  where a.api = 'shopee.ams_day' and a.fetched_at >= p_since and c->>'channel' = 'ShopeeVideo'
  order by c->>'content_id', (a.payload->>'day')::date, a.fetched_at desc
  on conflict (platform, video_id, date) do update set title = excluded.title, views = excluded.views, likes = excluded.likes,
    comments = excluded.comments, items_sold = excluded.items_sold, sku_orders = excluded.sku_orders, gmv = excluded.gmv, normalized_at = now();
  get diagnostics n2 = row_count;

  -- Video brand toko Shopee: angka HARIAN per video dari v2.video.get_video_detail_metric_trend (disimpan edge function
  -- di affiliate_api_data api 'shopee.video_detail', payload.trend.{Views,Likes,...}: {epoch_ms tengah malam WIB: nilai}).
  -- Catatan: get_video_performance_list period_type=Day TIDAK dipakai, karena isinya video yang diposting pada tanggal itu.
  with base as (
    select distinct on (a.item_key) a.item_key as post_id, a.payload as p
    from affiliate_api_data a
    where a.api = 'shopee.video_detail' and a.fetched_at >= p_since
    order by a.item_key, a.fetched_at desc
  ), days as (
    select b.post_id, b.p, k, (to_timestamp(k::numeric / 1000) at time zone 'Asia/Jakarta')::date as d
    from base b cross join lateral jsonb_object_keys(case when jsonb_typeof(b.p->'trend'->'Views') = 'object' then b.p->'trend'->'Views' else '{}'::jsonb end) k
  )
  insert into video_metrics_daily (platform, video_id, date, title, creator_username, creator_name, author_type, post_time, views, likes, comments, shares,
    product_clicks, items_sold, sku_orders, gmv, source_endpoint)
  select 'shopee', x.post_id, x.d,
    coalesce(nullif(x.p->'performance'->'video_info'->>'caption', ''),
      'Video toko ' || to_char(to_timestamp((x.p->'performance'->'video_info'->>'post_time')::numeric / 1000) at time zone 'Asia/Jakarta', 'DD Mon YYYY HH24:MI')),
    'toko', 'Video toko Shopee', 'brand',
    to_timestamp((x.p->'performance'->'video_info'->>'post_time')::numeric / 1000),
    coalesce(to_num(x.p->'trend'->'Views'->>x.k), 0)::bigint, coalesce(to_num(x.p->'trend'->'Likes'->>x.k), 0)::bigint,
    coalesce(to_num(x.p->'trend'->'Comments'->>x.k), 0)::bigint, coalesce(to_num(x.p->'trend'->'Shares'->>x.k), 0)::bigint,
    to_num(x.p->'trend'->'ProductClicks'->>x.k)::bigint, coalesce(to_num(x.p->'trend'->'SoldItems'->>x.k), 0)::int,
    coalesce(to_num(x.p->'trend'->'PlacedOrders'->>x.k), 0)::int, coalesce(to_num(x.p->'trend'->'PlacedSales'->>x.k), 0),
    'video/get_video_detail_metric_trend (per hari)'
  from days x
  on conflict (platform, video_id, date) do update set title = excluded.title, post_time = excluded.post_time, views = excluded.views,
    likes = excluded.likes, comments = excluded.comments, shares = excluded.shares, product_clicks = excluded.product_clicks,
    items_sold = excluded.items_sold, sku_orders = excluded.sku_orders, gmv = excluded.gmv, normalized_at = now();
  get diagnostics n3 = row_count;

  update ops_sync_runs set finished_at = now(), status = 'success', rows_ok = n1 + n2 + n3,
    details = jsonb_build_object('tiktok', n1, 'shopee', n2, 'shopee_brand', n3) where id = run_id;
  return jsonb_build_object('tiktok', n1, 'shopee', n2, 'shopee_brand', n3);
end $function$;
