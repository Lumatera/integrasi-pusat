create index if not exists video_metrics_daily_creator_idx on public.video_metrics_daily (platform, lower(creator_username), date);
create index if not exists kol_affiliate_orders_creator_id_idx on public.kol_affiliate_orders (platform, creator_id);

-- KOL: sumber penjualan, tren, affiliate naik daun, daftar & detail affiliate, video toko TikTok (brand vs affiliate).

-- Kelompok sumber penjualan affiliate
create or replace function public.kol_source_group(p_platform text, p_channel text) returns text language sql immutable as $$
  select case
    when p_platform = 'tiktok_shop' then case upper(coalesce(p_channel, '')) when 'VIDEO' then 'Video' when 'LIVE' then 'Live' when 'LINKSHARE' then 'Link share' when 'SHOP' then 'Showcase' else 'Lainnya' end
    else case
      when p_channel ilike 'shopeevideo%' then 'Video'
      when p_channel ilike 'shopeelive%' then 'Live'
      when p_channel in ('Facebook', 'Instagram', 'TikTok', 'Twitter', 'WhatsApp', 'Telegram', 'Threads', 'YouTube', 'Pinterest', 'Line', 'Line Webtoon') then 'Media sosial'
      when p_channel in ('Websites', 'Google Search', 'EdgeBrowser', 'Gmail') then 'Link share'
      else 'Lainnya' end
  end
$$;

create or replace function public.dash_kol_trend(p_from date, p_to date, p_platform text default 'all')
returns jsonb language sql stable security definer set search_path = public as $$
  with prm as (select p_from f, p_to t, p_from - (p_to - p_from + 1) pf),
  b as materialized (
    select k.platform, coalesce(k.creator_username, k.creator_id) creator, max(k.creator_name) over (partition by k.platform, coalesce(k.creator_username, k.creator_id)) creator_name,
      k.order_date, k.order_id, k.gmv, k.commission, kol_source_group(k.platform, k.channel) src,
      case when k.order_date >= (select f from prm) then 'cur' else 'prev' end per
    from kol_affiliate_orders k, prm where k.order_date between prm.pf and prm.t and (p_platform = 'all' or k.platform = p_platform)
  ),
  c as (
    select platform, creator, max(creator_name) creator_name,
      sum(gmv) filter (where per = 'cur') gmv, sum(gmv) filter (where per = 'prev') gmv_prev,
      count(distinct order_id) filter (where per = 'cur') orders, count(distinct order_id) filter (where per = 'prev') orders_prev
    from b group by 1, 2
  )
  select jsonb_build_object(
    'sources', (select coalesce(jsonb_agg(x order by x.gmv desc nulls last), '[]') from (
      select src, sum(gmv) filter (where per = 'cur') gmv, sum(gmv) filter (where per = 'prev') gmv_prev,
        count(distinct order_id) filter (where per = 'cur') orders, count(distinct creator) filter (where per = 'cur') creators
      from b group by 1) x),
    'sources_by_platform', (select coalesce(jsonb_agg(x), '[]') from (
      select platform, src, sum(gmv) gmv, count(distinct order_id) orders from b where per = 'cur' group by 1, 2) x),
    'daily', (select coalesce(jsonb_agg(x order by x.date), '[]') from (
      select order_date date,
        sum(gmv) filter (where src = 'Video') "Video", sum(gmv) filter (where src = 'Live') "Live", sum(gmv) filter (where src = 'Link share') "Link share",
        sum(gmv) filter (where src = 'Showcase') "Showcase", sum(gmv) filter (where src = 'Media sosial') "Media sosial", sum(gmv) filter (where src = 'Lainnya') "Lainnya",
        sum(gmv) total
      from b where per = 'cur' group by 1) x),
    -- Naik daun: GMV periode ini minimal Rp1 jt dan naik paling besar dibanding periode sebelumnya (termasuk kreator baru)
    'rising', (select coalesce(jsonb_agg(x), '[]') from (
      select platform, creator, creator_name, gmv, gmv_prev, orders, orders_prev, gmv - coalesce(gmv_prev, 0) delta,
        case when coalesce(gmv_prev, 0) > 0 then (gmv - gmv_prev) / gmv_prev end growth, coalesce(gmv_prev, 0) = 0 is_new
      from c where coalesce(gmv, 0) >= 1000000 and gmv > coalesce(gmv_prev, 0)
      order by gmv - coalesce(gmv_prev, 0) desc limit 50) x)
  )
