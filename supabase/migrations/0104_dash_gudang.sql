-- 0104: ringkasan Gudang & Produk (dash_gudang).
-- Satu fungsi baca untuk halaman /gudang: posisi stok saat ini, nilai stok (stok tersedia × HPP),
-- stok menipis (alert stock_low yang masih terbuka) & habis, SKU belum dilacak, item pesanan belum terpetakan,
-- pergerakan stok harian, SKU terlaris dalam periode, dan SKU yang paling cepat habis.
-- Posisi stok selalu "saat ini" (tidak ikut filter tanggal); pergerakan, terlaris & belum terpetakan ikut filter.

create or replace function public.dash_gudang(p_from date, p_to date, p_platform text default 'all')
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
with
  rng as (
    select p_from as f, p_to as t, (p_from - (p_to - p_from + 1)) as pf, (p_from - 1) as pt
  ),
  s as (
    select id, sku_code, name, brand, status, stock_tracked, coalesce(hpp, 0)::numeric as hpp,
           greatest(coalesce(stock, 0) - coalesce(allocated, 0), 0) as avail
    from sku_single
  ),
  mv as (  -- unit keluar per SKU dari pesanan (idempoten per item), sesuai filter platform
    select m.sku_id, m.qty, m.platform, (m.order_time at time zone 'Asia/Jakarta')::date as d
    from sku_stock_movements m
    where (p_platform = 'all' or m.platform = p_platform)
  ),
  out_cur as (select sku_id, sum(qty) q from mv, rng where d between rng.f and rng.t group by 1),
  out_30 as (  -- laju keluar 30 hari terakhir (semua platform) untuk perkiraan hari habis
    select sku_id, sum(qty)::numeric / 30 as per_day from sku_stock_movements
    where order_time >= now() - interval '30 days' group by 1
  ),
  unm as (
    select i.platform, i.order_id, i.qty, coalesce(nullif(i.seller_sku, ''), i.platform_sku_id) as code, i.name
    from shop_order_items i, rng
    where i.order_date between rng.f and rng.t and i.sku_target_id is null
      and (p_platform = 'all' or i.platform = p_platform)
  ),
  low as (select * from ops_alerts where rule = 'stock_low' and resolved_at is null)
select jsonb_build_object(
  'summary', (
    select jsonb_build_object(
      'single_active', count(*) filter (where status = 'AKTIF'),
      'single_tracked', count(*) filter (where status = 'AKTIF' and stock_tracked),
      'single_untracked', count(*) filter (where status = 'AKTIF' and not stock_tracked),
      'bundle_active', (select count(*) from sku_bundle where status = 'AKTIF'),
      'stock_units', coalesce(sum(avail) filter (where status = 'AKTIF' and stock_tracked), 0),
      'stock_value', coalesce(sum(avail * hpp) filter (where status = 'AKTIF' and stock_tracked), 0),
      'out_of_stock', count(*) filter (where status = 'AKTIF' and stock_tracked and avail = 0),
      'low_alerts', (select count(*) from low),
      'no_hpp', count(*) filter (where status = 'AKTIF' and hpp = 0)
    ) from s
  ),
  'cur', (select jsonb_build_object(
      'units_out', coalesce((select sum(qty) from mv where d between rng.f and rng.t), 0),
      'unmapped_items', (select count(*) from unm),
      'unmapped_orders', (select count(distinct (platform, order_id)) from unm)
    ) from rng),
  'prev', (select jsonb_build_object(
      'units_out', coalesce((select sum(qty) from mv where d between rng.pf and rng.pt), 0)
    ) from rng),
  -- Pergerakan harian dari log stok (semua platform): keluar karena pesanan, kembali karena batal,
  -- masuk/koreksi dari CSV, sinkron sheet, atau ubah manual.
  'daily', coalesce((
    select jsonb_agg(jsonb_build_object('date', d, 'keluar', keluar, 'kembali', kembali, 'masuk', masuk, 'koreksi_kurang', kurang) order by d)
    from (
      select g.d::date as d,
             coalesce(sum(-(l.new_qty - l.old_qty)) filter (where l.reason = 'order'), 0) as keluar,
             coalesce(sum(l.new_qty - l.old_qty) filter (where l.reason = 'order_cancel'), 0) as kembali,
             coalesce(sum(l.new_qty - l.old_qty) filter (where l.reason not in ('order', 'order_cancel') and l.new_qty > l.old_qty), 0) as masuk,
             coalesce(sum(l.old_qty - l.new_qty) filter (where l.reason not in ('order', 'order_cancel') and l.new_qty < l.old_qty), 0) as kurang
      from rng cross join generate_series(rng.f, rng.t, interval '1 day') g(d)
      left join sku_stock_log l on (l.changed_at at time zone 'Asia/Jakarta')::date = g.d::date
      group by 1
    ) x
  ), '[]'::jsonb),
  'top', coalesce((
    select jsonb_agg(r order by (r->>'qty')::numeric desc) from (
      select jsonb_build_object('sku_code', s.sku_code, 'name', s.name, 'brand', s.brand, 'qty', o.q,
                                'hpp_value', o.q * s.hpp, 'stock', case when s.stock_tracked then s.avail end,
                                'days_left', case when s.stock_tracked and o30.per_day > 0 then round(s.avail / o30.per_day, 1) end) r
      from out_cur o join s on s.id = o.sku_id left join out_30 o30 on o30.sku_id = o.sku_id
      order by o.q desc limit 15
    ) x
  ), '[]'::jsonb),
  'running_out', coalesce((
    select jsonb_agg(r order by (r->>'days_left')::numeric) from (
      select jsonb_build_object('sku_code', s.sku_code, 'name', s.name, 'stock', s.avail,
                                'per_day', round(o30.per_day, 1), 'days_left', round(s.avail / o30.per_day, 1)) r
      from s join out_30 o30 on o30.sku_id = s.id
      where s.status = 'AKTIF' and s.stock_tracked and s.avail > 0 and o30.per_day > 0
      order by s.avail / o30.per_day limit 15
    ) x
  ), '[]'::jsonb),
  'low', coalesce((
    select jsonb_agg(jsonb_build_object('title', title, 'severity', severity, 'remaining', metric_value, 'since', created_at) order by metric_value nulls last)
    from low
  ), '[]'::jsonb),
  'unmapped', coalesce((
    select jsonb_agg(r order by (r->>'qty')::numeric desc) from (
      select jsonb_build_object('platform', platform, 'code', code, 'name', max(name), 'items', count(*), 'qty', sum(qty)) r
      from unm group by platform, code order by sum(qty) desc limit 20
    ) x
  ), '[]'::jsonb),
  'computed_at', now()
);
$$;

revoke execute on function public.dash_gudang(date, date, text) from public, anon, authenticated;
