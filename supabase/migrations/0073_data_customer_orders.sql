-- API data untuk CDP / Customer 360° (scope buyers:read): pesanan per invoice + item SKU & qty + data pembeli.
-- Nama/No. HP bisa tersamar (*) dari marketplace; penandanya ikut dikirim (name_masked, phone_masked).
create or replace function public.data_customer_orders(
  p_from date, p_to date, p_platform text default null, p_connection uuid default null,
  p_limit int default 200, p_offset int default 0
) returns jsonb language sql stable security definer set search_path = public as $$
  with o as (
    select * from shop_orders
    where order_date between p_from and p_to
      and platform in ('shopee', 'tiktok_shop')
      and (p_platform is null or platform = p_platform)
      and (p_connection is null or connection_id = p_connection)
  ), page as (
    select * from o order by created_at desc nulls last, order_id limit least(greatest(p_limit, 1), 500) offset greatest(p_offset, 0)
  )
  select jsonb_build_object(
    'total', (select count(*) from o),
    'limit', least(greatest(p_limit, 1), 500), 'offset', greatest(p_offset, 0),
    'data', coalesce((select jsonb_agg(jsonb_build_object(
      'platform', p.platform, 'connection_id', p.connection_id, 'order_id', p.order_id,
      'order_date', p.order_date, 'created_at', p.created_at, 'paid_at', p.paid_at,
      'status', p.status, 'status_group', p.status_group, 'currency', p.currency,
      'gmv', p.gmv, 'buyer_paid', p.buyer_paid, 'cancel_amount', p.cancel_amount, 'refund_amount', p.refund_amount, 'units', p.units,
      'items', coalesce((select jsonb_agg(jsonb_build_object(
          'seller_sku', i.seller_sku, 'platform_sku_id', i.platform_sku_id, 'product_id', i.product_id,
          'name', i.name, 'variation', i.variation, 'qty', i.qty, 'price', i.price, 'gmv', i.gmv,
          'cancelled_qty', i.cancelled_qty, 'returned_qty', i.returned_qty) order by i.item_key)
        from shop_order_items i where i.platform = p.platform and i.order_id = p.order_id), '[]'),
      'buyer', (select jsonb_build_object(
          'user_id', b.buyer_user_id, 'username', b.buyer_username,
          'name', b.recipient_name, 'phone', b.recipient_phone, 'name_masked', b.name_masked, 'phone_masked', b.phone_masked,
          'province', b.province, 'city', b.city, 'district', b.district, 'zipcode', b.zipcode)
        from order_buyer_details b where b.connection_id = p.connection_id and b.order_id = p.order_id limit 1)
    ) order by p.created_at desc nulls last, p.order_id) from page p), '[]')
  )
$$;
revoke all on function public.data_customer_orders(date, date, text, uuid, int, int) from public, anon, authenticated;
