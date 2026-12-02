-- Tab Live: filter jenis host (toko = akun resmi toko, affiliate = kreator affiliate). Sesi affiliate TikTok sangat banyak
-- dan mayoritas GMV 0 (TikTok memang mencatat 0), sehingga mengaburkan KPI sesi & GMV per sesi. Default halaman: toko.
create or replace function public.dash_live_host(p_from date, p_to date, p_platform text default 'all', p_host text default 'toko')
returns jsonb language sql stable security definer set search_path = public as $$
  with prm as (select p_from f, p_to t, p_from - (p_to - p_from + 1) pf, p_from - 1 pt),
  all_base as (
    select s.* from live_sessions s, prm
    where s.session_date between prm.pf and prm.t and (p_platform = 'all' or s.platform = p_platform)
  ),
  base as (select * from all_base where p_host = 'all' or host_type = p_host),
  agg as (
    select case when session_date >= (select f from prm) then 'cur' else 'prev' end per, count(*) sessions, sum(gmv) gmv, sum(orders) orders,
      sum(viewers) viewers, sum(items_sold) items_sold, sum(duration_min) duration_min,
      sum(orders)::numeric / nullif(sum(viewers), 0) cvr
    from base group by 1
  )
  select jsonb_build_object(
    'cur', (select to_jsonb(a) - 'per' from agg a where per = 'cur'),
    'prev', (select to_jsonb(a) - 'per' from agg a where per = 'prev'),
    'by_host', (select coalesce(jsonb_agg(x order by x.gmv desc nulls last), '[]') from (
      select platform, host_type, count(*) sessions, count(*) filter (where gmv > 0) sessions_with_sales, sum(gmv) gmv, sum(orders) orders, sum(viewers) viewers
      from all_base, prm where session_date between prm.f and prm.t group by 1, 2) x),
    'daily', (select coalesce(jsonb_agg(x order by x.date), '[]') from (
      select session_date as date, sum(gmv) gmv, sum(orders) orders, sum(viewers) viewers, count(*) sessions
      from base, prm where session_date between prm.f and prm.t group by 1) x),
    'by_hour', (select coalesce(jsonb_agg(x order by x.hour), '[]') from (
      select extract(hour from start_time at time zone 'Asia/Jakarta')::int as hour, count(*) sessions, sum(gmv) gmv,
        sum(gmv) / count(*) gmv_per_session, sum(orders)::numeric / nullif(sum(viewers), 0) cvr
      from base, prm where session_date between prm.f and prm.t and start_time is not null group by 1) x),
    'sessions', (select coalesce(jsonb_agg(x), '[]') from (
      select platform, session_id, title, host, host_type, start_time, duration_min, gmv, orders, items_sold, viewers, peak_viewers,
        conversion_rate, likes, comments, shares, currency_original, gmv_original
      from base, prm where session_date between prm.f and prm.t order by gmv desc limit 300) x),
    'computed_at', (select max(normalized_at) from live_sessions)
  )
$$;
revoke all on function public.dash_live_host(date, date, text, text) from public, anon, authenticated;
