-- 0117 Laporan harian "Daily Pareto Sales Intelligence" (tugas Pak Jefri, DM tiap 08.30 WIB mulai 17 Des 2026).
-- Satu RPC mengumpulkan semua angka laporan dalam satu JSON; format pesan + pengiriman Slack ada di Edge Function.
-- Aturan: data kosong = null (ditulis N/A), bukan 0. GMV atribusi iklan TIDAK dijumlah dengan GMV toko.
-- Definisi GMV: gross = semua pesanan (termasuk batal/belum bayar, tidak pernah dikurangi),
-- paid = status_group 'paid', net = gross - batal - refund.

insert into ops_settings(key, value, updated_at)
values ('pareto_targets', jsonb_build_object(
  'daily_gmv', 300000000,          -- target total Rp300 jt/hari (pesan Pak Jefri 16 Des)
  'final_sale_gmv', 195830000,     -- Final Sale Rp195,83 jt/hari
  'final_sale_pcs', 1718,          -- Final Sale 1.718 pcs/hari
  'priority_skus', jsonb_build_array('SCNT-925-50-BOX-U','SCNT-925-100-BOX-U','SCNT-505-JL-100-BOX-U','SCNT-925-ARI-50-BOX-U','SCNT-PLCE-100-BOX-U'),
  'guard_prefixes', jsonb_build_array('SCNT-DOM','SCNT-SIDE')  -- jaga ketersediaan Dominant & Side Effect
), now())
on conflict (key) do nothing;

create table if not exists ops_report_deliveries (
  report text not null,
  report_date date not null,
  channel text not null,
  status text not null default 'pending',   -- pending | sent | failed
  message_ts text,
  error text,
  payload jsonb,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  primary key (report, report_date, channel)  -- cegah kirim ganda per hari
);
alter table ops_report_deliveries enable row level security;
revoke all on ops_report_deliveries from anon, authenticated;

create or replace function report_pareto_daily(p_date date default null, p_cut time default null)
returns jsonb
language plpgsql
stable
set search_path = public
as $$
declare
  d   date := coalesce(p_date, (now() at time zone 'Asia/Jakarta')::date);  -- tanggal laporan (pagi dikirim)
  h1  date := d - 1;                                                          -- H-1 hari penuh
  cut time := coalesce(p_cut, (now() at time zone 'Asia/Jakarta')::time);    -- jam tarik
  m0  date := date_trunc('month', h1)::date;
  pm0 date := (date_trunc('month', h1) - interval '1 month')::date;
  pm1 date := least((pm0 + (h1 - m0))::date, (date_trunc('month', h1) - interval '1 day')::date);
  tg  jsonb := coalesce((select value from ops_settings where key = 'pareto_targets'), '{}');
  days_m int := extract(day from (date_trunc('month', h1) + interval '1 month - 1 day'))::int;
  r jsonb;
