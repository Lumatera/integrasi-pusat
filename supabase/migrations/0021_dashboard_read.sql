-- Fungsi baca dashboard: satu panggilan per halaman, semua agregasi di database.
-- Parameter: p_from/p_to (tanggal WIB, inklusif), p_platform ('all' / 'shopee' / 'tiktok_shop' / 'whatsapp'), p_shop (connection_id atau null).
-- Periode pembanding = periode dengan panjang sama tepat sebelum p_from.

create or replace function public.dash_overview(p_from date, p_to date, p_platform text default 'all')
returns jsonb language sql stable security definer set search_path = public as $$
  with prm as (select p_from f, p_to t, p_from - (p_to - p_from + 1) pf, p_from - 1 pt),
  base as (
    select o.* from mart_overview_daily o, prm
    where o.date between prm.pf and prm.t and (p_platform = 'all' or o.platform = p_platform)
  ),
  agg as (
    select case when date >= (select f from prm) then 'cur' else 'prev' end per,
      sum(gmv) gmv, sum(cancel_amount) cancel_amount, sum(refund_amount) refund_amount, sum(net_revenue) net_revenue,
      sum(orders) orders, sum(units) units, sum(ads_spend) ads_spend, sum(ads_revenue) ads_revenue, sum(live_gmv) live_gmv,
      sum(affiliate_gmv) affiliate_gmv, sum(video_views) video_views
    from base group by 1
  )
  select jsonb_build_object(
    'cur', (select to_jsonb(a) - 'per' from agg a where per = 'cur'),
    'prev', (select to_jsonb(a) - 'per' from agg a where per = 'prev'),
    'daily', (select coalesce(jsonb_agg(x order by x.date), '[]') from (
      select date, sum(gmv) gmv, sum(net_revenue) net_revenue, sum(cancel_amount) cancel_amount, sum(ads_spend) ads_spend,
        sum(ads_revenue) ads_revenue, sum(live_gmv) live_gmv, sum(affiliate_gmv) affiliate_gmv, sum(orders) orders
      from base, prm where date between prm.f and prm.t group by date) x),
    'by_platform', (select coalesce(jsonb_agg(x), '[]') from (
      select platform, sum(gmv) gmv, sum(net_revenue) net_revenue, sum(orders) orders, sum(ads_spend) ads_spend, sum(ads_revenue) ads_revenue
      from base, prm where date between prm.f and prm.t group by platform order by 2 desc) x),
    'health', (select coalesce(jsonb_object_agg(module, jsonb_build_object('score', score, 'date', date, 'components', components)), '{}')
      from (select distinct on (module) module, score, date, components from mart_health_score_daily
            where date <= p_to order by module, date desc) h),
    'alerts', (select coalesce(jsonb_agg(a order by a.created_at desc), '[]') from (
      select id, module, rule, severity, title, metric_value, created_at, link from ops_alerts where resolved_at is null order by created_at desc limit 8) a),
    'computed_at', (select max(computed_at) from mart_overview_daily)
  )
$$;

