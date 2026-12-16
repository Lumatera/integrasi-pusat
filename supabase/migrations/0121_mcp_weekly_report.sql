-- Agregat siap pakai untuk laporan mingguan lewat MCP (ChatGPT/Claude), supaya model tidak menjumlahkan
-- ribuan baris mentah sendiri. Dipanggil server MCP (service role) per periode; perbandingan periode
-- sebelumnya dihitung di tool dengan memanggil fungsi yang sama dua kali. Semua uang dalam IDR.

-- 1. Channel: total toko dari mart_shop_daily (sama dengan halaman Shop), dipecah per sumber.
--    Live & video akun sendiri dan affiliate punya atribusi masing-masing dari marketplace;
--    "lainnya" = sisa (kartu produk, halaman toko, pencarian, iklan) dan hanya perkiraan.
create or replace function public.mcp_channel_performance(p_from date, p_to date)
returns jsonb language sql stable security definer set search_path = public as $$
  with tot as (
    select platform, sum(gmv) gmv, sum(orders) orders, sum(paid_orders) paid_orders, sum(units) units,
           sum(cancelled_orders) cancelled_orders, sum(cancel_amount) cancel_amount, sum(refund_amount) refund_amount,
           sum(net_revenue) net_revenue
    from mart_shop_daily where date between p_from and p_to and platform in ('shopee', 'tiktok_shop') group by 1
  ), daily as (
    select platform, jsonb_agg(jsonb_build_object('tanggal', d, 'gmv', g, 'order', o) order by d) harian
    from (select platform, date d, sum(gmv) g, sum(orders) o from mart_shop_daily
          where date between p_from and p_to and platform in ('shopee', 'tiktok_shop') group by 1, 2) x
    group by 1
  ), live as (
    select platform, sum(gmv) gmv, sum(orders) orders, sum(items_sold) units, count(*) sesi
    from live_sessions_host where session_date between p_from and p_to group by 1
  ), video as (
    select platform, sum(gmv) gmv, sum(sku_orders) orders, sum(items_sold) units, count(distinct video_id) video
    from video_metrics_daily where author_type = 'brand' and date between p_from and p_to group by 1
  ), aff as (
    select platform,
      case
        when platform = 'tiktok_shop' and channel = 'VIDEO' then 'affiliate_video'
        when platform = 'tiktok_shop' and channel = 'LIVE' then 'affiliate_live'
        when platform = 'tiktok_shop' and channel = 'SHOP' then 'affiliate_kartu_produk'
        when platform = 'shopee' and channel = 'Shopeevideo-Shopee' then 'affiliate_video'
        when platform = 'shopee' and channel = 'Shopeelive-Shopee' then 'affiliate_live'
        else 'affiliate_sosmed_eksternal'
      end ch,
      sum(gmv) gmv, count(distinct order_id) orders, sum(qty) units
    from kol_affiliate_orders
    where order_date between p_from and p_to
      and coalesce(order_status, '') not in ('Cancelled', 'RETURNED')
    group by 1, 2
  ), parts as (
    select platform, 'live_akun_sendiri' ch, gmv, orders, units from live
    union all select platform, 'video_akun_sendiri', gmv, orders, units from video
    union all select platform, ch, gmv, orders, units from aff
  ), per as (
    select t.platform, t.gmv, t.orders, t.paid_orders, t.units, t.cancelled_orders, t.cancel_amount, t.refund_amount, t.net_revenue,
      coalesce((select jsonb_object_agg(p.ch, jsonb_build_object('gmv', round(p.gmv), 'order', p.orders, 'unit', p.units,
                 'kontribusi_pct', case when t.gmv > 0 then round(100 * p.gmv / t.gmv, 1) end))
                from parts p where p.platform = t.platform), '{}'::jsonb) ch,
      greatest(t.gmv - coalesce((select sum(p.gmv) from parts p where p.platform = t.platform), 0), 0) sisa
    from tot t
  )
  select jsonb_build_object(
    'periode', jsonb_build_object('dari', p_from, 'sampai', p_to),
    'platform', coalesce(jsonb_object_agg(per.platform, jsonb_build_object(
      'gmv', round(per.gmv), 'order', per.orders, 'order_dibayar', per.paid_orders, 'unit', per.units,
      'order_batal', per.cancelled_orders, 'nilai_batal', round(per.cancel_amount), 'refund', round(per.refund_amount),
      'omzet_bersih', round(per.net_revenue),
      'rata_gmv_per_hari', round(per.gmv / (p_to - p_from + 1)),
      'channel', per.ch || jsonb_build_object('lainnya_perkiraan', jsonb_build_object('gmv', round(per.sisa),
        'kontribusi_pct', case when per.gmv > 0 then round(100 * per.sisa / per.gmv, 1) end)),
      'harian', (select harian from daily d where d.platform = per.platform)
    )), '{}'::jsonb),
    'catatan', 'GMV total = GMV kotor dari dashboard Shop (pembatalan & refund dipisah). Live/video akun sendiri dan affiliate memakai atribusi marketplace masing-masing; lainnya_perkiraan = sisa (kartu produk, halaman toko, pencarian, iklan) dan bisa meleset karena aturan atribusi berbeda.'
  ) from per
