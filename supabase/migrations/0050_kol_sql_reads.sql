-- Halaman KOL & Sampel: dibaca langsung dari database (sebelumnya lewat Edge Function, sampai >100 dtk saat konektor sibuk).
create or replace function public.kol_samples(p_status text default '')
returns jsonb language sql stable security definer set search_path = public as $$
  with x as (
    select distinct on (e->>'id') e
    from affiliate_api_data a, jsonb_array_elements(coalesce(a.payload->'list', '[]')) e
    where a.api = 'tt.sample_applications' and e->>'id' is not null
    order by e->>'id', a.fetched_at desc
  )
  select jsonb_build_object(
    'total', (select count(*) from x),
    'by_status', (select coalesce(jsonb_object_agg(st, n), '{}') from (select coalesce(e->>'status', '-') st, count(*) n from x group by 1) s),
    'samples', (select coalesce(jsonb_agg(e), '[]') from (
      select e from x where p_status = '' or e->>'status' = p_status
      order by nullif(e->>'approve_expiration_time', '')::numeric nulls last, e->>'id' desc limit 200) y),
    'last_error', (select value from sync_state where key like 'samples:%:last_error' and coalesce(value, '') <> '' limit 1)
  )
$$;
revoke all on function public.kol_samples(text) from public, anon, authenticated;

create or replace function public.kol_side()
returns jsonb language sql stable security definer set search_path = public as $$
  with opt as (
    select a.payload->>'filter' f, e from affiliate_api_data a, jsonb_array_elements(coalesce(a.payload->'list', '[]')) e
    where a.api = 'shopee.optimization' and e->>'item_id' is not null
  ),
  items as (
    select e->>'item_id' item_id, max(e->>'item_name') name, max((e->>'item_sold')::numeric) sold, max(e->>'display_price') display_price,
      max(e->>'suggest_min_rate') suggest_min_rate, max(e->>'suggest_max_rate') suggest_max_rate, max(e->>'prefill_rate') prefill_rate,
      jsonb_agg(distinct f) filters
    from opt group by 1
  )
  select jsonb_build_object(
    'opt_totals', jsonb_build_object('items', (select count(*) from items), 'by_filter', (select coalesce(jsonb_object_agg(f, n), '{}') from (select f, count(*) n from opt group by 1) z)),
    'opt_items', (select coalesce(jsonb_agg(i order by i.sold desc nulls last), '[]') from (select * from items order by sold desc nulls last limit 30) i),
    'outreach_total', (select coalesce(max((payload->>'total')::numeric), 0) from affiliate_api_data where api = 'tt.creator_outreach' and item_key like '%p1'),
    'samples_pending', (select count(distinct e->>'id') from affiliate_api_data a, jsonb_array_elements(coalesce(a.payload->'list', '[]')) e
      where a.api = 'tt.sample_applications' and e->>'status' = 'PENDING')
  )
$$;
revoke all on function public.kol_side() from public, anon, authenticated;

create or replace function public.tiktok_returns_summary(p_from date, p_to date)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('count', coalesce(sum(n), 0), 'by_status', coalesce(jsonb_object_agg(st, n), '{}'))
  from (select coalesce(status, '-') st, count(*) n from tiktok_returns
        where update_time >= (p_from::timestamp at time zone 'Asia/Jakarta') and update_time < ((p_to + 1)::timestamp at time zone 'Asia/Jakarta') group by 1) x
$$;
revoke all on function public.tiktok_returns_summary(date, date) from public, anon, authenticated;
