-- Alert tambahan: selisih rekonsiliasi integritas, izin/scope API yang ditolak, scope wajib yang belum diberikan.
-- Rekonsiliasi dijalankan di pipeline_tick (7 hari terakhir sampai kemarin).

create or replace function public.alerts_candidates_extra()
returns table (module text, rule text, severity text, title text, metric_value numeric, context jsonb, link text, dedup_key text)
language sql stable security definer set search_path = public as $$
  -- Integritas data: angka dashboard harus sama dengan sumbernya (toleransi 0,5%)
  select 'ops'::text, 'reconcile_mismatch'::text, 'high'::text,
    format('Rekonsiliasi %s %s %s selisih %s%%', r.check_name, r.platform, r.date, r.diff_pct), r.diff_pct,
    jsonb_build_object('dashboard', r.dashboard_value, 'sumber', r.platform_value, 'catatan', r.note), '/health'::text,
    'reconcile:' || r.check_name || ':' || r.platform || ':' || r.date
  from ops_reconciliation r
  where r.check_name in ('order_count_vs_source', 'mart_gmv_vs_orders', 'campaign_sum_vs_account')
    and r.date between (now() at time zone 'Asia/Jakarta')::date - 7 and (now() at time zone 'Asia/Jakarta')::date - 1
    and abs(coalesce(r.diff_pct, 100)) > 0.5
  union all
  -- API menolak karena izin/scope (dari raw log 3 hari terakhir)
  select 'ops', 'permission_denied', 'high',
    format('%s: endpoint %s ditolak (izin/scope), %s kali', coalesce(c.label, e.platform), e.endpoint, e.hits), e.hits::numeric,
    jsonb_build_object('message', e.message, 'last_seen', e.last_seen), '/health', 'perm:' || coalesce(e.connection_id::text, e.platform) || ':' || e.endpoint
  from connection_permission_errors e left join marketplace_connections c on c.id = e.connection_id
  union all
  -- Scope wajib (Settings) yang tidak ada di granted_scopes
  select 'ops', 'scope_missing', 'high',
    format('%s belum memberi scope: %s', c.label, string_agg(req.s, ', ')), count(*)::numeric,
    jsonb_build_object('granted', c.granted_scopes), '/health', 'scope_missing:' || c.id
  from marketplace_connections c
  cross join lateral jsonb_array_elements_text(coalesce((select value from ops_settings where key = 'required_scopes') -> c.label, '[]')) req(s)
  where c.granted_scopes is not null and not (c.granted_scopes ? req.s)
  group by c.id, c.label, c.granted_scopes
$$;

create or replace function public.alerts_evaluate()
returns jsonb language plpgsql security definer set search_path = public as $$
declare n_resolved int; n_open int;
begin
  with c as materialized (select * from alerts_candidates() union all select * from alerts_candidates_extra()),
  ins as (
    insert into ops_alerts (module, rule, severity, title, metric_value, context, link, dedup_key)
    select c.module, c.rule, c.severity, c.title, c.metric_value, c.context, c.link, c.dedup_key from c
    on conflict (dedup_key) where resolved_at is null do update set title = excluded.title, metric_value = excluded.metric_value, context = excluded.context
    returning 1
  )
  update ops_alerts set resolved_at = now()
  where resolved_at is null and dedup_key not in (select c.dedup_key from c) and (select count(*) from ins) >= 0;
  get diagnostics n_resolved = row_count;
  select count(*) into n_open from ops_alerts where resolved_at is null;
  insert into ops_action_log (action, source, details) values ('alerts_evaluate', 'system', jsonb_build_object('resolved', n_resolved, 'open', n_open));
  return jsonb_build_object('resolved', n_resolved, 'open', n_open);
end $$;

create or replace function public.pipeline_tick()
returns jsonb language plpgsql security definer set search_path = public as $$
declare r jsonb := '{}'; d0 date := (now() at time zone 'Asia/Jakarta')::date;
begin
  r := r || jsonb_build_object('live', live_normalize(now() - interval '1 day'));
  r := r || jsonb_build_object('ads', ads_normalize(now() - interval '1 day'));
  r := r || jsonb_build_object('kol', kol_normalize(now() - interval '1 day'));
  r := r || jsonb_build_object('video', video_normalize(now() - interval '1 day'));
  r := r || jsonb_build_object('map', sku_auto_map(d0 - 7));
  r := r || jsonb_build_object('apply', shop_apply_mapping(d0 - 7, d0));
  r := r || jsonb_build_object('stock', sku_apply_order_stock());
  r := r || jsonb_build_object('mart_shop', mart_refresh_shop(d0 - 7, d0));
  r := r || jsonb_build_object('mart_overview', mart_refresh_overview(d0 - 30, d0));
  r := r || jsonb_build_object('health', mart_refresh_health(d0 - 30, d0));
  r := r || jsonb_build_object('reconcile', reconcile_run(d0 - 7, d0 - 1));
  return r;
end $$;

-- Data tambahan untuk halaman Sync & Data Health
create or replace function public.dash_health_extra()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'scopes', (select coalesce(jsonb_agg(x order by x.label), '[]') from (
      select c.id, c.label, c.marketplace, c.granted_scopes, c.scopes_checked_at, c.authorized_at,
        coalesce((select value from ops_settings where key = 'required_scopes') -> c.label, '[]') required
      from marketplace_connections c) x),
    'permission_errors', (select coalesce(jsonb_agg(x order by x.last_seen desc), '[]') from (
      select e.*, c.label from connection_permission_errors e left join marketplace_connections c on c.id = e.connection_id) x),
    'reconciliation', (select coalesce(jsonb_agg(x order by x.date desc, x.check_name), '[]') from (
      select date, module, platform, check_name, dashboard_value, platform_value, diff_pct, note, checked_at
      from ops_reconciliation where date >= (now() at time zone 'Asia/Jakarta')::date - 14) x),
    'raw', (select jsonb_build_object('rows_24h', count(*), 'last', max(fetched_at)) from raw_api_responses where fetched_at > now() - interval '1 day')
  )
$$;

revoke all on function public.alerts_candidates_extra() from public, anon, authenticated;
revoke all on function public.dash_health_extra() from public, anon, authenticated;
