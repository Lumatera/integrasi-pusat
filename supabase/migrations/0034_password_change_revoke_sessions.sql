-- Setelah ganti password, semua sesi lain akun itu dicabut (sesi yang sedang dipakai tetap).
drop function if exists public.admin_change_password(uuid, text, text);
create or replace function public.admin_change_password(p_id uuid, p_old text, p_new text, p_keep_token_hash text)
returns boolean language plpgsql security definer set search_path = public, extensions as $$
begin
  if length(coalesce(p_new, '')) < 8 then raise exception 'Password baru minimal 8 karakter'; end if;
  update admin_users set password_hash = extensions.crypt(p_new, extensions.gen_salt('bf'))
  where id = p_id and password_hash = extensions.crypt(p_old, password_hash);
  if not found then return false; end if;
  delete from admin_sessions where admin_id = p_id and token_hash is distinct from p_keep_token_hash;
  return true;
end $$;
revoke all on function public.admin_change_password(uuid, text, text, text) from public, anon, authenticated;
