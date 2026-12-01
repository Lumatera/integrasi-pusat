-- Rombak: fondasi Marketplace Control Dashboard.
-- Pemisahan per modul memakai prefix tabel di schema public (core_, raw_, ops_, mart_, sku_, shop_, live_, ads_, kol_, video_),
-- karena API hanya membuka schema public. Semua tabel RLS aktif tanpa policy: hanya service role (server) yang bisa akses.

-- ===== core =====
create table if not exists public.core_marketplace (
  id text primary key,            -- shopee, tiktok_shop, tiktok_ads, whatsapp
  name text not null
);
insert into public.core_marketplace (id, name) values
  ('shopee', 'Shopee'), ('tiktok_shop', 'TikTok Shop'), ('tiktok_ads', 'TikTok for Business'), ('whatsapp', 'WhatsApp Commerce')
on conflict (id) do update set name = excluded.name;

create table if not exists public.core_date_dim (
  date date primary key,
  iso_week text not null,
  month text not null,
  year int not null,
  dow int not null
);
insert into public.core_date_dim (date, iso_week, month, year, dow)
select d::date, to_char(d, 'IYYY-"W"IW'), to_char(d, 'YYYY-MM'), extract(year from d)::int, extract(isodow from d)::int
from generate_series('2024-01-01'::date, '2030-12-31'::date, interval '1 day') d
on conflict (date) do nothing;

create table if not exists public.core_metric_map (
  platform text not null,
  source_endpoint text not null,
  source_field text not null,
  canonical_metric text not null,
  transform text,
  note text,
  primary key (platform, source_endpoint, source_field)
);

-- ===== raw (append-only, disimpan selamanya) =====
create table if not exists public.raw_api_responses (
  id bigserial primary key,
  platform text not null,
  connection_id uuid,
  endpoint text not null,
  params jsonb,
  status int,
  body jsonb,
  fetched_at timestamptz not null default now(),
  sync_run_id bigint
);
create index if not exists raw_api_responses_ep_idx on public.raw_api_responses (platform, endpoint, fetched_at desc);

create table if not exists public.raw_csv_imports (
  id bigserial primary key,
  module text not null,
  filename text not null,
  uploaded_at timestamptz not null default now(),
  content text not null,
  rows_total int,
  status text not null,            -- accepted / rejected
  errors jsonb,
  warnings jsonb,
  sync_run_id bigint
);

-- ===== ops =====
create table if not exists public.ops_sync_runs (
  id bigserial primary key,
  connection_id uuid,
  source text not null,            -- api / csv / normalize / mart
  module text not null,            -- shop / live / ads / kol / video / sku / mart
  job text not null,
  mode text not null default 'incremental', -- incremental / restatement / backfill
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status text not null default 'running',   -- running / success / partial / failed
  rows_ok int not null default 0,
  rows_failed int not null default 0,
  error text,
  details jsonb
);
create index if not exists ops_sync_runs_job_idx on public.ops_sync_runs (module, job, started_at desc);

create table if not exists public.ops_alerts (
  id bigserial primary key,
  module text not null,
  rule text not null,
  severity text not null,          -- critical / high / medium / low
  title text not null,
  metric_value numeric,
  context jsonb,
  link text,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  dedup_key text
);
create unique index if not exists ops_alerts_open_dedup on public.ops_alerts (dedup_key) where resolved_at is null;

create table if not exists public.ops_decision_log (
  id bigserial primary key,
  created_at timestamptz not null default now(),
  module text not null,
  alert_id bigint references public.ops_alerts(id),
  context text,
  decision text not null,
  metric_before jsonb,
  outcome text,
  metric_after jsonb,
  reviewed_at timestamptz
);

create table if not exists public.ops_reconciliation (
  id bigserial primary key,
  date date not null,
  module text not null,
  platform text not null,
  dashboard_value numeric,
  platform_value numeric,
  diff_pct numeric,
  checked_at timestamptz not null default now()
);

create table if not exists public.ops_action_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  action text not null,
  source text not null,            -- manual / system
  details jsonb
);

