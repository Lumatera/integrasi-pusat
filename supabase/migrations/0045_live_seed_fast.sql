-- Pemetaan host dari spreadsheet dipercepat (sebelumnya ~22 dtk, melewati batas waktu sinkron).
create index if not exists live_sessions_platform_start on public.live_sessions (platform, start_time);

create or replace function public.live_seed_from_perf_ads()
returns jsonb language plpgsql security definer set search_path = public as $$
declare n1 int; n2 int;
begin
  insert into live_hosts (code)
  select distinct upper(trim(row->>'nama_host')) from ext_source_rows r
  where source = 'perf_ads' and tbl in ('tiktok_live', 'shopee_live') and upper(trim(coalesce(row->>'nama_host', ''))) ~ '^[A-Z0-9_]{2,20}$'
    and upper(trim(row->>'nama_host')) not in (select jsonb_array_elements_text(value->'excluded') from ops_settings where key = 'live_commission')
    and not exists (select 1 from live_host_aliases a where a.alias = upper(trim(r.row->>'nama_host')))
  on conflict do nothing;

  create temp table if not exists _hostmap (name text primary key, code text) on commit drop;
  truncate _hostmap;
  insert into _hostmap select code, code from live_hosts on conflict do nothing;
  insert into _hostmap select alias, host_code from live_host_aliases on conflict (name) do update set code = excluded.code;

  insert into live_session_host (platform, session_id, host_code, source, updated_by)
  select distinct on (s.session_id) 'tiktok_shop', s.session_id, h.code, 'spreadsheet', 'sinkron'
  from ext_source_rows r
  join _hostmap h on h.name = upper(trim(r.row->>'nama_host'))
  join live_sessions s on s.platform = 'tiktok_shop' and s.session_id = r.row->>'room_id'
  where r.source = 'perf_ads' and r.tbl = 'tiktok_live'
  order by s.session_id, r.synced_at desc
  on conflict (platform, session_id) do update set host_code = excluded.host_code, updated_at = now()
  where live_session_host.source = 'spreadsheet' and live_session_host.host_code <> excluded.host_code;
  get diagnostics n1 = row_count;

  insert into live_session_host (platform, session_id, host_code, source, updated_by)
  select distinct on (s.session_id) 'shopee', s.session_id, x.code, 'spreadsheet', 'sinkron'
  from (
    select h.code,
      case when r.row->>'start_time' ~ '[+-]\d{2}:?\d{2}$|Z$' then (r.row->>'start_time')::timestamptz
           else ((r.row->>'start_time')::timestamp at time zone 'Asia/Jakarta') end st
    from ext_source_rows r join _hostmap h on h.name = upper(trim(r.row->>'nama_host'))
    where r.source = 'perf_ads' and r.tbl = 'shopee_live' and coalesce(r.row->>'start_time', '') <> ''
  ) x
  join live_sessions s on s.platform = 'shopee' and s.start_time between x.st - interval '10 minutes' and x.st + interval '10 minutes' and s.host_type = 'toko'
  order by s.session_id, abs(extract(epoch from s.start_time - x.st))
  on conflict (platform, session_id) do update set host_code = excluded.host_code, updated_at = now()
  where live_session_host.source = 'spreadsheet' and live_session_host.host_code <> excluded.host_code;
  get diagnostics n2 = row_count;
  return jsonb_build_object('tiktok', n1, 'shopee', n2);
end $$;
revoke all on function public.live_seed_from_perf_ads() from public, anon, authenticated;
