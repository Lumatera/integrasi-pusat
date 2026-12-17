-- Live: data penerima komisi (host & leader): nama lengkap dan rekening bank untuk pembayaran Komisi Live.
-- kind = 'host' → ref = kode host (live_hosts.code); kind = 'leader' → ref = nama leader di parameter komisi.
-- Nama lengkap host tetap di live_hosts.name; full_name di sini dipakai untuk leader.
create table if not exists public.live_payees (
  kind text not null check (kind in ('host', 'leader')),
  ref text not null check (length(ref) between 1 and 60),
  full_name text check (length(full_name) <= 120),
  bank_name text check (length(bank_name) <= 40),
  account_no text check (account_no ~ '^[0-9]{5,20}$'),
  account_name text check (length(account_name) <= 120),
  updated_by text,
  updated_at timestamptz not null default now(),
  primary key (kind, ref)
);
comment on table public.live_payees is 'Rekening penerima Komisi Live. Data pribadi: hanya dibaca server, tampil penuh untuk editor modul Live.';

alter table public.live_payees enable row level security;
revoke all on table public.live_payees from public, anon, authenticated;