create or replace function public.dash_shop(p_from date, p_to date, p_platform text default 'all', p_shop uuid default null)
returns jsonb language sql stable security definer set search_path = public as $$
  with prm as (select p_from f, p_to t, p_from - (p_to - p_from + 1) pf, p_from - 1 pt),
  base as (
    select m.* from mart_shop_daily m, prm
    where m.date between prm.pf and prm.t and (p_platform = 'all' or m.platform = p_platform) and (p_shop is null or m.connection_id = p_shop)
  ),
  agg as (
    select case when date >= (select f from prm) then 'cur' else 'prev' end per,
      sum(orders) orders, sum(paid_orders) paid_orders, sum(cancelled_orders) cancelled_orders, sum(units) units, sum(gmv) gmv,
      sum(cancel_amount) cancel_amount, sum(refund_amount) refund_amount, sum(net_revenue) net_revenue, sum(hpp) hpp,
      sum(hpp_covered_revenue) hpp_covered_revenue, sum(unmapped_orders) unmapped_orders
    from base group by 1
  )
  select jsonb_build_object(
    'cur', (select to_jsonb(a) - 'per' from agg a where per = 'cur'),
    'prev', (select to_jsonb(a) - 'per' from agg a where per = 'prev'),
    'daily', (select coalesce(jsonb_agg(x order by x.date), '[]') from (
      select date, sum(gmv) gmv, sum(net_revenue) net_revenue, sum(cancel_amount) cancel_amount, sum(refund_amount) refund_amount,
        sum(orders) orders, sum(units) units
      from base, prm where date between prm.f and prm.t group by date) x),
    'by_platform', (select coalesce(jsonb_agg(x), '[]') from (
      select platform, sum(orders) orders, sum(gmv) gmv, sum(cancel_amount) cancel_amount, sum(refund_amount) refund_amount,
        sum(net_revenue) net_revenue, sum(hpp) hpp, sum(hpp_covered_revenue) hpp_covered_revenue, sum(unmapped_orders) unmapped_orders
      from base, prm where date between prm.f and prm.t group by platform order by 3 desc) x),
    'top_products', (select coalesce(jsonb_agg(tp), '[]') from shop_top_products(p_from, p_to, nullif(p_platform, 'all'), 25) tp),
    'computed_at', (select max(computed_at) from mart_shop_daily)
  )
$$;

create or replace function public.dash_live(p_from date, p_to date, p_platform text default 'all')
returns jsonb language sql stable security definer set search_path = public as $$
  with prm as (select p_from f, p_to t, p_from - (p_to - p_from + 1) pf, p_from - 1 pt),
  base as (
    select s.* from live_sessions s, prm
    where s.session_date between prm.pf and prm.t and (p_platform = 'all' or s.platform = p_platform)
  ),
  agg as (
    select case when session_date >= (select f from prm) then 'cur' else 'prev' end per, count(*) sessions, sum(gmv) gmv, sum(orders) orders,
      sum(viewers) viewers, sum(items_sold) items_sold, sum(duration_min) duration_min,
      sum(orders)::numeric / nullif(sum(viewers), 0) cvr
    from base group by 1
  )
  select jsonb_build_object(
    'cur', (select to_jsonb(a) - 'per' from agg a where per = 'cur'),
    'prev', (select to_jsonb(a) - 'per' from agg a where per = 'prev'),
    'daily', (select coalesce(jsonb_agg(x order by x.date), '[]') from (
      select session_date as date, sum(gmv) gmv, sum(orders) orders, sum(viewers) viewers, count(*) sessions
      from base, prm where session_date between prm.f and prm.t group by 1) x),
    'by_hour', (select coalesce(jsonb_agg(x order by x.hour), '[]') from (
      select extract(hour from start_time at time zone 'Asia/Jakarta')::int as hour, count(*) sessions, sum(gmv) gmv,
        sum(gmv) / count(*) gmv_per_session, sum(orders)::numeric / nullif(sum(viewers), 0) cvr
      from base, prm where session_date between prm.f and prm.t and start_time is not null group by 1) x),
    'sessions', (select coalesce(jsonb_agg(x), '[]') from (
      select platform, session_id, title, host, host_type, start_time, duration_min, gmv, orders, items_sold, viewers, peak_viewers,
        conversion_rate, likes, comments, shares
      from base, prm where session_date between prm.f and prm.t order by gmv desc limit 300) x),
    'computed_at', (select max(normalized_at) from live_sessions)
  )
$$;

