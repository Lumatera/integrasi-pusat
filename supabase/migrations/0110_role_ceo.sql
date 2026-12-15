-- Role 'ceo': melihat semua data bisnis semua divisi (termasuk uang & komisi); menu Sistem hanya baca;
-- data pribadi pembeli tersamar (hanya CRM + developer yang lengkap). Aturan dijalankan di src/lib/access.ts
-- dan src/lib/visibility.ts. Edge Function memperlakukan CEO sebagai akun tanpa akses penuh (tidak bisa aksi tulis marketplace).
alter table public.admin_users drop constraint admin_users_role_check;
alter table public.admin_users add constraint admin_users_role_check
  check (role = any (array['developer'::text, 'superadmin'::text, 'ceo'::text, 'member'::text]));
