-- Log audit aksi tulis ke marketplace (voucher, diskon, flash sale, promo TikTok, kontrol iklan).
-- Setiap panggilan POST/PUT/DELETE dari dashboard dicatat sebelum dikirim, lalu diperbarui dengan hasilnya.
create table if not exists public.mp_write_log (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  admin_id uuid,
  username text,
  action text not null,
  connection_id uuid,
  method text not null,
  path text not null,
  request jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check (status in ('pending', 'ok', 'error', 'probe')),
  response jsonb,
  error text
);

create index if not exists mp_write_log_created_idx on public.mp_write_log (created_at desc);
create index if not exists mp_write_log_action_idx on public.mp_write_log (action, created_at desc);

alter table public.mp_write_log enable row level security;
revoke all on public.mp_write_log from anon, authenticated;
