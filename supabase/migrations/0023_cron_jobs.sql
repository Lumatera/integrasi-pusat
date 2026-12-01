-- Job terjadwal rombak (pg_cron). Job lama `integrasi-sync` (Edge Function, tiap menit) tetap berjalan.

-- Backfill historis per bulan (mundur dari bulan lalu sampai 2022-01): mapping SKU + HPP order, mart_shop, mart_overview.
create or replace function public.backfill_tick()
returns jsonb language plpgsql security definer set search_path = public as $$
declare cur date; m_from date; m_to date; r jsonb := '{}';
begin
  insert into ops_watermarks (job, value) values ('backfill_month', date_trunc('month', now() at time zone 'Asia/Jakarta') - interval '1 month')
  on conflict do nothing;
  select value::date into cur from ops_watermarks where job = 'backfill_month';
  if cur < date '2022-01-01' then return jsonb_build_object('done', true); end if;
  m_from := date_trunc('month', cur)::date; m_to := (date_trunc('month', cur) + interval '1 month - 1 day')::date;
  r := r || jsonb_build_object('month', m_from, 'apply', shop_apply_mapping(m_from, m_to));
  r := r || jsonb_build_object('mart_shop', mart_refresh_shop(m_from, m_to));
  r := r || jsonb_build_object('mart_overview', mart_refresh_overview(greatest(m_from, date '2022-01-01'), m_to));
  update ops_watermarks set value = (m_from - interval '1 month'), updated_at = now() where job = 'backfill_month';
  return r;
end $$;
revoke all on function public.backfill_tick() from public, anon, authenticated;

select cron.schedule('shop-normalize', '* * * * *', $$select public.shop_normalize_batch('shopee', 30000), public.shop_normalize_batch('tiktok_shop', 30000), public.shop_normalize_batch('whatsapp', 5000)$$);
select cron.schedule('pipeline-tick', '*/10 * * * *', $$select public.pipeline_tick()$$);
select cron.schedule('backfill-tick', '* * * * *', $$select public.backfill_tick()$$);
select cron.schedule('alerts-evaluate', '5,35 * * * *', $$select public.alerts_evaluate()$$);
