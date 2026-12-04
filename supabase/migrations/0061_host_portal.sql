-- Portal Host (tahap 1): akun host ditautkan ke kode host, notifikasi di dalam aplikasi.

-- 1. Akun host: admin_users.host_code. Akun dengan host_code hanya bisa membuka portal "Saya".
alter table public.admin_users add column if not exists host_code text references public.live_hosts(code) on update cascade on delete set null;
create unique index if not exists admin_users_host_code_key on public.admin_users (host_code) where host_code is not null;

-- 2. Notifikasi. audience: 'host' (untuk satu host, kolom host_code) atau 'live_leader' (semua leader divisi Live).
create table if not exists public.app_notifications (
  id bigserial primary key,
  audience text not null check (audience in ('host', 'live_leader')),
  host_code text references public.live_hosts(code) on update cascade on delete cascade,
  kind text not null,
  title text not null,
  body text,
  link text,
  created_at timestamptz not null default now(),
  check (audience <> 'host' or host_code is not null)
);
create index if not exists app_notifications_host on public.app_notifications (host_code, created_at desc) where audience = 'host';
create index if not exists app_notifications_leader on public.app_notifications (created_at desc) where audience = 'live_leader';

create table if not exists public.app_notification_reads (
  notification_id bigint not null references public.app_notifications(id) on delete cascade,
  admin_id uuid not null references public.admin_users(id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (notification_id, admin_id)
);

alter table public.app_notifications enable row level security;
alter table public.app_notification_reads enable row level security;
revoke all on public.app_notifications, public.app_notification_reads from anon, authenticated;

-- 3. Konteks sesi menyertakan host_code dan jumlah notifikasi belum dibaca.
create or replace function public.app_context(p_token_hash text)
returns jsonb language sql stable security definer set search_path = public as $$
  with s as (select admin_id from admin_sessions where token_hash = p_token_hash and expires_at > now()),
  u as (select a.id, a.username, a.role, a.division, a.division_role, a.host_code from admin_users a join s on s.admin_id = a.id)
  select case when not exists (select 1 from u) then null else jsonb_build_object(
    'user', (select to_jsonb(u) from u),
    'modules', (select coalesce(jsonb_agg(dm.module), '[]') from division_modules dm join u on u.division = dm.division),
    'shops', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'label', label, 'shop_id', shop_id) order by label), '[]')
              from marketplace_connections where label in ('shopee_shop', 'tiktok_shop', 'whatsapp_shop')),
    'unread', (select count(*) from app_notifications n, u
               where ((n.audience = 'host' and n.host_code = u.host_code)
                   or (n.audience = 'live_leader' and u.host_code is null and (u.role in ('developer', 'superadmin') or (u.division = 'live' and u.division_role = 'leader'))))
                 and n.created_at > now() - interval '60 days'
                 and not exists (select 1 from app_notification_reads r where r.notification_id = n.id and r.admin_id = u.id))
  ) end
$$;
revoke all on function public.app_context(text) from public, anon, authenticated;
