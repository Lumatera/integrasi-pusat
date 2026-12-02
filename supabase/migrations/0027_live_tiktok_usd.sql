-- TikTok Shop Analytics mengembalikan sesi live akun resmi toko (OFFICIAL/MARKETING) dalam USD, walau diminta 'LOCAL'.
-- Sebelumnya sesi itu dibuang (filter currency = 'IDR'), sehingga tab Live hanya berisi sesi affiliate yang mayoritas GMV 0.
-- Konversi: GMV live harian TikTok (tiktok_live_daily, IDR, angka yang sama dengan Seller Center) dikurangi GMV sesi affiliate (IDR),
-- lalu dibagi ke sesi USD hari itu menurut porsi USD-nya. Total GMV live harian dashboard = Seller Center.
-- Hari tanpa data harian atau rasio di luar 10.000–30.000 memakai median rasio koneksi itu.

alter table public.live_sessions add column if not exists gmv_original numeric;
alter table public.live_sessions add column if not exists currency_original text;
alter table public.live_sessions add column if not exists fx_rate numeric;
comment on column public.live_sessions.fx_rate is 'IDR per 1 unit currency_original. Untuk TikTok USD: dari GMV live harian TikTok (IDR) / total GMV sesi USD hari itu.';

create or replace function public.tiktok_live_fx()
returns table (connection_id uuid, d date, fx numeric) language sql stable security definer set search_path = public as $$
  with s as (
    select connection_id, (start_time at time zone 'Asia/Jakarta')::date d,
      sum(coalesce(live_attributed_gmv, live_gmv, 0)) filter (where currency = 'USD') usd,
      sum(coalesce(live_attributed_gmv, live_gmv, 0)) filter (where coalesce(currency, 'IDR') = 'IDR') idr
    from tiktok_live_sessions group by 1, 2
  ), raw as (
    select s.connection_id, s.d,
      case when s.usd > 0 and dl.live_attributed_gmv is not null then (dl.live_attributed_gmv - coalesce(s.idr, 0)) / s.usd end r
    from s left join tiktok_live_daily dl on dl.connection_id = s.connection_id and dl.day = s.d and dl.currency = 'IDR'
  ), med as (
    select connection_id, percentile_cont(0.5) within group (order by r) m from raw where r between 10000 and 30000 group by 1
  )
  select raw.connection_id, raw.d, round(case when raw.r between 10000 and 30000 then raw.r else med.m end::numeric, 2)
  from raw left join med on med.connection_id = raw.connection_id
$$;
revoke all on function public.tiktok_live_fx() from public, anon, authenticated;