create table if not exists public.ops_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
insert into public.ops_settings (key, value) values
  ('health_weights', '{"shop":35,"live":20,"video":10,"kol":15,"ads":20}'),
  ('timezone', '"Asia/Jakarta"'),
  ('alert_thresholds', '{"gmv_drop_pct":20,"roas_min":2,"roas_days":3,"spend_jump_pct":50,"stale_hours":24,"margin_min_pct":10,"stock_min":10}'),
  ('stock_push_enabled', 'false')
on conflict (key) do nothing;

-- ===== mart =====
create table if not exists public.mart_overview_daily (
  date date not null,
  platform text not null,
  gmv numeric not null default 0,
  cancel_amount numeric not null default 0,
  refund_amount numeric not null default 0,
  net_revenue numeric not null default 0,
  orders int not null default 0,
  cancelled_orders int not null default 0,
  units int not null default 0,
  hpp numeric,
  ads_spend numeric not null default 0,
  ads_revenue numeric not null default 0,
  live_gmv numeric not null default 0,
  affiliate_gmv numeric not null default 0,
  video_views bigint not null default 0,
  computed_at timestamptz not null default now(),
  primary key (date, platform)
);

create table if not exists public.mart_health_score_daily (
  date date not null,
  module text not null,
  score numeric not null,
  components jsonb,
  computed_at timestamptz not null default now(),
  primary key (date, module)
);

-- ===== sku (master: CSV + input dashboard) =====
create table if not exists public.sku_single (
  id bigserial primary key,
  sku_code text not null unique,
  name text not null,
  brand text,
  category text,
  unit text,
  barcode text,
  status text not null default 'AKTIF',   -- AKTIF / NON AKTIF
  hpp numeric not null default 0,
  price numeric,
  stock int not null default 0,
  allocated int not null default 0,
  updated_at timestamptz not null default now(),
  source text not null default 'csv'
);

create table if not exists public.sku_bundle (
  id bigserial primary key,
  bundle_code text not null unique,
  name text not null,
  brand text,
  category text,
  unit text,
  status text not null default 'AKTIF',
  price numeric,
  updated_at timestamptz not null default now(),
  source text not null default 'csv'
);

create table if not exists public.sku_bundle_component (
  bundle_id bigint not null references public.sku_bundle(id) on delete cascade,
  sku_id bigint not null references public.sku_single(id),
  qty int not null check (qty > 0),
  primary key (bundle_id, sku_id)
);

create table if not exists public.sku_platform_mapping (
  platform text not null,                 -- shopee / tiktok_shop
  platform_sku_id text not null,          -- SKU ID marketplace (Shopee model_id; TikTok sku_id)
  seller_sku text,
  target_type text not null check (target_type in ('single','bundle')),
  target_id bigint not null,
  source text not null default 'auto',    -- auto / manual
  updated_at timestamptz not null default now(),
  primary key (platform, platform_sku_id)
);

create table if not exists public.sku_stock_log (
  id bigserial primary key,
  sku_id bigint not null references public.sku_single(id),
  old_qty int,
  new_qty int,
  changed_at timestamptz not null default now(),
  reason text not null,                   -- csv / manual / order / sync
  ref text
);

create table if not exists public.sku_price_log (
  id bigserial primary key,
  target_type text not null,
  target_id bigint not null,
  old_price numeric,
  new_price numeric,
  changed_at timestamptz not null default now()
);

-- Pengurangan stok dari order: satu baris per item order, kunci unik mencegah pengurangan ganda
create table if not exists public.sku_stock_movements (
  platform text not null,
  order_id text not null,
  item_key text not null,
  sku_id bigint not null references public.sku_single(id),
  qty int not null,
  order_time timestamptz,
  applied_at timestamptz not null default now(),
  primary key (platform, order_id, item_key, sku_id)
);

do $$ declare t text; begin
  foreach t in array array['core_marketplace','core_date_dim','core_metric_map','raw_api_responses','raw_csv_imports',
    'ops_sync_runs','ops_alerts','ops_decision_log','ops_reconciliation','ops_action_log','ops_settings',
    'mart_overview_daily','mart_health_score_daily','sku_single','sku_bundle','sku_bundle_component',
    'sku_platform_mapping','sku_stock_log','sku_price_log','sku_stock_movements'] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;
