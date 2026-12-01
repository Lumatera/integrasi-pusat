-- Login admin memakai username/email dan password yang tersimpan di database.
-- Password disimpan sebagai hash bcrypt (pgcrypto). Tidak memakai Supabase Auth.

create table if not exists public.admin_users (
  id uuid primary key default gen_random_uuid(),
  username text not null unique,
  email text unique,
  password_hash text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.admin_sessions (
  token_hash text primary key,
  admin_id uuid not null references public.admin_users(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

alter table public.admin_users enable row level security;
alter table public.admin_sessions enable row level security;

-- Verifikasi login. Mengembalikan id admin bila username/email dan password cocok.
create or replace function public.admin_login(p_login text, p_password text)
returns uuid
language sql
stable
security definer
set search_path = public, extensions
as $$
  select id
  from public.admin_users
  where (username = lower(p_login) or email = lower(p_login))
    and password_hash = extensions.crypt(p_password, password_hash)
  limit 1;
$$;

revoke all on function public.admin_login(text, text) from public, anon, authenticated;
grant execute on function public.admin_login(text, text) to service_role;
