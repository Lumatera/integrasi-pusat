-- Performa host untuk rentang tanggal bebas (filter global), plus periode sebelumnya dengan panjang yang sama.
create or replace function public.dash_live_hosts_range(p_from date, p_to date)
returns jsonb language sql stable security definer set search_path = public as $$
  with prm as (select p_from f, p_to t, p_from - (p_to - p_from + 1) pf, p_from - 1 pt),
  s as (
    select case when session_date >= (select f from prm) then 'cur' else 'prev' end per, platform, host_code, host_detected, gmv, session_date
    from live_sessions_host, prm where session_date between prm.pf and prm.t
  )
  select jsonb_build_object(
    'hosts', (select coalesce(jsonb_agg(x), '[]') from (
      select host_code, per, sum(gmv) filter (where platform = 'tiktok_shop') tt_omzet, sum(gmv) filter (where platform = 'shopee') sp_omzet,
        count(*) filter (where platform = 'tiktok_shop') tt_sessions, count(*) filter (where platform = 'shopee') sp_sessions
      from s where host_code is not null group by 1, 2) x),
    'unmapped', (select jsonb_build_object('sessions', count(*), 'gmv', sum(gmv),
        'detected', (select coalesce(jsonb_agg(y order by y.n desc), '[]') from (select host_detected name, count(*) n, sum(gmv) gmv from s where per = 'cur' and host_code is null and host_detected is not null group by 1) y))
      from s where per = 'cur' and host_code is null),
    'daily', (select coalesce(jsonb_agg(x order by x.date), '[]') from (
      select session_date date, sum(gmv) filter (where platform = 'tiktok_shop') tiktok, sum(gmv) filter (where platform = 'shopee') shopee
      from s where per = 'cur' group by 1) x)
  )
$$;
revoke all on function public.dash_live_hosts_range(date, date) from public, anon, authenticated;

-- Kalender: promo API + campaign manual yang beririsan dengan rentang. Promo yang dinonaktifkan tidak ditampilkan.
create or replace function public.dash_live_calendar(p_from date, p_to date)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'promos', (select coalesce(jsonb_agg(x order by x.start_at), '[]') from (
      select platform, kind, promo_id, name, start_at, end_at, status, detail, is_live from promo_campaigns
      where start_at is not null and end_at is not null
        and (start_at at time zone 'Asia/Jakarta')::date <= p_to and (end_at at time zone 'Asia/Jakarta')::date >= p_from
        and coalesce(status, '') not in ('DEACTIVATED')
      limit 3000) x),
    'manual', (select coalesce(jsonb_agg(c order by c.start_date), '[]') from live_campaigns c where c.start_date <= p_to and c.end_date >= p_from and c.status <> 'batal'),
    'synced_at', (select max(synced_at) from promo_raw)
  )
$$;
revoke all on function public.dash_live_calendar(date, date) from public, anon, authenticated;
