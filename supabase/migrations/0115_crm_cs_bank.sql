-- Rekening penerima Komisi CS (halaman /crm, PDF hasil perhitungan, portal Performa Saya).
-- Satu baris per CS (cs_user_id = ID CS Wacommerce) atau leader (is_leader). Isi tabel diisi langsung lewat SQL /
-- form di halaman Komisi CS — nomor rekening TIDAK ditulis di migrasi atau repo.
-- Hanya service role (server): RLS aktif tanpa policy, akses anon/authenticated dicabut.

create table if not exists public.crm_cs_bank (
  id bigserial primary key,
  cs_user_id integer unique,
  is_leader boolean not null default false,
  full_name text not null,
  bank text not null,
  account_no text not null,          -- teks: nomor rekening bisa diawali 0 dan tidak dihitung
  account_name text not null,
  updated_at timestamptz not null default now(),
  updated_by text,
  constraint crm_cs_bank_owner check (is_leader or cs_user_id is not null),
  constraint crm_cs_bank_account_no check (account_no ~ '^[0-9 -]{5,30}$')
);
create unique index if not exists crm_cs_bank_one_leader on public.crm_cs_bank (is_leader) where is_leader;

alter table public.crm_cs_bank enable row level security;
revoke all on public.crm_cs_bank from anon, authenticated;
revoke all on sequence public.crm_cs_bank_id_seq from anon, authenticated;
