-- Menyejajarkan repo dengan database yang sudah berjalan di project pusat-integrasi.
-- Kolom ini sudah ada di database; migrasi ini aman dijalankan ulang (if not exists).

alter table public.api_clients add column if not exists key_prefix text;
alter table public.api_clients add column if not exists active boolean not null default true;
alter table public.api_clients add column if not exists last_used_at timestamptz;
