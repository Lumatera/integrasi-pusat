-- 0123 Basis Final Sale di Daily Pareto (17 Des 2026).
-- Sebelumnya Pareto membandingkan paid SELURUH toko dengan target Final Sale (Rp195,83 jt / 1.718 pcs per hari),
-- padahal target itu hanya untuk 31 SKU program. Definisi dari Final Sale Master Control (sheet A Jay):
-- mulai 12 Des 2026, scope tab Stock (Q3 925 & stok lama; Q4 505, PLACE, LOVE, Ari, Warm Greatness; Dominant tidak),
-- aktual = paid net per tanggal × SKU × channel. GMV ads/LIVE/affiliate tidak ditambah.
-- Hitungan di sini: item SKU single pada pesanan paid, dikurangi qty batal/retur. Bundle belum dipecah ke komponen,
-- jadi angka ini estimasi; angka resmi tetap Master Control.
update ops_settings set value = value || jsonb_build_object(
  'final_sale_start', '2026-12-12',
  'final_sale_skus', jsonb_build_array(
    'SCNT-925-5-BOX-U','SCNT-925-50-BOX-U','SCNT-925-100-BOX-U','SCNT-925-MTDR-50-BOX-U',
    'SCNT-925-MRA-50-BOX-U','SCNT-925-MRA-100-BOX-U','SCNT-ELT-35-BOX-M','SCNT-ELT-50-BOX-M','SCNT-ELT-100-BOX-M',
    'SCNT-HIM-10-BOX-M','SCNT-MRSE-10-BOX-M','SCNT-MRSE-35-BOX-M','SCNT-MRSE-60-BOX-M','SCNT-MRSE-100-BOX-M',
    'SCNT-MRBL-10-BOX-M','SCNT-MRBL-35-BOX-M','SCNT-MRBL-60-BOX-M','SCNT-STAY-35-BOX-M','SCNT-STAY-60-BOX-M',
    'SCNT-STAY-100-BOX-M','SCNT-925-ARI-50-BOX-U','SCNT-925-ARI-100-BOX-U','SCNT-505-JL-50-BOX-U',
    'SCNT-505-JL-100-BOX-U','SCNT-PLCE-50-BOX-U','SCNT-PLCE-100-BOX-U','SCNT-LOVE-50-BOX-U','SCNT-LOVE-100-BOX-U',
    'SCNT-WG-5-BOX-U','SCNT-WG-50-BOX-U','SCNT-WG-100-BOX-U'))
where key = 'pareto_targets';

create or replace function report_final_sale(p_h1 date)
returns jsonb language sql stable set search_path = public as $$
  with tg as (select value v from ops_settings where key = 'pareto_targets'),
  sk as (
    select s.id from sku_single s, tg
    where s.sku_code in (select jsonb_array_elements_text(tg.v->'final_sale_skus'))
  ),
  st as (select coalesce((v->>'final_sale_start')::date, p_h1) d0 from tg),
  it as (
    select i.order_date,
           greatest(i.qty - coalesce(i.cancelled_qty, 0) - coalesce(i.returned_qty, 0), 0) q,
           i.gmv * greatest(i.qty - coalesce(i.cancelled_qty, 0) - coalesce(i.returned_qty, 0), 0)::numeric / nullif(i.qty, 0) net
    from shop_order_items i join shop_orders o using (platform, order_id), st
    where o.status_group = 'paid' and i.sku_type = 'single'
      and i.sku_target_id in (select id from sk)
      and i.order_date between st.d0 and p_h1
  )
  select jsonb_build_object(
    'start', (select d0 from st), 'days', p_h1 - (select d0 from st) + 1,
    'sku_count', (select count(*) from sk),
    'h1_net', round(coalesce(sum(net) filter (where order_date = p_h1), 0)),
    'h1_pcs', coalesce(sum(q) filter (where order_date = p_h1), 0),
    'cum_net', round(coalesce(sum(net), 0)), 'cum_pcs', coalesce(sum(q), 0))
  from it;
$$;
revoke all on function report_final_sale(date) from anon, authenticated;
