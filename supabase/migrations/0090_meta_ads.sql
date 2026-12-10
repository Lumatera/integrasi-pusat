-- Meta Ads (Facebook & Instagram) lewat Marketing API langsung, memakai access token yang disimpan di Vault.
-- Tahap 1 (berdampingan): data disimpan di meta_ads_daily dan DIBANDINGKAN dengan Meta dari Performance Ads
-- (ext_ads_campaign_daily, channel 'meta'). ads_normalize belum memakai tabel ini, jadi dashboard tidak dobel.
-- Setelah angkanya cocok, Meta di dashboard dipindah ke sumber ini (migrasi terpisah).

alter table public.marketplace_connections drop constraint if exists marketplace_connections_marketplace_check;
alter table public.marketplace_connections add constraint marketplace_connections_marketplace_check
  check (marketplace = any (array['shopee', 'tiktok', 'tiktok_ads', 'tokopedia', 'lazada', 'blibli', 'wacommerce', 'meta_ads']));

create table if not exists public.meta_ads_daily (
  connection_id uuid not null,
  account_id text not null,              -- tanpa awalan act_
  campaign_id text not null,
  stat_date date not null,               -- tanggal menurut zona waktu akun iklan
  campaign_name text,
  objective text,
  currency text,
  spend numeric not null default 0,
  impressions bigint not null default 0,
  reach bigint not null default 0,
  clicks bigint not null default 0,
  catalog_purchases numeric not null default 0,  -- catalog_segment_actions omni_purchase (penjualan marketplace via CPAS)
  catalog_value numeric not null default 0,      -- catalog_segment_value omni_purchase
  web_purchases numeric not null default 0,      -- actions purchase (Pixel / Conversions API)
  web_value numeric not null default 0,          -- action_values purchase
  raw jsonb,
  synced_at timestamptz not null default now(),
  primary key (account_id, campaign_id, stat_date)
);
create index if not exists meta_ads_daily_date_idx on public.meta_ads_daily (stat_date);
alter table public.meta_ads_daily enable row level security;
revoke all on public.meta_ads_daily from anon, authenticated;

-- Banding harian: API langsung vs Performance Ads, hanya untuk akun yang ada di kedua sumber.
create or replace function public.meta_ads_compare(p_from date, p_to date)
returns jsonb language sql stable security definer set search_path = public as $$
  with api as (
    select stat_date d, account_id acc, sum(spend) spend, sum(catalog_value) catalog_value, sum(web_value) web_value,
      sum(catalog_purchases) catalog_orders
    from meta_ads_daily where stat_date between p_from and p_to and coalesce(currency, 'IDR') = 'IDR'
    group by 1, 2
  ),
  ext as (
    select date::date d, replace(account_id, 'act_', '') acc, sum(spend) spend, sum(gmv) gmv, sum(orders) orders
    from ext_ads_campaign_daily where channel = 'meta' and date::date between p_from and p_to
    group by 1, 2
  ),
  j as (
    select coalesce(a.d, e.d) d, coalesce(a.acc, e.acc) acc,
      a.spend api_spend, e.spend ext_spend, a.catalog_value api_catalog_value, a.web_value api_web_value, e.gmv ext_gmv,
      a.catalog_orders api_orders, e.orders ext_orders
    from api a full join ext e on e.d = a.d and e.acc = a.acc
    where coalesce(a.acc, e.acc) in (select acc from api)
  )
  select jsonb_build_object(
    'days', coalesce((select jsonb_agg(j order by d desc, acc) from j), '[]'),
    'total', (select jsonb_build_object('api_spend', sum(api_spend), 'ext_spend', sum(ext_spend),
        'api_catalog_value', sum(api_catalog_value), 'api_web_value', sum(api_web_value), 'ext_gmv', sum(ext_gmv)) from j),
    'accounts', (select coalesce(jsonb_agg(distinct account_id), '[]') from meta_ads_daily),
    'synced_at', (select max(synced_at) from meta_ads_daily)
  )
$$;
revoke all on function public.meta_ads_compare(date, date) from public, anon, authenticated;
