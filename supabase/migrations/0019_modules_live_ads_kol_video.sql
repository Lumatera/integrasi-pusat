-- Modul Live, Ads, KOL & Affiliate, Video: tabel ternormalisasi dari tabel per-endpoint (shopee_live_sessions, tiktok_live_sessions,
-- shopee_ads_daily, tiktok_ads_daily, affiliate_api_data). Upsert idempoten + history untuk angka yang berubah (restatement).

create index if not exists affiliate_api_data_api_fetched_idx on public.affiliate_api_data (api, fetched_at);

-- Angka aman dari JSON API: nilai seperti "-" atau "" menjadi null
create or replace function public.to_num(t text) returns numeric language sql immutable as $$
  select case when t ~ '^\s*-?[0-9]+(\.[0-9]+)?([eE][-+]?[0-9]+)?\s*$' then t::numeric end
$$;

-- ===== Live =====
create table if not exists public.live_sessions (
  platform text not null,
  connection_id uuid not null,
  session_id text not null,
  title text,
  host text,                    -- akun/creator yang live
  host_type text,               -- toko / affiliate
  start_time timestamptz,
  end_time timestamptz,
  session_date date,            -- WIB
  duration_min numeric,
  gmv numeric not null default 0,
  orders int not null default 0,
  items_sold int not null default 0,
  viewers bigint not null default 0,
  views bigint not null default 0,
  peak_viewers int,
  likes bigint, comments bigint, shares bigint,
  new_followers int,
  product_clicks bigint,
  ctr numeric,
  conversion_rate numeric,      -- order / viewers
  avg_view_sec numeric,
  source_table text not null,
  normalized_at timestamptz not null default now(),
  primary key (platform, session_id)
);
create index if not exists live_sessions_date_idx on public.live_sessions (session_date);

create table if not exists public.live_sessions_history (
  id bigserial primary key, platform text, session_id text, changed_at timestamptz default now(),
  old_gmv numeric, new_gmv numeric, old_orders int, new_orders int, old_viewers bigint, new_viewers bigint
);

create or replace function public.live_sessions_track() returns trigger language plpgsql as $$
begin
  if old.gmv is distinct from new.gmv or old.orders is distinct from new.orders or old.viewers is distinct from new.viewers then
    insert into public.live_sessions_history (platform, session_id, old_gmv, new_gmv, old_orders, new_orders, old_viewers, new_viewers)
    values (new.platform, new.session_id, old.gmv, new.gmv, old.orders, new.orders, old.viewers, new.viewers);
  end if;
  return new;
end $$;
create or replace trigger live_sessions_track_trg after update on public.live_sessions for each row execute function public.live_sessions_track();

