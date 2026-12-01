-- Fase 2: mart_overview_daily (lintas modul per platform) dan mart_health_score_daily, plus job terjadwal.

insert into public.core_date_dim (date, iso_week, month, year, dow)
select d::date, to_char(d, 'IYYY-"W"IW'), to_char(d, 'YYYY-MM'), extract(year from d)::int, extract(isodow from d)::int
from generate_series('2022-01-01'::date, '2023-12-31'::date, interval '1 day') d
on conflict (date) do nothing;

-- Mapping otomatis inkremental: hanya SKU marketplace yang muncul di order sejak p_from
create or replace function public.sku_auto_map(p_from date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare n int;
begin
  with src as (
    select distinct on (i.platform, coalesce(i.platform_sku_id, i.seller_sku))
      i.platform, coalesce(i.platform_sku_id, i.seller_sku) as psid, i.seller_sku
    from shop_order_items i
    where i.order_date >= p_from and i.seller_sku is not null and coalesce(i.platform_sku_id, i.seller_sku) is not null
    order by i.platform, coalesce(i.platform_sku_id, i.seller_sku), i.order_date desc nulls last
  ), cand as (
    select src.platform, src.psid, src.seller_sku,
      case when s.id is not null then 'single' when b.id is not null then 'bundle' end as ttype, coalesce(s.id, b.id) as tid
    from src
    left join sku_single s on upper(s.sku_code) = upper(trim(src.seller_sku))
    left join sku_bundle b on upper(b.bundle_code) = upper(trim(src.seller_sku))
  )
  insert into sku_platform_mapping (platform, platform_sku_id, seller_sku, target_type, target_id, source)
  select platform, psid, seller_sku, ttype, tid, 'auto' from cand where tid is not null
  on conflict (platform, platform_sku_id) do update set seller_sku = excluded.seller_sku, target_type = excluded.target_type,
    target_id = excluded.target_id, updated_at = now()
  where sku_platform_mapping.source = 'auto'
    and (sku_platform_mapping.target_type, sku_platform_mapping.target_id) is distinct from (excluded.target_type, excluded.target_id);
  get diagnostics n = row_count;
  return jsonb_build_object('mapped', n);
end $$;

-- Overview harian per platform toko (shopee / tiktok_shop / whatsapp).
-- Ads: shopee_ads → shopee, tiktok_ads → tiktok_shop. TikTok memakai total per kampanye bila ada, selain itu total level akun.
create or replace function public.mart_refresh_overview(p_from date, p_to date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare n int; run_id bigint;
begin
  insert into ops_sync_runs (source, module, job, mode, details) values ('mart', 'mart', 'mart_overview_daily', 'restatement', jsonb_build_object('from', p_from, 'to', p_to)) returning id into run_id;
  with d as (
    select dd.date, p.platform from core_date_dim dd cross join (values ('shopee'), ('tiktok_shop'), ('whatsapp')) p(platform)
    where dd.date between p_from and p_to
  ), shop as (
    select date, platform, sum(gmv) gmv, sum(cancel_amount) cancel_amount, sum(refund_amount) refund_amount, sum(net_revenue) net_revenue,
      sum(orders) orders, sum(cancelled_orders) cancelled_orders, sum(units) units, sum(hpp) hpp
    from mart_shop_daily where date between p_from and p_to group by 1, 2
  ), ads_c as (
    select date, case platform when 'shopee_ads' then 'shopee' else 'tiktok_shop' end platform,
      sum(spend) filter (where campaign_id <> '_account') c_spend, sum(revenue) filter (where campaign_id <> '_account') c_rev,
      sum(spend) filter (where campaign_id = '_account') a_spend, sum(revenue) filter (where campaign_id = '_account') a_rev
    from ads_campaign_daily where date between p_from and p_to group by 1, 2
  ), live as (
    select session_date date, platform, sum(gmv) gmv from live_sessions where session_date between p_from and p_to group by 1, 2
  ), kol as (
    select order_date date, platform, sum(gmv) gmv from kol_affiliate_orders where order_date between p_from and p_to group by 1, 2
  ), vid as (
    select date, case platform when 'shopee' then 'shopee' else 'tiktok_shop' end platform, sum(views) views
    from video_metrics_daily where date between p_from and p_to group by 1, 2
  )
  insert into mart_overview_daily (date, platform, gmv, cancel_amount, refund_amount, net_revenue, orders, cancelled_orders, units, hpp,
    ads_spend, ads_revenue, live_gmv, affiliate_gmv, video_views, computed_at)
  select d.date, d.platform, coalesce(shop.gmv, 0), coalesce(shop.cancel_amount, 0), coalesce(shop.refund_amount, 0), coalesce(shop.net_revenue, 0),
    coalesce(shop.orders, 0), coalesce(shop.cancelled_orders, 0), coalesce(shop.units, 0), shop.hpp,
    coalesce(case when d.platform = 'tiktok_shop' then coalesce(ads_c.c_spend, ads_c.a_spend) else coalesce(ads_c.a_spend, ads_c.c_spend) end, 0),
    coalesce(case when d.platform = 'tiktok_shop' then coalesce(ads_c.c_rev, ads_c.a_rev) else coalesce(ads_c.a_rev, ads_c.c_rev) end, 0),
    coalesce(live.gmv, 0), coalesce(kol.gmv, 0), coalesce(vid.views, 0), now()
  from d
  left join shop on shop.date = d.date and shop.platform = d.platform
  left join ads_c on ads_c.date = d.date and ads_c.platform = d.platform
  left join live on live.date = d.date and live.platform = d.platform
  left join kol on kol.date = d.date and kol.platform = d.platform
  left join vid on vid.date = d.date and vid.platform = d.platform
  on conflict (date, platform) do update set gmv = excluded.gmv, cancel_amount = excluded.cancel_amount, refund_amount = excluded.refund_amount,
    net_revenue = excluded.net_revenue, orders = excluded.orders, cancelled_orders = excluded.cancelled_orders, units = excluded.units,
    hpp = excluded.hpp, ads_spend = excluded.ads_spend, ads_revenue = excluded.ads_revenue, live_gmv = excluded.live_gmv,
    affiliate_gmv = excluded.affiliate_gmv, video_views = excluded.video_views, computed_at = now();
  get diagnostics n = row_count;
  update ops_sync_runs set finished_at = now(), status = 'success', rows_ok = n where id = run_id;
  return jsonb_build_object('rows', n);
end $$;

-- Health score 0-100 per modul per hari. Komponen:
--   tren   = nilai hari itu / rata-rata 7 hari sebelumnya (dibatasi 0..1,25, lalu diskalakan ke 0..1)
--   kualitas: shop = 1 - cancel rate; ads = ROAS / 2 (maks 1); live = CVR / rata-rata CVR 7 hari (maks 1);
--             kol = porsi GMV affiliate / rata-rata 7 hari (maks 1); video = sama dengan tren
--   skor modul = 100 x (0,6 x tren + 0,4 x kualitas). Skor total = rata-rata berbobot (bobot di ops_settings.health_weights).
create or replace function public.mart_refresh_health(p_from date, p_to date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare n int; w jsonb;
begin
  select value into w from ops_settings where key = 'health_weights';
  with daily as (
    select date, sum(gmv) gmv, sum(cancel_amount) cancel_amount, sum(ads_spend) spend, sum(ads_revenue) ads_rev,
      sum(live_gmv) live_gmv, sum(affiliate_gmv) aff_gmv, sum(video_views) views
    from mart_overview_daily where date between p_from - 7 and p_to group by date
  ), live_d as (
    select session_date date, sum(orders)::numeric / nullif(sum(viewers), 0) cvr from live_sessions
    where session_date between p_from - 7 and p_to group by 1
  ), x as (
    select d.date, d.gmv, d.cancel_amount, d.spend, d.ads_rev, d.live_gmv, d.aff_gmv, d.views, l.cvr,
      avg(d.gmv) over w7 gmv7, avg(d.spend) over w7 spend7, avg(d.live_gmv) over w7 live7, avg(d.aff_gmv) over w7 aff7,
      avg(d.views) over w7 views7, avg(l.cvr) over w7 cvr7, avg(d.aff_gmv / nullif(d.gmv, 0)) over w7 share7
    from daily d left join live_d l on l.date = d.date
    window w7 as (order by d.date rows between 7 preceding and 1 preceding)
  ), s as (
    select date,
      least(greatest(coalesce(gmv / nullif(gmv7, 0), 0), 0), 1.25) / 1.25 t_shop, 1 - coalesce(cancel_amount / nullif(gmv, 0), 0) q_shop,
      least(greatest(coalesce(ads_rev / nullif(spend, 0) / 2, 0), 0), 1) q_ads,
      least(greatest(coalesce(spend / nullif(spend7, 0), 0), 0), 1.25) / 1.25 t_ads,
      least(greatest(coalesce(live_gmv / nullif(live7, 0), 0), 0), 1.25) / 1.25 t_live, least(coalesce(cvr / nullif(cvr7, 0), 0), 1) q_live,
      least(greatest(coalesce(aff_gmv / nullif(aff7, 0), 0), 0), 1.25) / 1.25 t_kol,
      least(coalesce((aff_gmv / nullif(gmv, 0)) / nullif(share7, 0), 0), 1) q_kol,
      least(greatest(coalesce(views / nullif(views7, 0), 0), 0), 1.25) / 1.25 t_video,
      gmv, ads_rev, spend, live_gmv, aff_gmv, views, cvr
    from x where date between p_from and p_to
  ), m as (
    select date, 'shop' module, round(100 * (0.6 * t_shop + 0.4 * q_shop), 1) score, jsonb_build_object('tren', round(t_shop, 3), 'kualitas_1_minus_cancel', round(q_shop, 3), 'gmv', gmv) c from s
    union all select date, 'ads', round(100 * (0.6 * t_ads + 0.4 * q_ads), 1), jsonb_build_object('tren_spend', round(t_ads, 3), 'roas_per_2', round(q_ads, 3), 'spend', spend, 'revenue', ads_rev) from s
    union all select date, 'live', round(100 * (0.6 * t_live + 0.4 * q_live), 1), jsonb_build_object('tren', round(t_live, 3), 'cvr_vs_avg', round(q_live, 3), 'gmv', live_gmv, 'cvr', cvr) from s
    union all select date, 'kol', round(100 * (0.6 * t_kol + 0.4 * q_kol), 1), jsonb_build_object('tren', round(t_kol, 3), 'share_vs_avg', round(q_kol, 3), 'gmv', aff_gmv) from s
    union all select date, 'video', round(100 * t_video, 1), jsonb_build_object('tren_views', round(t_video, 3), 'views', views) from s
  ), all_rows as (
    select date, module, score, c from m
    union all
    select date, 'total', round(sum(score * coalesce((w->>module)::numeric, 0)) / nullif(sum(coalesce((w->>module)::numeric, 0)), 0), 1),
      jsonb_object_agg(module, score) || jsonb_build_object('bobot', w) from m group by date
  )
  insert into mart_health_score_daily (date, module, score, components, computed_at)
  select date, module, coalesce(score, 0), c, now() from all_rows
  on conflict (date, module) do update set score = excluded.score, components = excluded.components, computed_at = now();
  get diagnostics n = row_count;
  return jsonb_build_object('rows', n);
end $$;

-- Satu pintu untuk job berkala: normalisasi modul, mapping, mart, stok dari order
create or replace function public.pipeline_tick()
returns jsonb language plpgsql security definer set search_path = public as $$
declare r jsonb := '{}'; d0 date := (now() at time zone 'Asia/Jakarta')::date;
begin
  r := r || jsonb_build_object('live', live_normalize(now() - interval '1 day'));
  r := r || jsonb_build_object('ads', ads_normalize(now() - interval '1 day'));
  r := r || jsonb_build_object('kol', kol_normalize(now() - interval '1 day'));
  r := r || jsonb_build_object('video', video_normalize(now() - interval '1 day'));
  r := r || jsonb_build_object('map', sku_auto_map(d0 - 7));
  r := r || jsonb_build_object('apply', shop_apply_mapping(d0 - 7, d0));
  r := r || jsonb_build_object('stock', sku_apply_order_stock());
  r := r || jsonb_build_object('mart_shop', mart_refresh_shop(d0 - 7, d0));
  r := r || jsonb_build_object('mart_overview', mart_refresh_overview(d0 - 30, d0));
  r := r || jsonb_build_object('health', mart_refresh_health(d0 - 30, d0));
  return r;
end $$;

revoke all on function public.sku_auto_map(date) from public, anon, authenticated;
revoke all on function public.mart_refresh_overview(date, date) from public, anon, authenticated;
revoke all on function public.mart_refresh_health(date, date) from public, anon, authenticated;
revoke all on function public.pipeline_tick() from public, anon, authenticated;