begin
  with o as (
    select platform, status_group, gmv, cancel_amount, refund_amount, units,
           (created_at at time zone 'Asia/Jakarta') t
    from shop_orders
    where currency = 'IDR'
      and created_at >= (least(pm0, h1 - 7)::timestamp at time zone 'Asia/Jakarta')
      and created_at <  ((d + 1)::timestamp at time zone 'Asia/Jakarta')
  ),
  agg as (
    select k, platform,
           count(*) orders,
           sum(gmv) gross,
           sum(gmv) filter (where status_group = 'paid') paid,
           sum(gmv - coalesce(cancel_amount,0) - coalesce(refund_amount,0)) net,
           sum(coalesce(cancel_amount,0)) cancel,
           sum(coalesce(refund_amount,0)) refund,
           count(*) filter (where status_group = 'cancelled') cancel_orders,
           sum(units) pcs,
           sum(units) filter (where status_group <> 'cancelled') pcs_net
    from o, lateral (values
      (case when t::date = h1 then 'h1' end),
      (case when t::date = h1 - 7 then 'h8' end),
      (case when t::date = d and t::time <= cut then 'today' end),
      (case when t::date = h1 and t::time <= cut then 'h1_cut' end),
      (case when t::date = d - 7 and t::time <= cut then 'd7_cut' end),
      (case when t::date between h1 - 6 and h1 then 'w7' end),
      (case when t::date between m0 and h1 then 'mtd' end),
      (case when t::date between pm0 and pm1 then 'pmtd' end)
    ) v(k)
    where k is not null
    group by grouping sets ((k, platform), (k))
  ),
  per as (
    select k, jsonb_object_agg(coalesce(platform, 'total'), jsonb_build_object(
      'orders', orders, 'gross', gross, 'paid', coalesce(paid, 0), 'net', net,
      'cancel', cancel, 'refund', refund, 'cancel_orders', cancel_orders,
      'pcs', pcs, 'pcs_net', pcs_net,
      'aov', case when orders > 0 then round(gross / orders) end)) j
    from agg group by k
  ),
  tt as (  -- traffic & sumber GMV TikTok per hari (tabel bernama "live_hourly", isinya traffic toko per jam)
    select stat_date,
           sum(gmv) gmv, sum(live_attributed_gmv) live, sum(video_attributed_gmv) video,
           sum(product_card_attributed_gmv) card, sum(visitors) visitors, sum(customers) customers,
           sum(orders_count) orders, sum(product_clicks) product_clicks, sum(product_impressions) impressions,
           count(*) hours, max(synced_at) synced_at
    from tiktok_live_hourly where stat_date in (h1, h1 - 7) group by 1
  ),
  lv as (
    select s.*, coalesce(s.host_code, s.host) host_label
    from live_sessions_host s
    where s.session_date = h1  -- gmv live_sessions sudah IDR (sesi TikTok berlabel USD sudah dikonversi lewat fx_rate)
  ),
  lvp as (
    select platform,
      count(*) filter (where host_type = 'toko') sessions,
      sum(duration_min) filter (where host_type = 'toko') minutes,
      sum(gmv) filter (where host_type = 'toko') gmv,
      sum(orders) filter (where host_type = 'toko') orders,
      sum(viewers) filter (where host_type = 'toko') viewers,
      sum(views) filter (where host_type = 'toko') views,
      sum(product_clicks) filter (where host_type = 'toko') product_clicks,
      count(*) filter (where host_type = 'toko' and coalesce(gmv, 0) = 0 and coalesce(views, 0) = 0) sessions_no_metric,
      -- view live_sessions_host hanya memuat sesi toko; affiliate dihitung langsung dari live_sessions
      (select count(*) from live_sessions a where a.session_date = h1 and a.platform = lv.platform and a.host_type = 'affiliate') aff_sessions,
      (select sum(a.gmv) from live_sessions a where a.session_date = h1 and a.platform = lv.platform and a.host_type = 'affiliate') aff_gmv
    from lv group by platform
  ),
  lv_rank as (
    select platform, jsonb_agg(jsonb_build_object(
      'host', host_label, 'start', to_char(start_time at time zone 'Asia/Jakarta', 'HH24:MI'),
      'end', to_char(end_time at time zone 'Asia/Jakarta', 'HH24:MI'),
      'minutes', duration_min, 'gmv', gmv, 'orders', orders, 'views', views, 'viewers', viewers,
      'product_clicks', product_clicks, 'ctr', ctr, 'title', left(title, 80), 'session_id', session_id)
      order by gmv desc nulls last) sessions
    from lv where host_type = 'toko' group by platform
  ),
  lt as (
    select platform, target from live_targets where host_code = '' and month = m0
  ),
  it as (
    select i.sku_type, i.sku_target_id, i.platform, i.order_date,
           i.qty - coalesce(i.cancelled_qty, 0) - coalesce(i.returned_qty, 0) q, i.gmv
    from shop_order_items i
    where i.order_date between h1 - 6 and h1
  ),
  sku as (
    select s.sku_code code, s.name, s.stock, s.stock_tracked,
           sum(it.gmv) filter (where it.order_date = h1) gmv_h1,
           sum(it.q) filter (where it.order_date = h1) qty_h1,
           sum(it.q) qty_7d
    from it join sku_single s on it.sku_type = 'single' and s.id = it.sku_target_id
    group by s.id, s.sku_code, s.name, s.stock, s.stock_tracked
  ),
  sku_pf as (  -- qty H-1 per platform per SKU
    select s.sku_code code, jsonb_object_agg(it.platform, it.qq) pf
    from (select sku_target_id, platform, sum(q) qq from it where sku_type = 'single' and order_date = h1 group by 1, 2) it
    join sku_single s on s.id = it.sku_target_id group by s.sku_code
  ),
  sku_j as (
    select jsonb_agg(jsonb_build_object(
      'code', sku.code, 'name', sku.name, 'gmv_h1', sku.gmv_h1, 'qty_h1', sku.qty_h1,
      'qty_h1_platform', sku_pf.pf,
      'velocity_7d', round(sku.qty_7d / 7.0, 1),
      'stock', case when sku.stock_tracked is false then null else sku.stock end,
      'days_left', case when sku.stock_tracked is not false and sku.qty_7d > 0 then round(sku.stock / (sku.qty_7d / 7.0), 1) end,
      'priority', tg->'priority_skus' ? sku.code,
      'guard', exists (select 1 from jsonb_array_elements_text(tg->'guard_prefixes') g where sku.code like g || '%'))
      order by sku.gmv_h1 desc nulls last) j
    from sku left join sku_pf using (code)
  ),
  ads as (
    select 'tiktok_gmv_max' ch, sum(spend) spend, sum(revenue) revenue, max(normalized_at) synced_at
      from ads_campaign_daily where platform = 'tiktok_ads' and source_endpoint = 'gmv_max/report/get' and date = h1
    union all
    select 'tiktok_auction', sum(spend), null, max(normalized_at)
      from ads_campaign_daily where platform = 'tiktok_ads' and source_endpoint like '%AUCTION_CAMPAIGN%' and date = h1
    union all
    select 'shopee_ads', sum(expense), sum(broad_gmv), max(synced_at)
      from shopee_ads_daily where stat_date = h1 and coalesce(currency, 'IDR') = 'IDR'
    union all
    select 'meta', sum(spend), sum(coalesce(catalog_value, 0) + coalesce(web_value, 0)), max(synced_at)
      from meta_ads_daily where stat_date = h1 and currency = 'IDR'
  ),
  ads_top as (
    select jsonb_agg(x order by (x->>'spend')::numeric desc) j from (
      select jsonb_build_object('channel', case when source_endpoint = 'gmv_max/report/get' then 'TikTok GMV Max' else 'Shopee Ads' end,
        'campaign', coalesce(max(campaign_name), campaign_id), 'spend', sum(spend), 'revenue', sum(revenue),
        'roas', case when sum(spend) > 0 then round(sum(revenue) / sum(spend), 2) end) x
      from ads_campaign_daily
      where date = h1 and (source_endpoint = 'gmv_max/report/get' or platform = 'shopee_ads')
      group by source_endpoint, campaign_id
      having sum(spend) > 0
      order by sum(spend) desc limit 8) t
  ),
  fresh as (
    select jsonb_build_object(
      'shop_orders', (select jsonb_object_agg(platform, ts) from (select platform, max(source_synced_at) ts from shop_orders where created_at >= now() - interval '3 days' group by 1) f),
      'tiktok_traffic', (select max(synced_at) from tiktok_live_hourly where stat_date >= h1),
      'live_sessions', (select max(normalized_at) from live_sessions where session_date >= h1),
      'ads_campaign_daily', (select max(normalized_at) from ads_campaign_daily where date >= h1),
      'meta_ads', (select max(synced_at) from meta_ads_daily where stat_date >= h1),
      'stock', (select max(updated_at) from sku_single)) j
  )
  select jsonb_build_object(
    'report_date', d, 'h1', h1, 'cut', to_char(cut, 'HH24:MI'),
    'generated_at', now(),
    'mtd_range', jsonb_build_array(m0, h1), 'pmtd_range', jsonb_build_array(pm0, pm1),
    'targets', tg || jsonb_build_object('days_in_month', days_m, 'mtd_days', h1 - m0 + 1),
    'sales', (select jsonb_object_agg(k, j) from per),
    'tiktok_traffic', (select jsonb_object_agg(stat_date::text, to_jsonb(tt) - 'stat_date') from tt),
    'live', jsonb_build_object(
      'by_platform', (select jsonb_object_agg(platform, to_jsonb(lvp) - 'platform') from lvp),
      'sessions', (select jsonb_object_agg(platform, sessions) from lv_rank),
      'targets_month', (select jsonb_object_agg(platform, target) from lt)),
    'skus', (select j from sku_j),
    'ads', jsonb_build_object(
      'channels', (select jsonb_object_agg(ch, jsonb_build_object('spend', spend, 'revenue', revenue,
                    'roas', case when spend > 0 and revenue is not null then round(revenue / spend, 2) end, 'synced_at', synced_at)) from ads),
      'top_campaigns', (select j from ads_top)),
    'freshness', (select j from fresh)
  ) into r;
  return r;
