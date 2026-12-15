-- Lazada masuk jalur pesanan dashboard (shop_orders / shop_order_items → mart → Overview, Shop, SKU).
-- Sumber: lazada_orders (export Seller Center, satu baris = satu unit item; diisi user 14–15 Des 2026).
--   GMV      = unit_price (harga barang sebelum voucher, setara dasar GMV Shopee); paid_price → buyer_paid
--   status   = canceled → cancelled; Package Returned / returned / Lost by 3PL / Damaged by 3PL / Package scrapped → returned
--   SKU      = lazada_sku sebagai ID variasi platform (pemetaan per variasi), seller_sku untuk auto-map
--   koneksi  = UUID tetap (Lazada belum punya koneksi API); watermark = lazada_orders.inserted_at

-- 1) Status grup: tambahan khusus Lazada (platform lain tidak berubah)
create or replace function public.shop_status_group(p_platform text, p_status text)
returns text language sql immutable as $$
  select case
    when p_status is null then 'unpaid'
    when upper(p_status) in ('CANCELLED','CANCELED','FAILED','ERROR','IN_CANCEL') then 'cancelled'
    when upper(p_status) in ('UNPAID','PENDING','UNKNOWN','LEAD_BARU','HOT_LEAD','WAITING_PAYMENT','WAITING_CONFIRMATION') then 'unpaid'
    when upper(p_status) in ('TO_RETURN') then 'returned'
    when p_platform = 'lazada' and lower(p_status) in ('package returned','returned','lost by 3pl','damaged by 3pl','package scrapped') then 'returned'
    else 'paid' end
$$;

-- 2) Sumber batch: cabang Lazada (cabang lain sama persis dengan sebelumnya)
create or replace function public.shop_source_batch(p_platform text, p_from timestamptz, p_to timestamptz)
returns table(connection_id uuid, order_id text, status text, created_at timestamptz, paid_at timestamptz, currency text,
  buyer_paid numeric, channel text, items jsonb, synced timestamptz)
language sql stable set search_path to 'public' as $function$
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
    case when shop_status_group('whatsapp', coalesce(o.payment_status, o.status)) = 'paid'
      then wa_order_time(o.paid_at, o.raw, o.order_id) else o.paid_at end,
    o.paid_at, coalesce(o.currency,'IDR'), o.total, o.source_label,
    (select jsonb_agg(jsonb_build_object('key', ord::text, 'seller_sku', e->>'sku', 'name', e->>'name',
        'qty', coalesce((e->>'qty')::numeric::int,0), 'price', coalesce((e->>'price')::numeric,0)))
      from jsonb_array_elements(case when jsonb_typeof(o.items) = 'array' then o.items else '[]' end) with ordinality x(e, ord)),
    o.fetched_at
  from wa_orders o where p_platform = 'whatsapp' and o.fetched_at > p_from and o.fetched_at <= p_to
  union all
  -- Lazada: satu pesanan = semua baris item dengan order_number sama. Status pesanan = status item yang tidak batal
  -- (batal hanya bila semua item batal); batal/retur per item lewat cancelled_qty/returned_qty.
  select '00000000-0000-4000-8000-00000000a7ad'::uuid, l.order_number,
    case when bool_and(lower(l.status) = 'canceled') then 'canceled'
         else (array_agg(l.status order by (lower(l.status) = 'canceled'), l.order_item_id))[1] end,
    min(l.create_time),
    case when bool_and(shop_status_group('lazada', l.status) = 'unpaid') then null else min(l.create_time) end,
    'IDR', sum(coalesce(l.paid_price, 0)), null::text,
    jsonb_agg(jsonb_build_object(
      'key', l.order_item_id::text, 'product_id', split_part(l.lazada_sku, '_', 1), 'sku_id', nullif(l.lazada_sku, ''),
      'seller_sku', nullif(l.seller_sku, ''), 'name', l.item_name, 'variation', l.variation,
      'qty', 1, 'price', coalesce(l.unit_price, 0), 'original_price', l.unit_price,
      'cancelled_qty', case when shop_status_group('lazada', l.status) = 'cancelled' then 1 else 0 end,
      'returned_qty', case when shop_status_group('lazada', l.status) = 'returned' then 1 else 0 end)
      order by l.order_item_id),
    max(l.inserted_at)
  from lazada_orders l
  where p_platform = 'lazada'
    and l.order_number in (select x.order_number from lazada_orders x where x.inserted_at > p_from and x.inserted_at <= p_to)
  group by l.order_number
$function$;

-- 3) shop_normalize_batch: terima 'lazada' + batas batch dari lazada_orders.inserted_at
do $$
declare d text := pg_get_functiondef('public.shop_normalize_batch(text,integer)'::regprocedure); n text;
begin
  n := replace(d, $q$not in ('shopee','tiktok_shop','whatsapp')$q$, $q$not in ('shopee','tiktok_shop','whatsapp','lazada')$q$);
  n := replace(n, $q$    else
      select fetched_at into cutoff from wa_orders$q$, $q$    elsif p_platform = 'lazada' then
      select inserted_at into cutoff from lazada_orders where inserted_at > wm order by inserted_at offset p_limit - 1 limit 1;
      if cutoff is null then select max(inserted_at) into cutoff from lazada_orders where inserted_at > wm; end if;
    else
      select fetched_at into cutoff from wa_orders$q$);
  if n = d or n !~ 'lazada_orders' or n !~ $q$'whatsapp','lazada'\)$q$ then raise exception 'pola shop_normalize_batch tidak ditemukan'; end if;
  execute n;
end $$;

-- 4) mart_overview_daily: baris per hari untuk lazada
do $$
declare d text := pg_get_functiondef('public.mart_refresh_overview(date,date)'::regprocedure); n text;
begin
  n := replace(d, $q$(values ('shopee'), ('tiktok_shop'), ('whatsapp'))$q$, $q$(values ('shopee'), ('tiktok_shop'), ('whatsapp'), ('lazada'))$q$);
  if n = d then raise exception 'pola mart_refresh_overview tidak ditemukan'; end if;
  execute n;
end $$;

-- 5) Cron normalisasi per menit ikut memproses Lazada (unggahan export baru otomatis masuk)
select cron.alter_job(jobid, command := $c$select public.shop_normalize_batch('shopee', 30000), public.shop_normalize_batch('tiktok_shop', 30000), public.shop_normalize_batch('whatsapp', 5000), public.shop_normalize_batch('lazada', 60000)$c$)
from cron.job where jobname = 'shop-normalize';