create or replace function public.live_normalize(p_since timestamptz default now() - interval '3 days')
returns jsonb language plpgsql security definer set search_path = public as $$
declare n1 int; n2 int; run_id bigint;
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
    gmv, orders, items_sold, viewers, views, peak_viewers, likes, comments, shares, new_followers, product_clicks, ctr, conversion_rate, avg_view_sec, source_table)
  select 'tiktok_shop', connection_id, live_id::text, title, coalesce(creator_user_name, creator_nick_name),
    case when account_type ilike '%affiliate%' or author_type ilike '%affiliate%' then 'affiliate' else 'toko' end,
    start_time, end_time, (start_time at time zone 'Asia/Jakarta')::date, extract(epoch from (end_time - start_time)) / 60,
    coalesce(live_attributed_gmv, live_gmv, 0), coalesce(live_attributed_orders, created_sku_orders, 0), coalesce(live_attributed_items_sold, products_sold, 0),
    coalesce(viewers, 0), coalesce(views, 0), pcu, likes, comments, shares, new_followers, product_clicks, ctr,
    case when coalesce(viewers, 0) > 0 then coalesce(live_attributed_orders, created_sku_orders, 0)::numeric / viewers end,
    avg_viewing_duration_per_viewer, 'tiktok_live_sessions'
  from tiktok_live_sessions
  where fetched_at >= p_since and coalesce(currency, 'IDR') = 'IDR'
  on conflict (platform, session_id) do update set title = excluded.title, host = excluded.host, host_type = excluded.host_type,
    start_time = excluded.start_time, end_time = excluded.end_time, session_date = excluded.session_date, duration_min = excluded.duration_min,
    gmv = excluded.gmv, orders = excluded.orders, items_sold = excluded.items_sold, viewers = excluded.viewers, views = excluded.views,
    peak_viewers = excluded.peak_viewers, likes = excluded.likes, comments = excluded.comments, shares = excluded.shares,
    new_followers = excluded.new_followers, product_clicks = excluded.product_clicks, ctr = excluded.ctr,
    conversion_rate = excluded.conversion_rate, avg_view_sec = excluded.avg_view_sec, normalized_at = now();
  get diagnostics n2 = row_count;
  update ops_sync_runs set finished_at = now(), status = 'success', rows_ok = n1 + n2, details = jsonb_build_object('shopee', n1, 'tiktok', n2) where id = run_id;
  return jsonb_build_object('shopee', n1, 'tiktok', n2);
end $$;

-- ===== Ads =====
create table if not exists public.ads_campaign_daily (
  platform text not null,            -- shopee_ads / tiktok_ads
  account_id text not null,          -- connection / advertiser
  campaign_id text not null,         -- '_account' untuk agregat level akun
  date date not null,
  campaign_name text,
  spend numeric not null default 0,
  impressions bigint not null default 0,
  clicks bigint not null default 0,
  conversions numeric not null default 0,
  revenue numeric not null default 0,   -- omzet atribusi iklan
  source_endpoint text not null,
  normalized_at timestamptz not null default now(),
  primary key (platform, account_id, campaign_id, date)
);
create index if not exists ads_campaign_daily_date_idx on public.ads_campaign_daily (date);

create table if not exists public.ads_campaign_daily_history (
  id bigserial primary key, platform text, account_id text, campaign_id text, date date, changed_at timestamptz default now(),
  old_spend numeric, new_spend numeric, old_revenue numeric, new_revenue numeric
);
create or replace function public.ads_track() returns trigger language plpgsql as $$
begin
  if old.spend is distinct from new.spend or old.revenue is distinct from new.revenue then
    insert into public.ads_campaign_daily_history (platform, account_id, campaign_id, date, old_spend, new_spend, old_revenue, new_revenue)
    values (new.platform, new.account_id, new.campaign_id, new.date, old.spend, new.spend, old.revenue, new.revenue);
  end if;
  return new;
end $$;
create or replace trigger ads_track_trg after update on public.ads_campaign_daily for each row execute function public.ads_track();

