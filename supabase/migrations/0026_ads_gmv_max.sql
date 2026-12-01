-- TikTok GMV Max: spend (cost), order, dan gross revenue dari /gmv_max/report/get/ masuk ke ads_campaign_daily.
-- Kampanye GMV Max tidak muncul di laporan /report/integrated/get (tidak tumpang tindih), jadi dijumlahkan sebagai kampanye tersendiri.
-- Catatan definisi: gross_revenue GMV Max mengikuti definisi TikTok (omzet produk yang dipromosikan kampanye).

create or replace function public.ads_normalize(p_since timestamptz default now() - interval '3 days')
returns jsonb language plpgsql security definer set search_path = public as $$
declare n1 int; n2 int; n3 int; n4 int; run_id bigint;
begin
  insert into ops_sync_runs (source, module, job, mode) values ('normalize', 'ads', 'normalize:ads', 'restatement') returning id into run_id;
  insert into ads_campaign_daily (platform, account_id, campaign_id, date, campaign_name, spend, impressions, clicks, conversions, revenue, source_endpoint)
  select 'shopee_ads', connection_id::text, '_account', stat_date, 'Semua iklan toko', coalesce(expense, 0), coalesce(impression, 0), coalesce(clicks, 0),
    coalesce(broad_order, 0), coalesce(broad_gmv, 0), 'ads/get_all_cpc_ads_daily_performance (broad)'
  from shopee_ads_daily where synced_at >= p_since and coalesce(currency, 'IDR') = 'IDR'
  on conflict (platform, account_id, campaign_id, date) do update set spend = excluded.spend, impressions = excluded.impressions,
    clicks = excluded.clicks, conversions = excluded.conversions, revenue = excluded.revenue, normalized_at = now();
  get diagnostics n1 = row_count;

  insert into ads_campaign_daily (platform, account_id, campaign_id, date, campaign_name, spend, impressions, clicks, conversions, revenue, source_endpoint)
  select 'tiktok_ads', advertiser_id::text, '_account', stat_date, 'Semua kampanye (non GMV Max)', coalesce(spend, 0), coalesce(impressions, 0), coalesce(clicks, 0),
    coalesce(conversions, 0),
    coalesce(to_num(raw->'metrics'->>'gross_revenue'), to_num(raw->'metrics'->>'total_purchase_value'), onsite_gmv, 0),
    'report/integrated/get (AUCTION_ADVERTISER)'
  from tiktok_ads_daily where coalesce(currency, 'IDR') = 'IDR'
  on conflict (platform, account_id, campaign_id, date) do update set spend = excluded.spend, impressions = excluded.impressions,
    clicks = excluded.clicks, conversions = excluded.conversions, revenue = excluded.revenue, normalized_at = now();
  get diagnostics n2 = row_count;

  insert into ads_campaign_daily (platform, account_id, campaign_id, date, campaign_name, spend, impressions, clicks, conversions, revenue, source_endpoint)
  select distinct on (adv, cid, d) 'tiktok_ads', adv, cid, d, cname, spend, imp, clk, conv, rev, 'report/integrated/get (AUCTION_CAMPAIGN)'
  from (
    select coalesce(split_part(a.item_key, ':', case when a.item_key like 'w%' then 2 else 1 end), '') as adv,
      l->'dimensions'->>'campaign_id' as cid, (l->'dimensions'->>'stat_time_day')::date as d,
      coalesce(l->'metrics'->>'campaign_name', c.payload->>'campaign_name') as cname,
      coalesce(to_num(l->'metrics'->>'spend'), 0) spend, coalesce(to_num(l->'metrics'->>'impressions'), 0)::bigint imp,
      coalesce(to_num(l->'metrics'->>'clicks'), 0)::bigint clk, coalesce(to_num(l->'metrics'->>'conversion'), 0) conv,
      coalesce(to_num(l->'metrics'->>'gross_revenue'), to_num(l->'metrics'->>'total_purchase_value'),
        to_num(l->'metrics'->>'total_onsite_shopping_value'), 0) rev,
      a.fetched_at
    from affiliate_api_data a
    cross join lateral jsonb_array_elements(coalesce(a.payload->'list', '[]')) l
    left join affiliate_api_data c on c.api = 'tt_ads.campaigns' and c.item_key = l->'dimensions'->>'campaign_id'
    where a.api = 'tt_ads.campaign_daily' and a.fetched_at >= p_since
  ) x
  where cid is not null and d is not null
  order by adv, cid, d, fetched_at desc
  on conflict (platform, account_id, campaign_id, date) do update set campaign_name = coalesce(excluded.campaign_name, ads_campaign_daily.campaign_name),
    spend = excluded.spend, impressions = excluded.impressions, clicks = excluded.clicks, conversions = excluded.conversions,
    revenue = excluded.revenue, normalized_at = now();
  get diagnostics n3 = row_count;

  -- GMV Max per kampanye per hari (laporan terbaru menang bila jendela tumpang tindih)
  insert into ads_campaign_daily (platform, account_id, campaign_id, date, campaign_name, spend, impressions, clicks, conversions, revenue, source_endpoint)
  select distinct on (adv, cid, d) 'tiktok_ads', adv, cid, d, cname, spend, 0, 0, conv, rev, 'gmv_max/report/get'
  from (
    select a.payload->>'advertiser_id' adv, l->'dimensions'->>'campaign_id' cid, (l->'dimensions'->>'stat_time_day')::date d,
      coalesce((select x->>'campaign_name' from affiliate_api_data cm, jsonb_array_elements(cm.payload->'list') x
                where cm.api = 'tt_ads.gmv_max_campaigns' and x->>'campaign_id' = l->'dimensions'->>'campaign_id' limit 1),
               'GMV Max ' || (l->'dimensions'->>'campaign_id')) cname,
      coalesce(to_num(l->'metrics'->>'cost'), 0) spend, coalesce(to_num(l->'metrics'->>'orders'), 0) conv,
      coalesce(to_num(l->'metrics'->>'gross_revenue'), 0) rev, a.fetched_at
    from affiliate_api_data a
    cross join lateral jsonb_array_elements(coalesce(a.payload->'list', '[]')) l
    where a.api = 'tt_ads.gmv_max_daily' and a.fetched_at >= p_since
  ) x
  where adv is not null and cid is not null and d is not null
  order by adv, cid, d, fetched_at desc
  on conflict (platform, account_id, campaign_id, date) do update set campaign_name = excluded.campaign_name, spend = excluded.spend,
    conversions = excluded.conversions, revenue = excluded.revenue, source_endpoint = excluded.source_endpoint, normalized_at = now();
  get diagnostics n4 = row_count;

  update ops_sync_runs set finished_at = now(), status = 'success', rows_ok = n1 + n2 + n3 + n4,
    details = jsonb_build_object('shopee', n1, 'tiktok_account', n2, 'tiktok_campaign', n3, 'tiktok_gmv_max', n4) where id = run_id;
  return jsonb_build_object('shopee', n1, 'tiktok_account', n2, 'tiktok_campaign', n3, 'tiktok_gmv_max', n4);
