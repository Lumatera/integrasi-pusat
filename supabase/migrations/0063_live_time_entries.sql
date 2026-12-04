-- Portal Host tahap 2: absen masuk/keluar per shift (timesheet) dan rekap kehadiran otomatis untuk komisi.
create table if not exists public.live_time_entries (
  id bigserial primary key,
  host_code text not null references public.live_hosts(code) on update cascade,
  date date not null,              -- tanggal jadwal (slot 22–02 tetap milik tanggal mulai)
  slot_no int not null references public.live_schedule_slots(slot_no),
  sched_start timestamptz not null,
  sched_end timestamptz not null,
  clock_in timestamptz not null,
  clock_out timestamptz,
  out_source text check (out_source in ('host', 'auto', 'leader')),
  late_min int not null default 0,    -- menit setelah jadwal mulai (0 bila tepat/lebih awal)
  early_min int not null default 0,   -- menit sebelum jadwal selesai saat clock out
  status text not null default 'open' check (status in ('open', 'pending', 'approved', 'rejected')),
  note text,
  leader_note text,
  decided_by text,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (host_code, date, slot_no)
);
create index if not exists live_time_entries_date on public.live_time_entries (date);
create index if not exists live_time_entries_status on public.live_time_entries (status) where status in ('open', 'pending');
alter table public.live_time_entries enable row level security;
revoke all on public.live_time_entries from anon, authenticated;

-- Lupa clock out: shift yang sudah lewat jam selesai ditutup di jam selesai jadwal dan menunggu dicek leader.
create or replace function public.live_time_autoclose()
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  with closed as (
    update live_time_entries set clock_out = sched_end, out_source = 'auto', early_min = 0, status = 'pending', updated_at = now()
    where status = 'open' and sched_end < now()
    returning host_code, date, slot_no
  ), ins as (
    insert into app_notifications (audience, host_code, kind, title, body, link)
    select 'host', host_code, 'absen', 'Clock out otomatis: ' || to_char(date, 'DD/MM'),
           'Kamu belum clock out, shift ditutup di jam selesai jadwal dan menunggu dicek leader.', '/saya/kehadiran'
    from closed
  )
  select count(*) into n from closed;
  return n;
end $$;
revoke all on function public.live_time_autoclose() from public, anon, authenticated;

-- Rekap kehadiran bulanan (per hari) dari timesheet yang disetujui + catatan libur.
-- Hanya untuk host yang punya akun portal; alpa dihitung mulai tanggal akun dibuat (sebelum itu belum ada absen).
-- Baris yang diedit manual (updated_by bukan 'otomatis' / impor) tidak ditimpa.
create or replace function public.live_attendance_refresh(p_month date)
returns int language plpgsql security definer set search_path = public as $$
declare m0 date := date_trunc('month', p_month)::date; m1 date := (date_trunc('month', p_month) + interval '1 month')::date; n int;
begin
  with acct as (
    -- Alpa dihitung mulai tanggal akun dibuat, paling cepat 2026-12-05 (hari pertama penuh fitur absen)
    select host_code, greatest((created_at at time zone 'Asia/Jakarta')::date, date '2026-12-05') since from admin_users where host_code is not null
  ), sched as (
    select s.host_code, s.date, max(sl_end.ends) last_end
    from live_schedule s join acct on acct.host_code = s.host_code and s.date >= acct.since
    cross join lateral (select (s.date + sl.end_time + case when sl.end_time <= sl.start_time then interval '1 day' else interval '0' end) at time zone 'Asia/Jakarta' ends
                        from live_schedule_slots sl where sl.slot_no = s.slot_no) sl_end
    where s.date >= m0 and s.date < m1 and s.host_code <> 'PART_TIME'
    group by 1, 2
  ), hadir as (
    select host_code, count(distinct date) n from live_time_entries where status = 'approved' and date >= m0 and date < m1 group by 1
  ), any_entry as (
    select distinct host_code, date from live_time_entries where status <> 'rejected' and date >= m0 and date < m1
  ), lv as (
    select host_code, date, kind from live_leaves where date >= m0 and date < m1
  ), alpa as (
    select s.host_code, count(*) n from sched s
    where s.last_end < now()
      and not exists (select 1 from any_entry e where e.host_code = s.host_code and e.date = s.date)
      and not exists (select 1 from lv where lv.host_code = s.host_code and lv.date = s.date)
    group by 1
  ), hosts as (
    select distinct host_code from sched union select host_code from hadir union select host_code from lv
  ), rows as (
    select h.host_code, coalesce(hd.n, 0) hadir,
      (select count(*) from lv where lv.host_code = h.host_code and lv.kind = 'Izin') izin,
      (select count(*) from lv where lv.host_code = h.host_code and lv.kind = 'Sakit') sakit,
      (select count(*) from lv where lv.host_code = h.host_code and lv.kind = 'Cuti') cuti,
      coalesce(a.n, 0) alpa
    from hosts h left join hadir hd using (host_code) left join alpa a using (host_code)
    where h.host_code in (select host_code from acct)
  ), cleanup as (
    -- Host tanpa akun portal: baris otomatis dihapus supaya data manual/kosong yang berlaku
    delete from live_attendance la where la.month = m0 and la.updated_by = 'otomatis' and la.host_code not in (select host_code from acct)
  ), up as (
    insert into live_attendance as la (month, host_code, hadir, izin, sakit, cuti, alpa, note, updated_by, updated_at)
    select m0, host_code, hadir, izin, sakit, cuti, alpa, null, 'otomatis', now() from rows
    on conflict (month, host_code) do update set hadir = excluded.hadir, izin = excluded.izin, sakit = excluded.sakit, cuti = excluded.cuti,
      alpa = excluded.alpa, updated_by = 'otomatis', updated_at = now()
    where la.updated_by = 'otomatis'
    returning 1
  )
  select count(*) into n from up;
  return n;
end $$;
revoke all on function public.live_attendance_refresh(date) from public, anon, authenticated;

-- Tiap 5 menit: tutup shift yang lupa clock out dan perbarui rekap bulan berjalan.
select cron.schedule('live-time-tick', '*/5 * * * *',
  $$select public.live_time_autoclose(); select public.live_attendance_refresh((now() at time zone 'Asia/Jakarta')::date);$$);
