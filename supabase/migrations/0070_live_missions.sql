-- Mission Program: misi bonus video dari leader untuk host. Bonus dicatat terpisah dari Komisi Host.
-- Video host dikenali dari hashtag #host<kode> di judul video akun toko (mis. #hostsasaa), bisa dikoreksi manual.
-- Angka video_metrics_daily bersifat harian, jadi total satu video = jumlah hari-harinya.

create table if not exists public.live_missions (
  id bigserial primary key,
  title text not null,
  description text,
  platform text not null default 'tiktok' check (platform in ('tiktok', 'shopee', 'all')),
  start_date date not null,
  end_date date not null,
  reward numeric not null default 0 check (reward >= 0),
  host_codes text[],                       -- null = semua host aktif
  criteria jsonb not null default '[]',    -- [{"metric": "views", "target": 10000}, ...], semua harus tercapai
  active boolean not null default true,
  created_by text,
  created_at timestamptz not null default now(),
  updated_by text,
  updated_at timestamptz not null default now(),
  check (end_date >= start_date)
);

-- Koreksi manual video → host (host_code null = bukan video host, abaikan penanda di judul)
create table if not exists public.live_video_host (
  platform text not null,
  video_id text not null,
  host_code text,
  updated_by text,
  updated_at timestamptz not null default now(),
  primary key (platform, video_id)
);

-- Angka tambahan dari leader per misi/host/metrik (video Shopee toko tidak tersedia dari API, atau koreksi)
create table if not exists public.live_mission_adjust (
  mission_id bigint not null references public.live_missions(id) on delete cascade,
  host_code text not null,
  metric text not null,
  value numeric not null default 0,
  note text,
  updated_by text,
  updated_at timestamptz not null default now(),
  primary key (mission_id, host_code, metric)
);

-- Status selesai (otomatis) dan dibayar (leader)
create table if not exists public.live_mission_awards (
  mission_id bigint not null references public.live_missions(id) on delete cascade,
  host_code text not null,
  completed_at timestamptz not null default now(),
  paid_at timestamptz,
  paid_by text,
  primary key (mission_id, host_code)
);

alter table public.live_missions enable row level security;
alter table public.live_video_host enable row level security;
alter table public.live_mission_adjust enable row level security;
alter table public.live_mission_awards enable row level security;
revoke all on public.live_missions, public.live_video_host, public.live_mission_adjust, public.live_mission_awards from anon, authenticated;

-- Host dari hashtag eksplisit #host<kode> (alias ikut terbaca lewat live_host_code). Kata bebas tidak dicocokkan.
create or replace function public.live_host_from_video_title(p_title text) returns text language sql stable set search_path = public as $$
  select live_host_code(m[1]) from regexp_matches(coalesce(p_title, ''), '#host([A-Za-z0-9_]{2,20})', 'gi') with ordinality t(m, i)
  where live_host_code(m[1]) is not null order by i limit 1
$$;

-- Video akun toko dalam rentang tanggal post (WIB) beserta host-nya (manual mengalahkan judul)
create or replace function public.live_videos_host(p_from date, p_to date)
returns table (platform text, video_id text, title text, post_time timestamptz, host_code text, host_source text)
language sql stable security definer set search_path = public as $$
  with v as (
    select d.platform, d.video_id, max(d.title) title, min(d.post_time) post_time
    from video_metrics_daily d
    where d.author_type = 'brand' and d.date >= p_from
      and (d.post_time at time zone 'Asia/Jakarta')::date between p_from and p_to
    group by 1, 2
  )
  select v.platform, v.video_id, v.title, v.post_time,
    case when m.video_id is not null then m.host_code else live_host_from_video_title(v.title) end,
    case when m.video_id is not null then 'manual' when live_host_from_video_title(v.title) is not null then 'judul' end
  from v left join live_video_host m on m.platform = v.platform and m.video_id = v.video_id
$$;