end $$;

-- Rekonsiliasi: pembanding level akun hanya untuk kampanye non GMV Max
create or replace function public.reconcile_run(p_from date, p_to date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare n int := 0; k int;
begin
  -- a. Integritas Shop: jumlah order ternormalisasi vs tabel sumber API (per tanggal order WIB)
  with src as (
    select 'shopee' platform, (create_time at time zone 'Asia/Jakarta')::date d, count(*) c from shopee_orders
      where create_time >= (p_from::timestamp at time zone 'Asia/Jakarta') and create_time < ((p_to + 1)::timestamp at time zone 'Asia/Jakarta') group by 2
    union all
    select 'tiktok_shop', (create_time at time zone 'Asia/Jakarta')::date, count(*) from tiktok_orders
      where create_time >= (p_from::timestamp at time zone 'Asia/Jakarta') and create_time < ((p_to + 1)::timestamp at time zone 'Asia/Jakarta') group by 2
  ), dash as (
    select platform, order_date d, count(*) c from shop_orders where order_date between p_from and p_to and platform in ('shopee','tiktok_shop') group by 1, 2
  )
  insert into ops_reconciliation (date, module, platform, check_name, dashboard_value, platform_value, diff_pct, note, checked_at)
  select coalesce(src.d, dash.d), 'shop', coalesce(src.platform, dash.platform), 'order_count_vs_source', coalesce(dash.c, 0), coalesce(src.c, 0),
    round(100.0 * (coalesce(dash.c, 0) - coalesce(src.c, 0)) / nullif(src.c, 0), 2), 'shop_orders vs tabel order API', now()
  from src full join dash on dash.platform = src.platform and dash.d = src.d
  on conflict (date, module, platform, check_name) do update set dashboard_value = excluded.dashboard_value, platform_value = excluded.platform_value,
    diff_pct = excluded.diff_pct, checked_at = now();
  get diagnostics k = row_count; n := n + k;

  -- b. Integritas mart: GMV mart_shop_daily vs jumlah shop_orders
  insert into ops_reconciliation (date, module, platform, check_name, dashboard_value, platform_value, diff_pct, note, checked_at)
  select o.order_date, 'mart', o.platform, 'mart_gmv_vs_orders', coalesce(m.gmv, 0), o.gmv,
    round(100.0 * (coalesce(m.gmv, 0) - o.gmv) / nullif(o.gmv, 0), 2), 'mart_shop_daily vs shop_orders', now()
  from (select order_date, platform, sum(gmv) filter (where status_group <> 'unpaid') gmv from shop_orders where order_date between p_from and p_to group by 1, 2) o
  left join (select date, platform, sum(gmv) gmv from mart_shop_daily where date between p_from and p_to group by 1, 2) m on m.date = o.order_date and m.platform = o.platform
  where o.gmv is not null
  on conflict (date, module, platform, check_name) do update set dashboard_value = excluded.dashboard_value, platform_value = excluded.platform_value,
    diff_pct = excluded.diff_pct, checked_at = now();
  get diagnostics k = row_count; n := n + k;

  -- c. Platform: GMV TikTok Shop dashboard vs GMV dari TikTok Shop Analytics (performance_per_hour, IDR). Definisi berbeda: dicatat, bukan error.
  insert into ops_reconciliation (date, module, platform, check_name, dashboard_value, platform_value, diff_pct, note, checked_at)
  select h.stat_date, 'shop', 'tiktok_shop', 'gmv_vs_tiktok_analytics', coalesce(m.gmv, 0), h.gmv,
    round(100.0 * (coalesce(m.gmv, 0) - h.gmv) / nullif(h.gmv, 0), 2),
    'GMV dashboard (harga jual x qty, termasuk batal) vs GMV Shop Analytics', now()
  from (select stat_date, sum(gmv) gmv from tiktok_live_hourly where currency = 'IDR' and stat_date between p_from and p_to group by 1) h
  left join (select date, sum(gmv) gmv from mart_shop_daily where platform = 'tiktok_shop' and date between p_from and p_to group by 1) m on m.date = h.stat_date
  on conflict (date, module, platform, check_name) do update set dashboard_value = excluded.dashboard_value, platform_value = excluded.platform_value,
    diff_pct = excluded.diff_pct, checked_at = now();
  get diagnostics k = row_count; n := n + k;

  -- d. Ads TikTok: total spend per kampanye vs spend level akun (dua laporan API yang berbeda)
  insert into ops_reconciliation (date, module, platform, check_name, dashboard_value, platform_value, diff_pct, note, checked_at)
  select a.date, 'ads', 'tiktok_ads', 'campaign_sum_vs_account', coalesce(c.spend, 0), a.spend,
    round(100.0 * (coalesce(c.spend, 0) - a.spend) / nullif(a.spend, 0), 2), 'jumlah spend per kampanye (non GMV Max) vs laporan level akun', now()
  from (select date, sum(spend) spend from ads_campaign_daily where platform = 'tiktok_ads' and campaign_id = '_account' and date between p_from and p_to group by 1) a
  left join (select date, sum(spend) spend from ads_campaign_daily where platform = 'tiktok_ads' and campaign_id <> '_account' and source_endpoint like 'report/integrated%' and date between p_from and p_to group by 1) c on c.date = a.date
  on conflict (date, module, platform, check_name) do update set dashboard_value = excluded.dashboard_value, platform_value = excluded.platform_value,
    diff_pct = excluded.diff_pct, checked_at = now();
  get diagnostics k = row_count; n := n + k;

  -- e. KOL Shopee: GMV affiliate (conversion report) vs penjualan AMS level toko (dua endpoint Shopee Affiliate)
  insert into ops_reconciliation (date, module, platform, check_name, dashboard_value, platform_value, diff_pct, note, checked_at)
  select a.d, 'kol', 'shopee', 'conversion_vs_ams_shop', coalesce(k2.gmv, 0), a.sales,
    round(100.0 * (coalesce(k2.gmv, 0) - a.sales) / nullif(a.sales, 0), 2), 'conversion report vs AMS shop performance (definisi atribusi bisa berbeda)', now()
  from (select (payload->>'day')::date d, to_num(payload->'shop'->>'sales') sales from affiliate_api_data where api = 'shopee.ams_day' and (payload->>'day')::date between p_from and p_to) a
  left join (select order_date, sum(gmv) gmv from kol_affiliate_orders where platform = 'shopee' and order_date between p_from and p_to group by 1) k2 on k2.order_date = a.d
  where a.sales is not null
  on conflict (date, module, platform, check_name) do update set dashboard_value = excluded.dashboard_value, platform_value = excluded.platform_value,
    diff_pct = excluded.diff_pct, checked_at = now();
  get diagnostics k = row_count; n := n + k;

  return jsonb_build_object('rows', n);
end $$;
