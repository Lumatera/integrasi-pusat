-- 0095: daftar akun mandiri (dengan persetujuan), link undangan, dan reset password lewat link.
--
-- Alur:
--   /daftar              -> admin_signup() membuat akun status 'menunggu' (tidak bisa login).
--   /daftar?undangan=... -> admin_signup() dengan undangan valid membuat akun 'aktif' langsung,
--                           divisi/peran/kode host diambil dari undangan (bukan dari isian pendaftar).
--   Settings             -> Developer/Superadmin menyetujui (status 'aktif') atau menolak (baris dihapus).
--   /lupa-password       -> token reset (hash SHA-256) berlaku 1 jam, sekali pakai; password_reset_use()
--                           mengganti password dan mengeluarkan semua sesi akun itu.
-- Semua akun yang sudah ada otomatis berstatus 'aktif'.

alter table public.admin_users
  add column if not exists status text not null default 'aktif',
  add column if not exists full_name text,
  add column if not exists phone text,
  add column if not exists signup_division text,
  add column if not exists signup_note text,
  add column if not exists signup_via text,
  add column if not exists reviewed_by uuid,
  add column if not exists reviewed_at timestamptz;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'admin_users_status_chk') then
    alter table public.admin_users add constraint admin_users_status_chk check (status in ('menunggu', 'aktif'));
  end if;
end $$;

create unique index if not exists admin_users_phone_key on public.admin_users (phone) where phone is not null;
create index if not exists admin_users_pending_idx on public.admin_users (created_at) where status = 'menunggu';

