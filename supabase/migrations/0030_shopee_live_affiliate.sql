-- Sesi live kreator affiliate Shopee → live_sessions (host_type 'affiliate'), tampil di tab KOL & Affiliate.
-- Sumber: sinkron harian AMS (affiliate_api_data api 'shopee.ams_day', contents channel LiveStreaming; period_type Day).
-- Penjualan & order per hari dijumlahkan per sesi (atribusi bisa berlanjut beberapa hari setelah live).
-- Views & likes dari Shopee bersifat kumulatif per sesi → diambil nilai terbesar. Shopee hanya mencatat sesi yang menghasilkan penjualan.
-- Tidak tersedia dari Shopee: durasi, penonton unik, puncak penonton (dibiarkan kosong).

create or replace function public.live_normalize_shopee_aff()
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  with e as (
    select a.connection_id, (a.payload->>'day')::date d, x
    from affiliate_api_data a, jsonb_array_elements(coalesce(a.payload->'contents', '[]')) x
    where a.api = 'shopee.ams_day' and x->>'channel' = 'LiveStreaming' and x->>'content_id' is not null
  ), s as (
    select x->>'content_id' sid, (array_agg(connection_id order by d desc))[1] connection_id,
      (array_agg(x->>'content_title' order by d desc))[1] title,
      (array_agg(coalesce(nullif(x->>'affiliate_username', ''), x->>'affiliate_name') order by d desc))[1] host,
      to_timestamp(max((x->>'post_time')::bigint)) start_time,
      sum(to_num(x->>'sales')) gmv, sum((x->>'orders')::numeric) orders, sum((x->>'items_sold')::numeric) items_sold,
      max((x->>'views')::numeric) views, max((x->>'likes')::numeric) likes, max((x->>'comments')::numeric) comments
    from e group by 1
  )
  insert into live_sessions (platform, connection_id, session_id, title, host, host_type, start_time, session_date,
    gmv, orders, items_sold, viewers, views, likes, comments, source_table, gmv_original, currency_original, fx_rate)
  select 'shopee', connection_id, sid, title, host, 'affiliate', start_time, (start_time at time zone 'Asia/Jakarta')::date,
    coalesce(gmv, 0), coalesce(orders, 0), coalesce(items_sold, 0), 0, coalesce(views, 0), likes, comments,
    'affiliate_api_data:shopee.ams_day', gmv, 'IDR', 1
  from s
  on conflict (platform, session_id) do update set title = excluded.title, host = excluded.host, host_type = excluded.host_type,
    start_time = excluded.start_time, session_date = excluded.session_date, gmv = excluded.gmv, orders = excluded.orders,
    items_sold = excluded.items_sold, views = excluded.views, likes = excluded.likes, comments = excluded.comments,
    gmv_original = excluded.gmv_original, normalized_at = now()
  where (live_sessions.gmv, live_sessions.orders, live_sessions.views, live_sessions.title, live_sessions.host)
    is distinct from (excluded.gmv, excluded.orders, excluded.views, excluded.title, excluded.host);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.live_normalize_shopee_aff() from public, anon, authenticated;

