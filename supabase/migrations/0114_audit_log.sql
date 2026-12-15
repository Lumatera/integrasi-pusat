-- Halaman Audit & Chat (/audit, menu Sistem): jejak yang tersimpan tapi belum tampil.
--   mp_write_log          : tulis ke marketplace dari Kelola Promo & Iklan (siapa, apa, hasil)
--   shop_orders_history   : perubahan status/GMV/cancel/refund pesanan (dicatat trigger)
--   live_sessions_history : perubahan GMV/order/penonton sesi live (restatement)
--   webhook_events        : ringkasan webhook marketplace per provider/event/status (payload tidak dikirim)
--   tt.conversations      : jumlah percakapan chat TikTok (API hanya memberi ID, tanpa isi)

create or replace function public.dash_audit(p_from date, p_to date)
returns jsonb language sql stable security definer set search_path = public as $$
  with r as (
    select (p_from::timestamp at time zone 'Asia/Jakarta') f, ((p_to + 1)::timestamp at time zone 'Asia/Jakarta') t
  )
  select jsonb_build_object(
    'mp_writes', (select coalesce(jsonb_agg(x order by x.created_at desc), '[]') from (
      select w.created_at, w.finished_at, w.username, w.action, w.method, w.path, w.status, left(w.error, 300) error,
        left(w.request::text, 300) request
      from mp_write_log w, r where w.created_at >= r.f and w.created_at < r.t order by w.created_at desc limit 300) x),
    'order_transitions', (select coalesce(jsonb_agg(x order by x.n desc), '[]') from (
      select h.platform, coalesce(h.old_status, '(baru)') old_status, h.new_status, count(*) n,
        sum(coalesce(h.new_gmv, 0) - coalesce(h.old_gmv, 0)) gmv_delta,
        sum(coalesce(h.new_cancel, 0) - coalesce(h.old_cancel, 0)) cancel_delta,
        sum(coalesce(h.new_refund, 0) - coalesce(h.old_refund, 0)) refund_delta
      from shop_orders_history h, r where h.changed_at >= r.f and h.changed_at < r.t group by 1, 2, 3 order by n desc limit 100) x),
    'order_changes', (select coalesce(jsonb_agg(x order by x.changed_at desc), '[]') from (
      select h.changed_at, h.platform, h.order_id, h.old_status, h.new_status, h.old_gmv, h.new_gmv,
        coalesce(h.new_cancel, 0) - coalesce(h.old_cancel, 0) cancel_delta, coalesce(h.new_refund, 0) - coalesce(h.old_refund, 0) refund_delta
      from shop_orders_history h, r where h.changed_at >= r.f and h.changed_at < r.t order by h.changed_at desc limit 300) x),
    'order_daily', (select coalesce(jsonb_agg(x order by x.date), '[]') from (
      select (h.changed_at at time zone 'Asia/Jakarta')::date date, count(*) changes,
        count(*) filter (where h.new_status ilike '%cancel%') to_cancel
      from shop_orders_history h, r where h.changed_at >= r.f and h.changed_at < r.t group by 1) x),
    'live_changes', (select coalesce(jsonb_agg(x order by x.changed_at desc), '[]') from (
      select l.changed_at, l.platform, l.session_id, s.title, s.host, l.old_gmv, l.new_gmv, coalesce(l.new_gmv, 0) - coalesce(l.old_gmv, 0) gmv_delta,
        l.old_orders, l.new_orders, l.old_viewers, l.new_viewers
      from live_sessions_history l left join live_sessions s on s.platform = l.platform and s.session_id = l.session_id, r
      where l.changed_at >= r.f and l.changed_at < r.t order by l.changed_at desc limit 300) x),
    'webhooks', (select coalesce(jsonb_agg(x order by x.n desc), '[]') from (
      select w.provider, coalesce(w.event_code, '–') event_code, w.status, count(*) n, max(w.received_at) last_received,
        count(*) filter (where w.processed_at is null) unprocessed
      from webhook_events w, r where w.received_at >= r.f and w.received_at < r.t group by 1, 2, 3) x),
    'webhook_last', (select coalesce(jsonb_object_agg(provider, last), '{}') from (select provider, max(received_at) last from webhook_events group by 1) x),
    'tt_conversations', (select jsonb_build_object('count', count(distinct c->>'id'), 'fetched_at', max(a.fetched_at))
      from affiliate_api_data a, jsonb_array_elements(coalesce(a.payload->'conversations', '[]')) c where a.api = 'tt.conversations')
  )
$$;

revoke all on function public.dash_audit(date, date) from public, anon, authenticated;
