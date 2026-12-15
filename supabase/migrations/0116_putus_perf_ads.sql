-- 0116: Pusat Integrasi berhenti bergantung pada project Supabase "Performance Ads".
-- * Target iklan hanya dari ads_targets (isian leader di /ads/target), tidak lagi dari ext_ads_daily_target.
-- * Realisasi iklan TikTok LIVE untuk Komisi Live dari kampanye GMV Max milik sendiri (ads_campaign_daily,
--   nama kampanye mengandung "LIVE"; API tidak mengisi promotion_type), bukan dari salinan Performance Ads.
-- * ext_normalize_all tidak lagi menormalkan data perf_ads maupun menautkan host dari spreadsheet.
-- Tabel ext_* lama dibiarkan sebagai arsip (tidak dihapus). Sumber KOL (wacommerce-kol) tidak berubah.

create or replace function public.ext_normalize_all()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  return jsonb_build_object('perf_ads', 'dihentikan (0116)');
end $$;
revoke all on function public.ext_normalize_all() from public, anon, authenticated;

create or replace function public.dash_ads_extra(p_from date, p_to date, p_platform text default 'all')
returns jsonb language sql stable security definer set search_path = public as $$
  with prm as (select p_from f, p_to t, p_from - (p_to - p_from + 1) pf, p_from - 1 pt),
  mk as (
    select a.platform, a.date,
      case when a.platform = 'tiktok_ads' and bool_or(a.campaign_id <> '_account') then sum(a.spend) filter (where a.campaign_id <> '_account') else sum(a.spend) filter (where a.campaign_id = '_account') end spend,
      case when a.platform = 'tiktok_ads' and bool_or(a.campaign_id <> '_account') then sum(a.revenue) filter (where a.campaign_id <> '_account') else sum(a.revenue) filter (where a.campaign_id = '_account') end revenue,
      case when a.platform = 'tiktok_ads' and bool_or(a.campaign_id <> '_account') then sum(a.conversions) filter (where a.campaign_id <> '_account') else sum(a.conversions) filter (where a.campaign_id = '_account') end conversions
    from ads_campaign_daily a, prm
    where a.date between prm.f and prm.t
      and (p_platform = 'all' or (p_platform = 'shopee' and a.platform = 'shopee_ads') or (p_platform = 'tiktok_shop' and a.platform = 'tiktok_ads'))
    group by 1, 2
  ),
  meta as (
    select m.stat_date date, m.campaign_id, m.campaign_name, m.spend, m.impressions, m.clicks,
      case when m.catalog_value > 0 then m.catalog_value else m.web_value end gmv,
      case when m.catalog_value > 0 then m.catalog_purchases else m.web_purchases end orders,
      case when m.stat_date >= (select f from prm) then 'cur' else 'prev' end per
    from meta_ads_daily m, prm
    where m.stat_date between prm.pf and prm.t and p_platform = 'all' and coalesce(m.currency, 'IDR') = 'IDR'
  ),
  days as (select d::date d from prm, generate_series(prm.f, prm.t, interval '1 day') d),
  manual as (
    select dd.d, t.channel, t.budget / extract(day from (date_trunc('month', dd.d) + interval '1 month - 1 day'))::numeric budget,
      t.target_gmv / extract(day from (date_trunc('month', dd.d) + interval '1 month - 1 day'))::numeric gmv,
      t.target_orders / extract(day from (date_trunc('month', dd.d) + interval '1 month - 1 day'))::numeric orders, t.target_roas roas
    from days dd join ads_targets t on t.month = date_trunc('month', dd.d)::date
  ),
  tgt as (
    select m.channel, sum(m.budget) budget, sum(m.gmv) gmv, sum(m.orders) orders, max(m.roas) roas_manual,
      count(*) manual_days, 0 imported_days
    from manual m group by 1
  )
  select jsonb_build_object(
    'meta_cur', (select jsonb_build_object('spend', sum(spend), 'gmv', sum(gmv), 'orders', sum(orders), 'impressions', sum(impressions), 'clicks', sum(clicks), 'campaigns', count(distinct campaign_id)) from meta where per = 'cur' having count(*) > 0),
    'meta_prev', (select jsonb_build_object('spend', sum(spend), 'gmv', sum(gmv), 'orders', sum(orders), 'impressions', sum(impressions), 'clicks', sum(clicks)) from meta where per = 'prev' having count(*) > 0),
    'meta_daily', (select coalesce(jsonb_agg(x order by x.date), '[]') from (select date, sum(spend) spend, sum(gmv) gmv, sum(orders) orders from meta where per = 'cur' group by 1) x),
    'meta_campaigns', (select coalesce(jsonb_agg(x), '[]') from (
      select 'meta' platform, campaign_id, max(campaign_name) campaign_name, sum(spend) spend, sum(gmv) revenue, sum(orders) conversions,
        sum(impressions) impressions, sum(clicks) clicks, count(distinct date) days
      from meta where per = 'cur' group by campaign_id order by 4 desc nulls last limit 300) x),
    'targets', (select coalesce(jsonb_agg(t), '[]') from tgt t where p_platform = 'all' or (p_platform = 'shopee' and t.channel = 'shopee') or (p_platform = 'tiktok_shop' and t.channel = 'tiktok')),
    'manual_targets', (select coalesce(jsonb_agg(a order by a.month desc, a.channel), '[]') from ads_targets a where a.month >= date_trunc('month', p_from) - interval '2 months'),
    'daily_by_platform', (select coalesce(jsonb_agg(x order by x.date), '[]') from (
      select date, platform, spend, revenue, conversions from mk
      union all select date, 'meta', sum(spend), sum(gmv), sum(orders) from meta where per = 'cur' group by date) x),
    'platform_orders', (select coalesce(jsonb_object_agg(platform, conv), '{}') from (select platform, sum(conversions) conv from mk group by 1) x),
    'ext_synced_at', null,
    'meta_synced_at', (select max(synced_at) from meta_ads_daily)
  )
$$;
revoke all on function public.dash_ads_extra(date, date, text) from public, anon, authenticated;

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
  -- Iklan LIVE TikTok: kampanye GMV Max milik sendiri yang namanya mengandung "LIVE" (API tidak mengisi promotion_type)
  ads_auto as (
    select date_trunc('month', date)::date mo, sum(spend) amt from ads_campaign_daily
    where platform = 'tiktok_ads' and source_endpoint = 'gmv_max/report/get'
      -- sebagian baris harian tak berisi nama: kampanye dianggap LIVE bila salah satu barisnya bernama "LIVE"
      and campaign_id in (select campaign_id from ads_campaign_daily where platform = 'tiktok_ads' and campaign_name ilike '%live%')
    group by 1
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
