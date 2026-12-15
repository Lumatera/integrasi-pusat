-- 0103: pesanan WhatsApp berstatus lunas tanpa tanggal.
--
-- shop_source_batch() mengisi created_at pesanan WA dari wa_orders.paid_at. Pesanan yang tergolong
-- 'paid' (mis. ORDER_IN_PROGRESS, ORDER, SHIPPING_REVIEW, created_from_dashboard) tetapi tanpa paid_at
-- jadi tidak punya tanggal: tidak masuk laporan bertanggal dan tidak ikut pemetaan SKU
-- (shop_apply_mapping memfilter per tanggal). Per 15 Des 2026 ada 26 pesanan (Jun–Agu 2026, ~Rp2,07 jt).
--
-- Tanggal cadangan, urut prioritas: paid_at → raw.createdAt → stempel waktu 13 digit (ms) di akhir
-- order_id → raw.updatedAt. fetched_at TIDAK dipakai (itu waktu tarik data, bukan waktu pesanan).
-- Hanya untuk status kelompok 'paid': pesanan belum bayar/batal tetap tanpa tanggal supaya angka
-- pembatalan WA historis tidak berubah tiba-tiba (keputusan terpisah bila mau diubah).
-- GMV bruto tidak diubah; pesanan hanya mendapat tanggal.

create or replace function public.wa_order_time(p_paid_at timestamptz, p_raw jsonb, p_order_id text)
returns timestamptz
language sql
immutable
set search_path to 'public'
as $$
  select coalesce(
    p_paid_at,
    case when p_raw->>'createdAt' ~ '^\d{4}-\d{2}-\d{2}T' then (p_raw->>'createdAt')::timestamptz end,
    case when p_order_id ~ '-\d{13}$' then to_timestamp(substring(p_order_id from '(\d{13})$')::bigint / 1000.0) end,
    case when p_raw->>'updatedAt' ~ '^\d{4}-\d{2}-\d{2}T' then (p_raw->>'updatedAt')::timestamptz end
  )
$$;
revoke execute on function public.wa_order_time(timestamptz, jsonb, text) from public, anon, authenticated;

create or replace function public.shop_source_batch(p_platform text, p_from timestamp with time zone, p_to timestamp with time zone)
 returns table(connection_id uuid, order_id text, status text, created_at timestamp with time zone, paid_at timestamp with time zone, currency text, buyer_paid numeric, channel text, items jsonb, synced timestamp with time zone)
 language sql
 stable
 set search_path to 'public'
as $function$
  select o.connection_id, o.order_sn, o.status, o.create_time, o.pay_time, coalesce(o.currency,'IDR'), o.total, null::text,
    case when o.raw ? 'item_list' then (
      select jsonb_agg(jsonb_build_object(
        'key', coalesce(nullif(i->>'line_item_id','') || ':' || ord, (i->>'item_id') || ':' || (i->>'model_id') || ':' || ord),
        'product_id', i->>'item_id', 'sku_id', nullif(i->>'model_id','0'),
        'seller_sku', coalesce(nullif(i->>'model_sku',''), nullif(i->>'item_sku','')),
        'name', i->>'item_name', 'variation', i->>'model_name',
        'qty', coalesce((i->>'model_quantity_purchased')::numeric::int, 0),
        'price', coalesce((i->>'model_discounted_price')::numeric, 0),
        'original_price', (i->>'model_original_price')::numeric,
        'cancelled_qty', coalesce((i->>'cancelled_qty')::numeric::int, 0),
        'returned_qty', coalesce((i->>'returned_qty')::numeric::int, 0)))
      from jsonb_array_elements(o.raw->'item_list') with ordinality x(i, ord))
    else (select jsonb_agg(jsonb_build_object('key', ord::text, 'seller_sku', e->>'sku', 'name', e->>'name', 'variation', e->>'variation',
        'qty', coalesce((e->>'qty')::numeric::int,0), 'price', coalesce((e->>'price')::numeric,0), 'original_price', (e->>'original_price')::numeric))
      from jsonb_array_elements(case when jsonb_typeof(o.items) = 'array' then o.items else '[]' end) with ordinality x(e, ord)) end,
    o.synced_at
  from shopee_orders o where p_platform = 'shopee' and o.synced_at > p_from and o.synced_at <= p_to
  union all
  select o.connection_id, o.order_id, o.status, o.create_time, o.pay_time, coalesce(o.currency,'IDR'), o.total, o.order_channel,
    case when o.raw ? 'line_items' then (
      select jsonb_agg(jsonb_build_object(
        'key', i->>'id', 'product_id', i->>'product_id', 'sku_id', i->>'sku_id',
        'seller_sku', nullif(i->>'seller_sku',''), 'name', i->>'product_name', 'variation', i->>'sku_name',
        'qty', 1, 'price', coalesce((i->>'sale_price')::numeric, 0),
        'original_price', (i->>'original_price')::numeric,
        'cancelled_qty', case when i->>'display_status' = 'CANCELLED' then 1 else 0 end,
        'returned_qty', 0))
      from jsonb_array_elements(o.raw->'line_items') i)
    else (select jsonb_agg(jsonb_build_object('key', ord::text, 'seller_sku', e->>'sku', 'name', e->>'name', 'variation', e->>'variation',
        'qty', coalesce((e->>'qty')::numeric::int,0), 'price', coalesce((e->>'price')::numeric,0), 'original_price', (e->>'original_price')::numeric))
      from jsonb_array_elements(case when jsonb_typeof(o.items) = 'array' then o.items else '[]' end) with ordinality x(e, ord)) end,
    o.synced_at
  from tiktok_orders o where p_platform = 'tiktok_shop' and o.synced_at > p_from and o.synced_at <= p_to
  union all
  select o.connection_id, o.order_id, coalesce(o.payment_status, o.status),
    -- pesanan lunas tanpa paid_at: pakai tanggal cadangan (0103)
    case when shop_status_group('whatsapp', coalesce(o.payment_status, o.status)) = 'paid'
      then wa_order_time(o.paid_at, o.raw, o.order_id) else o.paid_at end,
    o.paid_at, coalesce(o.currency,'IDR'), o.total, o.source_label,
    (select jsonb_agg(jsonb_build_object('key', ord::text, 'seller_sku', e->>'sku', 'name', e->>'name',
        'qty', coalesce((e->>'qty')::numeric::int,0), 'price', coalesce((e->>'price')::numeric,0)))
      from jsonb_array_elements(case when jsonb_typeof(o.items) = 'array' then o.items else '[]' end) with ordinality x(e, ord)),
    o.fetched_at
  from wa_orders o where p_platform = 'whatsapp' and o.fetched_at > p_from and o.fetched_at <= p_to
$function$;

-- Isi sekali jalan untuk pesanan yang sudah ada.
with fix as (
  select o.order_id, wa_order_time(w.paid_at, w.raw, w.order_id) as ts
  from shop_orders o join wa_orders w on w.order_id = o.order_id
  where o.platform = 'whatsapp' and o.created_at is null and o.status_group = 'paid'
), upd as (
  update shop_orders o set created_at = f.ts, order_date = (f.ts at time zone 'Asia/Jakarta')::date
  from fix f where o.platform = 'whatsapp' and o.order_id = f.order_id and f.ts is not null
  returning o.order_id, o.order_date
)
update shop_order_items i set order_date = u.order_date
from upd u where i.platform = 'whatsapp' and i.order_id = u.order_id;
