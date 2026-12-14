-- Produk teratas ikut filter toko (?shop=<connection_id>), sama seperti KPI dan grafik dash_shop.
-- Signature lama (4 argumen) di-drop supaya panggilan bernama tidak ambigu; pemanggil lama
-- (dash_shop, alerts_evaluate) memakai 4 argumen posisi dan tetap jalan karena p_shop punya default.

drop function if exists public.shop_top_products(date, date, text, int);

create or replace function public.shop_top_products(
  p_from date, p_to date, p_platform text default null, p_limit int default 20, p_shop uuid default null
)
returns table(platform text, seller_sku text, name text, sku_type text, orders bigint, units bigint, gmv numeric, hpp_unit numeric)
language sql stable security definer set search_path = public
as $$
  select i.platform, coalesce(i.seller_sku, '-'), max(i.name), max(i.sku_type),
    count(distinct i.order_id), sum(i.qty - i.cancelled_qty)::bigint, sum(i.gmv - i.cancelled_qty * i.price),
    max(case when i.sku_type = 'single' then s.hpp when i.sku_type = 'bundle' then bv.hpp end)
  from shop_order_items i
  join shop_orders o on o.platform = i.platform and o.order_id = i.order_id and o.status_group in ('paid','returned')
    and (p_shop is null or o.connection_id = p_shop)
  left join sku_single s on i.sku_type = 'single' and s.id = i.sku_target_id
  left join sku_bundle_view bv on i.sku_type = 'bundle' and bv.id = i.sku_target_id
  where i.order_date between p_from and p_to and (p_platform is null or i.platform = p_platform)
  group by i.platform, coalesce(i.seller_sku, '-')
  order by 7 desc nulls last
  limit p_limit
$$;

revoke all on function public.shop_top_products(date, date, text, int, uuid) from public, anon, authenticated;