create or replace function public.ads_normalize(p_since timestamptz default now() - interval '3 days')
returns jsonb language plpgsql security definer set search_path = public as $$
declare n1 int; n2 int; n3 int; run_id bigint;
begin
  insert into ops_sync_runs (source, module, job, mode) values ('normalize', 'ads', 'normalize:ads', 'restatement') returning id into run_id;
  -- Shopee Ads: level toko per hari
  insert into ads_campaign_daily (platform, account_id, campaign_id, date, campaign_name, spend, impressions, clicks, conversions, revenue, source_endpoint)
  select 'shopee_ads', connection_id::text, '_account', stat_date, 'Semua iklan toko', coalesce(expense, 0), coalesce(impression, 0), coalesce(clicks, 0),
    coalesce(broad_conversions, 0), coalesce(broad_gmv, 0), 'ads/get_all_cpc_ads_daily_performance (broad)'
  from shopee_ads_daily where synced_at >= p_since and coalesce(currency, 'IDR') = 'IDR'
  on conflict (platform, account_id, campaign_id, date) do update set spend = excluded.spend, impressions = excluded.impressions,
    clicks = excluded.clicks, conversions = excluded.conversions, revenue = excluded.revenue, normalized_at = now();
  get diagnostics n1 = row_count;

  -- TikTok Ads: level akun per hari (advertiser)
  insert into ads_campaign_daily (platform, account_id, campaign_id, date, campaign_name, spend, impressions, clicks, conversions, revenue, source_endpoint)
  select 'tiktok_ads', advertiser_id::text, '_account', stat_date, 'Semua kampanye', coalesce(spend, 0), coalesce(impressions, 0), coalesce(clicks, 0),
    coalesce(conversions, 0),
    coalesce(to_num(raw->'metrics'->>'gross_revenue'), to_num(raw->'metrics'->>'total_purchase_value'), onsite_gmv, 0),
    'report/integrated/get (AUCTION_ADVERTISER)'
  from tiktok_ads_daily where coalesce(currency, 'IDR') = 'IDR'
  on conflict (platform, account_id, campaign_id, date) do update set spend = excluded.spend, impressions = excluded.impressions,
    clicks = excluded.clicks, conversions = excluded.conversions, revenue = excluded.revenue, normalized_at = now();
  get diagnostics n2 = row_count;

  -- TikTok Ads: per kampanye per hari
  insert into ads_campaign_daily (platform, account_id, campaign_id, date, campaign_name, spend, impressions, clicks, conversions, revenue, source_endpoint)
  select distinct on (adv, cid, d) 'tiktok_ads', adv, cid, d, cname, spend, imp, clk, conv, rev, 'report/integrated/get (AUCTION_CAMPAIGN)'
  from (
    select coalesce(split_part(a.item_key, ':', case when a.item_key like 'w%' then 2 else 1 end), '') as adv,
      l->'dimensions'->>'campaign_id' as cid, (l->'dimensions'->>'stat_time_day')::date as d,
      coalesce(l->'metrics'->>'campaign_name', c.payload->>'campaign_name') as cname,
      coalesce(to_num(l->'metrics'->>'spend'), 0) spend, coalesce(to_num(l->'metrics'->>'impressions'), 0)::bigint imp,
      coalesce(to_num(l->'metrics'->>'clicks'), 0)::bigint clk, coalesce(to_num(l->'metrics'->>'conversion'), 0) conv,
      coalesce(to_num(l->'metrics'->>'gross_revenue'), to_num(l->'metrics'->>'total_purchase_value'),
        to_num(l->'metrics'->>'total_onsite_shopping_value'), 0) rev,
      a.fetched_at
    from affiliate_api_data a
    cross join lateral jsonb_array_elements(coalesce(a.payload->'list', '[]')) l
    left join affiliate_api_data c on c.api = 'tt_ads.campaigns' and c.item_key = l->'dimensions'->>'campaign_id'
    where a.api = 'tt_ads.campaign_daily' and a.fetched_at >= p_since
  ) x
  where cid is not null and d is not null
  order by adv, cid, d, fetched_at desc
  on conflict (platform, account_id, campaign_id, date) do update set campaign_name = coalesce(excluded.campaign_name, ads_campaign_daily.campaign_name),
    spend = excluded.spend, impressions = excluded.impressions, clicks = excluded.clicks, conversions = excluded.conversions,
    revenue = excluded.revenue, normalized_at = now();
  get diagnostics n3 = row_count;
  update ops_sync_runs set finished_at = now(), status = 'success', rows_ok = n1 + n2 + n3,
    details = jsonb_build_object('shopee', n1, 'tiktok_account', n2, 'tiktok_campaign', n3) where id = run_id;
  return jsonb_build_object('shopee', n1, 'tiktok_account', n2, 'tiktok_campaign', n3);
end $$;

