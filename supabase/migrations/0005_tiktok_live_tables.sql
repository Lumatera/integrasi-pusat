-- Data LIVE TikTok Shop, dipisah dari tiktok_orders agar dashboard performa LIVE
-- bisa membaca tabel sendiri. Sumber: scope data.shop_analytics.public.read (akun seller).

-- 1. Ringkasan per sesi LIVE (GET /analytics/202609/shop_lives/performance)
create table if not exists public.tiktok_live_sessions (
  connection_id uuid not null references public.marketplace_connections(id) on delete cascade,
  live_id text not null,
  account_type text not null check (account_type in ('OFFICIAL_ACCOUNTS','MARKETING_ACCOUNTS','AFFILIATE_ACCOUNTS')),
  title text,
  author_type text,
  creator_open_id text,
  creator_user_name text,
  creator_nick_name text,
  creator_country text,
  start_time timestamptz,
  end_time timestamptz,
  currency text,
  -- penjualan
  live_gmv numeric,
  live_attributed_gmv numeric,
  live_indirect_gmv numeric,
  gmv_with_tiktok_coupons numeric,
  live_attributed_items_sold integer,
  live_attributed_orders integer,
  live_attributed_sku_orders integer,
  created_sku_orders integer,
  attributed_customers integer,
  products_sold integer,
  products_added integer,
  aov numeric,
  avg_live_auction_price numeric,
  live_auction_attributed_gmv numeric,
  payment_rate numeric,
  gmv_per_hour numeric,
  show_gpm numeric,
  watch_gpm numeric,
  -- traffic
  impressions bigint,
  views bigint,
  viewers bigint,
  pcu integer,
  acu integer,
  product_impressions bigint,
  product_clicks bigint,
  ctr numeric,
  live_ctr numeric,
  tap_through_rate numeric,
  ctor numeric,
  ctor_sku_order numeric,
  order_rate_sku_orders numeric,
  avg_viewing_duration integer,
  avg_viewing_duration_per_viewer integer,
  over_1m_views bigint,
  over_1m_live_viewing_rate numeric,
  -- interaksi
  likes integer,
  comments integer,
  shares integer,
  new_followers integer,
  like_rate numeric,
  comment_rate numeric,
  share_rate numeric,
  follow_rate numeric,
  raw jsonb,
  source_updated_at timestamptz,
  fetched_at timestamptz not null default now(),
  primary key (connection_id, live_id)
);
create index if not exists tiktok_live_sessions_start_idx on public.tiktok_live_sessions (connection_id, start_time desc);

-- 2. Performa LIVE per hari (GET /analytics/202609/shop_lives/overview_performance, granularity=1D)
create table if not exists public.tiktok_live_daily (
  connection_id uuid not null references public.marketplace_connections(id) on delete cascade,
  day date not null,
  currency text,
  live_gmv numeric,
  live_attributed_gmv numeric,
  live_indirect_gmv numeric,
  live_auction_attributed_gmv numeric,
  live_attributed_items_sold integer,
  live_attributed_sku_orders integer,
  live_auction_attributed_items_sold integer,
  live_auction_attributed_sku_orders integer,
  views bigint,
  product_impressions bigint,
  live_ctr numeric,
  ctor_sku_order numeric,
  avg_viewing_duration integer,
  avg_live_auction_price numeric,
  show_gpm numeric,
  raw jsonb,
  source_updated_at timestamptz,
  fetched_at timestamptz not null default now(),
  primary key (connection_id, day)
);

-- 3. Performa per menit dalam sesi LIVE (GET /analytics/202510/shop_lives/{live_id}/performance_per_minutes)
create table if not exists public.tiktok_live_minutes (
  connection_id uuid not null references public.marketplace_connections(id) on delete cascade,
  live_id text not null,
  start_time timestamptz not null,
  end_time timestamptz,
  gmv numeric,
  items_sold integer,
  customers integer,
  sku_orders integer,
  main_orders integer,
  created_sku_orders integer,
  viewers integer,
  views integer,
  impressions integer,
  product_impressions integer,
  product_clicks integer,
  ctr numeric,
  enter_room_rate numeric,
  new_followers integer,
  shares integer,
  comments integer,
  likes integer,
  avg_price numeric,
  gpm numeric,
  raw jsonb,
  fetched_at timestamptz not null default now(),
  primary key (connection_id, live_id, start_time)
);

-- 4. Produk yang tampil di LIVE (GET /analytics/202512/shop/{live_id}/products_performance)
create table if not exists public.tiktok_live_products (
  connection_id uuid not null references public.marketplace_connections(id) on delete cascade,
  live_id text not null,
  product_id text not null,
  product_name text,
  direct_gmv numeric,
  currency text,
  items_sold integer,
  customers integer,
  created_sku_orders integer,
  sku_orders integer,
  main_orders integer,
  avg_price numeric,
  payment_rate numeric,
  product_impressions bigint,
  product_clicks bigint,
  ctr numeric,
  add_to_cart_count integer,
  sku_order_ctor numeric,
  main_order_ctor numeric,
  watch_gpm numeric,
  raw jsonb,
  fetched_at timestamptz not null default now(),
  primary key (connection_id, live_id, product_id)
);

-- Sama seperti tabel lain: hanya service role (Edge Function) yang akses, tanpa policy.
alter table public.tiktok_live_sessions enable row level security;
alter table public.tiktok_live_daily enable row level security;
alter table public.tiktok_live_minutes enable row level security;
alter table public.tiktok_live_products enable row level security;
