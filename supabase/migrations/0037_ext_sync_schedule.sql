-- Normalisasi semua sumber luar (fungsi per sumber ditambah bertahap) + jadwal sinkron tiap jam.
create or replace function public.ext_normalize_all()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  return jsonb_build_object('perf_ads', ext_normalize_perf_ads());
end $$;
revoke all on function public.ext_normalize_all() from public, anon, authenticated;

select cron.schedule('ext-sync', '17 * * * *', $$
  select net.http_post(
    url := 'https://pmulgfhxpqlsdkqhzhbh.supabase.co/functions/v1/ext-sync',
    headers := jsonb_build_object('content-type', 'application/json', 'x-cron-secret', public.read_secret('cron_secret')),
    body := '{}'::jsonb, timeout_milliseconds := 120000
  );
$$);
