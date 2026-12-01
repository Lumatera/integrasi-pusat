-- Mart harian modul Shop per platform + toko (connection). Dihitung ulang dari shop_orders (idempoten, upsert).

create table if not exists public.mart_shop_daily (
  date date not null,
  platform text not null,
  connection_id uuid not null,
  orders int not null default 0,
  paid_orders int not null default 0,
  cancelled_orders int not null default 0,
  units int not null default 0,
  gmv numeric not null default 0,
  cancel_amount numeric not null default 0,
  refund_amount numeric not null default 0,
  net_revenue numeric not null default 0,
  hpp numeric not null default 0,             -- HPP dari order yang semua itemnya ter-mapping
  hpp_covered_revenue numeric not null default 0, -- net revenue order yang HPP-nya lengkap
  unmapped_orders int not null default 0,
  computed_at timestamptz not null default now(),
  primary key (date, platform, connection_id)
);
alter table public.mart_shop_daily enable row level security;

create or replace function public.mart_refresh_shop(p_from date, p_to date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare n int; run_id bigint;
begin
  insert into ops_sync_runs (source, module, job, mode, details) values ('mart', 'mart', 'mart_shop_daily', 'restatement', jsonb_build_object('from', p_from, 'to', p_to)) returning id into run_id;
  insert into mart_shop_daily (date, platform, connection_id, orders, paid_orders, cancelled_orders, units, gmv, cancel_amount, refund_amount,
    net_revenue, hpp, hpp_covered_revenue, unmapped_orders, computed_at)
  select order_date, platform, connection_id,
    count(*) filter (where status_group <> 'unpaid'),
    count(*) filter (where status_group in ('paid','returned')),
    count(*) filter (where status_group = 'cancelled'),
    coalesce(sum(units) filter (where status_group <> 'unpaid'), 0),
    coalesce(sum(gmv) filter (where status_group <> 'unpaid'), 0),
    coalesce(sum(cancel_amount) filter (where status_group <> 'unpaid'), 0),
    coalesce(sum(refund_amount) filter (where status_group <> 'unpaid'), 0),
    coalesce(sum(gmv - cancel_amount - refund_amount) filter (where status_group <> 'unpaid'), 0),
    coalesce(sum(hpp) filter (where status_group in ('paid','returned') and hpp is not null), 0),
    coalesce(sum(gmv - cancel_amount - refund_amount) filter (where status_group in ('paid','returned') and hpp is not null), 0),
    count(*) filter (where status_group <> 'unpaid' and hpp is null),
    now()
  from shop_orders
  where order_date between p_from and p_to
  group by order_date, platform, connection_id
  on conflict (date, platform, connection_id) do update set
    orders = excluded.orders, paid_orders = excluded.paid_orders, cancelled_orders = excluded.cancelled_orders, units = excluded.units,
    gmv = excluded.gmv, cancel_amount = excluded.cancel_amount, refund_amount = excluded.refund_amount, net_revenue = excluded.net_revenue,
    hpp = excluded.hpp, hpp_covered_revenue = excluded.hpp_covered_revenue, unmapped_orders = excluded.unmapped_orders, computed_at = now();
  get diagnostics n = row_count;
  update ops_sync_runs set finished_at = now(), status = 'success', rows_ok = n where id = run_id;
  return jsonb_build_object('rows', n, 'run_id', run_id);
end $$;

-- Produk teratas dalam rentang (dipakai halaman Shop)
create or replace function public.shop_top_products(p_from date, p_to date, p_platform text default null, p_limit int default 20)
returns table (platform text, seller_sku text, name text, sku_type text, orders bigint, units bigint, gmv numeric, hpp_unit numeric)
language sql stable security definer set search_path = public as $$
  select i.platform, coalesce(i.seller_sku, '-'), max(i.name), max(i.sku_type),
    count(distinct i.order_id), sum(i.qty - i.cancelled_qty)::bigint, sum(i.gmv - i.cancelled_qty * i.price),
    max(case when i.sku_type = 'single' then s.hpp when i.sku_type = 'bundle' then bv.hpp end)
  from shop_order_items i
  join shop_orders o on o.platform = i.platform and o.order_id = i.order_id and o.status_group in ('paid','returned')
  left join sku_single s on i.sku_type = 'single' and s.id = i.sku_target_id
  left join sku_bundle_view bv on i.sku_type = 'bundle' and bv.id = i.sku_target_id
  where i.order_date between p_from and p_to and (p_platform is null or i.platform = p_platform)
  group by i.platform, coalesce(i.seller_sku, '-')
  order by 7 desc nulls last
  limit p_limit
$$;

revoke all on function public.mart_refresh_shop(date, date) from public, anon, authenticated;
revoke all on function public.shop_top_products(date, date, text, int) from public, anon, authenticated;
