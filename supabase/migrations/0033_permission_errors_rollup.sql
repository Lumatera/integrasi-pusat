-- Halaman Health timeout: view connection_permission_errors memindai log mentah 3 hari (body::text ilike) setiap dibuka.
-- Diganti ringkasan harian yang diisi bertahap (hanya baris raw baru sejak watermark), dijalankan cron tiap 15 menit.

create index if not exists raw_api_responses_fetched_idx on public.raw_api_responses (fetched_at);

create table if not exists public.ops_permission_errors_daily (
  connection_id uuid, platform text, endpoint text, day date,
  hits int not null default 0, last_seen timestamptz, message text,
  primary key (connection_id, platform, endpoint, day)
);
alter table public.ops_permission_errors_daily enable row level security;

create or replace function public.permission_errors_rollup()
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_from bigint; v_to bigint; n int;
begin
  select coalesce((value->>'last_id')::bigint, 0) into v_from from ops_settings where key = 'permission_errors_watermark';
  if v_from is null or v_from = 0 then
    select coalesce(min(id), 1) - 1 into v_from from raw_api_responses where fetched_at > now() - interval '3 days';
  end if;
  select coalesce(max(id), v_from) into v_to from raw_api_responses where id > v_from and id <= v_from + 20000;
  insert into ops_permission_errors_daily (connection_id, platform, endpoint, day, hits, last_seen, message)
  select connection_id, platform, endpoint, (fetched_at at time zone 'Asia/Jakarta')::date, count(*), max(fetched_at),
    max(coalesce(body->>'message', body->>'msg', body->>'error'))
  from raw_api_responses
  where id > v_from and id <= v_to
    -- hanya respons gagal yang diperiksa lebih lanjut (respons sukses bisa sangat besar)
    and ((body->>'code' is not null and body->>'code' <> '0') or coalesce(body->>'error', '') <> '')
    and coalesce(body->>'message', '') not ilike '%too many requests%'
    and (
      (platform = 'tiktok_shop' and body->>'code' in ('105005','105001','36009003','36009004','105002'))
      or (platform = 'tiktok_ads' and body->>'code' in ('40001','40002','40105','51002'))
      or (platform = 'shopee' and body->>'error' in ('error_permission','error_auth','error_scope','invalid_access_token'))
      or coalesce(body->>'message', body->>'msg', '') ilike '%permission%' or coalesce(body->>'message', body->>'msg', '') ilike '%scope%not%'
    )
  group by 1, 2, 3, 4
  on conflict (connection_id, platform, endpoint, day) do update set hits = ops_permission_errors_daily.hits + excluded.hits,
    last_seen = greatest(ops_permission_errors_daily.last_seen, excluded.last_seen), message = coalesce(excluded.message, ops_permission_errors_daily.message);
  get diagnostics n = row_count;
  insert into ops_settings (key, value) values ('permission_errors_watermark', jsonb_build_object('last_id', v_to))
  on conflict (key) do update set value = excluded.value, updated_at = now();
  delete from ops_permission_errors_daily where day < (now() at time zone 'Asia/Jakarta')::date - 30;
  return jsonb_build_object('from', v_from, 'to', v_to, 'groups', n);
end $$;
revoke all on function public.permission_errors_rollup() from public, anon, authenticated;

create or replace view public.connection_permission_errors as
select connection_id, platform, endpoint, max(last_seen) last_seen, sum(hits)::bigint hits, max(message) message
from public.ops_permission_errors_daily
where last_seen > now() - interval '3 days'
group by 1, 2, 3;
alter view public.connection_permission_errors set (security_invoker = true);

create or replace function public.dash_health_extra()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'scopes', (select coalesce(jsonb_agg(x order by x.label), '[]') from (
      select c.id, c.label, c.marketplace, c.granted_scopes, c.scopes_checked_at, c.authorized_at,
        coalesce((select value from ops_settings where key = 'required_scopes') -> c.label, '[]') required
      from marketplace_connections c) x),
    'permission_errors', (select coalesce(jsonb_agg(x order by x.last_seen desc), '[]') from (
      select e.*, c.label from connection_permission_errors e left join marketplace_connections c on c.id = e.connection_id) x),
    'reconciliation', (select coalesce(jsonb_agg(x order by x.date desc, x.check_name), '[]') from (
      select date, module, platform, check_name, dashboard_value, platform_value, diff_pct, note, checked_at
      from ops_reconciliation where date >= (now() at time zone 'Asia/Jakarta')::date - 14) x),
    'raw', (select jsonb_build_object('rows_24h', count(*), 'last', max(fetched_at)) from raw_api_responses where fetched_at > now() - interval '1 day')
  )
$$;
revoke all on function public.dash_health_extra() from public, anon, authenticated;

select cron.schedule('permission-errors-rollup', '*/15 * * * *', $$select public.permission_errors_rollup()$$);

-- Sebagian respons (mis. TikTok Ads tingkat aplikasi) tidak punya connection_id: kunci unik dengan NULLS NOT DISTINCT.
alter table public.ops_permission_errors_daily drop constraint if exists ops_permission_errors_daily_pkey;
alter table public.ops_permission_errors_daily alter column connection_id drop not null;
create unique index if not exists ops_permission_errors_daily_key on public.ops_permission_errors_daily (connection_id, platform, endpoint, day) nulls not distinct;
