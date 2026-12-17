-- 0124 Modal "Performa Detail" di Kelola Promo & Iklan (permintaan Bagus & Zahara, 17 Des 2026).
-- ads_campaign_plans: budget plan harian per campaign, diisi tim Ads/Marketplace (plan Zahara).
-- ads_campaign_detail: performa harian 14 hari + budget dari marketplace + plan, untuk satu campaign.
create table if not exists ads_campaign_plans (
  platform text not null check (platform in ('tiktok_ads', 'shopee_ads')),
  campaign_id text not null,
  daily_budget numeric check (daily_budget is null or daily_budget >= 0),
  note text,
  updated_by text,
  updated_at timestamptz not null default now(),
  primary key (platform, campaign_id)
);
alter table ads_campaign_plans enable row level security;
revoke all on ads_campaign_plans from anon, authenticated;

create or replace function ads_campaign_detail(p_platform text, p_campaign_id text, p_account text default null)
returns jsonb language sql stable security definer set search_path = public as $$
  with d0 as (select (now() at time zone 'Asia/Jakarta')::date - 14 d0),
  tt as (
    select date d, sum(spend) spend, sum(revenue) revenue, sum(conversions) orders, sum(impressions) impressions, sum(clicks) clicks
    from ads_campaign_daily, d0
    where p_platform = 'tiktok_ads' and platform = 'tiktok_ads' and campaign_id = p_campaign_id
      and (p_account is null or account_id = p_account) and date >= d0.d0
    group by 1
  ),
  sp as (
    select to_date(m->>'date', 'DD-MM-YYYY') d,
           sum((m->>'expense')::numeric) spend, sum((m->>'broad_gmv')::numeric) revenue,
           sum((m->>'broad_order')::numeric) orders, sum((m->>'impression')::numeric) impressions, sum((m->>'clicks')::numeric) clicks
    from (select distinct on (item_key) payload from affiliate_api_data, d0
          where p_platform = 'shopee_ads' and api = 'shopee.ads_product_daily' and item_key >= to_char(d0.d0, 'YYYY-MM-DD')
          order by item_key, fetched_at desc) x,
         jsonb_array_elements(coalesce(x.payload->'campaign_list', '[]'::jsonb)) c,
         jsonb_array_elements(coalesce(c->'metrics_list', '[]'::jsonb)) m
    where c->>'campaign_id' = p_campaign_id
    group by 1
  ),
  s as (select * from tt union all select * from sp),
  tt_b as (  -- budget dari sinkron campaign TikTok terakhir (biasa + GMV Max)
    select c->>'budget' budget, c->>'budget_mode' mode
    from (select distinct on (api, item_key) payload from affiliate_api_data
          where p_platform = 'tiktok_ads' and api in ('tt_ads.campaigns', 'tt_ads.gmv_max_campaigns')
            and (p_account is null or item_key = p_account)
          order by api, item_key, fetched_at desc) x,
         jsonb_array_elements(coalesce(x.payload->'list', '[]'::jsonb)) c
    where c->>'campaign_id' = p_campaign_id limit 1
  ),
  sp_b as (  -- pengaturan campaign Shopee (get_product_level_campaign_setting_info), bila endpoint tersedia
    select coalesce(c->'common_info'->>'campaign_budget', c->>'campaign_budget') budget,
           coalesce(c->'common_info'->>'campaign_status', c->>'campaign_status') status
    from (select payload from affiliate_api_data where p_platform = 'shopee_ads' and api = 'shopee.ads_campaign_setting') x,
         jsonb_array_elements(coalesce(x.payload->'campaign_list', x.payload->'response'->'campaign_list', '[]'::jsonb)) c
    where c->>'campaign_id' = p_campaign_id limit 1
  )
  select jsonb_build_object(
    'series', coalesce((select jsonb_agg(jsonb_build_object('date', d, 'spend', spend, 'revenue', revenue, 'orders', orders,
                'impressions', impressions, 'clicks', clicks) order by d) from s), '[]'::jsonb),
    'budget', coalesce((select budget from tt_b), (select budget from sp_b))::numeric,
    'budget_mode', (select mode from tt_b),
    'mp_status', (select status from sp_b),
    'plan', (select jsonb_build_object('daily_budget', daily_budget, 'note', note, 'updated_by', updated_by, 'updated_at', updated_at)
             from ads_campaign_plans where platform = p_platform and campaign_id = p_campaign_id));
$$;
revoke all on function ads_campaign_detail(text, text, text) from anon, authenticated;