-- ===== KOL & Affiliate =====
create table if not exists public.kol_affiliate_orders (
  platform text not null,           -- shopee / tiktok_shop
  order_id text not null,
  item_key text not null,
  creator_id text,
  creator_username text,
  creator_name text,
  channel text,                     -- channel / content type dari API
  content_id text,
  order_time timestamptz,
  order_date date,                  -- WIB
  order_status text,
  buyer_status text,
  seller_sku text,
  qty int not null default 0,
  gmv numeric not null default 0,   -- nilai pembelian atribusi affiliate
  refund_amount numeric not null default 0,
  commission numeric not null default 0,
  source_endpoint text not null,
  normalized_at timestamptz not null default now(),
  primary key (platform, order_id, item_key)
);
create index if not exists kol_affiliate_orders_date_idx on public.kol_affiliate_orders (order_date);
create index if not exists kol_affiliate_orders_creator_idx on public.kol_affiliate_orders (platform, creator_username);

create or replace function public.kol_normalize(p_since timestamptz default now() - interval '3 days')
returns jsonb language plpgsql security definer set search_path = public as $$
declare n1 int; n2 int; run_id bigint;
begin
  insert into ops_sync_runs (source, module, job, mode) values ('normalize', 'kol', 'normalize:kol', 'restatement') returning id into run_id;
  -- Shopee affiliate: get_conversion_report (list[].items[])
  insert into kol_affiliate_orders (platform, order_id, item_key, creator_id, creator_username, creator_name, channel, content_id, order_time, order_date,
    order_status, buyer_status, qty, gmv, refund_amount, commission, source_endpoint)
  select distinct on (o->>'order_sn', (i->>'item_id') || ':' || (i->>'model_id') || ':' || ord)
    'shopee', o->>'order_sn', (i->>'item_id') || ':' || (i->>'model_id') || ':' || ord, o->>'affiliate_id', o->>'affiliate_username', trim(o->>'affiliate_name'),
    o->>'channel', null, ((o->>'place_order_time') || '+07')::timestamptz, (o->>'place_order_time')::date,
    o->>'order_status', o->>'buyer_status', coalesce((i->>'qty')::numeric::int, 0),
    coalesce(to_num(i->>'purchase_value'), 0), coalesce(to_num(i->>'refund_amount'), 0),
    coalesce(to_num(i->>'item_brand_commission'), 0), 'affiliate/get_conversion_report'
  from affiliate_api_data a
  cross join lateral jsonb_array_elements(coalesce(a.payload->'list', '[]')) o
  cross join lateral jsonb_array_elements(coalesce(o->'items', '[]')) with ordinality x(i, ord)
  where a.api = 'shopee.conversion' and a.fetched_at >= p_since
  order by o->>'order_sn', (i->>'item_id') || ':' || (i->>'model_id') || ':' || ord, a.fetched_at desc
  on conflict (platform, order_id, item_key) do update set creator_username = excluded.creator_username, creator_name = excluded.creator_name,
    channel = excluded.channel, order_status = excluded.order_status, buyer_status = excluded.buyer_status, qty = excluded.qty,
    gmv = excluded.gmv, refund_amount = excluded.refund_amount, commission = excluded.commission, normalized_at = now();
  get diagnostics n1 = row_count;

  -- TikTok affiliate: affiliate_seller orders/search (orders[].skus[])
  insert into kol_affiliate_orders (platform, order_id, item_key, creator_id, creator_username, creator_name, channel, content_id, order_time, order_date,
    order_status, seller_sku, qty, gmv, refund_amount, commission, source_endpoint)
  select distinct on (o->>'id', (s->>'sku_id') || ':' || ord)
    'tiktok_shop', o->>'id', (s->>'sku_id') || ':' || ord, null, s->>'creator_username', s->>'creator_username',
    s->>'content_type', nullif(s->>'content_id',''), to_timestamp((o->>'create_time')::bigint),
    (to_timestamp((o->>'create_time')::bigint) at time zone 'Asia/Jakarta')::date,
    case when s->>'fully_return' = 'Yes' then 'RETURNED' else s->>'settlement_status' end, s->>'seller_sku',
    coalesce((s->>'quantity')::numeric::int, 0),
    coalesce(to_num(s->'price'->>'amount'), 0) * coalesce((s->>'quantity')::numeric, 1),
    case when s->>'fully_return' = 'Yes' then coalesce(to_num(s->'price'->>'amount'), 0) * coalesce((s->>'quantity')::numeric, 1) else 0 end,
    coalesce(to_num(s->'actual_paid_commission'->>'amount'), to_num(s->'estimated_paid_commission'->>'amount'), 0),
    'affiliate_seller/orders/search'
  from affiliate_api_data a
  cross join lateral jsonb_array_elements(coalesce(a.payload->'orders', '[]')) o
  cross join lateral jsonb_array_elements(coalesce(o->'skus', '[]')) with ordinality x(s, ord)
  where a.api = 'tt.affiliate_orders' and a.fetched_at >= p_since and coalesce(s->'price'->>'currency', 'IDR') = 'IDR'
  order by o->>'id', (s->>'sku_id') || ':' || ord, a.fetched_at desc
  on conflict (platform, order_id, item_key) do update set creator_username = excluded.creator_username, channel = excluded.channel,
    content_id = excluded.content_id, order_status = excluded.order_status, qty = excluded.qty, gmv = excluded.gmv,
    refund_amount = excluded.refund_amount, commission = excluded.commission, normalized_at = now();
  get diagnostics n2 = row_count;
  update ops_sync_runs set finished_at = now(), status = 'success', rows_ok = n1 + n2, details = jsonb_build_object('shopee', n1, 'tiktok', n2) where id = run_id;
  return jsonb_build_object('shopee', n1, 'tiktok', n2);