-- Link undangan: token mentah hanya ditampilkan sekali ke pembuat; yang disimpan hash-nya.
create table if not exists public.account_invites (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  division text,
  division_role text check (division_role in ('leader', 'staff')),
  host_code text references public.live_hosts(code) on update cascade on delete cascade,
  note text,
  created_by uuid references public.admin_users(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz,
  used_by uuid references public.admin_users(id) on delete set null,
  revoked_at timestamptz,
  check (host_code is not null or (division is not null and division_role is not null))
);

-- Token reset password (hash), 1 jam, sekali pakai. created_by terisi bila dibuat admin dari Settings.
create table if not exists public.password_resets (
  token_hash text primary key,
  admin_id uuid not null references public.admin_users(id) on delete cascade,
  created_by uuid references public.admin_users(id) on delete set null,
  channel text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz
);
create index if not exists password_resets_admin_idx on public.password_resets (admin_id);

-- Batas percobaan per kunci (hash IP atau akun) untuk halaman publik.
create table if not exists public.auth_rate_events (
  bucket text not null,
  key text not null,
  created_at timestamptz not null default now()
);
create index if not exists auth_rate_events_idx on public.auth_rate_events (bucket, key, created_at);

alter table public.account_invites enable row level security;
alter table public.password_resets enable row level security;
alter table public.auth_rate_events enable row level security;
revoke all on public.account_invites, public.password_resets, public.auth_rate_events from anon, authenticated;

-- true = boleh lanjut (dan dicatat); false = batas tercapai dalam jendela waktu.
create or replace function public.auth_rate_hit(p_bucket text, p_key text, p_limit int, p_window interval)
returns boolean language plpgsql security definer set search_path = public as $$
declare n int;
begin
  delete from auth_rate_events where created_at < now() - interval '1 day';
  select count(*) into n from auth_rate_events where bucket = p_bucket and key = p_key and created_at > now() - p_window;
  if n >= p_limit then return false; end if;
  insert into auth_rate_events (bucket, key) values (p_bucket, p_key);
  return true;
end $$;

-- Pendaftaran. Validasi dasar di sini juga (lapisan kedua setelah server action).
-- Mengembalikan {id, status}. Pesan exception berawalan 'Daftar:' aman ditampilkan ke pengguna.
create or replace function public.admin_signup(
  p_username text, p_email text, p_phone text, p_password text, p_full_name text,
  p_division text, p_note text, p_invite_hash text
) returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_inv public.account_invites;
  v_id uuid;
  v_status text := 'menunggu';
  v_user text := lower(trim(coalesce(p_username, '')));
  v_email text := nullif(lower(trim(coalesce(p_email, ''))), '');
  v_phone text := nullif(trim(coalesce(p_phone, '')), '');
begin
  if v_user !~ '^[a-z0-9._-]{3,40}$' then raise exception 'Daftar: username 3–40 karakter (huruf kecil, angka, titik, minus, garis bawah).'; end if;
  if length(coalesce(p_password, '')) < 8 or length(p_password) > 200 then raise exception 'Daftar: password 8–200 karakter.'; end if;
  if length(trim(coalesce(p_full_name, ''))) < 2 then raise exception 'Daftar: isi nama lengkap.'; end if;
  if v_email is null and v_phone is null then raise exception 'Daftar: isi email atau nomor WhatsApp untuk link reset password.'; end if;

  if p_invite_hash is not null then
    select * into v_inv from account_invites
     where token_hash = p_invite_hash and used_at is null and revoked_at is null and expires_at > now()
     for update;
    if not found then raise exception 'Daftar: link undangan sudah dipakai, dicabut, atau kedaluwarsa.'; end if;
    if v_inv.host_code is not null and exists (select 1 from admin_users where host_code = v_inv.host_code) then
      raise exception 'Daftar: host % sudah punya akun.', v_inv.host_code;
    end if;
    v_status := 'aktif';
  end if;

  insert into admin_users (username, email, phone, password_hash, full_name, status, role, division, division_role, host_code,
                           signup_division, signup_note, signup_via)
  values (v_user, v_email, v_phone, extensions.crypt(p_password, extensions.gen_salt('bf')), trim(p_full_name), v_status, 'member',
          case when v_inv.id is not null then coalesce(v_inv.division, 'live') end,
          case when v_inv.id is not null then coalesce(v_inv.division_role, 'staff') end,
          v_inv.host_code,
          nullif(trim(coalesce(p_division, '')), ''), nullif(left(trim(coalesce(p_note, '')), 500), ''),
          case when v_inv.id is null then 'daftar' else 'undangan' end)
  returning id into v_id;

  if v_inv.id is not null then
    update account_invites set used_at = now(), used_by = v_id where id = v_inv.id;
  end if;
  return jsonb_build_object('id', v_id, 'status', v_status);
end $$;

-- Login hanya untuk akun aktif.
create or replace function public.admin_login(p_login text, p_password text)
returns uuid language sql stable security definer set search_path = public, extensions as $$
  select id
  from public.admin_users
  where (username = lower(p_login) or email = lower(p_login))
    and status = 'aktif'
    and password_hash = extensions.crypt(p_password, password_hash)
  limit 1;
$$;

-- Untuk pesan login yang jelas: status akun, hanya bila password-nya benar (tidak membocorkan apa pun tanpa password).
create or replace function public.admin_account_state(p_login text, p_password text)
returns text language sql stable security definer set search_path = public, extensions as $$
  select status
  from public.admin_users
  where (username = lower(p_login) or email = lower(p_login))
    and password_hash = extensions.crypt(p_password, password_hash)
  limit 1;
$$;

-- Pakai token reset: ganti password, tandai semua token akun itu terpakai, keluarkan semua sesi.
create or replace function public.password_reset_use(p_token_hash text, p_new text)
returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare v public.password_resets;
begin
  if length(coalesce(p_new, '')) < 8 or length(p_new) > 200 then raise exception 'Reset: password 8–200 karakter.'; end if;
  select * into v from password_resets where token_hash = p_token_hash and used_at is null and expires_at > now() for update;
  if not found then return null; end if;
  update admin_users set password_hash = extensions.crypt(p_new, extensions.gen_salt('bf'))
   where id = v.admin_id and status = 'aktif';
  if not found then return null; end if;
  update password_resets set used_at = now() where admin_id = v.admin_id and used_at is null;
  delete from admin_sessions where admin_id = v.admin_id;
  return v.admin_id;
end $$;

-- app_context: sesi hanya berlaku untuk akun aktif; akun akses penuh mendapat jumlah permintaan akun yang menunggu.
create or replace function public.app_context(p_token_hash text)
returns jsonb language sql stable security definer set search_path = public as $$
  with s as (select admin_id from admin_sessions where token_hash = p_token_hash and expires_at > now()),
  u as (select a.id, a.username, a.role, a.division, a.division_role, a.host_code, a.crm_user_id
        from admin_users a join s on s.admin_id = a.id where a.status = 'aktif')
  select case when not exists (select 1 from u) then null else jsonb_build_object(
    'user', (select to_jsonb(u) from u),
    'modules', (select coalesce(jsonb_agg(dm.module), '[]') from division_modules dm join u on u.division = dm.division),
    'shops', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'label', label, 'shop_id', shop_id) order by label), '[]')
              from marketplace_connections where label in ('shopee_shop', 'tiktok_shop', 'whatsapp_shop')),
    'unread', (select count(*) from app_notifications n, u
               where ((n.audience = 'host' and n.host_code = u.host_code)
                   or (n.audience = 'live_leader' and u.host_code is null and (u.role in ('developer', 'superadmin') or (u.division = 'live' and u.division_role = 'leader'))))
                 and n.created_at > now() - interval '60 days'
                 and not exists (select 1 from app_notification_reads r where r.notification_id = n.id and r.admin_id = u.id)),
    'pending_signups', (select case when u.host_code is null and u.role in ('developer', 'superadmin')
                                    then (select count(*) from admin_users where status = 'menunggu' and created_at > now() - interval '14 days')
                                    else 0 end from u)
  ) end
$$;

revoke all on function public.auth_rate_hit(text, text, int, interval), public.admin_signup(text, text, text, text, text, text, text, text),
  public.admin_account_state(text, text), public.password_reset_use(text, text) from public, anon, authenticated;
