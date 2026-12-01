-- Fungsi pembuat akun admin. Password di-hash bcrypt di dalam database.
-- Hanya dipanggil oleh Edge Function (service role) setelah sesi admin diperiksa.

create or replace function public.admin_create_user(p_username text, p_email text, p_password text)
returns uuid
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_id uuid;
begin
  if length(coalesce(trim(p_username), '')) < 3 then
    raise exception 'Username minimal 3 karakter';
  end if;
  if length(coalesce(p_password, '')) < 8 then
    raise exception 'Password minimal 8 karakter';
  end if;

  insert into public.admin_users (username, email, password_hash)
  values (
    lower(trim(p_username)),
    nullif(lower(trim(coalesce(p_email, ''))), ''),
    extensions.crypt(p_password, extensions.gen_salt('bf'))
  )
  returning id into v_id;

  return v_id;
end $$;

revoke all on function public.admin_create_user(text, text, text) from public, anon, authenticated;
grant execute on function public.admin_create_user(text, text, text) to service_role;
