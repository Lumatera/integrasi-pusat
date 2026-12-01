-- Modul Shop: order & item ternormalisasi dari tabel per-API (shopee_orders, tiktok_orders, wa_orders).
-- GMV = harga jual item x qty (gross, termasuk order yang kemudian batal). Batal & refund dicatat terpisah.
-- Tanggal bisnis = tanggal order dibuat dalam WIB (Asia/Jakarta).

create index if not exists shopee_orders_synced_idx on public.shopee_orders (synced_at);
create index if not exists tiktok_orders_synced_idx on public.tiktok_orders (synced_at);
create index if not exists wa_orders_fetched_idx on public.wa_orders (fetched_at);

create table if not exists public.ops_watermarks (
  job text primary key,
  value timestamptz not null default '1970-01-01',
  updated_at timestamptz not null default now()
);

create table if not exists public.shop_orders (
  platform text not null,                -- shopee / tiktok_shop / whatsapp
  connection_id uuid not null,
  order_id text not null,
  status text,
  status_group text not null,            -- paid / cancelled / unpaid / returned
  order_date date,                       -- WIB
  created_at timestamptz,
  paid_at timestamptz,
  currency text not null default 'IDR',
  gmv numeric not null default 0,        -- sum(item price x qty)
  cancel_amount numeric not null default 0,
  refund_amount numeric not null default 0,
  buyer_paid numeric,                    -- total dibayar pembeli dari API
  units int not null default 0,
  hpp numeric,                           -- terisi bila semua item ter-mapping
  channel text,                          -- order_channel TikTok / sumber WA
  source_synced_at timestamptz,
  normalized_at timestamptz not null default now(),
  sync_run_id bigint,
  primary key (platform, order_id)
);
create index if not exists shop_orders_date_idx on public.shop_orders (order_date, platform);
create index if not exists shop_orders_conn_date_idx on public.shop_orders (connection_id, order_date);

create table if not exists public.shop_order_items (
  platform text not null,
  order_id text not null,
  item_key text not null,                -- id baris item dari API (unik per order)
  product_id text,
  platform_sku_id text,                  -- Shopee model_id / TikTok sku_id
  seller_sku text,
  name text,
  variation text,
  qty int not null default 0,
  price numeric not null default 0,      -- harga jual per unit
  original_price numeric,
  gmv numeric not null default 0,
  cancelled_qty int not null default 0,
  returned_qty int not null default 0,
  sku_type text,                         -- single / bundle / unmapped
  sku_target_id bigint,
  order_date date,
  primary key (platform, order_id, item_key)
);
create index if not exists shop_order_items_sku_idx on public.shop_order_items (platform, platform_sku_id);
create index if not exists shop_order_items_seller_sku_idx on public.shop_order_items (seller_sku);
create index if not exists shop_order_items_date_idx on public.shop_order_items (order_date);

create table if not exists public.shop_orders_history (
  id bigserial primary key,
  platform text not null,
  order_id text not null,
  changed_at timestamptz not null default now(),
  old_status text, new_status text,
  old_gmv numeric, new_gmv numeric,
  old_cancel numeric, new_cancel numeric,
  old_refund numeric, new_refund numeric
);

alter table public.ops_watermarks enable row level security;
alter table public.shop_orders enable row level security;
alter table public.shop_order_items enable row level security;
alter table public.shop_orders_history enable row level security;

-- Catat perubahan angka (restatement) ke history
create or replace function public.shop_orders_track() returns trigger language plpgsql as $$
begin
  if old.status is distinct from new.status or old.gmv is distinct from new.gmv
     or old.cancel_amount is distinct from new.cancel_amount or old.refund_amount is distinct from new.refund_amount then
    insert into public.shop_orders_history (platform, order_id, old_status, new_status, old_gmv, new_gmv, old_cancel, new_cancel, old_refund, new_refund)
    values (new.platform, new.order_id, old.status, new.status, old.gmv, new.gmv, old.cancel_amount, new.cancel_amount, old.refund_amount, new.refund_amount);
  end if;
  return new;
end $$;
create or replace trigger shop_orders_track_trg after update on public.shop_orders for each row execute function public.shop_orders_track();

