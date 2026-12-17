-- Meta Ads dipisah per jenis iklan: CPAS (katalog → penjualan marketplace) dan WhatsApp (CTWA: Sales/Leads).
-- Aturan per campaign (bukan per hari, supaya hari tanpa penjualan katalog tidak pindah kelompok):
--   cpas = pernah punya nilai katalog, atau namanya mengandung "cpas"; selain itu = wa.

-- 1. Target Ads: kanal Meta jadi dua (belum ada baris 'meta' tersimpan saat migrasi ini dibuat).
alter table public.ads_targets drop constraint if exists ads_targets_channel_check;
alter table public.ads_targets add constraint ads_targets_channel_check
  check (channel in ('shopee', 'tiktok', 'meta_cpas', 'meta_wa'));

-- 2. Jenis per campaign.
create or replace view public.meta_campaign_type as
  select campaign_id,
    case when bool_or(catalog_value > 0 or campaign_name ilike '%cpas%') then 'cpas' else 'wa' end ad_type
  from public.meta_ads_daily group by campaign_id;
revoke all on public.meta_campaign_type from public, anon, authenticated;

-- 3 & 4. Tambal fungsi yang membaca meta_ads_daily. Setiap replace wajib mengena, kalau tidak migrasi gagal.
create or replace function pg_temp.rep(s text, a text, b text) returns text language plpgsql as $f$
begin
  if position(a in s) = 0 then raise exception 'teks tidak ditemukan: %', left(a, 80); end if;
  return replace(s, a, b);
end $f$;

do $$
declare src text;
begin
  -- dash_ads_extra: tiap baris Meta membawa ad_type; kampanye & harian per 'meta_cpas'/'meta_wa'; ringkasan meta_by_type.
  src := pg_get_functiondef('public.dash_ads_extra(date, date, text)'::regprocedure);
  src := pg_temp.rep(src, 'select m.stat_date date, m.campaign_id, m.campaign_name, m.spend,',
                          'select m.stat_date date, m.campaign_id, m.campaign_name, coalesce(ty.ad_type, ''wa'') ad_type, m.spend,');
  src := pg_temp.rep(src, 'from meta_ads_daily m, prm',
                          'from meta_ads_daily m left join meta_campaign_type ty on ty.campaign_id = m.campaign_id, prm');
  src := pg_temp.rep(src, 'select ''meta'' platform, campaign_id,',
                          'select ''meta_'' || max(ad_type) platform, campaign_id,');
  src := pg_temp.rep(src, 'union all select date, ''meta'', sum(spend), sum(gmv), sum(orders) from meta where per = ''cur'' group by date',
                          'union all select date, ''meta_'' || ad_type, sum(spend), sum(gmv), sum(orders) from meta where per = ''cur'' group by date, ad_type');
  src := pg_temp.rep(src, '''meta_synced_at'', (select max(synced_at) from meta_ads_daily)',
                          '''meta_by_type'', (select coalesce(jsonb_object_agg(ad_type, jsonb_build_object(''spend'', spend, ''gmv'', gmv, ''orders'', orders, ''campaigns'', camps)), ''{}'') from (select ad_type, sum(spend) spend, sum(gmv) gmv, sum(orders) orders, count(distinct campaign_id) camps from meta where per = ''cur'' group by 1) x),
    ''meta_synced_at'', (select max(synced_at) from meta_ads_daily)');
  execute src;

  -- report_pareto_daily: baris Ads Meta jadi meta_cpas & meta_wa.
  src := pg_get_functiondef('public.report_pareto_daily(date, time without time zone)'::regprocedure);
  src := pg_temp.rep(src, 'select ''meta'', sum(spend), sum(coalesce(catalog_value, 0) + coalesce(web_value, 0)), max(synced_at)
      from meta_ads_daily where stat_date = h1 and currency = ''IDR''',
                          'select ''meta_'' || coalesce(ty.ad_type, ''wa''), sum(m.spend), sum(coalesce(m.catalog_value, 0) + coalesce(m.web_value, 0)), max(m.synced_at)
      from meta_ads_daily m left join meta_campaign_type ty on ty.campaign_id = m.campaign_id
      where m.stat_date = h1 and m.currency = ''IDR'' group by coalesce(ty.ad_type, ''wa'')');
  execute src;
end $$;

revoke all on function public.dash_ads_extra(date, date, text) from public, anon, authenticated;
revoke all on function public.report_pareto_daily(date, time without time zone) from public, anon, authenticated;
