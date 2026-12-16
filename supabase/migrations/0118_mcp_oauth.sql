-- 0118 OAuth 2.1 untuk server MCP (/api/mcp), agar aplikasi AI berbasis web (ChatGPT, claude.ai) bisa tersambung
-- memakai akun Pusat Integrasi masing-masing. Kunci api_clients (pi_…) tetap berlaku untuk Hermes/Claude Code.
-- Alur: pendaftaran klien dinamis (RFC 7591) → /oauth/authorize (login + persetujuan, PKCE S256) → /oauth/token.
-- Semua kode & token disimpan sebagai hash sha256; nilai asli hanya pernah dipegang klien.

create table if not exists oauth_clients (
  client_id text primary key,
  client_name text not null,
  redirect_uris text[] not null,
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);

create table if not exists oauth_codes (
  code_hash text primary key,
  client_id text not null references oauth_clients(client_id) on delete cascade,
  admin_id uuid not null references admin_users(id) on delete cascade,
  redirect_uri text not null,
  code_challenge text not null,
  scopes text[] not null,
  resource text,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists oauth_tokens (
  token_hash text primary key,
  kind text not null check (kind in ('access', 'refresh')),
  client_id text not null references oauth_clients(client_id) on delete cascade,
  admin_id uuid not null references admin_users(id) on delete cascade,
  scopes text[] not null,
  family uuid not null,              -- satu persetujuan = satu keluarga token; refresh dipakai ulang → seluruh keluarga dicabut
  expires_at timestamptz not null,
  revoked_at timestamptz,
  last_used_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists oauth_tokens_admin_idx on oauth_tokens(admin_id) where revoked_at is null;
create index if not exists oauth_tokens_family_idx on oauth_tokens(family);

alter table oauth_clients enable row level security;
alter table oauth_codes enable row level security;
alter table oauth_tokens enable row level security;
revoke all on oauth_clients, oauth_codes, oauth_tokens from anon, authenticated;

-- Bersih-bersih harian: kode kedaluwarsa & token mati > 30 hari
select cron.schedule('oauth-cleanup', '17 3 * * *', $$
  delete from public.oauth_codes where expires_at < now() - interval '1 day';
  delete from public.oauth_tokens where coalesce(revoked_at, expires_at) < now() - interval '30 days';
$$);
