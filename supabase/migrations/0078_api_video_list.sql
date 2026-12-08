-- API data v1: daftar video per video (GET /data/v1/video/videos), untuk konsumer seperti Dashboard Creative.
-- Sumber: video_metrics_daily (angka harian per video, bukan kumulatif). Total satu video = jumlah hari dalam rentang.
-- p_type: brand | affiliate | all. Video brand TikTok = akun toko (author_type 'brand').
-- p_granularity: 'total' (satu baris per video) | 'daily' (satu baris per video per hari).


create or replace function public.api_video_list(
  p_from date, p_to date,
  p_platform text default 'tiktok_shop', p_type text default 'brand', p_creator text default null,
  p_granularity text default 'total', p_sort text default 'gmv', p_limit int default 100, p_offset int default 0
) returns jsonb language sql stable security definer set search_path = public as $$
  with b as materialized (
    select v.* from video_metrics_daily v
    where v.date between p_from and p_to
      and (p_platform = 'all' or v.platform = p_platform)
      and (p_type = 'all' or v.author_type = p_type)
      and (p_creator is null or lower(v.creator_username) = lower(p_creator))
  ),
  agg as (
    select platform, video_id,
      case when p_granularity = 'daily' then date end as date,
      (array_agg(title order by date desc) filter (where title is not null))[1] title,
      (array_agg(creator_username order by date desc) filter (where creator_username is not null))[1] creator_username,
      (array_agg(creator_name order by date desc) filter (where creator_name is not null))[1] creator_name,
      max(author_type) author_type, min(post_time) post_time,
      min(date) first_date, max(date) last_date, count(*) days,
      sum(views) views, sum(likes) likes, sum(comments) comments, sum(shares) shares,
      sum(new_followers) new_followers, sum(product_impressions) product_impressions, sum(product_clicks) product_clicks,
      sum(items_sold) items_sold, sum(sku_orders) sku_orders, sum(gmv) gmv
    from b group by 1, 2, 3
  ),
  srt as (
    select a.*, count(*) over () total_rows from agg a
    order by
      case when p_granularity = 'daily' then a.date end desc nulls last,
      case p_sort when 'views' then a.views::numeric when 'post_time' then extract(epoch from a.post_time)::numeric
        when 'orders' then a.sku_orders::numeric else a.gmv end desc nulls last,
      a.video_id
    limit greatest(least(p_limit, 1000), 1) offset greatest(p_offset, 0)
  )
  select jsonb_build_object(
    'total', coalesce((select max(total_rows) from srt), (select count(*) from agg)),
    'totals', (select jsonb_build_object('videos', count(distinct (platform, video_id)), 'views', coalesce(sum(views), 0), 'likes', coalesce(sum(likes), 0),
        'comments', coalesce(sum(comments), 0), 'shares', coalesce(sum(shares), 0), 'items_sold', coalesce(sum(items_sold), 0),
        'sku_orders', coalesce(sum(sku_orders), 0), 'gmv', coalesce(sum(gmv), 0)) from b),
    'data', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'platform', platform, 'video_id', video_id, 'date', date, 'title', title,
        'creator_username', creator_username, 'creator_name', creator_name, 'author_type', author_type,
        'post_time', post_time, 'video_url', case when platform = 'tiktok_shop' and creator_username is not null
          then 'https://www.tiktok.com/@' || creator_username || '/video/' || video_id end,
        'first_date', case when p_granularity <> 'daily' then first_date end, 'last_date', case when p_granularity <> 'daily' then last_date end,
        'days', case when p_granularity <> 'daily' then days end,
        'views', views, 'likes', likes, 'comments', comments, 'shares', shares, 'new_followers', new_followers,
        'product_impressions', product_impressions, 'product_clicks', product_clicks,
        'ctr', case when product_impressions > 0 then round(product_clicks::numeric / product_impressions, 4) end,
        'items_sold', items_sold, 'sku_orders', sku_orders, 'gmv', gmv, 'currency', 'IDR'
      )) order by rn) from (select s.*, row_number() over () rn from srt s) x), '[]'::jsonb)
  )
$$;
revoke all on function public.api_video_list(date, date, text, text, text, text, text, int, int) from public, anon, authenticated;
