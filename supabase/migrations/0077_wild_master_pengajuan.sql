-- Wild Series: (1) sinkron spreadsheet master payment (hanya baris CV NAI), (2) Pengajuan Harga khusus + peran tim,
-- (3) catatan pemeriksaan harian.
-- Spreadsheet master "SCENTPLUS — Master Biaya & Payment" berisi pembayaran seluruh perusahaan. Edge Function hanya
-- menyimpan baris yang cocok filter (rekening tujuan CV NAI 1340077777141 / uraian bank "NUANSA AROMA INDONESIA").

-- ---------------------------------------------------------------- filter baris per sumber (selain SKU Wild)
alter table public.ws_sheet_sources
  add column if not exists filter_col int,      -- kolom (0 = A) yang dicocokkan dengan filter_re
  add column if not exists filter_re text;      -- regex (case-insensitive); bila diisi, menggantikan filter SKU Wild

insert into public.ws_sheet_sources (key, label, spreadsheet_id, sheet, cols, sku_col, header_rows, sort, filter_col, filter_re) values
  ('master_plan',  'Master payment · Rincian Detail (CV NAI)',   '1NaRUGt-r-b_9g2z7TVzKphD3MvC6ebXMPf8vpFHfj1I', 'Rincian Detail',         'A:AG', null, 1, 110, 8, '1340077777141'),
  ('master_moota', 'Master payment · Mutasi Moota (debit NAI)',  '1NaRUGt-r-b_9g2z7TVzKphD3MvC6ebXMPf8vpFHfj1I', 'Mutasi Moota Mandiri',   'A:L',  null, 8, 120, 7, 'NUANSA AROMA INDONESIA'),
  ('master_recon', 'Master payment · Rekonsiliasi APRV PAID',    '1NaRUGt-r-b_9g2z7TVzKphD3MvC6ebXMPf8vpFHfj1I', 'Rekonsiliasi APRV PAID', 'A:X',  null, 8, 130, 4, '1340077777141')
on conflict (key) do nothing;

