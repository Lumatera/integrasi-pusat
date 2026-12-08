-- Catatan per shift (mis. "Backup SASAA"), diisi leader saat memilih jam di editor mingguan; terlihat oleh host.
alter table public.live_schedule add column if not exists note text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'live_schedule_note_len') then
    alter table public.live_schedule add constraint live_schedule_note_len check (note is null or char_length(note) <= 200);
  end if;
end $$;

create or replace function public.dash_live_schedule(p_month date)
returns jsonb language sql stable security definer set search_path = public as $$
  with m as (select date_trunc('month', p_month)::date m0, (date_trunc('month', p_month) + interval '1 month - 1 day')::date m1)
  select jsonb_build_object(
    'month', (select m0 from m),
    'slots', (select coalesce(jsonb_agg(s order by s.slot_no), '[]') from live_schedule_slots s),
    'hosts', (select coalesce(jsonb_agg(jsonb_build_object('code', h.code, 'name', h.name, 'zoom_name', h.zoom_name, 'employment', h.employment, 'active', h.active,
        'target', (select target_sessions from live_schedule_targets t, m where t.month = m.m0 and t.host_code = h.code)) order by h.code), '[]') from live_hosts h),
    -- termasuk hari terakhir bulan sebelumnya & hari pertama bulan berikutnya untuk cek bentrok/nonstop lintas tengah malam
    'schedule', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('date', s.date, 'slot', s.slot_no, 'host', s.host_code, 'note', s.note))), '[]') from live_schedule s, m where s.date between m.m0 - 1 and m.m1 + 1 and s.host_code is not null),
    'leaves', (select coalesce(jsonb_agg(l order by l.date, l.host_code), '[]') from live_leaves l, m where l.date between m.m0 - 1 and m.m1 + 1)
  )
$$;
revoke all on function public.dash_live_schedule(date) from public, anon, authenticated;
