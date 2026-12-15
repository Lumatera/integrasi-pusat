-- Daftar campaign untuk halaman "Kelola Promo & Iklan" (leader): status terakhir + spend 7 hari.
--   tiktok : status dari snapshot tt_ads.campaigns per advertiser, spend/revenue dari ads_campaign_daily
--   shopee : iklan manual dari shopee.ads_product_daily (API tidak memberi status/budget; ditampilkan spend terakhir)
create or replace function public.dash_ads_control() returns jsonb
language sql stable security definer set search_path = public as $$
  with tt_snap as (
    select distinct on (item_key) item_key as advertiser_id, payload, fetched_at
    from affiliate_api_data where api = 'tt_ads.campaigns'
    order by item_key, fetched_at desc
  ), tt as (
    select s.advertiser_id, c->>'campaign_id' as campaign_id, c->>'campaign_name' as name,
           c->>'objective_type' as objective, c->>'operation_status' as status, s.fetched_at
    from tt_snap s, jsonb_array_elements(coalesce(s.payload->'list', '[]'::jsonb)) c
  ), tt_spend as (
    select account_id, campaign_id, sum(spend) as spend, sum(revenue) as revenue
    from ads_campaign_daily
    where platform = 'tiktok_ads' and date >= (now() at time zone 'Asia/Jakarta')::date - 6
    group by 1, 2
  ), sp as (
    select c->>'campaign_id' as campaign_id, max(c->>'ad_name') as name,
           sum(coalesce((m->>'expense')::numeric, 0)) as spend,
           sum(coalesce((m->>'broad_gmv')::numeric, 0)) as revenue,
           max(to_date(m->>'date', 'DD-MM-YYYY')) filter (where coalesce((m->>'expense')::numeric, 0) > 0) as last_spend
    from affiliate_api_data d,
         jsonb_array_elements(coalesce(d.payload->'campaign_list', '[]'::jsonb)) c,
         jsonb_array_elements(coalesce(c->'metrics_list', '[]'::jsonb)) m
    where d.api = 'shopee.ads_product_daily'
      and d.item_key >= to_char((now() at time zone 'Asia/Jakarta')::date - 6, 'YYYY-MM-DD')
      and c->>'ad_type' = 'manual'
    group by 1
  )
  select jsonb_build_object(
    'tiktok', coalesce((select jsonb_agg(jsonb_build_object(
        'advertiser_id', tt.advertiser_id, 'campaign_id', tt.campaign_id, 'name', tt.name, 'objective', tt.objective,
        'status', tt.status, 'spend', coalesce(x.spend, 0), 'revenue', coalesce(x.revenue, 0))
        order by coalesce(x.spend, 0) desc, tt.name)
      from tt left join tt_spend x on x.account_id = tt.advertiser_id and x.campaign_id = tt.campaign_id), '[]'::jsonb),
    'tiktok_synced_at', (select max(fetched_at) from tt_snap),
    'shopee', coalesce((select jsonb_agg(jsonb_build_object(
        'campaign_id', campaign_id, 'name', name, 'spend', spend, 'revenue', revenue, 'last_spend', last_spend)
        order by spend desc, name) from sp), '[]'::jsonb)
  );
$$;

revoke all on function public.dash_ads_control() from public, anon, authenticated;