-- Nominal teks Indonesia "50.000.000,00" (titik ribuan, koma desimal)
create or replace function public.ws_sv_num(v jsonb) returns numeric language plpgsql immutable set search_path = public as $$
declare s text;
begin
  if v is null or jsonb_typeof(v) = 'null' then return null; end if;
  if jsonb_typeof(v) = 'number' then return (v #>> '{}')::numeric; end if;
  s := regexp_replace(v #>> '{}', '[^0-9,.\-]', '', 'g');
  if s in ('', '-', '.', ',') then return null; end if;
  if s ~ '^-?\d{1,3}(\.\d{3})+(,\d+)?$' then return replace(replace(s, '.', ''), ',', '.')::numeric; end if;   -- 1.234.567,89
  if s ~ '^-?\d{1,3}(,\d{3})+(\.\d+)?$' then return replace(s, ',', '')::numeric; end if;                     -- 1,234,567.89
  return replace(s, ',', '.')::numeric;
exception when others then return null;
end $$;

-- ---------------------------------------------------------------- tabel hasil master payment
create table if not exists public.ws_pay_plans (           -- pengajuan/rencana pembayaran ke CV NAI (Rincian Detail)
  id text primary key,
  plan_date date,
  description text,
  nominal numeric,
  paid numeric,
  unpaid numeric,
  status_payment text,
  status_approval text,
  data_kind text,             -- Payment / Pembanding plan / Saldo hutang
  in_recap boolean,
  basis text,
  note text,
  debt_opening numeric,       -- Saldo hutang awal (baris DEBT-SOURCE)
  plan_remaining numeric,     -- Sisa hutang sesuai plan
  row_no int
);
create table if not exists public.ws_bank_debits (         -- debit Mandiri ke NUANSA AROMA INDONESIA (Mutasi Moota)
  mutasi_id text primary key,
  bank_date date,
  amount numeric,
  description text,
  source_account text
);
create table if not exists public.ws_pay_recon (           -- rekonsiliasi pengajuan vs mutasi di master (Rekonsiliasi APRV PAID)
  id text primary key,
  scheduled date,
  purpose text,
  nominal numeric,
  approval text,
  paid_status text,
  mutasi_id text,
  bank_date date,
  bank_amount numeric,
  result text,
  note text
);

-- ---------------------------------------------------------------- Pengajuan Harga khusus
-- Alur: draft (BD) → review (tim) → nai (menunggu persetujuan NAI) → approved/rejected → implemented (Marketplace) → evaluated (Finance).
create table if not exists public.ws_team_roles (
  username text primary key,
  role text not null check (role in ('bd', 'marketplace', 'finance', 'pemilik')),
  updated_by text not null,
  updated_at timestamptz not null default now()
);
create table if not exists public.ws_price_requests (
  id bigserial primary key,
  title text not null,
  product text references public.ws_products(code),        -- null = semua produk Wild
  channel text,
  normal_price numeric,
  proposed_price numeric not null check (proposed_price >= 0),
  min_price numeric,                                        -- harga minimum PKS pada saat pengajuan (acuan)
  period_from date,
  period_to date,
  qty_plan int,
  eval_month text,                                          -- periode evaluasi target (YYYY-MM)
  rationale text not null,
  status text not null default 'draft' check (status in ('draft', 'review', 'nai', 'approved', 'rejected', 'implemented', 'evaluated', 'cancelled')),
  nai_decision_ref text,                                    -- referensi bukti persetujuan NAI (di luar situs)
  qty_actual int,
  evaluation text,
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.ws_price_request_events (
  id bigserial primary key,
  request_id bigint not null references public.ws_price_requests(id) on delete cascade,
  at timestamptz not null default now(),
  actor text not null,
  role text,
  from_status text,
  to_status text not null,
  note text
);
create index if not exists ws_price_request_events_req_idx on public.ws_price_request_events (request_id, at);

-- ---------------------------------------------------------------- pemeriksaan harian
create table if not exists public.ws_daily_checks (
  check_date date primary key,
  checked_by text not null,
  checked_at timestamptz not null default now(),
  sales_ok boolean, sheets_ok boolean, finance_ok boolean,
  note text
);

-- ---------------------------------------------------------------- penerapan sumber master
create or replace function public.ws_master_apply(src text) returns int language plpgsql security definer set search_path = public as $$
declare n int := 0;
begin
  if src = 'master_plan' then
    if not exists (select 1 from ws_sheet_rows where source = src and row_no = 1 and ws_sv_text(cells->0) = 'ID' and ws_sv_text(cells->9) = 'Penerima') then
      raise exception 'Judul kolom ID / Penerima tidak ditemukan di baris 1'; end if;
    delete from ws_pay_plans where true;
    insert into ws_pay_plans (id, plan_date, description, nominal, paid, unpaid, status_payment, status_approval, data_kind, in_recap, basis, note, debt_opening, plan_remaining, row_no)
    select distinct on (ws_sv_text(r.cells->0)) ws_sv_text(r.cells->0), ws_sv_date(r.cells->1), ws_sv_text(r.cells->6), ws_sv_num(r.cells->10), ws_sv_num(r.cells->11),
      ws_sv_num(r.cells->12), ws_sv_text(r.cells->13), ws_sv_text(r.cells->14), ws_sv_text(r.cells->16), lower(coalesce(ws_sv_text(r.cells->17), '')) = 'ya',
      ws_sv_text(r.cells->18), ws_sv_text(r.cells->19), ws_sv_num(r.cells->25), ws_sv_num(r.cells->32), r.row_no
    from ws_sheet_rows r
    where r.source = src and r.row_no > 1 and ws_sv_text(r.cells->0) is not null and coalesce(r.cells->>8, '') ~ '1340077777141'
    order by ws_sv_text(r.cells->0), r.row_no;
    get diagnostics n = row_count;
  elsif src = 'master_moota' then
    if not exists (select 1 from ws_sheet_rows where source = src and ws_sv_text(cells->0) ilike 'ID mutasi%') then
      raise exception 'Judul kolom "ID mutasi Moota" tidak ditemukan'; end if;
    delete from ws_bank_debits where true;
    insert into ws_bank_debits (mutasi_id, bank_date, amount, description, source_account)
    select distinct on (ws_sv_text(r.cells->0)) ws_sv_text(r.cells->0), ws_sv_date(r.cells->1), ws_sv_num(r.cells->4), ws_sv_text(r.cells->7), ws_sv_text(r.cells->2)
    from ws_sheet_rows r
    where r.source = src and upper(coalesce(r.cells->>3, '')) = 'DB' and coalesce(ws_sv_num(r.cells->4), 0) > 0
      and upper(coalesce(r.cells->>7, '')) like '%NUANSA AROMA INDONESIA%'
    order by ws_sv_text(r.cells->0);
    get diagnostics n = row_count;
  elsif src = 'master_recon' then
    if not exists (select 1 from ws_sheet_rows where source = src and ws_sv_text(cells->0) = 'ID pengajuan') then
      raise exception 'Judul kolom "ID pengajuan" tidak ditemukan'; end if;
    delete from ws_pay_recon where true;
    insert into ws_pay_recon (id, scheduled, purpose, nominal, approval, paid_status, mutasi_id, bank_date, bank_amount, result, note)
    select distinct on (ws_sv_text(r.cells->0)) ws_sv_text(r.cells->0), ws_sv_date(r.cells->1), ws_sv_text(r.cells->2), ws_sv_num(r.cells->5), ws_sv_text(r.cells->6),
      ws_sv_text(r.cells->7), ws_sv_text(r.cells->9), ws_sv_date(r.cells->10), ws_sv_num(r.cells->11), ws_sv_text(r.cells->18), ws_sv_text(r.cells->21)
    from ws_sheet_rows r
    where r.source = src and ws_sv_text(r.cells->0) is not null and ws_sv_text(r.cells->0) <> 'ID pengajuan' and coalesce(r.cells->>4, '') ~ '1340077777141'
    order by ws_sv_text(r.cells->0), r.row_no;
    get diagnostics n = row_count;
  end if;
  return n;
end $$;

-- ws_sheets_apply: tambahkan tiga sumber master (memanggil ws_master_apply; status per sumber tetap dicatat)
create or replace function public.ws_sheets_apply_master(p_sources text[]) returns jsonb language plpgsql security definer set search_path = public as $$
declare res jsonb := '{}'::jsonb; src text; n int;
begin
  foreach src in array array['master_plan', 'master_moota', 'master_recon'] loop
    continue when p_sources is not null and not (src = any(p_sources));
    continue when not exists (select 1 from ws_sheet_rows where source = src);
    begin
      n := ws_master_apply(src);
      update ws_sheet_sources set last_apply_at = now(), last_status = 'ok', last_error = null, last_rows = n where key = src;
      res := res || jsonb_build_object(src, n);
    exception when others then
      update ws_sheet_sources set last_apply_at = now(), last_status = 'error', last_error = sqlerrm where key = src;
      res := res || jsonb_build_object(src, 'error: ' || sqlerrm);
    end;
  end loop;
  return res;
end $$;

-- ---------------------------------------------------------------- hak akses
alter table public.ws_pay_plans enable row level security;
alter table public.ws_bank_debits enable row level security;
alter table public.ws_pay_recon enable row level security;
alter table public.ws_team_roles enable row level security;
alter table public.ws_price_requests enable row level security;
alter table public.ws_price_request_events enable row level security;
alter table public.ws_daily_checks enable row level security;
do $$ declare r record; begin
  for r in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relname like 'ws\_%' and c.relkind in ('r', 'v', 'S') loop
    execute format('revoke all on public.%I from anon, authenticated', r.relname);
  end loop;
  for r in select p.oid::regprocedure as f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname like 'ws\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', r.f);
  end loop;
end $$;
