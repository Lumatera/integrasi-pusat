-- Editor jadwal gaya ZoomShift: status terbit per minggu (Senin), template pola mingguan.
create table if not exists public.live_schedule_weeks (
  week_start date primary key check (extract(isodow from week_start) = 1),
  published_at timestamptz not null default now(),
  published_by text
);
alter table public.live_schedule_weeks enable row level security;
revoke all on public.live_schedule_weeks from anon, authenticated;

-- Jadwal yang sudah ada (dibuat sebelum fitur draft) dianggap sudah terbit
insert into public.live_schedule_weeks (week_start, published_by)
select distinct (date - (extract(isodow from date)::int - 1))::date, 'sistem (jadwal lama)' from public.live_schedule
on conflict do nothing;

create or replace function public.live_week_start(d date) returns date language sql immutable as $$
  select (d - (extract(isodow from d)::int - 1))::date
$$;

create table if not exists public.live_schedule_templates (
  id bigserial primary key,
  name text not null unique,
  pattern jsonb not null,   -- [{dow: 1..7 (Senin=1), slot_no, host_code}]
  created_by text,
  created_at timestamptz not null default now()
);
alter table public.live_schedule_templates enable row level security;
revoke all on public.live_schedule_templates from anon, authenticated;

-- Pengingat shift hanya untuk minggu yang sudah terbit
create or replace function public.live_shift_remind()
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  with due as (
    select s.date, s.slot_no, s.host_code, sl.platform, sl.start_time, sl.end_time
    from live_schedule s
    join live_schedule_slots sl on sl.slot_no = s.slot_no
    join admin_users a on a.host_code = s.host_code
    join live_schedule_weeks w on w.week_start = live_week_start(s.date)
    where s.date between ((now() at time zone 'Asia/Jakarta')::date - 1) and ((now() at time zone 'Asia/Jakarta')::date + 1)
      and ((s.date + sl.start_time) at time zone 'Asia/Jakarta') between now() and now() + interval '60 minutes'
      and not exists (select 1 from live_leaves l where l.host_code = s.host_code and l.date = s.date)
  ), mark as (
    insert into live_shift_reminders (date, slot_no, host_code)
    select date, slot_no, host_code from due on conflict do nothing
    returning date, slot_no, host_code
  ), ins as (
    insert into app_notifications (audience, host_code, kind, title, body, link)
    select 'host', d.host_code, 'pengingat',
      'Shift mulai pukul ' || to_char(d.start_time, 'HH24:MI') || ' · ' || case when d.platform = 'shopee' then 'Shopee' else 'TikTok' end,
      'Jangan lupa Clock In (dibuka 30 menit sebelum mulai). Shift ' || to_char(d.start_time, 'HH24:MI') || '–' || to_char(d.end_time, 'HH24:MI') || '.',
      '/saya'
    from due d join mark m on m.date = d.date and m.slot_no = d.slot_no and m.host_code = d.host_code
    returning 1
  )
  select count(*) into n from ins;
  return n;
end $$;
revoke all on function public.live_shift_remind() from public, anon, authenticated;
