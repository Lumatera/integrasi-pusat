-- Meta Ads: sumber utama pindah dari salinan Performance Ads (ext_ads_campaign_daily) ke API langsung (meta_ads_daily).
-- Omzet = katalog CPAS bila ada; selain itu omzet konversi lain (Pixel / omni_purchase). Tidak dijumlahkan,
-- karena omni_purchase bisa sudah berisi penjualan katalog (mencegah dobel). Hanya IDR.
-- Target iklan tetap dari Performance Ads (ext_ads_daily_target) dan ads_targets.
create or replace function public.dash_ads_extra(p_from date, p_to date, p_platform text default 'all')
returns jsonb language sql stable security definer set search_path = public as $$
  with prm as (select p_from f, p_to t, p_from - (p_to - p_from + 1) pf, p_from - 1 pt),
  -- Total per platform per hari dengan aturan yang sama seperti dash_ads (TikTok: baris kampanye bila ada, selain itu level akun)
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
  imported as (
    select x.date d, x.channel, sum(x.target_spend) budget, sum(x.target_gmv) gmv, sum(x.target_orders) orders
    from ext_ads_daily_target x, prm where x.date between prm.f and prm.t and x.target_spend is not null group by 1, 2
  ),
  tgt as (
    select coalesce(m.channel, i.channel) channel,
      sum(coalesce(m.budget, i.budget)) budget, sum(coalesce(m.gmv, i.gmv)) gmv, sum(coalesce(m.orders, i.orders)) orders, max(m.roas) roas_manual,
      count(*) filter (where m.channel is not null) manual_days, count(*) filter (where m.channel is null) imported_days
    from manual m full join imported i on i.d = m.d and i.channel = m.channel
    group by 1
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
    'ext_synced_at', (select max(synced_at) from ext_ads_daily_target),
    'meta_synced_at', (select max(synced_at) from meta_ads_daily)
  )
$$;
revoke all on function public.dash_ads_extra(date, date, text) from public, anon, authenticated;