create or replace function public.shop_status_group(p_platform text, p_status text) returns text language sql immutable as $$
  select case
    when p_status is null then 'unpaid'
    when upper(p_status) in ('CANCELLED','CANCELED','FAILED','ERROR','IN_CANCEL') then 'cancelled'
    when upper(p_status) in ('UNPAID','PENDING','UNKNOWN','LEAD_BARU','HOT_LEAD','WAITING_PAYMENT','WAITING_CONFIRMATION') then 'unpaid'
    when upper(p_status) in ('TO_RETURN') then 'returned'
    else 'paid' end
$$;

-- Normalisasi satu batch per platform berdasarkan watermark synced_at. Idempoten (upsert).
-- Sumber batch per platform: baris order yang disinkron antara watermark dan cutoff, dengan item dalam bentuk seragam
create or replace function public.shop_source_batch(p_platform text, p_from timestamptz, p_to timestamptz)
returns table (connection_id uuid, order_id text, status text, created_at timestamptz, paid_at timestamptz,
  currency text, buyer_paid numeric, channel text, items jsonb, synced timestamptz)
language sql stable set search_path = public as $$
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
  select o.connection_id, o.order_id, coalesce(o.payment_status, o.status), o.paid_at, o.paid_at, coalesce(o.currency,'IDR'), o.total, o.source_label,
    (select jsonb_agg(jsonb_build_object('key', ord::text, 'seller_sku', e->>'sku', 'name', e->>'name',
        'qty', coalesce((e->>'qty')::numeric::int,0), 'price', coalesce((e->>'price')::numeric,0)))
      from jsonb_array_elements(case when jsonb_typeof(o.items) = 'array' then o.items else '[]' end) with ordinality x(e, ord)),
    o.fetched_at
  from wa_orders o where p_platform = 'whatsapp' and o.fetched_at > p_from and o.fetched_at <= p_to
$$;

