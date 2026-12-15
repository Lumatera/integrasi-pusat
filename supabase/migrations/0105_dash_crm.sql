-- 0105: ringkasan divisi CRM (dash_crm) — penjualan WhatsApp Commerce.
-- Sumber: shop_orders/shop_order_items platform 'whatsapp' status_group 'paid' (GMV bruto, tanggal pesanan WIB),
-- digabung ke wa_orders untuk sumber/campaign, diskon, dan metode bayar.
-- Tidak mengembalikan nama atau nomor pelanggan: pembeli hanya dihitung (distinct), bukan ditampilkan.

create or replace function public.dash_crm(p_from date, p_to date, p_platform text default 'all')
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
with
  rng as (select p_from as f, p_to as t, (p_from - (p_to - p_from + 1)) as pf, (p_from - 1) as pt),
  o as (
    select so.order_id, so.order_date as d, coalesce(so.gmv, 0) as gmv, coalesce(so.units, 0) as units,
           coalesce(w.discount, 0) as discount, w.customer_phone as buyer,
           coalesce(nullif(w.source_label, ''), nullif(w.campaign_name, ''), '(tanpa label)') as label,
           case when w.source_label ilike 'meta ctwa%' then 'Iklan Meta (CTWA)'
                when nullif(w.campaign_name, '') is not null or nullif(w.source_label, '') is not null then 'Campaign / promo'
                else 'Tanpa label' end as kanal,
           coalesce(nullif(w.payment_method, ''), '(tidak diketahui)') as pay
    from shop_orders so
    left join wa_orders w on w.order_id = so.order_id
    where so.platform = 'whatsapp' and so.status_group = 'paid'
      and so.order_date between (select pf from rng) and (select t from rng)
  ),
  cur as (select o.* from o, rng where d between rng.f and rng.t),
  prev as (select o.* from o, rng where d between rng.pf and rng.pt),
  -- pembeli yang sudah pernah membeli (lunas) sebelum rentang ini dihitung sebagai pembeli ulang
  seen as (
    select distinct w.customer_phone as buyer
    from shop_orders so join wa_orders w on w.order_id = so.order_id, rng
    where so.platform = 'whatsapp' and so.status_group = 'paid' and so.order_date < rng.f and w.customer_phone is not null
  )
select jsonb_build_object(
  'cur', (select jsonb_build_object(
      'gmv', coalesce(sum(gmv), 0), 'orders', count(*), 'units', coalesce(sum(units), 0),
      'discount', coalesce(sum(discount), 0), 'buyers', count(distinct buyer),
      'repeat_buyers', (select count(distinct c.buyer) from cur c join seen s on s.buyer = c.buyer),
      'ads_gmv', coalesce(sum(gmv) filter (where kanal = 'Iklan Meta (CTWA)'), 0)
    ) from cur),
  'prev', (select jsonb_build_object(
      'gmv', coalesce(sum(gmv), 0), 'orders', count(*), 'units', coalesce(sum(units), 0),
      'discount', coalesce(sum(discount), 0), 'buyers', count(distinct buyer),
      'ads_gmv', coalesce(sum(gmv) filter (where kanal = 'Iklan Meta (CTWA)'), 0)
    ) from prev),
  'daily', coalesce((
    select jsonb_agg(jsonb_build_object('date', g.d::date, 'gmv', coalesce(x.gmv, 0), 'orders', coalesce(x.orders, 0)) order by g.d)
    from rng cross join generate_series(rng.f, rng.t, interval '1 day') g(d)
    left join (select d, sum(gmv) gmv, count(*) orders from cur group by d) x on x.d = g.d::date
  ), '[]'::jsonb),
  'by_kanal', coalesce((
    select jsonb_agg(jsonb_build_object('kanal', kanal, 'orders', n, 'gmv', gmv) order by gmv desc)
    from (select kanal, count(*) n, sum(gmv) gmv from cur group by 1) x
  ), '[]'::jsonb),
  'by_source', coalesce((
    select jsonb_agg(r order by (r->>'gmv')::numeric desc) from (
      select jsonb_build_object('label', label, 'kanal', min(kanal), 'orders', count(*), 'gmv', sum(gmv),
                                'discount', sum(discount), 'aov', round(sum(gmv) / count(*))) r
      from cur group by label order by sum(gmv) desc limit 30
    ) x
  ), '[]'::jsonb),
  'by_payment', coalesce((
    select jsonb_agg(jsonb_build_object('method', pay, 'orders', n, 'gmv', gmv) order by gmv desc)
    from (select pay, count(*) n, sum(gmv) gmv from cur group by 1) x
  ), '[]'::jsonb),
  'top_products', coalesce((
    select jsonb_agg(r order by (r->>'gmv')::numeric desc) from (
      select jsonb_build_object('name', i.name, 'qty', sum(i.qty), 'gmv', sum(i.gmv), 'orders', count(distinct i.order_id)) r
      from shop_order_items i join cur c on c.order_id = i.order_id
      where i.platform = 'whatsapp'
      group by i.name order by sum(i.gmv) desc limit 15
    ) x
  ), '[]'::jsonb),
  'synced_at', (select max(fetched_at) from wa_orders)
);
$$;

revoke execute on function public.dash_crm(date, date, text) from public, anon, authenticated;