create or replace function public.live_normalize(p_since timestamptz default now() - interval '3 days')
returns jsonb language plpgsql security definer set search_path = public as $$
declare n1 int; n2 int; n3 int; run_id bigint;
begin
  insert into ops_sync_runs (source, module, job, mode) values ('normalize', 'live', 'normalize:live', 'restatement') returning id into run_id;
  insert into live_sessions (platform, connection_id, session_id, title, host, host_type, start_time, end_time, session_date, duration_min,
    gmv, orders, items_sold, viewers, views, peak_viewers, likes, comments, shares, new_followers, product_clicks, ctr, conversion_rate, avg_view_sec, source_table)
  select 'shopee', connection_id, session_id::text, title, null, 'toko', start_time, end_time, (start_time at time zone 'Asia/Jakarta')::date,
    extract(epoch from (end_time - start_time)) / 60,
    coalesce(sales_placed, gmv, 0), coalesce(orders_placed, orders, 0), coalesce(items_placed, 0),
    coalesce(viewers, 0), coalesce(views, 0), peak_ccu, likes, comments, shares, null, null, ctr,
    case when coalesce(viewers, 0) > 0 then coalesce(orders_placed, orders, 0)::numeric / viewers end,
    avg_viewing_duration, 'shopee_live_sessions'
  from shopee_live_sessions
  where coalesce(is_test, false) = false and synced_at >= p_since
  on conflict (platform, session_id) do update set title = excluded.title, start_time = excluded.start_time, end_time = excluded.end_time,
    session_date = excluded.session_date, duration_min = excluded.duration_min, gmv = excluded.gmv, orders = excluded.orders,
    items_sold = excluded.items_sold, viewers = excluded.viewers, views = excluded.views, peak_viewers = excluded.peak_viewers,
    likes = excluded.likes, comments = excluded.comments, shares = excluded.shares, ctr = excluded.ctr,
    conversion_rate = excluded.conversion_rate, avg_view_sec = excluded.avg_view_sec, normalized_at = now();
  get diagnostics n1 = row_count;

  insert into live_sessions (platform, connection_id, session_id, title, host, host_type, start_time, end_time, session_date, duration_min,
    gmv, orders, items_sold, viewers, views, peak_viewers, likes, comments, shares, new_followers, product_clicks, ctr, conversion_rate, avg_view_sec,
    source_table, gmv_original, currency_original, fx_rate)
  select 'tiktok_shop', t.connection_id, t.live_id::text, t.title, coalesce(t.creator_user_name, t.creator_nick_name),
    case when t.account_type ilike '%affiliate%' or t.author_type ilike '%affiliate%' then 'affiliate' else 'toko' end,
    t.start_time, t.end_time, (t.start_time at time zone 'Asia/Jakarta')::date, extract(epoch from (t.end_time - t.start_time)) / 60,
    round(coalesce(t.live_attributed_gmv, t.live_gmv, 0) * case when t.currency = 'USD' then fx.fx else 1 end),
    coalesce(t.live_attributed_orders, t.created_sku_orders, 0), coalesce(t.live_attributed_items_sold, t.products_sold, 0),
    coalesce(t.viewers, 0), coalesce(t.views, 0), t.pcu, t.likes, t.comments, t.shares, t.new_followers, t.product_clicks, t.ctr,
    case when coalesce(t.viewers, 0) > 0 then coalesce(t.live_attributed_orders, t.created_sku_orders, 0)::numeric / t.viewers end,
    t.avg_viewing_duration_per_viewer, 'tiktok_live_sessions',
    coalesce(t.live_attributed_gmv, t.live_gmv, 0), coalesce(t.currency, 'IDR'), case when t.currency = 'USD' then fx.fx else 1 end
  from tiktok_live_sessions t
  left join tiktok_live_fx() fx on fx.connection_id = t.connection_id and fx.d = (t.start_time at time zone 'Asia/Jakarta')::date
  where t.fetched_at >= p_since
    and (coalesce(t.currency, 'IDR') = 'IDR' or (t.currency = 'USD' and fx.fx is not null))
  on conflict (platform, session_id) do update set title = excluded.title, host = excluded.host, host_type = excluded.host_type,
    start_time = excluded.start_time, end_time = excluded.end_time, session_date = excluded.session_date, duration_min = excluded.duration_min,
    gmv = excluded.gmv, orders = excluded.orders, items_sold = excluded.items_sold, viewers = excluded.viewers, views = excluded.views,
    peak_viewers = excluded.peak_viewers, likes = excluded.likes, comments = excluded.comments, shares = excluded.shares,
    new_followers = excluded.new_followers, product_clicks = excluded.product_clicks, ctr = excluded.ctr,
    conversion_rate = excluded.conversion_rate, avg_view_sec = excluded.avg_view_sec,
    gmv_original = excluded.gmv_original, currency_original = excluded.currency_original, fx_rate = excluded.fx_rate, normalized_at = now();
  get diagnostics n2 = row_count;
  n3 := live_normalize_shopee_aff();
  update ops_sync_runs set finished_at = now(), status = 'success', rows_ok = n1 + n2 + n3,
    details = jsonb_build_object('shopee', n1, 'tiktok', n2, 'shopee_affiliate', n3) where id = run_id;
  return jsonb_build_object('shopee', n1, 'tiktok', n2, 'shopee_affiliate', n3);
end $$;
revoke all on function public.live_normalize(timestamptz) from public, anon, authenticated;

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
  ),
  lv as (
    -- Shopee tidak menyediakan penonton unik per sesi affiliate → kosong (bukan 0)
    select s.platform, s.session_id, s.title, s.host, s.start_time, s.session_date, s.duration_min, s.gmv, s.orders, s.items_sold,
      case when s.platform = 'shopee' then null else s.viewers end viewers, s.views, s.likes, s.peak_viewers, s.conversion_rate
    from live_sessions s, prm
    where s.host_type = 'affiliate' and s.session_date between prm.pf and prm.t and (p_platform = 'all' or s.platform = p_platform)
  ),
  lv_agg as (
    select case when session_date >= (select f from prm) then 'cur' else 'prev' end per, count(*) sessions,
      count(*) filter (where gmv > 0) sessions_with_sales, count(distinct host) creators, sum(gmv) gmv, sum(orders) orders,
      sum(viewers) viewers, sum(views) views, sum(duration_min) duration_min
    from lv group by 1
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
    'live_cur', (select to_jsonb(a) - 'per' from lv_agg a where per = 'cur'),
    'live_prev', (select to_jsonb(a) - 'per' from lv_agg a where per = 'prev'),
    'live_creators', (select coalesce(jsonb_agg(x), '[]') from (
      select platform, host, count(*) sessions, count(*) filter (where gmv > 0) sessions_with_sales, sum(gmv) gmv, sum(orders) orders,
        sum(viewers) viewers, sum(views) views, sum(duration_min) duration_min, max(start_time) last_live
      from lv, prm where session_date between prm.f and prm.t group by 1, 2 order by 5 desc nulls last, 3 desc limit 300) x),
    'live_sessions', (select coalesce(jsonb_agg(x), '[]') from (
      select platform, session_id, title, host, start_time, duration_min, gmv, orders, items_sold, viewers, views, likes, peak_viewers, conversion_rate
      from lv, prm where session_date between prm.f and prm.t order by gmv desc nulls last, viewers desc nulls last limit 300) x),
    'computed_at', (select max(normalized_at) from kol_affiliate_orders)
  )
$$;
revoke all on function public.dash_kol(date, date, text) from public, anon, authenticated;
