-- Biaya iklan live Shopee = total Shopee Ads bulan itu (Shopee tidak menyediakan rincian iklan live). Input manual tetap bisa menggantikan.
create or replace function public.dash_live_hosts(p_month date)
returns jsonb language sql stable security definer set search_path = public as $$
  with m as (select date_trunc('month', p_month)::date m0),
  months as (select (m0 - make_interval(months => k))::date mo from m, generate_series(0, 3) k),
  s as (
    select date_trunc('month', session_date)::date mo, platform, host_code, host_detected, gmv, session_date
    from live_sessions_host, m where session_date >= (m0 - interval '3 months') and session_date < (m0 + interval '1 month')
  ),
  per_host as (
    select mo, host_code, sum(gmv) filter (where platform = 'tiktok_shop') tt_omzet, sum(gmv) filter (where platform = 'shopee') sp_omzet,
      count(*) filter (where platform = 'tiktok_shop') tt_sessions, count(*) filter (where platform = 'shopee') sp_sessions
    from s where host_code is not null group by 1, 2
  ),
  ads_auto as (
    select date_trunc('month', date)::date mo, sum(real_spend) amt from ext_ads_daily_target
    where channel = 'tiktok' and ad_type ilike '%LIVE%' group by 1
  ),
  -- Shopee tidak punya rincian iklan live: dipakai total Shopee Ads (semua iklan toko) bulan itu
  sp_auto as (
    select date_trunc('month', date)::date mo, sum(spend) amt from ads_campaign_daily
    where platform = 'shopee_ads' and campaign_id = '_account' group by 1
  ),
  ads as (
    select mo.mo,
      coalesce((select amount from live_ads_cost c where c.month = mo.mo and c.platform = 'tiktok' and c.host_code = ''), (select amt from ads_auto a where a.mo = mo.mo)) tt_total,
      case when exists (select 1 from live_ads_cost c where c.month = mo.mo and c.platform = 'tiktok' and c.host_code = '') then 'manual'
           when exists (select 1 from ads_auto a where a.mo = mo.mo) then 'otomatis' end tt_source,
      coalesce((select amount from live_ads_cost c where c.month = mo.mo and c.platform = 'shopee' and c.host_code = ''), (select amt from sp_auto a where a.mo = mo.mo)) sp_total,
      case when exists (select 1 from live_ads_cost c where c.month = mo.mo and c.platform = 'shopee' and c.host_code = '') then 'manual'
           when exists (select 1 from sp_auto a where a.mo = mo.mo) then 'otomatis' end sp_source,
      (select coalesce(jsonb_object_agg(host_code, amount), '{}') from live_ads_cost c where c.month = mo.mo and c.platform = 'tiktok' and c.host_code <> '') tt_host
    from months mo
  )
  select jsonb_build_object(
    'month', (select m0 from m),
    'params', (select value from ops_settings where key = 'live_commission'),
    'hosts', (select coalesce(jsonb_agg(h order by h.code), '[]') from live_hosts h),
    'aliases', (select coalesce(jsonb_agg(a order by a.alias), '[]') from live_host_aliases a),
    'history', (select coalesce(jsonb_agg(jsonb_build_object('month', mo.mo,
        'hosts', (select coalesce(jsonb_agg(p), '[]') from per_host p where p.mo = mo.mo),
        'ads', (select to_jsonb(a) - 'mo' from ads a where a.mo = mo.mo)) order by mo.mo desc), '[]') from months mo),
    'targets', (select coalesce(jsonb_agg(t), '[]') from live_targets t, m where t.month = m0),
    'attendance', (select coalesce(jsonb_agg(a), '[]') from live_attendance a, m where a.month = m0),
    'unmapped', (select jsonb_build_object('sessions', count(*), 'gmv', sum(gmv),
        'detected', (select coalesce(jsonb_agg(x order by x.n desc), '[]') from (select host_detected name, count(*) n, sum(gmv) gmv from s, m where s.mo = m0 and host_code is null and host_detected is not null group by 1) x))
      from s, m where s.mo = m0 and host_code is null),
    'daily', (select coalesce(jsonb_agg(x order by x.date), '[]') from (
      select session_date date, sum(gmv) filter (where platform = 'tiktok_shop') tiktok, sum(gmv) filter (where platform = 'shopee') shopee
      from s, m where s.mo = m0 group by 1) x)
  )
$$;
revoke all on function public.dash_live_hosts(date) from public, anon, authenticated;

insert into public.live_hosts (code) values ('ELSEE') on conflict do nothing;