$$;

-- 2. Kreator affiliate: penjualan dari kol_affiliate_orders + traffic video dari video_metrics_daily.
create or replace function public.mcp_creator_performance(p_from date, p_to date, p_platform text default null, p_limit int default 20)
returns jsonb language sql stable security definer set search_path = public as $$
  with s as (
    select platform, lower(creator_username) u, max(creator_username) username, max(creator_name) nama, max(creator_id) creator_id,
      count(distinct order_id) filter (where coalesce(order_status, '') not in ('Cancelled', 'RETURNED')) orders,
      sum(qty) filter (where coalesce(order_status, '') not in ('Cancelled', 'RETURNED')) unit,
      sum(gmv) filter (where coalesce(order_status, '') not in ('Cancelled', 'RETURNED')) gmv,
      sum(commission) filter (where coalesce(order_status, '') not in ('Cancelled', 'RETURNED')) komisi,
      count(distinct order_id) filter (where order_status in ('Cancelled', 'RETURNED')) order_batal,
      count(distinct content_id) konten_terjual,
      count(distinct seller_sku) produk
    from kol_affiliate_orders
    where order_date between p_from and p_to and creator_username is not null
      and (p_platform is null or platform = p_platform)
    group by 1, 2
  ), sc as (
    select platform, lower(creator_username) u, jsonb_object_agg(channel, g) channel_gmv from (
      select platform, creator_username, coalesce(channel, '-') channel, round(sum(gmv)) g from kol_affiliate_orders
      where order_date between p_from and p_to and creator_username is not null and (p_platform is null or platform = p_platform)
        and coalesce(order_status, '') not in ('Cancelled', 'RETURNED')
      group by 1, 2, 3) x group by 1, 2
  ), v as (
    select platform, lower(creator_username) u, max(creator_username) username, max(creator_name) nama,
      count(distinct video_id) video, sum(views) views, sum(product_impressions) impresi, sum(product_clicks) klik,
      sum(gmv) gmv_video
    from video_metrics_daily
    where author_type = 'affiliate' and date between p_from and p_to and creator_username is not null
      and (p_platform is null or platform = p_platform)
    group by 1, 2
  ), j as (
    select coalesce(s.platform, v.platform) platform, coalesce(s.username, v.username) username, coalesce(s.nama, v.nama) nama, s.creator_id,
      coalesce(s.orders, 0) orders, coalesce(s.unit, 0) unit, coalesce(s.gmv, 0) gmv, coalesce(s.komisi, 0) komisi,
      coalesce(s.order_batal, 0) order_batal, coalesce(s.produk, 0) produk, sc.channel_gmv,
      coalesce(v.video, 0) video, coalesce(v.views, 0) views, coalesce(v.impresi, 0) impresi, coalesce(v.klik, 0) klik
    from s full join v on v.platform = s.platform and v.u = s.u
    left join sc on sc.platform = s.platform and sc.u = s.u
  ), r as (
    select j.*, to_jsonb(j) || jsonb_build_object('gmv', round(j.gmv), 'komisi', round(j.komisi),
      'ctr_pct', case when j.impresi > 0 then round(100.0 * j.klik / j.impresi, 2) end,
      'konversi_pct', case when j.klik > 0 then round(100.0 * j.orders / j.klik, 2) end) row
    from j
  )
  select jsonb_build_object(
    'periode', jsonb_build_object('dari', p_from, 'sampai', p_to),
    'ringkasan', (select jsonb_build_object('kreator_berjualan', count(*) filter (where gmv > 0), 'kreator_dengan_video', count(*) filter (where video > 0),
       'gmv', round(sum(gmv)), 'order', sum(orders), 'komisi', round(sum(komisi))) from r),
    'top_gmv', (select coalesce(jsonb_agg(row order by gmv desc), '[]') from (select * from r where gmv > 0 order by gmv desc limit p_limit) x),
    'top_order', (select coalesce(jsonb_agg(row order by orders desc), '[]') from (select * from r where orders > 0 order by orders desc limit 10) x),
    'top_traffic', (select coalesce(jsonb_agg(row order by klik desc), '[]') from (select * from r where klik > 0 order by klik desc limit 10) x),
    'top_konversi', (select coalesce(jsonb_agg(row order by orders::numeric / klik desc), '[]') from (select * from r where klik >= 50 and orders > 0 order by orders::numeric / klik desc limit 10) x),
    'traffic_tanpa_penjualan', (select coalesce(jsonb_agg(row order by klik desc), '[]') from (select * from r where gmv = 0 and (klik > 0 or views >= 1000) order by klik desc, views desc limit 15) x),
    'catatan', 'Penjualan dari pesanan affiliate (tanpa yang batal/retur). Views/klik dari video affiliate yang tercatat; kreator live-only atau link eksternal tidak punya data traffic. top_konversi hanya kreator dengan ≥50 klik.'
  )
