-- Promo & campaign toko dari API marketplace (dibaca saja): Shopee diskon, flash sale toko, voucher, bundle, add-on; TikTok promosi & kupon.
create table if not exists public.promo_raw (
  platform text not null, kind text not null, promo_id text not null,
  row jsonb not null, synced_at timestamptz not null default now(),
  primary key (platform, kind, promo_id)
);
alter table public.promo_raw enable row level security;

create or replace view public.promo_campaigns as
select platform, kind, promo_id,
  coalesce(row->>'discount_name', row->>'voucher_name', row->>'name', row->>'add_on_deal_name', row->>'title',
    case when kind = 'flash_sale' then 'Flash sale toko' end, case when kind = 'coupon' then 'Kupon' end) name,
  to_timestamp(coalesce(nullif(row->>'start_time', '')::numeric, nullif(row->>'begin_time', '')::numeric, nullif(row->'claim_duration'->>'start_time', '')::numeric)) start_at,
  to_timestamp(coalesce(nullif(row->>'end_time', '')::numeric, nullif(row->'claim_duration'->>'end_time', '')::numeric)) end_at,
  coalesce(row->>'status', row->>'activity_type') status,
  coalesce(row->>'activity_type', row->>'display_type', row->>'voucher_code') detail,
  (coalesce(row->>'discount_name', row->>'voucher_name', row->>'name', row->>'add_on_deal_name', row->>'title', '') ~* 'live'
    or coalesce(row->>'display_type', '') ilike '%live%'
    or (row ? 'display_channel_list' and row->'display_channel_list' @> '[4]'::jsonb)) is_live,
  synced_at
from public.promo_raw;
alter view public.promo_campaigns set (security_invoker = true);

select cron.schedule('promo-sync', '40 */3 * * *', $$
  select net.http_post(url := 'https://pmulgfhxpqlsdkqhzhbh.supabase.co/functions/v1/integrasi/internal/promo-sync',
    headers := jsonb_build_object('content-type', 'application/json', 'x-cron-secret', public.read_secret('cron_secret')),
    body := '{}'::jsonb, timeout_milliseconds := 150000);
$$);
