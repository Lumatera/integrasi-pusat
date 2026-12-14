-- Gangguan server marketplace yang dibalas HTTP 200 dengan pesan "internal service error" atau
-- "Service Error: remote or network error … upstream …" (TikTok Ads /campaign/get/, 11 & 14 Des 2026)
-- jatuh ke 'izin' karena pola lama hanya mengenali "internal error". Akibatnya alert permission_denied
-- berbunyi "ditolak (izin/scope)" padahal ini gangguan platform. Pola baru menggolongkannya 'platform'.
create or replace function public.permission_error_kind(p_platform text, p_status int, p_code text, p_msg text)
returns text
language sql
immutable
as $function$
  select case
    when p_code = '40118' or p_msg ilike '%allowlist%' or p_msg ilike '%whitelist%' then 'ip_allowlist'
    when coalesce(p_status, 0) >= 500 or p_code in ('36009003', '98001001')
      or p_msg ilike '%internal error%' or p_msg ilike '%internal service error%' or p_msg ilike '%service error%'
      or p_msg ilike '%network error%' or p_msg ilike '%system busy%' or p_msg ilike '%server error%' then 'platform'
    when p_status = 400 or p_code in ('36009004', '98001004', '28001022', '40002')
      or p_msg ilike '%invalid request%' or p_msg ilike '%invalid param%' or p_msg ilike '%not one of the allowed%'
      or p_msg ilike '%invalid metric%' or p_msg ilike '%required value is missing%' then 'parameter'
    else 'izin'
  end
$function$;
revoke all on function public.permission_error_kind(text, int, text, text) from public, anon, authenticated;

-- Golongkan ulang baris lama yang terdampak (hanya bila belum ada baris 'platform' dengan kunci sama).
update public.ops_permission_errors_daily e set kind = 'platform'
where e.kind = 'izin' and public.permission_error_kind(e.platform, null, null, e.message) = 'platform'
  and not exists (
    select 1 from public.ops_permission_errors_daily p
    where p.kind = 'platform' and p.platform = e.platform and p.endpoint = e.endpoint and p.day = e.day
      and p.connection_id is not distinct from e.connection_id
  );
