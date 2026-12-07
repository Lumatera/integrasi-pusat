-- Web Push portal host: subscription per perangkat dan penanda notifikasi yang sudah dikirim ke perangkat.
create table if not exists public.push_subscriptions (
  id bigserial primary key,
  admin_id uuid not null references public.admin_users(id) on delete cascade,
  host_code text not null,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  last_ok_at timestamptz,
  fail_count int not null default 0
);
create index if not exists push_subscriptions_host on public.push_subscriptions (host_code);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;

alter table public.app_notifications add column if not exists pushed_at timestamptz;
create index if not exists app_notifications_push_pending on public.app_notifications (created_at) where audience = 'host' and pushed_at is null;
-- Notifikasi lama tidak perlu dikirim ke perangkat
update public.app_notifications set pushed_at = created_at where pushed_at is null;

select cron.schedule('push-dispatch', '* * * * *',
  $$select net.http_post(url := 'https://pmulgfhxpqlsdkqhzhbh.supabase.co/functions/v1/integrasi/internal/push-dispatch', headers := jsonb_build_object('content-type', 'application/json', 'x-cron-secret', public.read_secret('cron_secret')), body := '{}'::jsonb, timeout_milliseconds := 60000);$$);
