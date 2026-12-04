-- Portal Host tahap 4: minta digantikan, tukar shift, dan open shift. Semua perubahan jadwal wajib disetujui leader.
create table if not exists public.live_shift_requests (
  id bigserial primary key,
  type text not null check (type in ('cover', 'swap', 'open')),
  date date not null,
  slot_no int not null references public.live_schedule_slots(slot_no),
  from_host text references public.live_hosts(code) on update cascade on delete cascade,   -- null untuk open shift
  target_host text references public.live_hosts(code) on update cascade on delete cascade, -- host yang dituju (cover terarah / swap)
  swap_date date,      -- shift milik target_host yang ditukar (khusus swap)
  swap_slot int references public.live_schedule_slots(slot_no),
  claimed_by text references public.live_hosts(code) on update cascade on delete cascade,  -- host yang mengambil / menerima
  claimed_at timestamptz,
  note text,
  status text not null default 'open' check (status in ('open', 'claimed', 'approved', 'rejected', 'declined', 'cancelled', 'expired')),
  leader_note text,
  created_by text,
  decided_by text,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  check (type <> 'swap' or (target_host is not null and swap_date is not null and swap_slot is not null)),
  check (type = 'open' or from_host is not null)
);
create index if not exists live_shift_requests_status on public.live_shift_requests (status, date);
-- Satu permintaan aktif per shift
create unique index if not exists live_shift_requests_active on public.live_shift_requests (date, slot_no) where status in ('open', 'claimed');
alter table public.live_shift_requests enable row level security;
revoke all on public.live_shift_requests from anon, authenticated;

-- Permintaan yang shift-nya sudah dimulai sebelum disetujui otomatis kedaluwarsa
create or replace function public.live_shift_expire()
returns int language sql security definer set search_path = public as $$
  with x as (
    update live_shift_requests r set status = 'expired'
    from live_schedule_slots s
    where s.slot_no = r.slot_no and r.status in ('open', 'claimed')
      and ((r.date + s.start_time) at time zone 'Asia/Jakarta') < now()
    returning 1
  ) select count(*)::int from x
$$;
revoke all on function public.live_shift_expire() from public, anon, authenticated;

select cron.unschedule('live-time-tick');
select cron.schedule('live-time-tick', '*/5 * * * *',
  $$select public.live_time_autoclose(); select public.live_shift_expire(); select public.live_attendance_refresh((now() at time zone 'Asia/Jakarta')::date);$$);
