-- 0125 Modal "Performa Detail" untuk promo di Kelola Promo & Iklan (17 Des 2026).
-- Angka per promo hanya yang diberikan API (voucher Shopee: pemakaian/kuota; flash sale: klik, pengingat, item).
-- Indikasi tambahan: omzet gross & order TOKO per platform selama promo vs periode sama panjang sebelum promo.
-- Itu indikasi, bukan atribusi: data order tidak menyimpan promo mana yang dipakai pembeli.
create or replace function promo_detail(p_platform text, p_kind text, p_promo_id text)
returns jsonb language sql stable security definer set search_path = public as $$
  with c as (
    select * from promo_campaigns where platform = p_platform and kind = p_kind and promo_id = p_promo_id limit 1
  ),
  w as (  -- jendela: selama promo (s/d sekarang, maks 14 hari terakhir) dan periode sama panjang sebelum promo
    select c.start_at, c.end_at,
           greatest(c.start_at, least(c.end_at, now()) - interval '14 days') a1, least(c.end_at, now()) b1
    from c
  ),
  w2 as (select *, a1 - greatest(b1 - a1, interval '0') a0 from w),
  t as (  -- total per jendela berdasarkan waktu (panjang kedua jendela sama persis), bukan per hari kalender
    select coalesce(sum(gmv) filter (where created_at >= w2.a1), 0) gmv1, count(*) filter (where created_at >= w2.a1) n1,
           coalesce(sum(gmv) filter (where created_at < w2.a1), 0) gmv0, count(*) filter (where created_at < w2.a1) n0,
           round(extract(epoch from (w2.b1 - w2.a1)) / 3600) hours
    from w2 left join shop_orders on platform = case p_platform when 'tiktok' then 'tiktok_shop' else p_platform end
      and created_at >= w2.a0 and created_at < w2.b1
    group by w2.a1, w2.b1
  ),
  o as (
    select (created_at at time zone 'Asia/Jakarta')::date d,
           count(*) orders, sum(gmv) gmv, bool_or(created_at >= w2.a1) in_promo
    from shop_orders, w2
    where platform = case p_platform when 'tiktok' then 'tiktok_shop' else p_platform end
      and created_at >= w2.a0 and created_at < w2.b1
    group by 1
  )
  select jsonb_build_object(
    'start_at', (select start_at from w2), 'end_at', (select end_at from w2),
    'raw', (select row from promo_raw where platform = p_platform and kind = p_kind and promo_id = p_promo_id order by synced_at desc limit 1),
    'hours', (select hours from t),
    'during', (select jsonb_build_object('gmv', gmv1, 'orders', n1) from t),
    'before', (select jsonb_build_object('gmv', gmv0, 'orders', n0) from t),
    'series', coalesce((select jsonb_agg(jsonb_build_object('date', d, 'gmv', gmv, 'orders', orders, 'in_promo', in_promo) order by d) from o), '[]'::jsonb));
$$;
revoke all on function promo_detail(text, text, text) from anon, authenticated;