-- Normalisasi satu batch per platform berdasarkan watermark waktu sinkron. Idempoten (upsert).
-- Batas batch mengambil semua baris sampai waktu sinkron ke-p_limit, termasuk yang waktunya sama, supaya tidak ada yang terlewat.
create or replace function public.shop_normalize_batch(p_platform text, p_limit int default 5000)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  wm timestamptz; cutoff timestamptz; n int := 0; nf int := 0; run_id bigint;
begin
  if p_platform not in ('shopee','tiktok_shop','whatsapp') then raise exception 'platform tidak dikenal: %', p_platform; end if;
  insert into ops_watermarks (job) values ('shop_normalize:' || p_platform) on conflict do nothing;
  select value into wm from ops_watermarks where job = 'shop_normalize:' || p_platform;
  insert into ops_sync_runs (source, module, job, mode) values ('normalize', 'shop', 'normalize:' || p_platform, 'incremental') returning id into run_id;

  begin
    if p_platform = 'shopee' then
      select synced_at into cutoff from shopee_orders where synced_at > wm order by synced_at offset p_limit - 1 limit 1;
      if cutoff is null then select max(synced_at) into cutoff from shopee_orders where synced_at > wm; end if;
    elsif p_platform = 'tiktok_shop' then
      select synced_at into cutoff from tiktok_orders where synced_at > wm order by synced_at offset p_limit - 1 limit 1;
      if cutoff is null then select max(synced_at) into cutoff from tiktok_orders where synced_at > wm; end if;
    else
      select fetched_at into cutoff from wa_orders where fetched_at > wm order by fetched_at offset p_limit - 1 limit 1;
      if cutoff is null then select max(fetched_at) into cutoff from wa_orders where fetched_at > wm; end if;
    end if;

    if cutoff is null then
      update ops_sync_runs set finished_at = now(), status = 'success', details = jsonb_build_object('watermark', wm, 'note', 'tidak ada data baru') where id = run_id;
      return jsonb_build_object('platform', p_platform, 'orders', 0, 'watermark', wm, 'run_id', run_id);
    end if;

    with b as materialized (select * from shop_source_batch(p_platform, wm, cutoff)),
    rej as (select count(*) c from b where b.currency <> 'IDR'),
    it as (
      insert into shop_order_items (platform, order_id, item_key, product_id, platform_sku_id, seller_sku, name, variation, qty, price,
        original_price, gmv, cancelled_qty, returned_qty, order_date)
      select p_platform, b.order_id, coalesce(i->>'key', 'x'), i->>'product_id', i->>'sku_id', i->>'seller_sku', i->>'name', i->>'variation',
        (i->>'qty')::int, (i->>'price')::numeric, (i->>'original_price')::numeric, (i->>'qty')::int * (i->>'price')::numeric,
        coalesce((i->>'cancelled_qty')::int, 0), coalesce((i->>'returned_qty')::int, 0),
        (b.created_at at time zone 'Asia/Jakarta')::date
      from b, jsonb_array_elements(coalesce(b.items, '[]')) i
      where b.currency = 'IDR'
      on conflict (platform, order_id, item_key) do update set
        product_id = excluded.product_id, platform_sku_id = excluded.platform_sku_id, seller_sku = excluded.seller_sku,
        name = excluded.name, variation = excluded.variation, qty = excluded.qty, price = excluded.price,
        original_price = excluded.original_price, gmv = excluded.gmv, cancelled_qty = excluded.cancelled_qty,
        returned_qty = excluded.returned_qty, order_date = excluded.order_date
      returning 1),
    ord as (
      insert into shop_orders (platform, connection_id, order_id, status, status_group, order_date, created_at, paid_at, currency,
        gmv, cancel_amount, refund_amount, buyer_paid, units, channel, source_synced_at, sync_run_id)
      select p_platform, b.connection_id, b.order_id, b.status, shop_status_group(p_platform, b.status),
        (b.created_at at time zone 'Asia/Jakarta')::date, b.created_at, b.paid_at, b.currency,
        coalesce(t.gmv, 0),
        case when shop_status_group(p_platform, b.status) = 'cancelled' then coalesce(t.gmv, 0) else coalesce(t.cancel_part, 0) end,
        coalesce(t.refund_part, 0),
        b.buyer_paid, coalesce(t.units, 0), b.channel, b.synced, run_id
      from b
      left join lateral (
        select sum((i->>'qty')::int * (i->>'price')::numeric) gmv, sum((i->>'qty')::int) units,
          sum(coalesce((i->>'cancelled_qty')::int,0) * (i->>'price')::numeric) cancel_part,
          sum(coalesce((i->>'returned_qty')::int,0) * (i->>'price')::numeric) refund_part
        from jsonb_array_elements(coalesce(b.items, '[]')) i) t on true
      where b.currency = 'IDR'
      on conflict (platform, order_id) do update set
        status = excluded.status, status_group = excluded.status_group, order_date = excluded.order_date,
        created_at = excluded.created_at, paid_at = excluded.paid_at, gmv = excluded.gmv,
        cancel_amount = excluded.cancel_amount,
        refund_amount = greatest(excluded.refund_amount, shop_orders.refund_amount),
        buyer_paid = excluded.buyer_paid, units = excluded.units, channel = excluded.channel,
        source_synced_at = excluded.source_synced_at, normalized_at = now(), sync_run_id = excluded.sync_run_id
      returning 1)
    select (select count(*) from ord), (select c from rej) + 0 * (select count(*) from it) into n, nf;

    update ops_watermarks set value = cutoff, updated_at = now() where job = 'shop_normalize:' || p_platform;
    update ops_sync_runs set finished_at = now(), status = case when nf > 0 then 'partial' else 'success' end, rows_ok = n, rows_failed = nf,
      details = jsonb_build_object('watermark', cutoff, 'rejected_non_idr', nf) where id = run_id;
    return jsonb_build_object('platform', p_platform, 'orders', n, 'rejected_non_idr', nf, 'watermark', cutoff, 'run_id', run_id);
  exception when others then
    update ops_sync_runs set finished_at = now(), status = 'failed', error = sqlerrm where id = run_id;
    return jsonb_build_object('platform', p_platform, 'error', sqlerrm, 'run_id', run_id);
  end;
end $$;

revoke all on function public.shop_normalize_batch(text, int) from public, anon, authenticated;
revoke all on function public.shop_source_batch(text, timestamptz, timestamptz) from public, anon, authenticated;