end $$;

revoke all on function report_pareto_daily(date, time) from public, anon, authenticated;

-- Klaim kirim atomik: true hanya untuk pemanggil pertama per (laporan, tanggal, tujuan), atau ulang kalau sebelumnya gagal.
create or replace function report_delivery_claim(p_report text, p_date date, p_channel text)
returns boolean
language sql
volatile
set search_path = public
as $$
  with ins as (
    insert into ops_report_deliveries(report, report_date, channel, status)
    values (p_report, p_date, p_channel, 'pending')
    on conflict (report, report_date, channel) do update
      set status = 'pending', error = null, created_at = now()
      where ops_report_deliveries.status = 'failed'
    returning 1
  )
  select exists (select 1 from ins);
$$;
revoke all on function report_delivery_claim(text, date, text) from public, anon, authenticated;

-- Penerima = daftar ID user/channel Slack, diisi langsung di ops_settings (tidak ditulis di repo).
-- Mode uji dulu ke tim CTDO; setelah lolos uji diganti ke penerima akhir.
insert into ops_settings(key, value, updated_at)
values ('pareto_recipients', '[]'::jsonb, now())
on conflict (key) do nothing;

-- Kirim tiap hari 08.30 WIB (01.30 UTC). Route Next.js memverifikasi x-cron-secret dari Vault,
-- membaca slack_bot_token dari Vault, dan menolak kirim ganda lewat report_delivery_claim.
select cron.unschedule('pareto-report') where exists (select 1 from cron.job where jobname = 'pareto-report');
select cron.schedule('pareto-report', '30 1 * * *', $cron$
  select net.http_post(
    url := 'https://integrasi-pusat.vercel.app/api/report/pareto',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', public.read_secret('cron_secret')),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000);
$cron$);
