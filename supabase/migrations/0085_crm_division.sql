-- Divisi CRM (Customer Care & WA Commerce). Hanya membuka modul CRM.
--   leader : CRM › Komisi CS (semua CS, pemeriksaan, target, kunci periode, unduh)
--   staff  : CRM › Komisi Saya, hanya komisi sendiri. Akun CS dihubungkan ke ID CS Wacommerce lewat crm_user_id,
--            seperti akun host yang dihubungkan lewat host_code.
insert into public.divisions (key, name, sort) values ('crm', 'CRM / Customer Care', 5)
on conflict (key) do update set name = excluded.name, sort = excluded.sort;
insert into public.division_modules (division, module) values ('crm', 'crm')
on conflict do nothing;

alter table public.admin_users add column if not exists crm_user_id integer;
create unique index if not exists admin_users_crm_user_id_key on public.admin_users (crm_user_id) where crm_user_id is not null;

create or replace function public.app_context(p_token_hash text)
returns jsonb
language sql
stable security definer
set search_path to 'public'
as $function$
  with s as (select admin_id from admin_sessions where token_hash = p_token_hash and expires_at > now()),
  u as (select a.id, a.username, a.role, a.division, a.division_role, a.host_code, a.crm_user_id from admin_users a join s on s.admin_id = a.id)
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
$function$;

