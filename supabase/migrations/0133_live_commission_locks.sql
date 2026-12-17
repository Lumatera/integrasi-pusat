-- Kunci perhitungan Komisi Live per bulan (pola sama dengan crm_locks, 0084).
--   snapshot : keluaran dash_live_hosts(bulan) saat dikunci; halaman Komisi, PDF Final, dan portal host memakai salinan ini
--   payees   : salinan live_payees (nama lengkap + rekening) saat dikunci, supaya tujuan transfer di PDF Final tidak ikut berubah
-- Buka kunci = hapus baris; salinan lama dicatat di ops_action_log oleh server action.
create table if not exists public.live_commission_locks (
  month text primary key check (month ~ '^\d{4}-\d{2}$'),
  snapshot jsonb not null,
  payees jsonb not null default '[]'::jsonb,
  locked_by text,
  locked_at timestamptz not null default now()
);

alter table public.live_commission_locks enable row level security;
revoke all on public.live_commission_locks from anon, authenticated;
