-- CRM KOL dari Supabase wacommerce-kol (salinan satu arah di ext_source_rows, source='kol'). Kolom pribadi (WA, email, alamat) tidak disalin.
create or replace view public.kol_crm_kols as
select row->>'id' id, row->>'creator_code' creator_code, row->>'full_name' full_name, row->>'stage_name' stage_name, row->>'tier' tier,
  row->>'category' category, row->>'status' status, row->>'source' source, row->>'domicile' domicile, row->>'next_action' next_action,
  nullif(row->>'next_action_deadline', '')::date next_action_deadline, (row->>'created_at')::timestamptz created_at, (row->>'updated_at')::timestamptz updated_at,
  row->>'brand_id' brand_id
from public.ext_source_rows where source = 'kol' and tbl = 'kols' and coalesce(row->>'archived_at', '') = '' and coalesce(row->>'merged_into_kol_id', '') = '';

create or replace view public.kol_crm_social as
select row->>'id' id, row->>'kol_id' kol_id, row->>'platform' platform, lower(row->>'username') username, row->>'url' url,
  parse_id_num(row->>'followers') followers, parse_id_num(row->>'engagement_rate') engagement_rate, parse_id_num(row->>'avg_views') avg_views,
  lower(coalesce(nullif(row->>'marketplace_creator_id', ''), row->>'username')) creator_key
from public.ext_source_rows where source = 'kol' and tbl = 'kol_social_accounts';

create or replace view public.kol_crm_campaigns as
select row->>'id' id, row->>'name' name, row->>'product' product, row->>'objective' objective, (row->>'start_date')::date start_date, (row->>'end_date')::date end_date,
  row->>'status' status, (row->>'target_revenue')::numeric target_revenue, (row->>'target_orders')::numeric target_orders, (row->>'target_content')::numeric target_content,
  (row->>'target_creators')::numeric target_creators, (row->>'budget')::numeric budget, (row->>'fee')::numeric fee, (row->>'commission_rate')::numeric commission_rate
from public.ext_source_rows where source = 'kol' and tbl = 'kol_campaigns';

create or replace view public.kol_crm_contents as
select row->>'id' id, row->>'kol_id' kol_id, row->>'campaign_id' campaign_id, row->>'platform' platform, row->>'content_type' content_type, row->>'url' url,
  row->>'title' title, nullif(row->>'publish_date', '')::date publish_date, nullif(row->>'deadline', '')::date deadline, row->>'status' status,
  parse_id_num(row->>'views') views, parse_id_num(row->>'likes') likes, parse_id_num(row->>'comments') comments, parse_id_num(row->>'shares') shares,
  parse_id_num(row->>'gmv') gmv, parse_id_num(row->>'orders') orders, parse_id_num(row->>'engagement_rate') engagement_rate
from public.ext_source_rows where source = 'kol' and tbl = 'kol_contents';

create or replace view public.kol_crm_seedings as
select row->>'id' id, row->>'kol_id' kol_id, row->>'campaign_id' campaign_id, row->>'product_name' product_name, (row->>'quantity')::numeric quantity,
  (row->>'total_value')::numeric total_value, row->>'status' status, nullif(row->>'content_deadline', '')::date content_deadline, row->>'courier' courier,
  (row->>'created_at')::timestamptz created_at
from public.ext_source_rows where source = 'kol' and tbl = 'kol_seedings';

create or replace view public.kol_crm_payments as
select row->>'id' id, row->>'kol_id' kol_id, row->>'payment_type' payment_type, (row->>'amount')::numeric amount, row->>'status' status,
  nullif(row->>'paid_at', '')::timestamptz paid_at, nullif(row->>'requested_at', '')::timestamptz requested_at
from public.ext_source_rows where source = 'kol' and tbl = 'kol_payments';

alter view public.kol_crm_kols set (security_invoker = true);
alter view public.kol_crm_social set (security_invoker = true);
alter view public.kol_crm_campaigns set (security_invoker = true);
alter view public.kol_crm_contents set (security_invoker = true);
alter view public.kol_crm_seedings set (security_invoker = true);
alter view public.kol_crm_payments set (security_invoker = true);

