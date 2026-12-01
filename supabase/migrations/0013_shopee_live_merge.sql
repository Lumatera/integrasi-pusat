-- Satu tabel untuk data live Shopee: shopee_live_sessions.
-- Kolom penjualan dan viewers (sebelumnya hanya di shopee_live_report) ditambahkan ke sini, lalu diisi dari laporan.
-- shopee_live_report tidak dihapus; tabel itu dibiarkan sebagai arsip.
alter table public.shopee_live_sessions
  add column if not exists orders_placed integer,
  add column if not exists orders_confirmed integer,
  add column if not exists items_placed integer,
  add column if not exists items_confirmed integer,
  add column if not exists sales_placed numeric,
  add column if not exists sales_confirmed numeric,
  add column if not exists viewers integer,
  add column if not exists source text;

update public.shopee_live_sessions s set
  orders_placed = r.orders_created,
  orders_confirmed = r.orders_ready_to_ship,
  items_placed = r.items_created,
  items_confirmed = r.items_ready_to_ship,
  sales_placed = r.sales_created,
  sales_confirmed = r.sales_ready_to_ship,
  viewers = r.viewers,
  comments = coalesce(s.comments, r.comments),
  add_to_cart = coalesce(s.add_to_cart, r.add_to_cart),
  avg_viewing_duration = coalesce(s.avg_viewing_duration, r.avg_watch_s),
  peak_ccu = coalesce(s.peak_ccu, r.peak_viewers),
  source = 'laporan+api'
from public.shopee_live_report r
where r.connection_id = s.connection_id and r.session_id = s.session_id;

update public.shopee_live_sessions set source = 'api' where source is null;

-- Sesi yang hanya ada di laporan (tidak ada di tabel sesi) ikut dimasukkan
insert into public.shopee_live_sessions (connection_id, session_id, title, start_time, end_time, status, orders_placed, orders_confirmed, items_placed, items_confirmed, sales_placed, sales_confirmed, viewers, comments, add_to_cart, avg_viewing_duration, peak_ccu, source, synced_at)
select r.connection_id, r.session_id, r.title, r.start_time, r.start_time + (coalesce(r.duration_s, 0) || ' seconds')::interval, 2,
  r.orders_created, r.orders_ready_to_ship, r.items_created, r.items_ready_to_ship, r.sales_created, r.sales_ready_to_ship,
  r.viewers, r.comments, r.add_to_cart, r.avg_watch_s, r.peak_viewers, 'laporan', now()
from public.shopee_live_report r
where r.session_id is not null
on conflict (connection_id, session_id) do nothing;
