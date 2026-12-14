-- Konsistensi Ringkasan vs Penjualan Toko.
-- 1) pipeline_tick menyegarkan mart_overview_daily & health 8 hari (sebelumnya 4 hari) agar sama dengan mart_shop_daily;
--    pembatalan/refund pesanan berumur 4-7 hari sebelumnya hanya masuk ke Penjualan Toko.
-- 2) pipeline_daily menyegarkan 60 hari (refund datang terlambat) lalu mencocokkan mart dengan shop_orders;
--    hasilnya dicatat di ops_sync_runs (job mart_reconcile). Selisih > Rp1.000 = failed -> peringatan sync_failed bila 2x berturut.
do $mig$
declare def text;
begin
  def := pg_get_functiondef('public.pipeline_tick()'::regprocedure);
  if position('mart_refresh_overview(d0 - 3, d0)' in def) > 0 then
    def := replace(def, 'mart_refresh_overview(d0 - 3, d0)', 'mart_refresh_overview(d0 - 7, d0)');
    def := replace(def, 'mart_refresh_health(d0 - 3, d0)', 'mart_refresh_health(d0 - 7, d0)');
    execute def;
  elsif position('mart_refresh_overview(d0 - 7, d0)' in def) = 0 then
    raise exception 'pipeline_tick: pemanggilan mart_refresh_overview tidak dikenali';
  end if;
end $mig$;

create or replace function public.mart_reconcile(p_from date, p_to date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r jsonb; bad int; run_id bigint;
begin
  insert into ops_sync_runs (source, module, job, mode, details) values ('mart', 'mart', 'mart_reconcile', 'check', jsonb_build_object('from', p_from, 'to', p_to)) returning id into run_id;
  with o as (
    select order_date date, sum(gmv) gmv, sum(cancel_amount) cancel_amount, sum(refund_amount) refund_amount
    from shop_orders where order_date between p_from and p_to and status_group <> 'unpaid' group by 1
  ), s as (
    select date, sum(gmv) gmv, sum(cancel_amount) cancel_amount, sum(refund_amount) refund_amount from mart_shop_daily where date between p_from and p_to group by 1
  ), v as (
    select date, sum(gmv) gmv, sum(cancel_amount) cancel_amount, sum(refund_amount) refund_amount from mart_overview_daily where date between p_from and p_to group by 1
  ), d as (
    select coalesce(o.date, s.date, v.date) date,
      coalesce(s.gmv, 0) - coalesce(o.gmv, 0) shop_gmv, coalesce(s.cancel_amount, 0) + coalesce(s.refund_amount, 0) - coalesce(o.cancel_amount, 0) - coalesce(o.refund_amount, 0) shop_cr,
      coalesce(v.gmv, 0) - coalesce(s.gmv, 0) ov_gmv, coalesce(v.cancel_amount, 0) + coalesce(v.refund_amount, 0) - coalesce(s.cancel_amount, 0) - coalesce(s.refund_amount, 0) ov_cr
    from o full join s on s.date = o.date full join v on v.date = coalesce(o.date, s.date)
  )
  select count(*) filter (where greatest(abs(shop_gmv), abs(shop_cr), abs(ov_gmv), abs(ov_cr)) > 1000),
    jsonb_build_object('days', count(*), 'mismatch_days', coalesce(jsonb_agg(jsonb_build_object('date', date, 'shop_vs_orders_gmv', shop_gmv, 'shop_vs_orders_cancel_refund', shop_cr,
      'overview_vs_shop_gmv', ov_gmv, 'overview_vs_shop_cancel_refund', ov_cr) order by date) filter (where greatest(abs(shop_gmv), abs(shop_cr), abs(ov_gmv), abs(ov_cr)) > 1000), '[]'::jsonb))
  into bad, r from d;
  update ops_sync_runs set finished_at = now(), status = case when bad > 0 then 'failed' else 'success' end, rows_ok = (r->>'days')::int - bad, rows_failed = bad,
    error = case when bad > 0 then format('%s hari mart tidak cocok dengan pesanan', bad) end, details = details || r where id = run_id;
  return r || jsonb_build_object('mismatch', bad);
end $$;
revoke all on function public.mart_reconcile(date, date) from public, anon, authenticated;

create or replace function public.pipeline_daily()
returns jsonb language plpgsql security definer set search_path = public as $function$
declare d0 date := (now() at time zone 'Asia/Jakarta')::date;
begin
  return jsonb_build_object('mart_shop', mart_refresh_shop(d0 - 60, d0), 'mart_overview', mart_refresh_overview(d0 - 60, d0),
    'health', mart_refresh_health(d0 - 60, d0), 'reconcile', mart_reconcile(d0 - 60, d0));
end $function$;
revoke all on function public.pipeline_daily() from public, anon, authenticated;
