-- Peran akun admin (dasar untuk akses per divisi nanti).
--   developer  : akses penuh untuk pengembangan sistem (lihat & ubah semua modul, Settings, akses)
--   superadmin : akses penuh operasional
--   member     : akses mengikuti divisi (diatur kemudian)
-- Akun lama diset superadmin supaya aksesnya tidak berubah saat aturan divisi diterapkan.
alter table public.admin_users add column if not exists role text not null default 'member';
alter table public.admin_users drop constraint if exists admin_users_role_check;
alter table public.admin_users add constraint admin_users_role_check check (role in ('developer', 'superadmin', 'member'));
update public.admin_users set role = 'superadmin' where role = 'member' and created_at < '2026-12-03';

-- Ganti password oleh pemilik akun: password lama wajib benar.
create or replace function public.admin_change_password(p_id uuid, p_old text, p_new text)
returns boolean language plpgsql security definer set search_path = public, extensions as $$
begin
  if length(coalesce(p_new, '')) < 8 then raise exception 'Password baru minimal 8 karakter'; end if;
  update admin_users set password_hash = extensions.crypt(p_new, extensions.gen_salt('bf'))
  where id = p_id and password_hash = extensions.crypt(p_old, password_hash);
  return found;
end $$;
revoke all on function public.admin_change_password(uuid, text, text) from public, anon, authenticated;
