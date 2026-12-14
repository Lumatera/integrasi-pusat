-- 0096: cek password akun sendiri sebelum mengubah kontak pemulihan (WA/email), supaya sesi yang tercuri
-- tidak bisa dipakai mengganti nomor tujuan link reset lalu mengambil alih akun.
create or replace function public.admin_check_password(p_id uuid, p_password text)
returns boolean language sql stable security definer set search_path = public, extensions as $$
  select exists (
    select 1 from public.admin_users
    where id = p_id and status = 'aktif' and length(coalesce(p_password, '')) between 1 and 200
      and password_hash = extensions.crypt(p_password, password_hash)
  );
$$;
revoke all on function public.admin_check_password(uuid, text) from public, anon, authenticated;
