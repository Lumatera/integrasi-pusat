-- Live: host, mapping host ke sesi, target, kehadiran, biaya iklan live, parameter komisi, kalender campaign.
-- Urutan penentuan host sebuah sesi: manual (Integrasi) > spreadsheet host (Performance Ads) > pola judul "W/ NAMA".

create table if not exists public.live_hosts (
  code text primary key check (code ~ '^[A-Z0-9_]{2,20}$'),
  name text, active boolean not null default true, note text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.live_host_aliases (
  alias text primary key, host_code text not null references public.live_hosts(code) on delete cascade on update cascade
);
create table if not exists public.live_session_host (
  platform text not null, session_id text not null,
  host_code text not null references public.live_hosts(code) on delete cascade on update cascade,
  source text not null check (source in ('manual', 'spreadsheet')),
  updated_by text, updated_at timestamptz not null default now(),
  primary key (platform, session_id)
);
create table if not exists public.live_targets (
  month date not null, host_code text not null default '', platform text not null check (platform in ('tiktok', 'shopee')),
  target numeric not null, updated_by text, updated_at timestamptz not null default now(),
  primary key (month, host_code, platform)
);
comment on column public.live_targets.host_code is 'kosong = target divisi (total)';
create table if not exists public.live_attendance (
  month date not null, host_code text not null references public.live_hosts(code) on delete cascade on update cascade,
  hadir int, izin int, sakit int, cuti int, alpa int, note text, updated_by text, updated_at timestamptz not null default now(),
  primary key (month, host_code)
);
create table if not exists public.live_ads_cost (
  month date not null, platform text not null check (platform in ('tiktok', 'shopee')), host_code text not null default '',
  amount numeric not null, note text, updated_by text, updated_at timestamptz not null default now(),
  primary key (month, platform, host_code)
);
comment on column public.live_ads_cost.host_code is 'kosong = total biaya iklan live platform itu sebulan';
create table if not exists public.live_campaigns (
  id bigserial primary key, name text not null, marketplace text not null check (marketplace in ('tiktok', 'shopee', 'semua')),
  kind text, start_date date not null, end_date date not null, status text not null default 'rencana', note text,
  created_by text, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
alter table public.live_hosts enable row level security;
alter table public.live_host_aliases enable row level security;
alter table public.live_session_host enable row level security;
alter table public.live_targets enable row level security;
alter table public.live_attendance enable row level security;
alter table public.live_ads_cost enable row level security;
alter table public.live_campaigns enable row level security;

-- Parameter komisi (alur brief v5 dari Dashboard Live Host)
insert into public.ops_settings (key, value) values ('live_commission', jsonb_build_object(
  'tarif_utama', 0.013, 'faktor_divisi_bawah', 0.8, 'plafon_total', 0.015, 'plafon_bonus', 0.002, 'shift_wajib', 26,
  'excluded', jsonb_build_array('LIVE', 'SALE', 'DEALS')
)) on conflict (key) do nothing;

-- Host dari spreadsheet (Performance Ads) + alias yang sama dengan situs asal
insert into public.live_hosts (code)
select distinct upper(trim(row->>'nama_host')) from public.ext_source_rows
where source = 'perf_ads' and tbl in ('tiktok_live', 'shopee_live') and upper(trim(coalesce(row->>'nama_host', ''))) ~ '^[A-Z0-9_]{2,20}$'
  and upper(trim(row->>'nama_host')) not in ('LIVE', 'SALE', 'DEALS', 'TACAA')
on conflict do nothing;
insert into public.live_hosts (code) values ('TACCA') on conflict do nothing;
insert into public.live_host_aliases (alias, host_code) values ('TACAA', 'TACCA') on conflict do nothing;

create or replace function public.live_host_code(p text) returns text language sql stable set search_path = public as $$
  select coalesce((select host_code from live_host_aliases where alias = upper(trim(p))),
                  (select code from live_hosts where code = upper(trim(p))))
$$;

-- Mapping dari spreadsheet: TikTok lewat room_id = ID sesi; Shopee lewat waktu mulai (selisih <= 10 menit).
create or replace function public.live_seed_from_perf_ads()
returns jsonb language plpgsql security definer set search_path = public as $$
declare n1 int; n2 int;
begin
  insert into live_hosts (code)
  select distinct upper(trim(row->>'nama_host')) from ext_source_rows
  where source = 'perf_ads' and tbl in ('tiktok_live', 'shopee_live') and upper(trim(coalesce(row->>'nama_host', ''))) ~ '^[A-Z0-9_]{2,20}$'
    and upper(trim(row->>'nama_host')) not in (select jsonb_array_elements_text(value->'excluded') from ops_settings where key = 'live_commission')
    and live_host_code(row->>'nama_host') is null
  on conflict do nothing;

  insert into live_session_host (platform, session_id, host_code, source, updated_by)
  select distinct on (s.session_id) 'tiktok_shop', s.session_id, live_host_code(r.row->>'nama_host'), 'spreadsheet', 'sinkron'
  from ext_source_rows r join live_sessions s on s.platform = 'tiktok_shop' and s.session_id = r.row->>'room_id'
  where r.source = 'perf_ads' and r.tbl = 'tiktok_live' and live_host_code(r.row->>'nama_host') is not null
  order by s.session_id, r.synced_at desc
  on conflict (platform, session_id) do update set host_code = excluded.host_code, updated_at = now()
  where live_session_host.source = 'spreadsheet' and live_session_host.host_code <> excluded.host_code;
  get diagnostics n1 = row_count;

  insert into live_session_host (platform, session_id, host_code, source, updated_by)
  select distinct on (s.session_id) 'shopee', s.session_id, live_host_code(x.host), 'spreadsheet', 'sinkron'
  from (
    select r.row->>'nama_host' host,
      case when r.row->>'start_time' ~ '[+-]\d{2}:?\d{2}$|Z$' then (r.row->>'start_time')::timestamptz
           else ((r.row->>'start_time')::timestamp at time zone 'Asia/Jakarta') end st
    from ext_source_rows r where r.source = 'perf_ads' and r.tbl = 'shopee_live' and coalesce(r.row->>'start_time', '') <> ''
  ) x
  join live_sessions s on s.platform = 'shopee' and s.host_type = 'toko' and s.start_time between x.st - interval '10 minutes' and x.st + interval '10 minutes'
  where live_host_code(x.host) is not null
  order by s.session_id, abs(extract(epoch from s.start_time - x.st))
  on conflict (platform, session_id) do update set host_code = excluded.host_code, updated_at = now()
  where live_session_host.source = 'spreadsheet' and live_session_host.host_code <> excluded.host_code;
  get diagnostics n2 = row_count;
  return jsonb_build_object('tiktok', n1, 'shopee', n2);
end $$;
revoke all on function public.live_seed_from_perf_ads() from public, anon, authenticated;

-- Sesi live akun toko + host terpilih
create or replace view public.live_sessions_host as
select s.*, coalesce(m.host_code, live_host_code(t.name)) host_code,
  case when m.host_code is not null then m.source when live_host_code(t.name) is not null then 'judul' end host_source,
  case when m.host_code is null and live_host_code(t.name) is null then t.name end host_detected
from public.live_sessions s
left join public.live_session_host m on m.platform = s.platform and m.session_id = s.session_id
left join lateral (select (regexp_match(upper(coalesce(s.title, '')), 'W/\s*([A-Z0-9_]{2,20})'))[1] name) t on true
where s.host_type = 'toko';
alter view public.live_sessions_host set (security_invoker = true);

create or replace function public.ext_normalize_all()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  return jsonb_build_object('perf_ads', ext_normalize_perf_ads(), 'live_hosts', live_seed_from_perf_ads());
end $$;
revoke all on function public.ext_normalize_all() from public, anon, authenticated;

select public.live_seed_from_perf_ads();