create or replace function public.dash_video(p_from date, p_to date, p_platform text default 'all')
returns jsonb language sql stable security definer set search_path = public as $$
  with prm as (select p_from f, p_to t, p_from - (p_to - p_from + 1) pf, p_from - 1 pt),
  base as (
    select v.* from video_metrics_daily v, prm
    where v.date between prm.pf and prm.t and (p_platform = 'all' or v.platform = p_platform)
  ),
  agg as (
    select case when date >= (select f from prm) then 'cur' else 'prev' end per, count(distinct video_id) videos, sum(views) views,
      sum(likes) likes, sum(comments) comments, sum(shares) shares, sum(gmv) gmv, sum(items_sold) items_sold,
      (sum(likes) + sum(comments) + sum(shares))::numeric / nullif(sum(views), 0) engagement_rate
    from base group by 1
  )
  select jsonb_build_object(
    'cur', (select to_jsonb(a) - 'per' from agg a where per = 'cur'),
    'prev', (select to_jsonb(a) - 'per' from agg a where per = 'prev'),
    'daily', (select coalesce(jsonb_agg(x order by x.date), '[]') from (
      select date, sum(views) views, sum(gmv) gmv, count(distinct video_id) videos from base, prm where date between prm.f and prm.t group by 1) x),
    'by_author', (select coalesce(jsonb_agg(x), '[]') from (
      select platform, author_type, count(distinct video_id) videos, sum(views) views, sum(gmv) gmv, sum(items_sold) items_sold
      from base, prm where date between prm.f and prm.t group by 1, 2 order by 5 desc) x),
    'top', (select coalesce(jsonb_agg(x), '[]') from (
      select platform, video_id, max(title) title, max(creator_username) creator_username, max(author_type) author_type, min(post_time) post_time,
        sum(views) views, sum(likes) likes, sum(comments) comments, sum(shares) shares, sum(product_clicks) product_clicks,
        sum(items_sold) items_sold, sum(gmv) gmv,
        (sum(likes) + sum(comments) + sum(shares))::numeric / nullif(sum(views), 0) engagement_rate
      from base, prm where date between prm.f and prm.t group by 1, 2 order by sum(gmv) desc, sum(views) desc limit 300) x),
    'computed_at', (select max(normalized_at) from video_metrics_daily)
  )
$$;

create or replace function public.dash_kol(p_from date, p_to date, p_platform text default 'all')
returns jsonb language sql stable security definer set search_path = public as $$
  with prm as (select p_from f, p_to t, p_from - (p_to - p_from + 1) pf, p_from - 1 pt),
  base as (
    select k.* from kol_affiliate_orders k, prm
    where k.order_date between prm.pf and prm.t and (p_platform = 'all' or k.platform = p_platform)
  ),
  agg as (
    select case when order_date >= (select f from prm) then 'cur' else 'prev' end per, count(distinct order_id) orders,
      count(distinct coalesce(creator_username, creator_id)) creators, sum(gmv) gmv, sum(refund_amount) refund_amount, sum(commission) commission,
      sum(qty) units
    from base group by 1
  ),
  first_seen as (
    select platform, coalesce(creator_username, creator_id) creator, min(order_date) first_date
    from kol_affiliate_orders group by 1, 2
  ),
  shop_gmv as (
    select sum(gmv) gmv from mart_overview_daily, prm where date between prm.f and prm.t and (p_platform = 'all' or platform = p_platform)
  )
  select jsonb_build_object(
    'cur', (select to_jsonb(a) - 'per' from agg a where per = 'cur'),
    'prev', (select to_jsonb(a) - 'per' from agg a where per = 'prev'),
    'shop_gmv', (select gmv from shop_gmv),
    'daily', (select coalesce(jsonb_agg(x order by x.date), '[]') from (
      select order_date as date, sum(gmv) gmv, sum(commission) commission, count(distinct order_id) orders
      from base, prm where order_date between prm.f and prm.t group by 1) x),
    'by_channel', (select coalesce(jsonb_agg(x), '[]') from (
      select platform, coalesce(channel, '-') channel, count(distinct order_id) orders, sum(gmv) gmv, sum(commission) commission
      from base, prm where order_date between prm.f and prm.t group by 1, 2 order by 4 desc) x),
    'creators', (select coalesce(jsonb_agg(x), '[]') from (
      select b.platform, coalesce(b.creator_username, b.creator_id) creator, max(b.creator_name) creator_name,
        count(distinct b.order_id) orders, sum(b.qty) units, sum(b.gmv) gmv, sum(b.refund_amount) refund_amount, sum(b.commission) commission,
        sum(b.gmv) / nullif(sum(b.commission), 0) roi, min(fs.first_date) first_date, min(fs.first_date) >= p_from is_new
      from base b join prm on b.order_date between prm.f and prm.t
      left join first_seen fs on fs.platform = b.platform and fs.creator = coalesce(b.creator_username, b.creator_id)
      group by 1, 2 order by 6 desc limit 300) x),
    'new_vs_returning', (select coalesce(jsonb_agg(x), '[]') from (
      select case when fs.first_date >= p_from then 'baru' else 'lama' end kind, count(distinct coalesce(b.creator_username, b.creator_id)) creators,
        sum(b.gmv) gmv
      from base b join prm on b.order_date between prm.f and prm.t
      left join first_seen fs on fs.platform = b.platform and fs.creator = coalesce(b.creator_username, b.creator_id)
      group by 1) x),
    'computed_at', (select max(normalized_at) from kol_affiliate_orders)
  )
