-- Percepat halaman Health & Video.
create index if not exists shop_orders_synced_idx on public.shop_orders (source_synced_at desc);
create index if not exists shop_orders_order_date_idx on public.shop_orders (order_date desc);
create index if not exists ops_sync_runs_job_idx on public.ops_sync_runs (module, job, started_at desc);
create index if not exists ops_sync_runs_status_idx on public.ops_sync_runs (status, started_at desc);
create index if not exists live_sessions_start_idx on public.live_sessions (start_time desc);
create index if not exists mart_overview_computed_idx on public.mart_overview_daily (computed_at desc);
create index if not exists shop_order_items_date_idx on public.shop_order_items (order_date);

-- dash_video: ringkas per video sekali, lalu turunkan semua panel dari ringkasan itu (hasil sama dengan versi sebelumnya).
create or replace function public.dash_video(p_from date, p_to date, p_platform text default 'all')
returns jsonb language sql stable security definer set search_path = public as $$
  with prm as (select p_from f, p_to t, p_from - (p_to - p_from + 1) pf),
  base as materialized (
    select v.platform, v.video_id, v.date, v.title, v.creator_username, v.author_type, v.post_time, v.views, v.likes, v.comments, v.shares,
      v.product_clicks, v.items_sold, v.gmv, case when v.date >= (select f from prm) then 'cur' else 'prev' end per
    from video_metrics_daily v, prm
    where v.date between prm.pf and prm.t and (p_platform = 'all' or v.platform = p_platform)
  ),
  pv as materialized (
    select per, platform, video_id, max(title) title, max(creator_username) creator_username, max(author_type) author_type, min(post_time) post_time,
      sum(views) views, sum(likes) likes, sum(comments) comments, sum(shares) shares, sum(product_clicks) product_clicks, sum(items_sold) items_sold, sum(gmv) gmv
    from base group by 1, 2, 3
  ),
  agg as (
    select per, count(*) videos, sum(views) views, sum(likes) likes, sum(comments) comments, sum(shares) shares, sum(gmv) gmv, sum(items_sold) items_sold,
      (sum(likes) + sum(comments) + sum(shares))::numeric / nullif(sum(views), 0) engagement_rate
    from pv group by 1
  )
  select jsonb_build_object(
    'cur', (select to_jsonb(a) - 'per' from agg a where per = 'cur'),
    'prev', (select to_jsonb(a) - 'per' from agg a where per = 'prev'),
    'daily', (select coalesce(jsonb_agg(x order by x.date), '[]') from (
      select date, sum(views) views, sum(gmv) gmv, count(*) videos from base where per = 'cur' group by 1) x),
    'by_author', (select coalesce(jsonb_agg(x), '[]') from (
      select platform, author_type, count(*) videos, sum(views) views, sum(gmv) gmv, sum(items_sold) items_sold
      from pv where per = 'cur' group by 1, 2 order by 5 desc) x),
    'top', (select coalesce(jsonb_agg(x), '[]') from (
      select platform, video_id, title, creator_username, author_type, post_time, views, likes, comments, shares, product_clicks, items_sold, gmv,
        (likes + comments + shares)::numeric / nullif(views, 0) engagement_rate
      from pv where per = 'cur' order by gmv desc nulls last, views desc nulls last limit 300) x),
    'computed_at', (select max(normalized_at) from video_metrics_daily where date >= current_date - 3)
  )
$$;
revoke all on function public.dash_video(date, date, text) from public, anon, authenticated;
