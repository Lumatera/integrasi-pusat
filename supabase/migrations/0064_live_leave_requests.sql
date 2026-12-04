-- Portal Host tahap 3: pengajuan libur/cuti/izin/sakit oleh host, diputuskan leader Live.
create table if not exists public.live_leave_requests (
  id bigserial primary key,
  host_code text not null references public.live_hosts(code) on update cascade on delete cascade,
  kind text not null check (kind in ('Libur', 'Cuti', 'Izin', 'Sakit')),
  date_from date not null,
  date_to date not null,
  reason text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  leader_note text,
  decided_by text,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  check (date_to >= date_from and date_to - date_from <= 13)
);
create index if not exists live_leave_requests_status on public.live_leave_requests (status, date_from);
create index if not exists live_leave_requests_host on public.live_leave_requests (host_code, created_at desc);
alter table public.live_leave_requests enable row level security;
revoke all on public.live_leave_requests from anon, authenticated;

-- Libur yang berasal dari pengajuan ditandai, supaya bisa dibatalkan tanpa menyentuh libur yang dicatat manual
alter table public.live_leaves add column if not exists request_id bigint references public.live_leave_requests(id) on delete set null;
