-- Sumber luar (hanya baca, satu arah ke Integrasi):
--   perf_ads = Supabase "Performance Ads" (data iklan Meta/Shopee/TikTok tarikan agent AI + target, dan data live dari spreadsheet host)
-- Baris disalin apa adanya ke ext_source_rows, lalu dinormalisasi ke tabel bertipe.

create table if not exists public.ext_source_rows (
  source text not null, tbl text not null, row_key text not null,
  row jsonb not null, synced_at timestamptz not null default now(),
  primary key (source, tbl, row_key)
);
alter table public.ext_source_rows enable row level security;

-- "Rp1.637.610" → 1637610; "6,69" → 6.69; "0.85%" → 0.85; "N/A" → null
create or replace function public.parse_id_num(p text) returns numeric language sql immutable as $$
  select case
    when p is null then null
    when regexp_replace(p, '[^0-9,.\-]', '', 'g') !~ '\d' then null
    when p ~ ',\d{1,2}$' or p ~ '^\-?\d+,\d+$' then nullif(replace(regexp_replace(p, '[^0-9,\-]', '', 'g'), ',', '.'), '')::numeric
    when p ~ '^\-?\d+\.\d{1,2}%?$' then nullif(regexp_replace(p, '[^0-9.\-]', '', 'g'), '')::numeric
    else nullif(regexp_replace(p, '[^0-9\-]', '', 'g'), '')::numeric
  end
$$;

create table if not exists public.ext_ads_campaign_daily (
  row_key text primary key, date date, channel text, account_id text, campaign_id text, campaign_name text, adset_id text, objective text,
  spend numeric, gmv numeric, orders numeric, impressions numeric, clicks numeric,
  attribution text, status_data text, source text, pulled_at text, synced_at timestamptz
);
create index if not exists ext_ads_campaign_daily_date on public.ext_ads_campaign_daily (channel, date);

create table if not exists public.ext_ads_daily_target (
  business_key text primary key, date date, channel text, ad_type text,
  target_spend numeric, real_spend numeric, target_gmv numeric, real_gmv numeric, target_orders numeric, real_orders numeric,
  status_data text, pic text, note text, source text, synced_at timestamptz
);
create index if not exists ext_ads_daily_target_date on public.ext_ads_daily_target (channel, date);

-- Target iklan bulanan yang diinput di Integrasi (mengalahkan target impor untuk bulan & kanal yang sama)
create table if not exists public.ads_targets (
  month date not null, channel text not null check (channel in ('shopee', 'tiktok', 'meta')),
  budget numeric, target_gmv numeric, target_roas numeric, target_orders numeric, note text,
  updated_by text, updated_at timestamptz not null default now(),
  primary key (month, channel)
);
alter table public.ext_ads_campaign_daily enable row level security;
alter table public.ext_ads_daily_target enable row level security;
alter table public.ads_targets enable row level security;

create or replace function public.ext_channel(p text) returns text language sql immutable as $$
  select case when p ilike 'meta%' then 'meta' when p ilike 'shopee%' then 'shopee' when p ilike 'tiktok%' then 'tiktok' else lower(p) end
$$;

create or replace function public.ext_normalize_perf_ads()
returns jsonb language plpgsql security definer set search_path = public as $$
declare n1 int; n2 int;
begin
  insert into ext_ads_campaign_daily (row_key, date, channel, account_id, campaign_id, campaign_name, adset_id, objective, spend, gmv, orders,
    impressions, clicks, attribution, status_data, source, pulled_at, synced_at)
  select row_key, nullif(row->>'Tanggal WIB', '')::date, ext_channel(row->>'Platform'), row->>'Akun ID', row->>'Campaign ID', row->>'Campaign Name',
    row->>'Adset/Ad ID', row->>'Objective', parse_id_num(row->>'Spend Rp'), parse_id_num(row->>'GMV Ads Rp'), parse_id_num(row->>'Paid Order Ads'),
    parse_id_num(row->>'Impressions'), parse_id_num(row->>'Clicks'), row->>'Attribution Type', row->>'Status Data', row->>'Sumber', row->>'Waktu Tarik WIB', synced_at
  from ext_source_rows where source = 'perf_ads' and tbl = 'campaign_daily' and row->>'Tanggal WIB' ~ '^\d{4}-\d{2}-\d{2}'
  on conflict (row_key) do update set date = excluded.date, channel = excluded.channel, campaign_name = excluded.campaign_name, spend = excluded.spend,
    gmv = excluded.gmv, orders = excluded.orders, impressions = excluded.impressions, clicks = excluded.clicks, status_data = excluded.status_data,
    source = excluded.source, pulled_at = excluded.pulled_at, synced_at = excluded.synced_at;
  get diagnostics n1 = row_count;
  delete from ext_ads_campaign_daily e where not exists (select 1 from ext_source_rows r where r.source = 'perf_ads' and r.tbl = 'campaign_daily' and r.row_key = e.row_key);

  insert into ext_ads_daily_target (business_key, date, channel, ad_type, target_spend, real_spend, target_gmv, real_gmv, target_orders, real_orders,
    status_data, pic, note, source, synced_at)
  select row_key, nullif(row->>'Tanggal WIB', '')::date, ext_channel(row->>'Kanal'), row->>'Jenis iklan',
    parse_id_num(row->>'Target Spend Rp'), parse_id_num(row->>'Realisasi Spend Rp'), parse_id_num(row->>'Target GMV Ads Rp'), parse_id_num(row->>'Realisasi GMV Ads Rp'),
    parse_id_num(row->>'Target Paid Order'), parse_id_num(row->>'Realisasi Paid Order'), row->>'Status data', row->>'PIC', row->>'Kendala / catatan', row->>'Sumber metrik', synced_at
  from ext_source_rows where source = 'perf_ads' and tbl = 'db_ads' and row->>'Tanggal WIB' ~ '^\d{4}-\d{2}-\d{2}'
  on conflict (business_key) do update set target_spend = excluded.target_spend, real_spend = excluded.real_spend, target_gmv = excluded.target_gmv,
    real_gmv = excluded.real_gmv, target_orders = excluded.target_orders, real_orders = excluded.real_orders, status_data = excluded.status_data,
    pic = excluded.pic, note = excluded.note, source = excluded.source, synced_at = excluded.synced_at;
  get diagnostics n2 = row_count;
  delete from ext_ads_daily_target e where not exists (select 1 from ext_source_rows r where r.source = 'perf_ads' and r.tbl = 'db_ads' and r.row_key = e.business_key);
  return jsonb_build_object('campaign_daily', n1, 'db_ads', n2);
