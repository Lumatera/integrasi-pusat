-- Host: tipe kerja (Full-Time / Part-Time) dan hapus host (resign) tanpa menghilangkan histori.
alter table public.live_hosts add column if not exists work_type text check (work_type in ('full_time', 'part_time'));
alter table public.live_hosts add column if not exists removed_at timestamptz;
alter table public.live_hosts add column if not exists removed_by text;

-- Isi awal dari status kontrak yang sudah ada: PART TIME = part time, PKWT/PKWTT = full time
update public.live_hosts set work_type = case when employment = 'PART TIME' then 'part_time' when employment in ('PKWT', 'PKWTT') then 'full_time' end
where work_type is null and employment is not null;

-- Jumlah histori per host, untuk menentukan apakah host boleh dihapus permanen
create or replace function public.live_host_history(p_code text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'sesi', (select count(*) from live_sessions_host where host_code = p_code),
    'jadwal_lalu', (select count(*) from live_schedule where host_code = p_code and date < (now() at time zone 'Asia/Jakarta')::date),
    'absen', (select count(*) from live_time_entries where host_code = p_code),
    'kehadiran', (select count(*) from live_attendance where host_code = p_code)
  )
$$;
revoke all on function public.live_host_history(text) from public, anon, authenticated;
grant execute on function public.live_host_history(text) to service_role;

-- Daftar host untuk Pengaturan Live, dengan jumlah histori (satu panggilan)
create or replace function public.live_hosts_overview()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'code', h.code, 'name', h.name, 'active', h.active, 'work_type', h.work_type, 'employment', h.employment,
    'removed_at', h.removed_at, 'removed_by', h.removed_by,
    'sesi', coalesce(s.n, 0), 'jadwal_lalu', coalesce(j.n, 0), 'jadwal_depan', coalesce(jd.n, 0),
    'absen', coalesce(t.n, 0), 'kehadiran', coalesce(a.n, 0), 'akun', exists (select 1 from admin_users u where u.host_code = h.code)
  ) order by h.code), '[]')
  from live_hosts h
  left join (select host_code, count(*) n from live_sessions_host where host_code is not null group by 1) s on s.host_code = h.code
  left join (select host_code, count(*) n from live_schedule where date < (now() at time zone 'Asia/Jakarta')::date group by 1) j on j.host_code = h.code
  left join (select host_code, count(*) n from live_schedule where date >= (now() at time zone 'Asia/Jakarta')::date group by 1) jd on jd.host_code = h.code
  left join (select host_code, count(*) n from live_time_entries group by 1) t on t.host_code = h.code
  left join (select host_code, count(*) n from live_attendance group by 1) a on a.host_code = h.code
$$;
revoke all on function public.live_hosts_overview() from public, anon, authenticated;
grant execute on function public.live_hosts_overview() to service_role;
