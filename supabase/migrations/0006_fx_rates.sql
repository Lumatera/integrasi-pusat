-- Kurs harian USD -> IDR, diisi manual dari Pengaturan admin.
-- Dipakai dashboard untuk menampilkan GMV LIVE toko (tersimpan dalam USD) dalam Rupiah.
create table if not exists public.fx_rates (
  rate_date date primary key,
  usd_idr numeric not null check (usd_idr > 0),
  note text,
  updated_at timestamptz not null default now()
);

-- Hanya service role (Edge Function) yang akses, sama seperti tabel lain.
alter table public.fx_rates enable row level security;
