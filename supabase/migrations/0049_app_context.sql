-- Satu panggilan untuk konteks halaman: sesi + akun + modul divisi + daftar toko (sebelumnya 4–5 query berurutan per halaman).
create or replace function public.app_context(p_token_hash text)
returns jsonb language sql stable security definer set search_path = public as $$
  with s as (select admin_id from admin_sessions where token_hash = p_token_hash and expires_at > now()),
  u as (select a.id, a.username, a.role, a.division, a.division_role from admin_users a join s on s.admin_id = a.id)
  select case when not exists (select 1 from u) then null else jsonb_build_object(
    'user', (select to_jsonb(u) from u),
    'modules', (select coalesce(jsonb_agg(dm.module), '[]') from division_modules dm join u on u.division = dm.division),
    'shops', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'label', label, 'shop_id', shop_id) order by label), '[]')
              from marketplace_connections where label in ('shopee_shop', 'tiktok_shop', 'whatsapp_shop'))
  ) end
$$;
revoke all on function public.app_context(text) from public, anon, authenticated;

-- Job berkala: mart overview & health cukup 3 hari terakhir tiap 10 menit (sebelumnya 30 hari, ~95 dtk per jalan, membebani database).
-- Hitung ulang 30 hari tetap dijalankan sekali sehari.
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
  r := r || jsonb_build_object('mart_overview', mart_refresh_overview(d0 - 3, d0));
  r := r || jsonb_build_object('health', mart_refresh_health(d0 - 3, d0));
  r := r || jsonb_build_object('reconcile', reconcile_run(d0 - 7, d0 - 1));
  return r;
end $$;
revoke all on function public.pipeline_tick() from public, anon, authenticated;

create or replace function public.pipeline_daily()
returns jsonb language plpgsql security definer set search_path = public as $$
declare d0 date := (now() at time zone 'Asia/Jakarta')::date;
begin
  return jsonb_build_object('mart_shop', mart_refresh_shop(d0 - 30, d0), 'mart_overview', mart_refresh_overview(d0 - 30, d0), 'health', mart_refresh_health(d0 - 30, d0));
end $$;
revoke all on function public.pipeline_daily() from public, anon, authenticated;
select cron.schedule('pipeline-daily', '20 19 * * *', $$select public.pipeline_daily()$$);