create or replace function public.live_normalize(p_since timestamptz default now() - interval '3 days')
returns jsonb language plpgsql security definer set search_path = public as $$
declare n1 int; n2 int; run_id bigint;
begin
  insert into ops_sync_runs (source, module, job, mode) values ('normalize', 'live', 'normalize:live', 'restatement') returning id into run_id;
  insert into live_sessions (platform, connection_id, session_id, title, host, host_type, start_time, end_time, session_date, duration_min,
    gmv, orders, items_sold, viewers, views, peak_viewers, likes, comments, shares, new_followers, product_clicks, ctr, conversion_rate, avg_view_sec, source_table)
  select 'shopee', connection_id, session_id::text, title, null, 'toko', start_time, end_time, (start_time at time zone 'Asia/Jakarta')::date,
    extract(epoch from (end_time - start_time)) / 60,
    coalesce(sales_placed, gmv, 0), coalesce(orders_placed, orders, 0), coalesce(items_placed, 0),
    coalesce(viewers, 0), coalesce(views, 0), peak_ccu, likes, comments, shares, null, null, ctr,
    case when coalesce(viewers, 0) > 0 then coalesce(orders_placed, orders, 0)::numeric / viewers end,
    avg_viewing_duration, 'shopee_live_sessions'
  from shopee_live_sessions
  where coalesce(is_test, false) = false and synced_at >= p_since
  on conflict (platform, session_id) do update set title = excluded.title, start_time = excluded.start_time, end_time = excluded.end_time,
    session_date = excluded.session_date, duration_min = excluded.duration_min, gmv = excluded.gmv, orders = excluded.orders,
    items_sold = excluded.items_sold, viewers = excluded.viewers, views = excluded.views, peak_viewers = excluded.peak_viewers,
    likes = excluded.likes, comments = excluded.comments, shares = excluded.shares, ctr = excluded.ctr,
    conversion_rate = excluded.conversion_rate, avg_view_sec = excluded.avg_view_sec, normalized_at = now();
  get diagnostics n1 = row_count;

  insert into live_sessions (platform, connection_id, session_id, title, host, host_type, start_time, end_time, session_date, duration_min,
    gmv, orders, items_sold, viewers, views, peak_viewers, likes, comments, shares, new_followers, product_clicks, ctr, conversion_rate, avg_view_sec,
    source_table, gmv_original, currency_original, fx_rate)
  select 'tiktok_shop', t.connection_id, t.live_id::text, t.title, coalesce(t.creator_user_name, t.creator_nick_name),
    case when t.account_type ilike '%affiliate%' or t.author_type ilike '%affiliate%' then 'affiliate' else 'toko' end,
    t.start_time, t.end_time, (t.start_time at time zone 'Asia/Jakarta')::date, extract(epoch from (t.end_time - t.start_time)) / 60,
    round(coalesce(t.live_attributed_gmv, t.live_gmv, 0) * case when t.currency = 'USD' then fx.fx else 1 end),
    coalesce(t.live_attributed_orders, t.created_sku_orders, 0), coalesce(t.live_attributed_items_sold, t.products_sold, 0),
    coalesce(t.viewers, 0), coalesce(t.views, 0), t.pcu, t.likes, t.comments, t.shares, t.new_followers, t.product_clicks, t.ctr,
    case when coalesce(t.viewers, 0) > 0 then coalesce(t.live_attributed_orders, t.created_sku_orders, 0)::numeric / t.viewers end,
    t.avg_viewing_duration_per_viewer, 'tiktok_live_sessions',
    coalesce(t.live_attributed_gmv, t.live_gmv, 0), coalesce(t.currency, 'IDR'), case when t.currency = 'USD' then fx.fx else 1 end
  from tiktok_live_sessions t
  left join tiktok_live_fx() fx on fx.connection_id = t.connection_id and fx.d = (t.start_time at time zone 'Asia/Jakarta')::date
  where t.fetched_at >= p_since
    and (coalesce(t.currency, 'IDR') = 'IDR' or (t.currency = 'USD' and fx.fx is not null))
  on conflict (platform, session_id) do update set title = excluded.title, host = excluded.host, host_type = excluded.host_type,
    start_time = excluded.start_time, end_time = excluded.end_time, session_date = excluded.session_date, duration_min = excluded.duration_min,
    gmv = excluded.gmv, orders = excluded.orders, items_sold = excluded.items_sold, viewers = excluded.viewers, views = excluded.views,
    peak_viewers = excluded.peak_viewers, likes = excluded.likes, comments = excluded.comments, shares = excluded.shares,
    new_followers = excluded.new_followers, product_clicks = excluded.product_clicks, ctr = excluded.ctr,
    conversion_rate = excluded.conversion_rate, avg_view_sec = excluded.avg_view_sec,
    gmv_original = excluded.gmv_original, currency_original = excluded.currency_original, fx_rate = excluded.fx_rate, normalized_at = now();
  get diagnostics n2 = row_count;
  update ops_sync_runs set finished_at = now(), status = 'success', rows_ok = n1 + n2, details = jsonb_build_object('shopee', n1, 'tiktok', n2) where id = run_id;
  return jsonb_build_object('shopee', n1, 'tiktok', n2);
end $$;
revoke all on function public.live_normalize(timestamptz) from public, anon, authenticated;