end $$;
revoke all on function public.ext_normalize_perf_ads() from public, anon, authenticated;

-- Tambahan Tab Ads: kanal Meta + target per kanal untuk rentang terpilih.
-- Target per kanal = target bulanan Integrasi (diprorata per hari) bila ada untuk bulan itu, selain itu jumlah target harian impor.
create or replace function public.dash_ads_extra(p_from date, p_to date, p_platform text default 'all')
returns jsonb language sql stable security definer set search_path = public as $$
  with prm as (select p_from f, p_to t, p_from - (p_to - p_from + 1) pf, p_from - 1 pt),
  meta as (
    select e.*, case when e.date >= (select f from prm) then 'cur' else 'prev' end per
    from ext_ads_campaign_daily e, prm where e.channel = 'meta' and e.date between prm.pf and prm.t and p_platform = 'all'
  ),
  days as (select d::date d from prm, generate_series(prm.f, prm.t, interval '1 day') d),
  manual as (
    select dd.d, t.channel, t.budget / extract(day from (date_trunc('month', dd.d) + interval '1 month - 1 day'))::numeric budget,
      t.target_gmv / extract(day from (date_trunc('month', dd.d) + interval '1 month - 1 day'))::numeric gmv,
      t.target_orders / extract(day from (date_trunc('month', dd.d) + interval '1 month - 1 day'))::numeric orders, t.target_roas roas
    from days dd join ads_targets t on t.month = date_trunc('month', dd.d)::date
  ),
  imported as (
    select x.date d, x.channel, sum(x.target_spend) budget, sum(x.target_gmv) gmv, sum(x.target_orders) orders
    from ext_ads_daily_target x, prm where x.date between prm.f and prm.t and x.target_spend is not null group by 1, 2
  ),
  tgt as (
    select coalesce(m.channel, i.channel) channel,
      sum(coalesce(m.budget, i.budget)) budget, sum(coalesce(m.gmv, i.gmv)) gmv, sum(coalesce(m.orders, i.orders)) orders, max(m.roas) roas_manual,
      count(*) filter (where m.channel is not null) manual_days, count(*) filter (where m.channel is null) imported_days
    from manual m full join imported i on i.d = m.d and i.channel = m.channel
    group by 1
  )
  select jsonb_build_object(
    'meta_cur', (select jsonb_build_object('spend', sum(spend), 'gmv', sum(gmv), 'orders', sum(orders), 'impressions', sum(impressions), 'clicks', sum(clicks), 'campaigns', count(distinct campaign_id)) from meta where per = 'cur' having count(*) > 0),
    'meta_prev', (select jsonb_build_object('spend', sum(spend), 'gmv', sum(gmv), 'orders', sum(orders), 'impressions', sum(impressions), 'clicks', sum(clicks)) from meta where per = 'prev' having count(*) > 0),
    'meta_daily', (select coalesce(jsonb_agg(x order by x.date), '[]') from (select date, sum(spend) spend, sum(gmv) gmv, sum(orders) orders from meta where per = 'cur' group by 1) x),
    'meta_campaigns', (select coalesce(jsonb_agg(x), '[]') from (
      select 'meta' platform, campaign_id, max(campaign_name) campaign_name, sum(spend) spend, sum(gmv) revenue, sum(orders) conversions,
        sum(impressions) impressions, sum(clicks) clicks, count(distinct date) days
      from meta where per = 'cur' group by campaign_id order by 4 desc nulls last limit 300) x),
    'targets', (select coalesce(jsonb_agg(t), '[]') from tgt t where p_platform = 'all' or (p_platform = 'shopee' and t.channel = 'shopee') or (p_platform = 'tiktok_shop' and t.channel = 'tiktok')),
    'manual_targets', (select coalesce(jsonb_agg(a order by a.month desc, a.channel), '[]') from ads_targets a where a.month >= date_trunc('month', p_from) - interval '2 months'),
    'ext_synced_at', (select max(synced_at) from ext_ads_campaign_daily)
  )
$$;
revoke all on function public.dash_ads_extra(date, date, text) from public, anon, authenticated;

insert into public.ops_settings (key, value) values ('ext_sources', jsonb_build_object(
  'perf_ads', jsonb_build_object('url', 'https://pkcjdhxwyjgldkciplvs.supabase.co', 'note', 'Supabase Performance Ads (kunci publik dibaca dari Vault: ext_perf_ads_key)')
)) on conflict (key) do update set value = public.ops_settings.value || excluded.value;