-- Ringkasan CRM + GMV affiliate API Integrasi untuk akun sosial KOL (dicocokkan lewat username kreator) di rentang terpilih.
create or replace function public.dash_kol_crm(p_from date, p_to date)
returns jsonb language sql stable security definer set search_path = public as $$
  with aff as (
    select lower(creator_username) u, platform, sum(gmv) gmv, count(distinct order_id) orders, sum(commission) commission
    from kol_affiliate_orders where order_date between p_from and p_to and creator_username is not null group by 1, 2
  ),
  kol_aff as (
    select s.kol_id, sum(a.gmv) gmv, sum(a.orders) orders, sum(a.commission) commission
    from kol_crm_social s join aff a on a.u = s.creator_key and a.platform = case s.platform when 'tiktok' then 'tiktok_shop' else s.platform end
    group by 1
  ),
  cont as (select kol_id, count(*) n, sum(views) views, sum(gmv) gmv, sum(orders) orders from kol_crm_contents group by 1)
  select jsonb_build_object(
    'synced_at', (select max(synced_at) from ext_source_rows where source = 'kol'),
    'by_status', (select coalesce(jsonb_object_agg(status, n), '{}') from (select coalesce(status, '-') status, count(*) n from kol_crm_kols group by 1) x),
    'kols', (select coalesce(jsonb_agg(x order by x.aff_gmv desc nulls last, x.created_at desc), '[]') from (
      select k.id, k.creator_code, coalesce(k.stage_name, k.full_name) name, k.tier, k.category, k.status, k.source, k.domicile, k.next_action, k.next_action_deadline, k.created_at,
        (select string_agg(s.platform || ':' || s.username, ', ') from kol_crm_social s where s.kol_id = k.id) accounts,
        (select max(s.followers) from kol_crm_social s where s.kol_id = k.id) followers,
        ka.gmv aff_gmv, ka.orders aff_orders, ka.commission aff_commission, c.n contents, c.views content_views
      from kol_crm_kols k left join kol_aff ka on ka.kol_id = k.id left join cont c on c.kol_id = k.id) x),
    'campaigns', (select coalesce(jsonb_agg(x order by x.start_date desc), '[]') from (
      select c.*, (select count(*) from ext_source_rows m where m.source = 'kol' and m.tbl = 'kol_campaign_members' and m.row->>'campaign_id' = c.id) members,
        (select count(*) from kol_crm_contents t where t.campaign_id = c.id) contents, (select sum(gmv) from kol_crm_contents t where t.campaign_id = c.id) content_gmv,
        (select sum(orders) from kol_crm_contents t where t.campaign_id = c.id) content_orders
      from kol_crm_campaigns c) x),
    'contents', (select coalesce(jsonb_agg(x order by x.publish_date desc nulls last), '[]') from (
      select t.*, coalesce(k.stage_name, k.full_name) kol_name from kol_crm_contents t left join kol_crm_kols k on k.id = t.kol_id
      where t.publish_date is null or t.publish_date between p_from - 90 and p_to limit 300) x),
    'seedings', (select coalesce(jsonb_agg(x order by x.created_at desc), '[]') from (
      select s.*, coalesce(k.stage_name, k.full_name) kol_name from kol_crm_seedings s left join kol_crm_kols k on k.id = s.kol_id limit 300) x),
    'payments', (select coalesce(jsonb_agg(x order by x.requested_at desc nulls last), '[]') from (
      select p.*, coalesce(k.stage_name, k.full_name) kol_name from kol_crm_payments p left join kol_crm_kols k on k.id = p.kol_id limit 300) x)
  )
$$;
revoke all on function public.dash_kol_crm(date, date) from public, anon, authenticated;

-- Simpan kunci sumber luar ke Vault (dipanggil dari Settings oleh akun akses penuh). Hanya nama yang diizinkan.
create or replace function public.ext_set_secret(p_name text, p_value text)
returns boolean language plpgsql security definer set search_path = public, vault as $$
declare v_id uuid;
begin
  if p_name not in ('ext_kol_service_key', 'ext_perf_ads_key') then raise exception 'Nama kunci tidak diizinkan'; end if;
  if length(coalesce(p_value, '')) < 20 then raise exception 'Kunci terlalu pendek'; end if;
  select id into v_id from vault.secrets where name = p_name;
  if v_id is null then perform vault.create_secret(p_value, p_name, 'Kunci baca sumber luar (ext-sync)');
  else perform vault.update_secret(v_id, p_value); end if;
  return true;
end $$;
revoke all on function public.ext_set_secret(text, text) from public, anon, authenticated;

create or replace function public.ext_secret_status()
returns jsonb language sql security definer set search_path = public, vault as $$
  select jsonb_object_agg(n, exists (select 1 from vault.secrets s where s.name = n)) from unnest(array['ext_kol_service_key', 'ext_perf_ads_key']) n
$$;
revoke all on function public.ext_secret_status() from public, anon, authenticated;

-- Jalankan sinkron sumber luar sekarang (tombol di Settings)
create or replace function public.ext_sync_now()
returns bigint language sql security definer set search_path = public as $$
  select net.http_post(
    url := 'https://pmulgfhxpqlsdkqhzhbh.supabase.co/functions/v1/ext-sync',
    headers := jsonb_build_object('content-type', 'application/json', 'x-cron-secret', public.read_secret('cron_secret')),
    body := '{}'::jsonb, timeout_milliseconds := 120000)
$$;
revoke all on function public.ext_sync_now() from public, anon, authenticated;