$$;

create or replace function public.dash_ads(p_from date, p_to date, p_platform text default 'all')
returns jsonb language sql stable security definer set search_path = public as $$
  with prm as (select p_from f, p_to t, p_from - (p_to - p_from + 1) pf, p_from - 1 pt),
  base as (
    select a.* from ads_campaign_daily a, prm
    where a.date between prm.pf and prm.t
      and (p_platform = 'all' or (p_platform = 'shopee' and a.platform = 'shopee_ads') or (p_platform = 'tiktok_shop' and a.platform = 'tiktok_ads'))
  ),
  -- Total: TikTok dari baris kampanye bila ada di hari itu, selain itu baris level akun. Shopee dari level toko.
  daily_tot as (
    select platform, date,
      case when platform = 'tiktok_ads' and bool_or(campaign_id <> '_account') then sum(spend) filter (where campaign_id <> '_account')
           else sum(spend) filter (where campaign_id = '_account') end spend,
      case when platform = 'tiktok_ads' and bool_or(campaign_id <> '_account') then sum(revenue) filter (where campaign_id <> '_account')
           else sum(revenue) filter (where campaign_id = '_account') end revenue,
      case when platform = 'tiktok_ads' and bool_or(campaign_id <> '_account') then sum(clicks) filter (where campaign_id <> '_account')
           else sum(clicks) filter (where campaign_id = '_account') end clicks,
      case when platform = 'tiktok_ads' and bool_or(campaign_id <> '_account') then sum(impressions) filter (where campaign_id <> '_account')
           else sum(impressions) filter (where campaign_id = '_account') end impressions,
      case when platform = 'tiktok_ads' and bool_or(campaign_id <> '_account') then sum(conversions) filter (where campaign_id <> '_account')
           else sum(conversions) filter (where campaign_id = '_account') end conversions
    from base group by 1, 2
  ),
  agg as (
    select case when date >= (select f from prm) then 'cur' else 'prev' end per, sum(spend) spend, sum(revenue) revenue, sum(clicks) clicks,
      sum(impressions) impressions, sum(conversions) conversions
    from daily_tot group by 1
  )
  select jsonb_build_object(
    'cur', (select to_jsonb(a) - 'per' from agg a where per = 'cur'),
    'prev', (select to_jsonb(a) - 'per' from agg a where per = 'prev'),
    'daily', (select coalesce(jsonb_agg(x order by x.date), '[]') from (
      select date, sum(spend) spend, sum(revenue) revenue from daily_tot, prm where date between prm.f and prm.t group by 1) x),
    'by_platform', (select coalesce(jsonb_agg(x), '[]') from (
      select platform, sum(spend) spend, sum(revenue) revenue, sum(clicks) clicks, sum(impressions) impressions
      from daily_tot, prm where date between prm.f and prm.t group by 1) x),
    'campaigns', (select coalesce(jsonb_agg(x), '[]') from (
      select platform, account_id, campaign_id, max(campaign_name) campaign_name, sum(spend) spend, sum(revenue) revenue,
        sum(revenue) / nullif(sum(spend), 0) roas, sum(clicks) clicks, sum(impressions) impressions,
        sum(clicks)::numeric / nullif(sum(impressions), 0) ctr, sum(spend) / nullif(sum(clicks), 0) cpc, sum(conversions) conversions,
        count(*) days
      from base, prm where date between prm.f and prm.t and (campaign_id <> '_account' or platform = 'shopee_ads')
      group by 1, 2, 3 having sum(spend) > 0 or sum(revenue) > 0 order by 5 desc limit 300) x),
    'computed_at', (select max(normalized_at) from ads_campaign_daily)
  )
