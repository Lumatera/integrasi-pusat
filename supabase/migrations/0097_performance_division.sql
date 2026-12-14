-- Divisi Performance, Data & Sistem: tim yang membangun dan merawat Pusat Integrasi.
--   leader : Azhar (ajay)
--   staff  : Maul (maul), Aniq (nickyoyoy)
-- Ketiganya tetap role developer, jadi aksesnya tetap penuh (getMe mengabaikan modul divisi untuk developer/superadmin).
-- Karena itu divisi ini sengaja tidak diberi baris division_modules: divisi ini hanya label dan pengelompokan.
insert into public.divisions (key, name, sort) values ('performance', 'Performance, Data & Sistem', 6)
on conflict (key) do update set name = excluded.name, sort = excluded.sort;

update public.admin_users set division = 'performance', division_role = 'leader',
  full_name = coalesce(full_name, 'Azhar')
where username = 'ajay';

update public.admin_users set division = 'performance', division_role = 'staff'
where username in ('maul', 'nickyoyoy');
update public.admin_users set full_name = 'Maul' where username = 'maul' and full_name is null;
