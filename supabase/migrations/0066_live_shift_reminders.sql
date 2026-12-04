-- Pengingat sebelum shift: notifikasi ke host (berakun portal) untuk shift yang mulai dalam 60 menit. Sekali per shift.
create table if not exists public.live_shift_reminders (
  date date not null,
  slot_no int not null,
  host_code text not null,
  sent_at timestamptz not null default now(),
  primary key (date, slot_no, host_code)
);
alter table public.live_shift_reminders enable row level security;
revoke all on public.live_shift_reminders from anon, authenticated;

create or replace function public.live_shift_remind()
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  with due as (
    select s.date, s.slot_no, s.host_code, sl.platform, sl.start_time, sl.end_time,
           ((s.date + sl.start_time) at time zone 'Asia/Jakarta') starts
    from live_schedule s
    join live_schedule_slots sl on sl.slot_no = s.slot_no
    join admin_users a on a.host_code = s.host_code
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

select cron.unschedule('live-time-tick');
select cron.schedule('live-time-tick', '*/5 * * * *',
  $$select public.live_time_autoclose(); select public.live_shift_expire(); select public.live_shift_remind(); select public.live_attendance_refresh((now() at time zone 'Asia/Jakarta')::date);$$);
