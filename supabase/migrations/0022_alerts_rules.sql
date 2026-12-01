-- Fase 4: rules engine → ops_alerts. Threshold dari ops_settings.alert_thresholds.
-- Satu alert terbuka per dedup_key. Alert otomatis ditutup (resolved_at) bila kondisinya sudah tidak terpenuhi.

create or replace function public.alerts_candidates(p_day date default null)
returns table (module text, rule text, severity text, title text, metric_value numeric, context jsonb, link text, dedup_key text)
language plpgsql stable security definer set search_path = public as $$
declare th jsonb; d date := coalesce(p_day, (now() at time zone 'Asia/Jakarta')::date - 1);
begin
  select value into th from ops_settings where key = 'alert_thresholds';
  -- 1. GMV harian turun > X% vs rata-rata 7 hari sebelumnya (per platform)
  return query
  with g as (
    select platform, sum(gmv) filter (where date = d) cur, avg(gmv) filter (where date between d - 7 and d - 1) avg7
    from mart_overview_daily where date between d - 7 and d group by platform
  )
  select 'shop', 'gmv_drop', 'high', format('GMV %s %s turun %s%% vs rata-rata 7 hari', platform, d, round(100 * (1 - cur / avg7))),
    round(100 * (1 - cur / avg7), 1), jsonb_build_object('date', d, 'gmv', cur, 'avg7', round(avg7)), '/shop', 'gmv_drop:' || platform || ':' || d
  from g where avg7 > 0 and cur < avg7 * (1 - coalesce((th->>'gmv_drop_pct')::numeric, 20) / 100);

  -- 2. ROAS < X selama N hari berturut (per platform iklan, total harian)
  return query
  with t as (
    select platform, date, sum(revenue) filter (where campaign_id <> '_account' or platform = 'shopee_ads') rev,
      sum(spend) filter (where campaign_id <> '_account' or platform = 'shopee_ads') spend
    from ads_campaign_daily where date between d - coalesce((th->>'roas_days')::int, 3) + 1 and d group by 1, 2
  )
  select 'ads', 'roas_low', 'high', format('ROAS %s di bawah %s selama %s hari (sampai %s)', platform, th->>'roas_min', th->>'roas_days', d),
    round(sum(rev) / nullif(sum(spend), 0), 2), jsonb_build_object('days', jsonb_agg(jsonb_build_object('date', date, 'roas', round(rev / nullif(spend, 0), 2)))),
    '/ads', 'roas_low:' || platform || ':' || d
  from t where spend > 0 group by platform
  having count(*) = coalesce((th->>'roas_days')::int, 3) and bool_and(rev / nullif(spend, 0) < coalesce((th->>'roas_min')::numeric, 2));

  -- 3. Spend naik > X% tanpa kenaikan GMV (hari kemarin vs rata-rata 7 hari)
  return query
  with s as (
    select sum(ads_spend) filter (where date = d) sp, avg(ads_spend) filter (where date between d - 7 and d - 1) sp7,
      sum(gmv) filter (where date = d) g, avg(gmv) filter (where date between d - 7 and d - 1) g7
    from (select date, sum(ads_spend) ads_spend, sum(gmv) gmv from mart_overview_daily where date between d - 7 and d group by date) x
  )
  select 'ads', 'spend_jump', 'medium', format('Spend iklan %s naik %s%% tanpa kenaikan GMV', d, round(100 * (sp / sp7 - 1))),
    round(100 * (sp / sp7 - 1), 1), jsonb_build_object('spend', sp, 'spend_avg7', round(sp7), 'gmv', g, 'gmv_avg7', round(g7)), '/ads', 'spend_jump:' || d
  from s where sp7 > 0 and sp > sp7 * (1 + coalesce((th->>'spend_jump_pct')::numeric, 50) / 100) and g <= g7;

  -- 4. Sync gagal 2x berturut untuk satu job
  return query
  with r as (
    select module, job, status, row_number() over (partition by module, job order by started_at desc) rn, error
    from ops_sync_runs where started_at > now() - interval '2 days'
  )
  select r1.module, 'sync_failed', 'high', format('Job %s gagal 2x berturut', r1.job), 2::numeric,
    jsonb_build_object('error', left(r1.error, 300)), '/health', 'sync_failed:' || r1.job
  from r r1 join r r2 on r2.module = r1.module and r2.job = r1.job and r2.rn = 2
  where r1.rn = 1 and r1.status = 'failed' and r2.status = 'failed';

  -- 5. Token koneksi expired / perlu otorisasi ulang
  return query
  select 'ops', 'needs_reauth', 'high', format('Koneksi %s (%s) perlu otorisasi ulang', label, marketplace), null::numeric,
    jsonb_build_object('token_expires_at', token_expires_at, 'status', status, 'last_error', left(last_error, 300)), '/health', 'needs_reauth:' || id
  from marketplace_connections where status <> 'aktif' or (token_expires_at is not null and token_expires_at < now());

  -- 6. Data modul belum update > N jam
  return query
  with f as (
    select 'shop' m, (select max(normalized_at) from shop_orders) t union all
    select 'live', (select max(normalized_at) from live_sessions) union all
    select 'ads', (select max(normalized_at) from ads_campaign_daily) union all
    select 'kol', (select max(normalized_at) from kol_affiliate_orders) union all
    select 'video', (select max(normalized_at) from video_metrics_daily)
  )
  select m, 'stale_data', 'medium', format('Data %s belum update lebih dari %s jam', m, coalesce(th->>'stale_hours', '24')),
    round(extract(epoch from now() - t) / 3600, 1), jsonb_build_object('last_update', t), '/health', 'stale:' || m
  from f where t is null or t < now() - make_interval(hours => coalesce((th->>'stale_hours')::int, 24));

  -- 7. Margin produk < X% (7 hari terakhir, produk dengan HPP)
  return query
  select 'shop', 'margin_low', 'medium', format('Margin %s (%s) %s%%', tp.seller_sku, tp.platform,
      round(100 * (tp.gmv - tp.hpp_unit * tp.units) / nullif(tp.gmv, 0), 1)),
    round(100 * (tp.gmv - tp.hpp_unit * tp.units) / nullif(tp.gmv, 0), 1), jsonb_build_object('gmv', tp.gmv, 'units', tp.units, 'hpp_unit', tp.hpp_unit),
    '/shop', 'margin_low:' || tp.platform || ':' || tp.seller_sku
  from shop_top_products(d - 6, d, null, 200) tp
  where tp.hpp_unit > 0 and tp.gmv > 0 and (tp.gmv - tp.hpp_unit * tp.units) / tp.gmv < coalesce((th->>'margin_min_pct')::numeric, 10) / 100;

  -- 8. Stok SKU tunggal < N unit (aktif dan dilacak)
  return query
  select 'sku', 'stock_low', 'medium', format('Stok %s tersisa %s', sku_code, stock - allocated), (stock - allocated)::numeric,
    jsonb_build_object('stock', stock, 'allocated', allocated), '/sku', 'stock_low:' || sku_code
  from sku_single where status = 'AKTIF' and stock_tracked and stock - allocated < coalesce((th->>'stock_min')::int, 10);

  -- 9. Item order belum ter-mapping (7 hari terakhir)
  return query
  select 'sku', 'unmapped_items', 'medium', format('%s SKU marketplace belum ter-mapping (7 hari terakhir)', count(distinct (platform, coalesce(platform_sku_id, seller_sku)))),
    count(distinct (platform, coalesce(platform_sku_id, seller_sku)))::numeric, jsonb_build_object('items', count(*)), '/sku?tab=mapping', 'unmapped_items'
  from shop_order_items where order_date between d - 6 and d and sku_type = 'unmapped'
  having count(*) > 0;
end $$;

create or replace function public.alerts_evaluate()
returns jsonb language plpgsql security definer set search_path = public as $$
declare n_resolved int; n_open int;
begin
  with c as materialized (select * from alerts_candidates()),
  ins as (
    insert into ops_alerts (module, rule, severity, title, metric_value, context, link, dedup_key)
    select module, rule, severity, title, metric_value, context, link, dedup_key from c
    on conflict (dedup_key) where resolved_at is null do update set title = excluded.title, metric_value = excluded.metric_value, context = excluded.context
    returning 1
  )
  update ops_alerts set resolved_at = now()
  where resolved_at is null and dedup_key not in (select dedup_key from c) and (select count(*) from ins) >= 0;
  get diagnostics n_resolved = row_count;
  select count(*) into n_open from ops_alerts where resolved_at is null;
  insert into ops_action_log (action, source, details) values ('alerts_evaluate', 'system', jsonb_build_object('resolved', n_resolved, 'open', n_open));
  return jsonb_build_object('resolved', n_resolved, 'open', n_open);
end $$;

revoke all on function public.alerts_candidates(date) from public, anon, authenticated;
revoke all on function public.alerts_evaluate() from public, anon, authenticated;
