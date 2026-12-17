-- Counter `views` Shopee (get_item_base_info) tidak real-time: dalam 18 jam pertama (16–17 Des 2026)
-- tidak ada satu pun dari 269 produk yang views-nya berubah, padahal `sale` berubah.
-- Akibatnya page views per jam selalu 0 dan terbaca seolah traffic nol.
-- Mulai sekarang: jam di mana tidak ada produk yang counter views-nya bergerak → page_views NULL
-- (belum tersedia), bukan 0. Selisih per produk di view shopee_item_traffic_hourly tidak diubah.
create or replace function mp_traffic_hourly(p_from date, p_to date)
returns table(platform text, stat_date date, stat_hour int, visitors bigint, page_views bigint,
              impressions bigint, clicks bigint, orders bigint, gmv numeric)
language sql stable set search_path = public as $$
  with o as (
    select platform, (created_at at time zone 'Asia/Jakarta')::date d,
           extract(hour from created_at at time zone 'Asia/Jakarta')::int h,
           count(*) n, sum(gmv) g
    from shop_orders
    where created_at >= (p_from::timestamp at time zone 'Asia/Jakarta')
      and created_at < ((p_to + 1)::timestamp at time zone 'Asia/Jakarta')
      and platform in ('shopee', 'tiktok_shop')
    group by 1, 2, 3
  ), t as (
    select 'tiktok_shop'::text p, stat_date d, hour_index h, sum(visitors)::bigint v, null::bigint pv,
           sum(product_impressions)::bigint imp, sum(product_clicks)::bigint clk
    from tiktok_live_hourly where stat_date between p_from and p_to group by 2, 3
  ), s as (
    -- sum() = 0 berarti tidak ada counter yang bergerak (praktis mustahil bila data real-time) → NULL
    select 'shopee'::text p, stat_date d, stat_hour::int h, null::bigint v,
           nullif(sum(page_views), 0)::bigint pv, null::bigint imp, null::bigint clk
    from shopee_item_traffic_hourly where stat_date between p_from and p_to group by 2, 3
  ), tr as (select * from t union all select * from s)
  select coalesce(tr.p, o.platform), coalesce(tr.d, o.d), coalesce(tr.h, o.h),
         tr.v, tr.pv, tr.imp, tr.clk, coalesce(o.n, 0), coalesce(o.g, 0)
  from tr full join o on o.platform = tr.p and o.d = tr.d and o.h = tr.h
  order by 1, 2, 3;
$$;
revoke all on function mp_traffic_hourly(date, date) from anon, authenticated;