-- Progres misi per host. p_host = satu host (portal) atau null (leader); p_all = sertakan misi nonaktif.
create or replace function public.live_mission_progress(p_host text default null, p_all boolean default false)
returns jsonb language sql stable security definer set search_path = public as $$
  with m as (
    select * from live_missions where active or p_all
  ), tgt as (
    select m.id mission_id, h.code host_code
    from m join live_hosts h on h.removed_at is null and h.code <> 'PART_TIME'
      and (m.host_codes is null or h.code = any(m.host_codes))
    where p_host is null or h.code = p_host
  ), vids as (
    select m.id mission_id, v.platform, v.video_id, v.host_code
    from m cross join lateral live_videos_host(m.start_date, m.end_date) v
    where v.host_code is not null
      and (m.platform = 'all' or (m.platform = 'tiktok' and v.platform = 'tiktok_shop') or (m.platform = 'shopee' and v.platform = 'shopee'))
      and (p_host is null or v.host_code = p_host)
  ), met as (
    select vids.mission_id, vids.host_code, count(distinct vids.video_id) video_count,
      coalesce(sum(d.views), 0) views, coalesce(sum(d.likes), 0) likes, coalesce(sum(d.comments), 0) comments,
      coalesce(sum(d.shares), 0) shares, coalesce(sum(d.gmv), 0) gmv
    from vids join m on m.id = vids.mission_id
    left join video_metrics_daily d on d.platform = vids.platform and d.video_id = vids.video_id and d.date between m.start_date and m.end_date
    group by 1, 2
  ), crit as (
    select t.mission_id, t.host_code, c.ord, c.item->>'metric' metric, (c.item->>'target')::numeric target,
      coalesce((to_jsonb(met) ->> (c.item->>'metric'))::numeric, 0) + coalesce(a.value, 0) actual
    from tgt t join m on m.id = t.mission_id
    cross join lateral jsonb_array_elements(m.criteria) with ordinality c(item, ord)
    left join met on met.mission_id = t.mission_id and met.host_code = t.host_code
    left join live_mission_adjust a on a.mission_id = t.mission_id and a.host_code = t.host_code and a.metric = c.item->>'metric'
  ), per as (
    select mission_id, host_code,
      jsonb_agg(jsonb_build_object('metric', metric, 'target', target, 'actual', actual, 'done', actual >= target) order by ord) criteria,
      bool_and(actual >= target) done
    from crit group by 1, 2
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'mission_id', m.id, 'title', m.title, 'description', m.description, 'platform', m.platform,
    'start_date', m.start_date, 'end_date', m.end_date, 'reward', m.reward, 'active', m.active,
    'host_code', per.host_code, 'criteria', per.criteria, 'done', coalesce(per.done, false),
    'completed_at', aw.completed_at, 'paid_at', aw.paid_at
  ) order by m.end_date desc, m.id desc, per.host_code), '[]')
  from per join m on m.id = per.mission_id
  left join live_mission_awards aw on aw.mission_id = per.mission_id and aw.host_code = per.host_code
$$;

-- Tandai misi yang baru tercapai dan kirim notifikasi (host + leader). Dijalankan cron live-time-tick.
-- Misi yang sudah lewat tetap dicek 7 hari (data video TikTok datang terlambat).
create or replace function public.live_mission_check() returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  with p as (
    select (x->>'mission_id')::bigint mission_id, x->>'host_code' host_code, x->>'title' title, (x->>'reward')::numeric reward
    from jsonb_array_elements(live_mission_progress(null, false)) x
    join live_missions m on m.id = (x->>'mission_id')::bigint
    where (x->>'done')::boolean and x->>'completed_at' is null
      and m.end_date >= (now() at time zone 'Asia/Jakarta')::date - 7
      and jsonb_array_length(m.criteria) > 0
  ), ins as (
    insert into live_mission_awards (mission_id, host_code) select mission_id, host_code from p
    on conflict do nothing returning mission_id, host_code
  ), nh as (
    insert into app_notifications (audience, host_code, kind, title, body, link)
    select 'host', p.host_code, 'misi', 'Misi selesai: ' || p.title,
      'Selamat! Bonus Rp' || replace(to_char(p.reward, 'FM999,999,999,990'), ',', '.') || ' dicatat dan menunggu pembayaran dari leader.', '/saya#misi'
    from p join ins using (mission_id, host_code)
    returning 1
  ), nl as (
    insert into app_notifications (audience, kind, title, body, link)
    select 'live_leader', 'misi', 'Misi selesai: ' || p.title, p.host_code || ' menyelesaikan misi. Tandai dibayar setelah bonus diberikan.', '/live/misi'
    from p join ins using (mission_id, host_code)
    returning 1
  )
  select count(*) into n from nh;
  return n;
end $$;

revoke all on function public.live_host_from_video_title(text), public.live_videos_host(date, date),
  public.live_mission_progress(text, boolean), public.live_mission_check() from public, anon, authenticated;

select cron.unschedule('live-time-tick');
select cron.schedule('live-time-tick', '*/5 * * * *',
  $$select public.live_time_autoclose(); select public.live_shift_expire(); select public.live_shift_remind(); select public.live_mission_check(); select public.live_attendance_refresh((now() at time zone 'Asia/Jakarta')::date);$$);
