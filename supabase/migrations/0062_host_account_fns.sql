-- Fungsi khusus akun host (dipakai leader Live dari Pengaturan Live). Hanya menyentuh akun yang punya host_code.
create or replace function public.host_reset_password(p_host_code text, p_new text)
returns boolean language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare v_id uuid;
begin
  if length(coalesce(p_new, '')) < 8 then raise exception 'Password minimal 8 karakter'; end if;
  update admin_users set password_hash = extensions.crypt(p_new, extensions.gen_salt('bf'))
  where host_code = p_host_code and role = 'member' returning id into v_id;
  if v_id is null then return false; end if;
  delete from admin_sessions where admin_id = v_id;
  return true;
end $$;

create or replace function public.host_account_delete(p_host_code text)
returns boolean language plpgsql security definer set search_path to 'public' as $$
declare v_id uuid;
begin
  select id into v_id from admin_users where host_code = p_host_code and role = 'member';
  if v_id is null then return false; end if;
  delete from admin_sessions where admin_id = v_id;
  delete from admin_users where id = v_id;
  return true;
end $$;
revoke all on function public.host_reset_password(text, text) from public, anon, authenticated;
revoke all on function public.host_account_delete(text) from public, anon, authenticated;
grant execute on function public.host_reset_password(text, text) to service_role;
grant execute on function public.host_account_delete(text) to service_role;
