-- Notifikasi push berhenti untuk perangkat lama begitu password akun diganti/di-reset atau kode host akun berubah.
create or replace function public.push_subscriptions_revoke() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.password_hash is distinct from old.password_hash or new.host_code is distinct from old.host_code then
    delete from push_subscriptions where admin_id = new.id;
  end if;
  return new;
end $$;
revoke all on function public.push_subscriptions_revoke() from public, anon, authenticated;

drop trigger if exists admin_users_push_revoke on public.admin_users;
create trigger admin_users_push_revoke after update of password_hash, host_code on public.admin_users
  for each row execute function public.push_subscriptions_revoke();
