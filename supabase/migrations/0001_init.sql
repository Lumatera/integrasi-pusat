-- Skema awal Pusat Integrasi. Sesuai brief bagian 3.2 dan 3.3.
-- Catatan: ekstensi supabase_vault sudah aktif di project.

create extension if not exists pgcrypto;

-- ---------- Tabel ----------

create table if not exists public.marketplace_connections (
  id uuid primary key default gen_random_uuid(),
  marketplace text not null check (marketplace in ('shopee', 'tiktok', 'tokopedia', 'lazada', 'blibli')),
  environment text not null check (environment in ('production', 'sandbox')),
  label text,
  partner_id text,
  app_key text,
  shop_id text,
  shop_cipher text,
  status text not null default 'belum_terhubung'
    check (status in ('belum_terhubung', 'menunggu_otorisasi', 'aktif', 'token_kedaluwarsa', 'error')),
  last_error text,
  token_expires_at timestamptz,
  app_secret_vault_name text,
  refresh_token_vault_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (marketplace, environment, shop_id)
);

create table if not exists public.oauth_states (
  state text primary key,
  connection_id uuid not null references public.marketplace_connections(id) on delete cascade,
  expires_at timestamptz not null default (now() + interval '15 minutes'),
  created_at timestamptz not null default now()
);

create table if not exists public.api_clients (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  key_hash text not null unique,
  scopes text[] not null default '{}',
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);

create table if not exists public.admin_emails (
  email text primary key,
  created_at timestamptz not null default now()
);

-- Trigger updated_at
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

drop trigger if exists marketplace_connections_updated_at on public.marketplace_connections;
create trigger marketplace_connections_updated_at
  before update on public.marketplace_connections
  for each row execute function public.set_updated_at();

-- ---------- RLS: aktif, tanpa policy. Akses hanya lewat service role di Edge Function. ----------
alter table public.marketplace_connections enable row level security;
alter table public.oauth_states enable row level security;
alter table public.api_clients enable row level security;
alter table public.admin_emails enable row level security;

-- ---------- Helper Vault (hanya service role) ----------

create or replace function public.store_secret(p_name text, p_value text, p_description text default null)
returns uuid
language plpgsql
security definer
set search_path = public, vault
as $$
declare
  v_id uuid;
begin
  select id into v_id from vault.secrets where name = p_name;
  if v_id is null then
    v_id := vault.create_secret(p_value, p_name, p_description);
  else
    perform vault.update_secret(v_id, p_value, p_name, p_description);
  end if;
  return v_id;
end $$;

create or replace function public.read_secret(p_name text)
returns text
language sql
stable
security definer
set search_path = public, vault
as $$
  select decrypted_secret from vault.decrypted_secrets where name = p_name;
$$;

revoke all on function public.store_secret(text, text, text) from public, anon, authenticated;
revoke all on function public.read_secret(text) from public, anon, authenticated;
grant execute on function public.store_secret(text, text, text) to service_role;
grant execute on function public.read_secret(text) to service_role;
