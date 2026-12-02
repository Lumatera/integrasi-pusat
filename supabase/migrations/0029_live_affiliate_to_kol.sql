-- Sesi live kreator affiliate TikTok pindah tampil dari tab Live ke tab KOL & Affiliate (data tidak dihapus).
-- 1) Overview: live_gmv hanya sesi akun toko. Penjualan live affiliate sudah terhitung di affiliate_gmv (kol_affiliate_orders, channel LIVE),
--    sebelumnya ikut terhitung dua kali.
-- 2) Health: CVR live hanya dari sesi akun toko.
-- 3) dash_kol: tambah ringkasan, ranking kreator, dan daftar sesi live affiliate.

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
    select session_date date, platform, sum(gmv) gmv from live_sessions
    where session_date between p_from and p_to and host_type = 'toko' group by 1, 2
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

create or replace function public.dash_kol(p_from date, p_to date, p_platform text default 'all')
returns jsonb language sql stable security definer set search_path = public as $$
  with prm as (select p_from f, p_to t, p_from - (p_to - p_from + 1) pf, p_from - 1 pt),
  base as (
    select k.* from kol_affiliate_orders k, prm
    where k.order_date between prm.pf and prm.t and (p_platform = 'all' or k.platform = p_platform)
  ),
  agg as (
    select case when order_date >= (select f from prm) then 'cur' else 'prev' end per, count(distinct order_id) orders,
      count(distinct coalesce(creator_username, creator_id)) creators, sum(gmv) gmv, sum(refund_amount) refund_amount, sum(commission) commission,
      sum(qty) units
    from base group by 1
  ),
  first_seen as (
    select platform, coalesce(creator_username, creator_id) creator, min(order_date) first_date
    from kol_affiliate_orders group by 1, 2
  ),
  shop_gmv as (
    select sum(gmv) gmv from mart_overview_daily, prm where date between prm.f and prm.t and (p_platform = 'all' or platform = p_platform)
  ),
  lv as (
    select s.* from live_sessions s, prm
    where s.host_type = 'affiliate' and s.session_date between prm.pf and prm.t and (p_platform = 'all' or s.platform = p_platform)
  ),
  lv_agg as (
    select case when session_date >= (select f from prm) then 'cur' else 'prev' end per, count(*) sessions,
      count(*) filter (where gmv > 0) sessions_with_sales, count(distinct host) creators, sum(gmv) gmv, sum(orders) orders,
      sum(viewers) viewers, sum(duration_min) duration_min
    from lv group by 1
  )
  select jsonb_build_object(
    'cur', (select to_jsonb(a) - 'per' from agg a where per = 'cur'),
    'prev', (select to_jsonb(a) - 'per' from agg a where per = 'prev'),
    'shop_gmv', (select gmv from shop_gmv),
    'daily', (select coalesce(jsonb_agg(x order by x.date), '[]') from (
      select order_date as date, sum(gmv) gmv, sum(commission) commission, count(distinct order_id) orders
      from base, prm where order_date between prm.f and prm.t group by 1) x),
    'by_channel', (select coalesce(jsonb_agg(x), '[]') from (
      select platform, coalesce(channel, '-') channel, count(distinct order_id) orders, sum(gmv) gmv, sum(commission) commission
      from base, prm where order_date between prm.f and prm.t group by 1, 2 order by 4 desc) x),
    'creators', (select coalesce(jsonb_agg(x), '[]') from (
      select b.platform, coalesce(b.creator_username, b.creator_id) creator, max(b.creator_name) creator_name,
        count(distinct b.order_id) orders, sum(b.qty) units, sum(b.gmv) gmv, sum(b.refund_amount) refund_amount, sum(b.commission) commission,
        sum(b.gmv) / nullif(sum(b.commission), 0) roi, min(fs.first_date) first_date, min(fs.first_date) >= p_from is_new
      from base b join prm on b.order_date between prm.f and prm.t
      left join first_seen fs on fs.platform = b.platform and fs.creator = coalesce(b.creator_username, b.creator_id)
      group by 1, 2 order by 6 desc limit 300) x),
    'new_vs_returning', (select coalesce(jsonb_agg(x), '[]') from (
      select case when fs.first_date >= p_from then 'baru' else 'lama' end kind, count(distinct coalesce(b.creator_username, b.creator_id)) creators,
        sum(b.gmv) gmv
      from base b join prm on b.order_date between prm.f and prm.t
      left join first_seen fs on fs.platform = b.platform and fs.creator = coalesce(b.creator_username, b.creator_id)
      group by 1) x),
    'live_cur', (select to_jsonb(a) - 'per' from lv_agg a where per = 'cur'),
    'live_prev', (select to_jsonb(a) - 'per' from lv_agg a where per = 'prev'),
    'live_creators', (select coalesce(jsonb_agg(x), '[]') from (
      select platform, host, count(*) sessions, count(*) filter (where gmv > 0) sessions_with_sales, sum(gmv) gmv, sum(orders) orders,
        sum(viewers) viewers, sum(duration_min) duration_min, max(start_time) last_live
      from lv, prm where session_date between prm.f and prm.t group by 1, 2 order by 5 desc nulls last, 3 desc limit 300) x),
    'live_sessions', (select coalesce(jsonb_agg(x), '[]') from (
      select platform, session_id, title, host, start_time, duration_min, gmv, orders, items_sold, viewers, peak_viewers, conversion_rate
      from lv, prm where session_date between prm.f and prm.t order by gmv desc nulls last, viewers desc nulls last limit 300) x),
    'computed_at', (select max(normalized_at) from kol_affiliate_orders)
  )
$$;

revoke all on function public.mart_refresh_overview(date, date) from public, anon, authenticated;
revoke all on function public.mart_refresh_health(date, date) from public, anon, authenticated;
revoke all on function public.dash_kol(date, date, text) from public, anon, authenticated;
