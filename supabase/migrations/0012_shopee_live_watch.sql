-- Daftar session ID live Shopee yang metriknya ditarik otomatis lewat API livestream.
-- Diisi dari impor CSV (source = 'csv') atau dari agen/admin (source = 'manual').
create table if not exists public.shopee_live_watch (
  connection_id uuid not null references public.marketplace_connections(id) on delete cascade,
  session_id text not null,
  source text not null default 'manual',
  added_at timestamptz not null default now(),
  start_time timestamptz,
  last_pulled_at timestamptz,
  pull_count integer not null default 0,
  last_error text,
  primary key (connection_id, session_id)
);

alter table public.shopee_live_watch enable row level security;

create index if not exists shopee_live_watch_due_idx on public.shopee_live_watch (connection_id, last_pulled_at nulls first);

-- Isi awal dari sesi yang sudah ada di laporan CSV dan tabel sesi live
insert into public.shopee_live_watch (connection_id, session_id, source, start_time)
select connection_id, session_id, 'csv', start_time from public.shopee_live_report
where session_id is not null
on conflict (connection_id, session_id) do nothing;

insert into public.shopee_live_watch (connection_id, session_id, source, start_time)
select connection_id, session_id, 'manual', start_time from public.shopee_live_sessions
on conflict (connection_id, session_id) do nothing;