end $$;

-- ===== Video =====
create table if not exists public.video_metrics_daily (
  platform text not null,           -- tiktok_shop / shopee
  video_id text not null,
  date date not null,
  title text,
  creator_username text,
  creator_name text,
  author_type text,                 -- brand / affiliate
  post_time timestamptz,
  views bigint not null default 0,
  likes bigint not null default 0,
  comments bigint not null default 0,
  shares bigint not null default 0,
  new_followers int,
  product_impressions bigint,
  product_clicks bigint,
  items_sold int not null default 0,
  sku_orders int not null default 0,
  gmv numeric not null default 0,
  source_endpoint text not null,
  normalized_at timestamptz not null default now(),
  primary key (platform, video_id, date)
);
create index if not exists video_metrics_daily_date_idx on public.video_metrics_daily (date);

create or replace function public.video_normalize(p_since timestamptz default now() - interval '3 days')
returns jsonb language plpgsql security definer set search_path = public as $$
declare n1 int; n2 int; run_id bigint;
begin
  insert into ops_sync_runs (source, module, job, mode) values ('normalize', 'video', 'normalize:video', 'restatement') returning id into run_id;
  -- TikTok Shop Analytics: performa video per hari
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

  -- Shopee: konten video affiliate dari AMS harian (contents[] channel ShopeeVideo)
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
  update ops_sync_runs set finished_at = now(), status = 'success', rows_ok = n1 + n2, details = jsonb_build_object('tiktok', n1, 'shopee', n2) where id = run_id;
  return jsonb_build_object('tiktok', n1, 'shopee', n2);
end $$;

do $$ declare t text; begin
  foreach t in array array['live_sessions','live_sessions_history','ads_campaign_daily','ads_campaign_daily_history','kol_affiliate_orders','video_metrics_daily'] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

revoke all on function public.live_normalize(timestamptz) from public, anon, authenticated;
revoke all on function public.ads_normalize(timestamptz) from public, anon, authenticated;
revoke all on function public.kol_normalize(timestamptz) from public, anon, authenticated;
revoke all on function public.video_normalize(timestamptz) from public, anon, authenticated;