$$;
revoke all on function public.dash_kol_trend(date, date, text) from public, anon, authenticated;

create or replace function public.dash_kol_affiliates(p_from date, p_to date, p_platform text default 'all')
returns jsonb language sql stable security definer set search_path = public as $$
  with prm as (select p_from f, p_to t, p_from - (p_to - p_from + 1) pf),
  b as (
    select k.platform, coalesce(k.creator_username, k.creator_id) creator, k.creator_name, k.order_date, k.order_id, k.qty, k.gmv, k.commission,
      kol_source_group(k.platform, k.channel) src, k.order_date >= (select f from prm) cur
    from kol_affiliate_orders k, prm where k.order_date between prm.pf and prm.t and (p_platform = 'all' or k.platform = p_platform)
  ),
  c as (
    select platform, creator, max(creator_name) creator_name,
      count(distinct order_id) filter (where cur) orders, sum(qty) filter (where cur) units, sum(gmv) filter (where cur) gmv,
      sum(commission) filter (where cur) commission, sum(gmv) filter (where not cur) gmv_prev, max(order_date) filter (where cur) last_order
    from b group by 1, 2
  ),
  main_src as (
    select distinct on (platform, creator) platform, creator, src from (select platform, creator, src, sum(gmv) g from b where cur group by 1, 2, 3) s
    order by platform, creator, g desc nulls last
  )
  select coalesce(jsonb_agg(x order by x.gmv desc nulls last), '[]') from (
    select c.*, m.src main_source, case when coalesce(c.gmv_prev, 0) > 0 then (c.gmv - c.gmv_prev) / c.gmv_prev end growth,
      exists (select 1 from kol_crm_social s where s.creator_key = lower(c.creator) and (case s.platform when 'tiktok' then 'tiktok_shop' else s.platform end) = c.platform) in_crm
    from c left join main_src m on m.platform = c.platform and m.creator = c.creator
    where c.gmv > 0 order by c.gmv desc limit 500) x
$$;
revoke all on function public.dash_kol_affiliates(date, date, text) from public, anon, authenticated;

create or replace function public.dash_kol_affiliate_detail(p_platform text, p_creator text, p_from date, p_to date)
returns jsonb language sql stable security definer set search_path = public as $$
  with prm as (select p_from f, p_to t, p_from - (p_to - p_from + 1) pf),
  allk as (select * from kol_affiliate_orders k where k.platform = p_platform and (k.creator_username = p_creator or (k.creator_username is null and k.creator_id = p_creator))),
  b as (select k.*, kol_source_group(k.platform, k.channel) src, k.order_date >= (select f from prm) cur from allk k, prm where k.order_date between prm.pf and prm.t)
  select jsonb_build_object(
    'profile', (select jsonb_build_object('creator', p_creator, 'platform', p_platform, 'name', max(creator_name), 'first_order', min(order_date), 'last_order', max(order_date),
        'lifetime_gmv', sum(gmv), 'lifetime_orders', count(distinct order_id), 'lifetime_commission', sum(commission)) from allk),
    'cur', (select jsonb_build_object('gmv', sum(gmv), 'orders', count(distinct order_id), 'units', sum(qty), 'commission', sum(commission), 'refund', sum(refund_amount)) from b where cur),
    'prev', (select jsonb_build_object('gmv', sum(gmv), 'orders', count(distinct order_id), 'units', sum(qty), 'commission', sum(commission), 'refund', sum(refund_amount)) from b where not cur),
    'daily', (select coalesce(jsonb_agg(x order by x.date), '[]') from (select order_date date, sum(gmv) gmv, sum(commission) commission, count(distinct order_id) orders from b where cur group by 1) x),
    'monthly', (select coalesce(jsonb_agg(x order by x.month), '[]') from (select to_char(order_date, 'YYYY-MM') as month, sum(gmv) gmv, count(distinct order_id) orders from allk where order_date >= p_to - 365 group by 1) x),
    'sources', (select coalesce(jsonb_agg(x order by x.gmv desc nulls last), '[]') from (select src, channel, sum(gmv) gmv, count(distinct order_id) orders from b where cur group by 1, 2) x),
    'products', (select coalesce(jsonb_agg(x order by x.gmv desc nulls last), '[]') from (select seller_sku, sum(qty) units, sum(gmv) gmv, count(distinct order_id) orders from b where cur group by 1 order by 3 desc nulls last limit 30) x),
    'videos', (select coalesce(jsonb_agg(x order by x.gmv desc nulls last), '[]') from (
      select v.video_id, max(v.title) title, min(v.post_time) post_time, sum(v.views) views, sum(v.likes) likes, sum(v.gmv) gmv, sum(v.items_sold) items_sold
      from video_metrics_daily v, prm where v.platform = p_platform and lower(v.creator_username) = lower(p_creator) and v.date between prm.f and prm.t
      group by 1 order by 6 desc nulls last limit 50) x),
    'lives', (select coalesce(jsonb_agg(x order by x.start_time desc), '[]') from (
      select s.platform, s.title, s.start_time, s.duration_min, s.gmv, s.orders, s.viewers, s.views from live_sessions s, prm
      where s.host_type = 'affiliate' and s.platform = p_platform and lower(s.host) = lower(p_creator) and s.session_date between prm.f and prm.t limit 100) x),
    'crm', (select jsonb_build_object('kol_id', k.id, 'creator_code', k.creator_code, 'name', coalesce(k.stage_name, k.full_name), 'status', k.status, 'tier', k.tier,
        'followers', s.followers, 'next_action', k.next_action, 'next_action_deadline', k.next_action_deadline)
      from kol_crm_social s join kol_crm_kols k on k.id = s.kol_id
      where s.creator_key = lower(p_creator) and (case s.platform when 'tiktok' then 'tiktok_shop' else s.platform end) = p_platform limit 1)
  )
