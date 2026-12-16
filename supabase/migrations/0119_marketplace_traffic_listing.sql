-- 0119 Traffic produk & status listing marketplace (kebutuhan audit Final Sale tim Marketplace).
--
-- Shopee: Open API tidak punya data pengunjung toko. Yang tersedia: views KUMULATIF per produk
--   (product.get_item_extra_info). Disnapshot tiap jam; selisih antar snapshot = page views produk per jam.
--   Pengunjung unik toko tetap tidak tersedia dari API (hanya Seller Centre).
-- TikTok: traffic toko per jam sudah ada di tiktok_live_hourly (nama lama; isinya performa SELURUH toko).
--   Per produk: analytics shop_products (CTR, GMV, order) + detail 202509 (impresi, page views, CVR per sumber).
-- Listing: status, stok, harga per SKU dari product API kedua platform (snapshot terbaru).
-- Voucher & promo sudah tersinkron di promo_campaigns (tiap 3 jam).

create table if not exists shopee_item_snapshots (
  item_id bigint not null,
  stat_date date not null,           -- tanggal WIB
  stat_hour smallint not null,       -- jam WIB 0–23 saat snapshot (diperbarui sampai jam berganti)
  connection_id uuid,
  views bigint, likes bigint, sale bigint, comment_count bigint,
  rating numeric,
  snapshot_at timestamptz not null default now(),
  primary key (item_id, stat_date, stat_hour)
);

create table if not exists mp_listings (
  platform text not null,            -- shopee | tiktok_shop
  product_id text not null,
  sku_id text not null,              -- '-' bila produk tanpa varian
  seller_sku text,
  title text,
  product_status text,               -- Shopee: NORMAL/UNLIST/BANNED…; TikTok: ACTIVATE/SELLER_DEACTIVATED/…
  sku_status text,
  stock integer,
  price numeric,                     -- harga jual saat ini (IDR), setelah diskon bila API menyediakan
  original_price numeric,
  synced_at timestamptz not null default now(),
  primary key (platform, product_id, sku_id)
);
create index if not exists mp_listings_sku_idx on mp_listings(seller_sku);

create table if not exists tiktok_product_daily (
  stat_date date not null,
  product_id text not null,
  impressions bigint, page_views bigint, unique_page_views bigint,
  ctr numeric,                       -- rasio 0–1 (klik/impresi) dari TikTok
  conversion_rate numeric,           -- rasio 0–1 (pembeli/pengunjung halaman), rata-rata sumber
  orders integer, units_sold integer,
  gmv numeric,                       -- IDR (currency=LOCAL)
  breakdown jsonb,                   -- per sumber: LIVE / VIDEO / PRODUCT_CARD
  synced_at timestamptz not null default now(),
  primary key (stat_date, product_id)
);

alter table shopee_item_snapshots enable row level security;
alter table mp_listings enable row level security;
alter table tiktok_product_daily enable row level security;
revoke all on shopee_item_snapshots, mp_listings, tiktok_product_daily from anon, authenticated;

-- Page views Shopee per produk per jam = views snapshot ini − snapshot sebelumnya (jam yang tidak tersnapshot
-- membuat selisih menumpuk ke jam berikutnya; nilai negatif dari koreksi Shopee dibuat 0).
create or replace view shopee_item_traffic_hourly with (security_invoker = true) as
select s.item_id, s.stat_date, s.stat_hour, s.views,
       greatest(s.views - lag(s.views) over w, 0) as page_views,
       greatest(s.sale - lag(s.sale) over w, 0) as sold_delta
from shopee_item_snapshots s
window w as (partition by s.item_id order by s.stat_date, s.stat_hour);
revoke all on shopee_item_traffic_hourly from anon, authenticated;

-- Traffic toko per jam, kedua platform, satu bentuk. Shopee hanya page views produk (tanpa pengunjung unik).
create or replace function mp_traffic_hourly(p_from date, p_to date)
returns table(platform text, stat_date date, stat_hour int, visitors bigint, page_views bigint,
              impressions bigint, clicks bigint, orders bigint, gmv numeric)
language sql stable set search_path = public as $$
  with o as (
    select platform, (created_at at time zone 'Asia/Jakarta')::date d,
           extract(hour from created_at at time zone 'Asia/Jakarta')::int h,
           count(*) n, sum(gmv) g
    from shop_orders
    where created_at >= (p_from::timestamp at time zone 'Asia/Jakarta')
      and created_at < ((p_to + 1)::timestamp at time zone 'Asia/Jakarta')
      and platform in ('shopee', 'tiktok_shop')
    group by 1, 2, 3
  ), t as (
    select 'tiktok_shop'::text p, stat_date d, hour_index h, sum(visitors)::bigint v, null::bigint pv,
           sum(product_impressions)::bigint imp, sum(product_clicks)::bigint clk
    from tiktok_live_hourly where stat_date between p_from and p_to group by 2, 3
  ), s as (
    select 'shopee'::text p, stat_date d, stat_hour::int h, null::bigint v, sum(page_views)::bigint pv,
           null::bigint imp, null::bigint clk
    from shopee_item_traffic_hourly where stat_date between p_from and p_to group by 2, 3
  ), tr as (select * from t union all select * from s)
  select coalesce(tr.p, o.platform), coalesce(tr.d, o.d), coalesce(tr.h, o.h),
         tr.v, tr.pv, tr.imp, tr.clk, coalesce(o.n, 0), coalesce(o.g, 0)
  from tr full join o on o.platform = tr.p and o.d = tr.d and o.h = tr.h
  order by 1, 2, 3;
$$;
revoke all on function mp_traffic_hourly(date, date) from anon, authenticated;
