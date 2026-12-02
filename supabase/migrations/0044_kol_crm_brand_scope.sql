-- CRM KOL hanya untuk brand milik deployment ini (ops_settings.ext_sources.kol_brand_slug, default scentplus).
-- Sumber wacommerce-kol bisa berisi beberapa brand; baris brand lain tidak ditampilkan.
update public.ops_settings set value = jsonb_set(value, '{kol_brand_slug}', '"scentplus"') where key = 'ext_sources' and not (value ? 'kol_brand_slug');

create or replace function public.kol_brand_id() returns text language sql stable set search_path = public as $$
  select row->>'id' from ext_source_rows
  where source = 'kol' and tbl = 'brands'
    and row->>'slug' = coalesce((select value->>'kol_brand_slug' from ops_settings where key = 'ext_sources'), 'scentplus')
  limit 1
$$;

create or replace view public.kol_crm_kols as
select row->>'id' id, row->>'creator_code' creator_code, row->>'full_name' full_name, row->>'stage_name' stage_name, row->>'tier' tier,
  row->>'category' category, row->>'status' status, row->>'source' source, row->>'domicile' domicile, row->>'next_action' next_action,
  nullif(row->>'next_action_deadline', '')::date next_action_deadline, (row->>'created_at')::timestamptz created_at, (row->>'updated_at')::timestamptz updated_at,
  row->>'brand_id' brand_id
from public.ext_source_rows where source = 'kol' and row->>'brand_id' = public.kol_brand_id() and tbl = 'kols' and coalesce(row->>'archived_at', '') = '' and coalesce(row->>'merged_into_kol_id', '') = '';

create or replace view public.kol_crm_social as
select row->>'id' id, row->>'kol_id' kol_id, row->>'platform' platform, lower(row->>'username') username, row->>'url' url,
  parse_id_num(row->>'followers') followers, parse_id_num(row->>'engagement_rate') engagement_rate, parse_id_num(row->>'avg_views') avg_views,
  lower(coalesce(nullif(row->>'marketplace_creator_id', ''), row->>'username')) creator_key
from public.ext_source_rows where source = 'kol' and row->>'brand_id' = public.kol_brand_id() and tbl = 'kol_social_accounts';

create or replace view public.kol_crm_campaigns as
select row->>'id' id, row->>'name' name, row->>'product' product, row->>'objective' objective, (row->>'start_date')::date start_date, (row->>'end_date')::date end_date,
  row->>'status' status, (row->>'target_revenue')::numeric target_revenue, (row->>'target_orders')::numeric target_orders, (row->>'target_content')::numeric target_content,
  (row->>'target_creators')::numeric target_creators, (row->>'budget')::numeric budget, (row->>'fee')::numeric fee, (row->>'commission_rate')::numeric commission_rate
from public.ext_source_rows where source = 'kol' and row->>'brand_id' = public.kol_brand_id() and tbl = 'kol_campaigns';

create or replace view public.kol_crm_contents as
select row->>'id' id, row->>'kol_id' kol_id, row->>'campaign_id' campaign_id, row->>'platform' platform, row->>'content_type' content_type, row->>'url' url,
  row->>'title' title, nullif(row->>'publish_date', '')::date publish_date, nullif(row->>'deadline', '')::date deadline, row->>'status' status,
  parse_id_num(row->>'views') views, parse_id_num(row->>'likes') likes, parse_id_num(row->>'comments') comments, parse_id_num(row->>'shares') shares,
  parse_id_num(row->>'gmv') gmv, parse_id_num(row->>'orders') orders, parse_id_num(row->>'engagement_rate') engagement_rate
from public.ext_source_rows where source = 'kol' and row->>'brand_id' = public.kol_brand_id() and tbl = 'kol_contents';

create or replace view public.kol_crm_seedings as
select row->>'id' id, row->>'kol_id' kol_id, row->>'campaign_id' campaign_id, row->>'product_name' product_name, (row->>'quantity')::numeric quantity,
  (row->>'total_value')::numeric total_value, row->>'status' status, nullif(row->>'content_deadline', '')::date content_deadline, row->>'courier' courier,
  (row->>'created_at')::timestamptz created_at
from public.ext_source_rows where source = 'kol' and row->>'brand_id' = public.kol_brand_id() and tbl = 'kol_seedings';

create or replace view public.kol_crm_payments as
select row->>'id' id, row->>'kol_id' kol_id, row->>'payment_type' payment_type, (row->>'amount')::numeric amount, row->>'status' status,
  nullif(row->>'paid_at', '')::timestamptz paid_at, nullif(row->>'requested_at', '')::timestamptz requested_at
from public.ext_source_rows where source = 'kol' and row->>'brand_id' = public.kol_brand_id() and tbl = 'kol_payments';