$$;

create or replace function public.dash_health()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'connections', (select coalesce(jsonb_agg(x order by x.marketplace, x.label), '[]') from (
      select id, marketplace, label, environment, shop_id, status, last_error, token_expires_at, updated_at,
        case when status <> 'aktif' then 'not_connected'
             when token_expires_at is not null and token_expires_at < now() then 'needs_reauth' else 'connected' end health
      from marketplace_connections) x),
    'runs', (select coalesce(jsonb_agg(x order by x.started_at desc), '[]') from (
      select distinct on (module, job) id, module, job, source, mode, status, started_at, finished_at, rows_ok, rows_failed, error
      from ops_sync_runs order by module, job, started_at desc) x),
    'failed_runs', (select coalesce(jsonb_agg(x), '[]') from (
      select id, module, job, status, started_at, error from ops_sync_runs where status in ('failed','partial') order by started_at desc limit 50) x),
    'freshness', jsonb_build_object(
      'shop', (select max(source_synced_at) from shop_orders),
      'shop_order_date', (select max(order_date) from shop_orders),
      'live', (select max(start_time) from live_sessions),
      'ads', (select max(date) from ads_campaign_daily),
      'kol', (select max(order_date) from kol_affiliate_orders),
      'video', (select max(date) from video_metrics_daily),
      'mart', (select max(computed_at) from mart_overview_daily)),
    'source_errors', (select coalesce(jsonb_agg(x), '[]') from (
      select key, value, updated_at from sync_state where key ilike '%error%' or value ilike '%"error"%' order by updated_at desc nulls last limit 30) x),
    'unmapped', (select coalesce(jsonb_agg(x), '[]') from (
      select i.platform, coalesce(i.platform_sku_id, i.seller_sku) platform_sku_id, max(i.seller_sku) seller_sku, max(i.name) name,
        sum(i.qty) units, max(i.order_date) last_order_date
      from shop_order_items i
      left join sku_platform_mapping m on m.platform = i.platform and m.platform_sku_id = coalesce(i.platform_sku_id, i.seller_sku)
      where i.order_date >= current_date - 30 and m.platform_sku_id is null
      group by 1, 2 order by 5 desc limit 50) x)
  )
$$;

revoke all on function public.dash_overview(date, date, text) from public, anon, authenticated;
revoke all on function public.dash_shop(date, date, text, uuid) from public, anon, authenticated;
revoke all on function public.dash_live(date, date, text) from public, anon, authenticated;
revoke all on function public.dash_video(date, date, text) from public, anon, authenticated;
revoke all on function public.dash_kol(date, date, text) from public, anon, authenticated;
revoke all on function public.dash_ads(date, date, text) from public, anon, authenticated;
revoke all on function public.dash_health() from public, anon, authenticated;
