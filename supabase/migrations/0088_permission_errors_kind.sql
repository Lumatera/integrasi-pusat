-- Audit 10 Des 2026 (P0): error API dibedakan jenisnya. Sebelumnya semua error yang tertangkap dilabeli "izin/scope",
-- padahal sebagian besar adalah parameter salah (400, mis. product_status affiliate 1–3 Des) atau gangguan server
-- marketplace (500 "Internal error", mis. video & finance unsettled TikTok). Kode 40118 TikTok Ads (IP tidak ada di
-- allowlist) bahkan tidak tertangkap sama sekali.
--   kind: izin | ip_allowlist | parameter | platform
-- View connection_permission_errors (dibaca dash_health_extra & alerts_candidates_extra) kini hanya berisi izin & ip_allowlist.
alter table public.ops_permission_errors_daily add column if not exists kind text not null default 'izin';

create or replace function public.permission_error_kind(p_platform text, p_status int, p_code text, p_msg text)
returns text language sql immutable as $$
  select case
    when p_code = '40118' or p_msg ilike '%allowlist%' or p_msg ilike '%whitelist%' then 'ip_allowlist'
    when coalesce(p_status, 0) >= 500 or p_code in ('36009003', '98001001') or p_msg ilike '%internal error%' then 'platform'
    when p_status = 400 or p_code in ('36009004', '98001004', '28001022', '40002')
      or p_msg ilike '%invalid request%' or p_msg ilike '%invalid param%' or p_msg ilike '%not one of the allowed%'
      or p_msg ilike '%invalid metric%' or p_msg ilike '%required value is missing%' then 'parameter'
    else 'izin'
  end
$$;

-- Baris lama: tentukan jenis dari pesan yang tersimpan
update public.ops_permission_errors_daily set kind = public.permission_error_kind(platform, null, null, message);

drop index if exists public.ops_permission_errors_daily_key;
create unique index ops_permission_errors_daily_key on public.ops_permission_errors_daily (connection_id, platform, endpoint, day, kind) nulls not distinct;

create or replace function public.permission_errors_rollup()
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare v_from bigint; v_to bigint; n int;
begin
  select coalesce((value->>'last_id')::bigint, 0) into v_from from ops_settings where key = 'permission_errors_watermark';
  if v_from is null or v_from = 0 then
    select coalesce(min(id), 1) - 1 into v_from from raw_api_responses where fetched_at > now() - interval '3 days';
  end if;
  select coalesce(max(id), v_from) into v_to from raw_api_responses where id > v_from and id <= v_from + 20000;
  insert into ops_permission_errors_daily (connection_id, platform, endpoint, day, kind, hits, last_seen, message)
  select connection_id, platform, endpoint, (fetched_at at time zone 'Asia/Jakarta')::date,
    permission_error_kind(platform, status, body->>'code', coalesce(body->>'message', body->>'msg', body->>'error')),
    count(*), max(fetched_at), max(coalesce(body->>'message', body->>'msg', body->>'error'))
  from raw_api_responses
  where id > v_from and id <= v_to
    and ((body->>'code' is not null and body->>'code' <> '0') or coalesce(body->>'error', '') <> '')
    and coalesce(body->>'message', '') not ilike '%too many requests%'
    and (
      (platform = 'tiktok_shop' and body->>'code' in ('105005','105001','36009003','36009004','105002'))
      or (platform = 'tiktok_ads' and body->>'code' in ('40001','40002','40105','51002','40118'))
      or (platform = 'shopee' and body->>'error' in ('error_permission','error_auth','error_scope','invalid_access_token'))
      or coalesce(body->>'message', body->>'msg', '') ilike '%permission%' or coalesce(body->>'message', body->>'msg', '') ilike '%scope%not%'
    )
  group by 1, 2, 3, 4, 5
  on conflict (connection_id, platform, endpoint, day, kind) do update set hits = ops_permission_errors_daily.hits + excluded.hits,
    last_seen = greatest(ops_permission_errors_daily.last_seen, excluded.last_seen), message = coalesce(excluded.message, ops_permission_errors_daily.message);
  get diagnostics n = row_count;
  insert into ops_settings (key, value) values ('permission_errors_watermark', jsonb_build_object('last_id', v_to))
  on conflict (key) do update set value = excluded.value, updated_at = now();
  delete from ops_permission_errors_daily where day < (now() at time zone 'Asia/Jakarta')::date - 30;
  return jsonb_build_object('from', v_from, 'to', v_to, 'groups', n);
end $function$;

create or replace view public.connection_permission_errors as
  select connection_id, platform, endpoint, max(last_seen) as last_seen, sum(hits) as hits, max(message) as message, max(kind) as kind
  from ops_permission_errors_daily
  where last_seen > now() - interval '3 days' and kind in ('izin', 'ip_allowlist')
  group by connection_id, platform, endpoint;

revoke all on function public.permission_error_kind(text, int, text, text) from public, anon, authenticated;
