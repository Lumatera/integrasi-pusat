-- Video: indeks per tanggal yang memuat semua angka (index-only scan), judul hanya diambil untuk 300 video teratas.
create index if not exists video_metrics_daily_date_cover on public.video_metrics_daily (date)
  include (platform, video_id, author_type, views, likes, comments, shares, product_clicks, items_sold, gmv);

create or replace function public.dash_video(p_from date, p_to date, p_platform text default 'all')
returns jsonb language sql stable security definer set search_path = public as $$
  with prm as (select p_from f, p_to t, p_from - (p_to - p_from + 1) pf),
  base as materialized (
    select v.platform, v.video_id, v.date, v.author_type, v.views, v.likes, v.comments, v.shares, v.product_clicks, v.items_sold, v.gmv,
      case when v.date >= (select f from prm) then 'cur' else 'prev' end per
    from video_metrics_daily v, prm
    where v.date between prm.pf and prm.t and (p_platform = 'all' or v.platform = p_platform)
  ),
  pv as materialized (
    select per, platform, video_id, max(author_type) author_type, sum(views) views, sum(likes) likes, sum(comments) comments, sum(shares) shares,
      sum(product_clicks) product_clicks, sum(items_sold) items_sold, sum(gmv) gmv, max(date) last_date
    from base group by 1, 2, 3
  ),
  agg as (
    select per, count(*) videos, sum(views) views, sum(likes) likes, sum(comments) comments, sum(shares) shares, sum(gmv) gmv, sum(items_sold) items_sold,
      (sum(likes) + sum(comments) + sum(shares))::numeric / nullif(sum(views), 0) engagement_rate
    from pv group by 1
  ),
  top as (select * from pv where per = 'cur' order by gmv desc nulls last, views desc nulls last limit 300)
  select jsonb_build_object(
    'cur', (select to_jsonb(a) - 'per' from agg a where per = 'cur'),
    'prev', (select to_jsonb(a) - 'per' from agg a where per = 'prev'),
    'daily', (select coalesce(jsonb_agg(x order by x.date), '[]') from (
      select date, sum(views) views, sum(gmv) gmv, count(*) videos from base where per = 'cur' group by 1) x),
    'by_author', (select coalesce(jsonb_agg(x), '[]') from (
      select platform, author_type, count(*) videos, sum(views) views, sum(gmv) gmv, sum(items_sold) items_sold
      from pv where per = 'cur' group by 1, 2 order by 5 desc) x),
    'top', (select coalesce(jsonb_agg(x order by x.gmv desc nulls last, x.views desc nulls last), '[]') from (
      select t.platform, t.video_id, m.title, m.creator_username, t.author_type, m.post_time, t.views, t.likes, t.comments, t.shares, t.product_clicks, t.items_sold, t.gmv,
        (t.likes + t.comments + t.shares)::numeric / nullif(t.views, 0) engagement_rate
      from top t left join video_metrics_daily m on m.platform = t.platform and m.video_id = t.video_id and m.date = t.last_date) x),
    'computed_at', (select max(normalized_at) from video_metrics_daily where date >= current_date - 3)
  )
$$;
revoke all on function public.dash_video(date, date, text) from public, anon, authenticated;
