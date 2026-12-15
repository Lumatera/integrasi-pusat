-- Detail satu sesi live (halaman /live/sesi): data yang sudah tersimpan tapi belum tampil di mana pun.
--   TikTok : kurva per menit (tiktok_live_minutes), produk per sesi (tiktok_live_products),
--            ringkasan per jam & harian toko di tanggal sesi (tiktok_live_hourly, tiktok_live_daily)
--   Shopee : produk etalase (shopee_live_items) + metrik item terakhir (shopee_live_item_metric),
--            status pemantauan (shopee_live_watch), komentar (shopee_live_comments, 300 terbaru)
-- Hanya dibaca server (service role); data pribadi penonton disamarkan di aplikasi bila perlu.

create or replace function public.live_session_detail(p_platform text, p_session text)
returns jsonb language sql stable security definer set search_path = public as $$
  with s as (
    select * from live_sessions where platform = p_platform and session_id = p_session limit 1
  ),
  wib as (select (s.start_time at time zone 'Asia/Jakarta')::date d, s.connection_id c from s)
  select case when not exists (select 1 from s) then null else jsonb_build_object(
    'session', (select to_jsonb(s) - 'source_table' from s),
    'minutes', case when p_platform = 'tiktok_shop' then (
      select coalesce(jsonb_agg(jsonb_build_object(
        't', m.start_time, 'gmv', m.gmv, 'viewers', m.viewers, 'views', m.views, 'items_sold', m.items_sold,
        'customers', m.customers, 'product_clicks', m.product_clicks, 'comments', m.comments, 'likes', m.likes,
        'shares', m.shares, 'new_followers', m.new_followers, 'enter_room_rate', m.enter_room_rate) order by m.start_time), '[]')
      from tiktok_live_minutes m where m.live_id = p_session) else '[]'::jsonb end,
    'products', case when p_platform = 'tiktok_shop' then (
      select coalesce(jsonb_agg(jsonb_build_object(
        'product_id', p.product_id, 'name', p.product_name, 'gmv', p.direct_gmv, 'items_sold', p.items_sold,
        'customers', p.customers, 'orders', p.sku_orders, 'avg_price', p.avg_price, 'impressions', p.product_impressions,
        'clicks', p.product_clicks, 'ctr', p.ctr, 'add_to_cart', p.add_to_cart_count, 'ctor', p.sku_order_ctor,
        'payment_rate', p.payment_rate) order by p.direct_gmv desc nulls last), '[]')
      from tiktok_live_products p where p.live_id = p_session and coalesce(p.currency, 'IDR') = 'IDR')
    else (
      select coalesce(jsonb_agg(jsonb_build_object(
        'product_id', i.item_id, 'name', i.name, 'image_url', i.image_url, 'price', i.current_price,
        'original_price', i.original_price, 'commission_rate', i.commission_rate,
        'item_no', (i.payload->>'item_no')::int,
        'clicks', (m.payload->'metric'->>'item_clicks')::numeric, 'add_to_cart', (m.payload->'metric'->>'atc')::numeric,
        'items_sold', (m.payload->'metric'->>'sold_items')::numeric, 'metric_at', m.fetched_at)
        order by (m.payload->'metric'->>'sold_items')::numeric desc nulls last, (i.payload->>'item_no')::int nulls last), '[]')
      from shopee_live_items i
      left join lateral (
        select x.payload, x.fetched_at from shopee_live_item_metric x
        where x.session_id = i.session_id and x.item_id = i.item_id order by x.fetched_at desc limit 1) m on true
      where i.session_id = p_session and coalesce(i.currency, 'IDR') = 'IDR') end,
    'hourly', case when p_platform = 'tiktok_shop' then (
      select coalesce(jsonb_agg(jsonb_build_object(
        'hour', h.hour_index, 'gmv', h.gmv, 'live_gmv', h.live_attributed_gmv, 'orders', h.orders_count,
        'items_sold', h.items_sold, 'visitors', h.visitors, 'product_clicks', h.product_clicks) order by h.hour_index), '[]')
      from tiktok_live_hourly h, wib where h.connection_id = wib.c and h.stat_date = wib.d and coalesce(h.currency, 'IDR') = 'IDR')
    else '[]'::jsonb end,
    'daily', case when p_platform = 'tiktok_shop' then (
      select to_jsonb(dd) - 'raw' - 'connection_id' from tiktok_live_daily dd, wib
      where dd.connection_id = wib.c and dd.day = wib.d and coalesce(dd.currency, 'IDR') = 'IDR' limit 1)
    else null end,
    'watch', case when p_platform = 'shopee' then (
      select to_jsonb(w) - 'connection_id' from shopee_live_watch w where w.session_id = p_session limit 1) else null end,
    'comments', case when p_platform = 'shopee' then (
      select coalesce(jsonb_agg(c order by c.t desc), '[]') from (
        select coalesce(x.created_at, to_timestamp(case when (x.payload->>'timestamp')::numeric > 1e11 then (x.payload->>'timestamp')::numeric / 1000 else nullif(x.payload->>'timestamp', '')::numeric end)) t,
          x.payload->>'username' username, x.payload->>'content' content
        from shopee_live_comments x where x.session_id = p_session
        order by 1 desc nulls last limit 300) c)
    else '[]'::jsonb end,
    'comment_count', case when p_platform = 'shopee' then (select count(*) from shopee_live_comments where session_id = p_session) else null end
  ) end
$$;

revoke all on function public.live_session_detail(text, text) from public, anon, authenticated;