$$;

-- 3. Konten: per video (brand/affiliate) dan per sesi live akun sendiri.
create or replace function public.mcp_content_performance(p_from date, p_to date, p_platform text default null,
  p_jenis text default 'semua', p_pembuat text default 'semua', p_limit int default 20)
returns jsonb language sql stable security definer set search_path = public as $$
  with v as (
    select platform, video_id, max(title) judul, max(creator_username) kreator, max(author_type) pembuat, min(post_time) diunggah,
      sum(views) views, sum(likes) likes, sum(comments) komentar, sum(shares) share, sum(product_impressions) impresi,
      sum(product_clicks) klik, sum(sku_orders) orders, sum(items_sold) unit, sum(gmv) gmv
    from video_metrics_daily
    where date between p_from and p_to and (p_platform is null or platform = p_platform)
      and (p_pembuat = 'semua' or author_type = case p_pembuat when 'brand' then 'brand' else 'affiliate' end)
    group by 1, 2
  ), vr as (
    select gmv, views, to_jsonb(v) || jsonb_build_object('gmv', round(gmv),
      'ctr_pct', case when impresi > 0 then round(100.0 * klik / impresi, 2) end,
      'konversi_pct', case when klik > 0 then round(100.0 * orders / klik, 2) end) row
    from v
  ), l as (
    select platform, session_id, title judul, host_code host, start_time mulai, round(duration_min) durasi_menit,
      round(gmv) gmv, orders, items_sold unit, views, peak_viewers puncak_penonton, product_clicks klik,
      case when product_clicks > 0 then round(100.0 * orders / product_clicks, 2) end konversi_pct
    from live_sessions_host
    where session_date between p_from and p_to and (p_platform is null or platform = p_platform)
  )
  select jsonb_build_object(
    'periode', jsonb_build_object('dari', p_from, 'sampai', p_to),
    'video', case when p_jenis in ('semua', 'video') then jsonb_build_object(
      'ringkasan', (select jsonb_build_object('jumlah_video', count(*), 'video_terjual', count(*) filter (where gmv > 0),
         'views', sum(views), 'klik', sum(klik), 'order', sum(orders), 'gmv', round(sum(gmv))) from v),
      'top_gmv', (select coalesce(jsonb_agg(row order by gmv desc), '[]') from (select * from vr where gmv > 0 order by gmv desc limit p_limit) x),
      'top_views', (select coalesce(jsonb_agg(row order by views desc), '[]') from (select * from vr order by views desc nulls last limit 10) x)
    ) end,
    'live', case when p_jenis in ('semua', 'live') and p_pembuat <> 'affiliate' then jsonb_build_object(
      'ringkasan', (select jsonb_build_object('sesi', count(*), 'gmv', sum(gmv), 'order', sum(orders), 'views', sum(views)) from l),
      'per_host', (select coalesce(jsonb_agg(h order by (h->>'gmv')::numeric desc), '[]') from (
         select jsonb_build_object('host', coalesce(host, '(belum terpetakan)'), 'sesi', count(*), 'gmv', sum(gmv), 'order', sum(orders),
           'durasi_menit', sum(durasi_menit)) h from l group by host) x),
      'top_sesi', (select coalesce(jsonb_agg(to_jsonb(x) order by x.gmv desc), '[]') from (select * from l order by gmv desc nulls last limit p_limit) x)
    ) end,
    'catatan', 'Metrik video harian dijumlahkan dalam periode (views = views di periode ini, bukan sejak unggah). Live hanya akun toko sendiri; live affiliate ada di performa_kreator.'
  )