$$;
revoke all on function public.dash_kol_affiliate_detail(text, text, date, date) from public, anon, authenticated;

-- Video toko TikTok: brand (akun toko) vs affiliate, masing-masing dengan 200 video teratas
create or replace function public.dash_kol_video(p_from date, p_to date)
returns jsonb language sql stable security definer set search_path = public as $$
  with prm as (select p_from f, p_to t, p_from - (p_to - p_from + 1) pf),
  base as materialized (
    select v.video_id, v.date, coalesce(v.author_type, 'affiliate') author_type, v.views, v.likes, v.comments, v.shares, v.product_clicks, v.items_sold, v.gmv,
      v.date >= (select f from prm) cur
    from video_metrics_daily v, prm where v.platform = 'tiktok_shop' and v.date between prm.pf and prm.t
  ),
  pv as materialized (
    select cur, author_type, video_id, sum(views) views, sum(likes) likes, sum(comments) comments, sum(shares) shares, sum(product_clicks) product_clicks,
      sum(items_sold) items_sold, sum(gmv) gmv, max(date) last_date from base group by 1, 2, 3
  ),
  ranked as (select *, row_number() over (partition by author_type order by gmv desc nulls last, views desc nulls last) rn from pv where cur)
  select jsonb_build_object(
    'summary', (select coalesce(jsonb_agg(x), '[]') from (
      select author_type, cur, count(*) videos, count(*) filter (where gmv > 0) videos_with_sales, sum(views) views, sum(gmv) gmv, sum(items_sold) items_sold,
        (sum(likes) + sum(comments) + sum(shares))::numeric / nullif(sum(views), 0) engagement_rate
      from pv group by 1, 2) x),
    'daily', (select coalesce(jsonb_agg(x order by x.date), '[]') from (
      select date, sum(gmv) filter (where author_type = 'brand') brand, sum(gmv) filter (where author_type <> 'brand') affiliate from base where cur group by 1) x),
    'top', (select coalesce(jsonb_agg(x), '[]') from (
      select r.author_type, r.video_id, m.title, m.creator_username, m.post_time, r.views, r.likes, r.comments, r.shares, r.product_clicks, r.items_sold, r.gmv,
        (r.likes + r.comments + r.shares)::numeric / nullif(r.views, 0) engagement_rate
      from ranked r left join video_metrics_daily m on m.platform = 'tiktok_shop' and m.video_id = r.video_id and m.date = r.last_date
      where r.rn <= 200) x)
  )
$$;
revoke all on function public.dash_kol_video(date, date) from public, anon, authenticated;
