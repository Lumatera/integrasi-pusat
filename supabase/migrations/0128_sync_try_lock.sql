-- Kunci singkat antar worker Edge Function (audit 17 Des #3): satu refresh token per koneksi dalam satu waktu.
-- Mengambil kunci bila belum ada atau sudah kedaluwarsa (lebih tua dari p_ttl_s). Dilepas dengan menghapus baris sync_state.
create or replace function public.sync_try_lock(p_key text, p_ttl_s int default 60)
returns boolean language plpgsql security definer set search_path = public as $$
declare ok boolean;
begin
  insert into sync_state (key, value, updated_at) values (p_key, 'lock', now())
  on conflict (key) do update set value = 'lock', updated_at = now()
    where sync_state.updated_at < now() - make_interval(secs => p_ttl_s)
  returning true into ok;
  return coalesce(ok, false);
end $$;
revoke all on function public.sync_try_lock(text, int) from public, anon, authenticated;
