-- Akses per divisi.
--   Peran akun: developer & superadmin = akses penuh. member = mengikuti divisi.
--   Divisi: marketplace, live, kol, gudang. Peran dalam divisi: leader (lihat + ubah), staff (lihat saja).
--   division_modules: modul yang boleh dibuka tiap divisi (diatur di Settings). Modul "sistem" hanya akun akses penuh.
create table if not exists public.divisions (
  key text primary key,
  name text not null,
  sort int not null default 0
);
insert into public.divisions (key, name, sort) values
  ('marketplace', 'Marketplace / Marketing', 1), ('live', 'Live', 2), ('kol', 'KOL', 3), ('gudang', 'Gudang', 4)
on conflict (key) do update set name = excluded.name, sort = excluded.sort;

alter table public.admin_users add column if not exists division text references public.divisions(key);
alter table public.admin_users add column if not exists division_role text;
alter table public.admin_users drop constraint if exists admin_users_division_role_check;
alter table public.admin_users add constraint admin_users_division_role_check check (division_role is null or division_role in ('leader', 'staff'));

create table if not exists public.division_modules (
  division text not null references public.divisions(key) on delete cascade,
  module text not null,
  primary key (division, module)
);
-- Default: Ads bisa dibuka Marketplace, Live, dan KOL.
insert into public.division_modules (division, module) values
  ('marketplace', 'ringkasan'), ('marketplace', 'marketplace'), ('marketplace', 'ads'),
  ('live', 'ringkasan'), ('live', 'live'), ('live', 'ads'),
  ('kol', 'ringkasan'), ('kol', 'kol'), ('kol', 'ads'),
  ('gudang', 'gudang')
on conflict do nothing;

alter table public.divisions enable row level security;
alter table public.division_modules enable row level security;
