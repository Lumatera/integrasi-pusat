-- Jadwal Host Live (pindahan spreadsheet "Jadwal Live Host Scentplus"): 12 slot/hari (6 TikTok + 6 Shopee, 4 jam), host, libur, target sesi.
alter table public.live_hosts add column if not exists zoom_name text;
alter table public.live_hosts add column if not exists employment text;

create table if not exists public.live_schedule_slots (
  slot_no int primary key, platform text not null check (platform in ('tiktok', 'shopee')),
  start_time time not null, end_time time not null, zoom_position text
);
insert into public.live_schedule_slots values
  (1, 'tiktok', '02:00', '06:00', 'Tiktok Host _Scentplus'), (2, 'shopee', '03:00', '07:00', 'Shopee Host_ Scentplus'),
  (3, 'tiktok', '06:00', '10:00', 'Tiktok Host _Scentplus'), (4, 'shopee', '07:00', '11:00', 'Shopee Host_ Scentplus'),
  (5, 'tiktok', '10:00', '14:00', 'Tiktok Host _Scentplus'), (6, 'shopee', '11:00', '15:00', 'Shopee Host_ Scentplus'),
  (7, 'tiktok', '14:00', '18:00', 'Tiktok Host _Scentplus'), (8, 'shopee', '15:00', '19:00', 'Shopee Host_ Scentplus'),
  (9, 'tiktok', '18:00', '22:00', 'Tiktok Host _Scentplus'), (10, 'shopee', '19:00', '23:00', 'Shopee Host_ Scentplus'),
  (11, 'tiktok', '22:00', '02:00', 'Tiktok Host _Scentplus'), (12, 'shopee', '23:00', '03:00', 'Shopee Host_ Scentplus')
on conflict (slot_no) do nothing;

create table if not exists public.live_schedule (
  date date not null, slot_no int not null references public.live_schedule_slots(slot_no),
  host_code text references public.live_hosts(code) on delete set null on update cascade,
  updated_by text, updated_at timestamptz not null default now(),
  primary key (date, slot_no)
);
create table if not exists public.live_leaves (
  date date not null, host_code text not null references public.live_hosts(code) on delete cascade on update cascade,
  kind text not null default 'Libur' check (kind in ('Libur', 'Cuti', 'Izin', 'Sakit')), note text,
  updated_by text, updated_at timestamptz not null default now(),
  primary key (date, host_code)
);
create table if not exists public.live_schedule_targets (
  month date not null, host_code text not null references public.live_hosts(code) on delete cascade on update cascade,
  target_sessions int not null, updated_by text, updated_at timestamptz not null default now(),
  primary key (month, host_code)
);
alter table public.live_schedule_slots enable row level security;
alter table public.live_schedule enable row level security;
alter table public.live_leaves enable row level security;
alter table public.live_schedule_targets enable row level security;

-- Host pengganti sementara (slot terbuka) dipakai di jadwal tapi bukan host omzet
insert into public.live_hosts (code, name, note) values ('PART_TIME', 'Part time (open shift)', 'Slot terbuka untuk host part time') on conflict do nothing;

create or replace function public.dash_live_schedule(p_month date)
returns jsonb language sql stable security definer set search_path = public as $$
  with m as (select date_trunc('month', p_month)::date m0, (date_trunc('month', p_month) + interval '1 month - 1 day')::date m1)
  select jsonb_build_object(
    'month', (select m0 from m),
    'slots', (select coalesce(jsonb_agg(s order by s.slot_no), '[]') from live_schedule_slots s),
    'hosts', (select coalesce(jsonb_agg(jsonb_build_object('code', h.code, 'name', h.name, 'zoom_name', h.zoom_name, 'employment', h.employment, 'active', h.active,
        'target', (select target_sessions from live_schedule_targets t, m where t.month = m.m0 and t.host_code = h.code)) order by h.code), '[]') from live_hosts h),
    -- termasuk hari terakhir bulan sebelumnya & hari pertama bulan berikutnya untuk cek bentrok/nonstop lintas tengah malam
    'schedule', (select coalesce(jsonb_agg(jsonb_build_object('date', s.date, 'slot', s.slot_no, 'host', s.host_code)), '[]') from live_schedule s, m where s.date between m.m0 - 1 and m.m1 + 1 and s.host_code is not null),
    'leaves', (select coalesce(jsonb_agg(l order by l.date, l.host_code), '[]') from live_leaves l, m where l.date between m.m0 - 1 and m.m1 + 1)
  )
$$;
revoke all on function public.dash_live_schedule(date) from public, anon, authenticated;