$$;

-- 4. Iklan: TikTok per campaign (GMV Max / Auction), Shopee iklan produk manual per campaign + total akun.
create or replace function public.mcp_ads_performance(p_from date, p_to date)
returns jsonb language sql stable security definer set search_path = public as $$
  with tt as (
    select campaign_id, max(campaign_name) nama,
      case when max(source_endpoint) like 'gmv_max%' then 'GMV Max' else 'Auction' end jenis,
      sum(spend) spend, sum(impressions) impresi, sum(clicks) klik, sum(conversions) konversi, sum(revenue) gmv
    from ads_campaign_daily
    where platform = 'tiktok_ads' and date between p_from and p_to
      and source_endpoint not like '%AUCTION_ADVERTISER%' -- baris level akun, bukan campaign (hindari hitung ganda)
    group by 1
  ), sp_m as (
    select distinct on (c->>'campaign_id', m->>'date')
      c->>'campaign_id' campaign_id, c->>'ad_name' nama, c->>'campaign_placement' penempatan,
      coalesce((m->>'expense')::numeric, 0) spend, coalesce((m->>'impression')::numeric, 0) impresi,
      coalesce((m->>'clicks')::numeric, 0) klik, coalesce((m->>'broad_order')::numeric, 0) orders,
      coalesce((m->>'broad_gmv')::numeric, 0) gmv
    from affiliate_api_data d,
         jsonb_array_elements(coalesce(d.payload->'campaign_list', '[]'::jsonb)) c,
         jsonb_array_elements(coalesce(c->'metrics_list', '[]'::jsonb)) m
    where d.api = 'shopee.ads_product_daily' and c->>'ad_type' = 'manual'
      and to_date(m->>'date', 'DD-MM-YYYY') between p_from and p_to
    order by c->>'campaign_id', m->>'date', d.fetched_at desc
  ), sp as (
    select campaign_id, max(nama) nama, max(penempatan) penempatan, sum(spend) spend, sum(impresi) impresi, sum(klik) klik, sum(orders) orders, sum(gmv) gmv
    from sp_m group by 1
  ), sp_acc as (
    select sum(expense) spend, sum(impression) impresi, sum(clicks) klik, sum(broad_order) orders, sum(broad_gmv) gmv
    from shopee_ads_daily where stat_date between p_from and p_to
  ), rows as (
    select 'tiktok' platform, jenis, campaign_id, nama, null penempatan, spend, impresi, klik, konversi orders, gmv from tt
    union all select 'shopee', 'Iklan produk manual', campaign_id, nama, penempatan, spend, impresi, klik, orders, gmv from sp
  ), fmt as (
    select spend, gmv, jsonb_build_object('platform', platform, 'jenis', jenis, 'campaign_id', campaign_id, 'nama', nama, 'penempatan', penempatan,
      'spend', round(spend), 'impresi', impresi, 'klik', klik, 'order', round(orders), 'gmv', round(gmv),
      'ctr_pct', case when impresi > 0 then round(100.0 * klik / impresi, 2) end,
      'cpc', case when klik > 0 then round(spend / klik) end,
      'konversi_pct', case when klik > 0 then round(100.0 * orders / klik, 2) end,
      'roas', case when spend > 0 then round(gmv / spend, 2) end) row
    from rows where spend > 0 or gmv > 0
  )
  select jsonb_build_object(
    'periode', jsonb_build_object('dari', p_from, 'sampai', p_to),
    'per_jenis', (select coalesce(jsonb_agg(x), '[]') from (
       select platform, jenis, count(*) campaign, round(sum(spend)) spend, round(sum(gmv)) gmv, sum(klik) klik, sum(impresi) impresi,
         case when sum(spend) > 0 then round(sum(gmv) / sum(spend), 2) end roas
       from rows where spend > 0 or gmv > 0 group by 1, 2 order by 1, 2) x),
    'shopee_total_akun', (select jsonb_build_object('spend', round(spend), 'gmv', round(gmv), 'order', orders, 'klik', klik, 'impresi', impresi,
       'roas', case when spend > 0 then round(gmv / spend, 2) end,
       'spend_selain_manual', round(spend - coalesce((select sum(spend) from sp), 0))) from sp_acc),
    'campaign', (select coalesce(jsonb_agg(row order by spend desc), '[]') from (select * from fmt order by spend desc limit 60) x),
    'terbaik_roas', (select coalesce(jsonb_agg(row), '[]') from (select row from fmt where spend >= 100000 order by gmv / spend desc limit 5) x),
    'terendah_roas', (select coalesce(jsonb_agg(row), '[]') from (select row from fmt where spend >= 100000 order by gmv / spend asc limit 5) x),
    'catatan', 'GMV iklan = atribusi marketplace (TikTok: gross revenue campaign; Shopee: broad GMV). Shopee API hanya memberi rincian iklan produk manual; iklan otomatis/GMV Max, LIVE Ads, dan External Ads Shopee masuk spend_selain_manual tanpa rincian campaign. GMV GMV Max TikTok bisa melebihi GMV toko karena TikTok mengatribusikan semua pesanan yang tersentuh iklan (termasuk yang kemudian batal) dan antar-campaign bisa tumpang tindih: jangan dijumlahkan dengan GMV channel. Campaign Auction TikTok tidak membawa GMV per campaign dari API. terbaik/terendah hanya campaign dengan spend ≥ Rp100.000.'
  )
$$;

revoke all on function public.mcp_channel_performance(date, date) from public, anon, authenticated;
revoke all on function public.mcp_creator_performance(date, date, text, int) from public, anon, authenticated;
revoke all on function public.mcp_content_performance(date, date, text, text, text, int) from public, anon, authenticated;
revoke all on function public.mcp_ads_performance(date, date) from public, anon, authenticated;
