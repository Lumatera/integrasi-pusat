-- Skor kesehatan hari berjalan: modul yang datanya belum masuk (iklan & video dari API baru tersedia H+1)
-- tidak ditulis sebagai 0. Total dihitung dari modul yang sudah ada; daftar yang belum ada di components.belum_lengkap.
-- Hari yang sudah lewat tidak berubah (0 tetap 0 bila memang tidak ada aktivitas).
create or replace function public.mart_refresh_health(p_from date, p_to date)
returns jsonb language plpgsql security definer set search_path = public as $function$
declare n int; w jsonb; today date := (now() at time zone 'Asia/Jakarta')::date;
begin
  select value into w from ops_settings where key = 'health_weights';
  with daily as (
    select date, sum(gmv) gmv, sum(cancel_amount) cancel_amount, sum(ads_spend) spend, sum(ads_revenue) ads_rev,
      sum(live_gmv) live_gmv, sum(affiliate_gmv) aff_gmv, sum(video_views) views
    from mart_overview_daily where date between p_from - 7 and p_to group by date
  ), live_d as (
    select session_date date, sum(orders)::numeric / nullif(sum(viewers), 0) cvr from live_sessions
    where session_date between p_from - 7 and p_to and host_type = 'toko' group by 1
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
  ), m0 as (
    select date, 'shop' module, round(100 * (0.6 * t_shop + 0.4 * q_shop), 1) score, jsonb_build_object('tren', round(t_shop, 3), 'kualitas_1_minus_cancel', round(q_shop, 3), 'gmv', gmv) c, coalesce(gmv, 0) > 0 ada from s
    union all select date, 'ads', round(100 * (0.6 * t_ads + 0.4 * q_ads), 1), jsonb_build_object('tren_spend', round(t_ads, 3), 'roas_per_2', round(q_ads, 3), 'spend', spend, 'revenue', ads_rev), coalesce(spend, 0) > 0 from s
    union all select date, 'live', round(100 * (0.6 * t_live + 0.4 * q_live), 1), jsonb_build_object('tren', round(t_live, 3), 'cvr_vs_avg', round(q_live, 3), 'gmv', live_gmv, 'cvr', cvr), coalesce(live_gmv, 0) > 0 from s
    union all select date, 'kol', round(100 * (0.6 * t_kol + 0.4 * q_kol), 1), jsonb_build_object('tren', round(t_kol, 3), 'share_vs_avg', round(q_kol, 3), 'gmv', aff_gmv), coalesce(aff_gmv, 0) > 0 from s
    union all select date, 'video', round(100 * t_video, 1), jsonb_build_object('tren_views', round(t_video, 3), 'views', views), coalesce(views, 0) > 0 from s
  ), m as (
    -- Hari berjalan: modul tanpa data dianggap belum masuk, bukan nol
    select date, module, score, c from m0 where ada or date < today
  ), pending as (
    select date, module from m0 where not ada and date >= today
  ), cleared as (
    delete from mart_health_score_daily h using pending p where h.date = p.date and h.module = p.module returning 1
  ), all_rows as (
    select date, module, score, c from m
    union all
    select m.date, 'total', round(sum(score * coalesce((w->>module)::numeric, 0)) / nullif(sum(coalesce((w->>module)::numeric, 0)), 0), 1),
      jsonb_object_agg(module, score) || jsonb_build_object('bobot', w,
        'belum_lengkap', coalesce((select jsonb_agg(p.module) from pending p where p.date = m.date), '[]'::jsonb)) from m group by m.date
  )
  insert into mart_health_score_daily (date, module, score, components, computed_at)
  select date, module, coalesce(score, 0), c, now() from all_rows
  on conflict (date, module) do update set score = excluded.score, components = excluded.components, computed_at = now();
  get diagnostics n = row_count;
  return jsonb_build_object('rows', n);
end $function$;
revoke all on function public.mart_refresh_health(date, date) from public, anon, authenticated;
