-- Wild Series: Stock, PO, Surat Jalan, Retur, Complimentary, Sales Lazada, dan Finance bersumber dari Google Spreadsheet.
-- Alur: Edge Function `integrasi` (/internal/wild-sheets, pg_cron tiap 15 menit) membaca sheet dengan service account
-- (akses baca saja), menyaring baris Wild (SKU DOMW/SIDEFW), menulis ke ws_sheet_rows, lalu memanggil ws_sheets_apply()
-- yang memetakan baris mentah ke tabel modul. Spreadsheet = satu-satunya sumber; form input manual di halaman dimatikan.
-- Data pribadi pembeli Lazada (nama, alamat, HP, email) tidak pernah ikut disimpan: Edge Function hanya mengambil
-- id item, no. order, SKU, waktu order, harga dibayar, dan status.

-- ---------------------------------------------------------------- sumber sheet
create table if not exists public.ws_sheet_sources (
  key text primary key,
  label text not null,
  spreadsheet_id text not null,
  sheet text not null,                   -- nama tab; untuk lazada = awalan tab (Lazada_YYYY_MM)
  cols text not null default 'A:AB',
  sku_col int,                           -- kolom SKU (0 = A) untuk menyaring baris Wild; null = semua baris
  header_rows int not null default 0,    -- baris judul yang selalu ikut (untuk cek format)
  render text not null default 'unformatted',  -- formatted = baca teks tampilan (sheet berlokal US tapi diketik tanggal/bulan)
  enabled boolean not null default true,
  sort int not null default 0,
  last_fetch_at timestamptz,
  last_apply_at timestamptz,
  last_status text,                      -- ok / error
  last_error text,
  last_rows int
);

insert into public.ws_sheet_sources (key, label, spreadsheet_id, sheet, cols, sku_col, header_rows, sort) values
  ('fin_param',   'Finance · Parameter',                  '1nYoZjKAOkPXm8q9IN25WKbUblx00aMgMyBNgbE_8Dcg', 'Parameter',  'A:E',  null, 0, 10),
  ('stock',       'Master Stock',                         '1RTYj4_FqhHBHk10zXRRxKGUdNkLNmHDVPVk8m2ONXr0', 'Master Stock', 'A:J', 0, 4, 20),
  ('po',          'PO Q2 DOMINANT WILD SERIES 2026',      '1Aq6k6pLzVcZ3lOzvN4YasXqUu6HfqjZY6zTJm5t_mS0', 'PO Q2 DOMINANT WILD SERIES 2026', 'A1:AB40', null, 0, 30),
  ('sj',          'Tracking Surat Jalan',                 '1RTYj4_FqhHBHk10zXRRxKGUdNkLNmHDVPVk8m2ONXr0', 'Tracking Surat Jalan', 'A:I', 2, 4, 40),
  ('retur',       'Database Return OUT',                  '1l-ELv_BU6PJsBwrg8wKjCMZfZV30OzfSWZHuq1XZYAU', 'Database Return OUT', 'A:K', 1, 1, 50),
  ('comp',        'Database Barang Keluar Tanpa Pembelian','1l-ELv_BU6PJsBwrg8wKjCMZfZV30OzfSWZHuq1XZYAU', 'Database Barang Keluar Tanpa Pembelian', 'A:K', 2, 1, 60),
  ('lazada',      'Sales Lazada (Lazada_YYYY_MM)',        '1Eu6WhogYbX9exYjpkFhkrGaq2pQQFAAA-h4JgrxwSXw', 'Lazada_', 'A:BY', null, 0, 70),
  ('fin_invoice', 'Finance · Invoice',                    '1nYoZjKAOkPXm8q9IN25WKbUblx00aMgMyBNgbE_8Dcg', 'Invoice',    'A:Q',  null, 0, 80),
  ('fin_payment', 'Finance · Pembayaran',                 '1nYoZjKAOkPXm8q9IN25WKbUblx00aMgMyBNgbE_8Dcg', 'Pembayaran', 'A:K',  null, 0, 90),
  ('fin_alloc',   'Finance · Alokasi',                    '1nYoZjKAOkPXm8q9IN25WKbUblx00aMgMyBNgbE_8Dcg', 'Alokasi',    'A:N',  null, 0, 100)
on conflict (key) do nothing;

-- Untuk instalasi yang tabelnya sudah ada
alter table public.ws_sheet_sources add column if not exists render text not null default 'unformatted';
-- Tab PO berlokal US: "05/09/2026" (5 Sep) tersimpan sebagai 9 Mei, "20/06/2026" tetap teks. Baca teks tampilannya.
update public.ws_sheet_sources set render = 'formatted' where key = 'po';

-- Baris mentah per sumber (diganti utuh setiap sinkron berhasil). row_no = nomor baris di sheet (lazada: urutan).
create table if not exists public.ws_sheet_rows (
  source text not null references public.ws_sheet_sources(key) on delete cascade,
  row_no int not null,
  cells jsonb not null,
  primary key (source, row_no)
);

-- Snapshot stok produk Wild dari Master Stock
create table if not exists public.ws_stock (
  product text primary key references public.ws_products(code),
  sku text not null,
  erp numeric, wacom numeric, total numeric, allocated numeric,
  so_erp numeric, so_wacom numeric, physical numeric, diff numeric,
  sheet_updated text,                    -- "Lates Update" di sheet (tanggal + jam)
  synced_at timestamptz not null default now()
);

-- Parameter Finance apa adanya dari sheet (ditampilkan; tidak menimpa ws_params yang dipakai rumus)
create table if not exists public.ws_sheet_params (
  row_no int primary key,
  label text not null,
  value_text text,
  value_num numeric,
  value_date date,
  ref text,
  approved_by text,
  note text
);

-- ---------------------------------------------------------------- kolom tambahan
alter table public.ws_po_lines
  add column if not exists qty_received_sheet int,
  add column if not exists sample_qty int,
  add column if not exists shortage int,
  add column if not exists status_sheet text,
  add column if not exists receipts jsonb;           -- [{date, qty}] kolom DI TERIMA di sheet PO

alter table public.ws_invoices
  add column if not exists source text not null default 'manual',
  add column if not exists recipient text,
  add column if not exists qty numeric,
  add column if not exists hpp_unit numeric,
  add column if not exists due_date date,
  add column if not exists verify_status text,
  add column if not exists evidence_name text,
  add column if not exists pic text;

alter table public.ws_payments
  add column if not exists source text not null default 'manual',
  add column if not exists recipient text,
  add column if not exists verify_status text,
  add column if not exists evidence_name text,
  add column if not exists pic text;

alter table public.ws_allocations
  add column if not exists source text not null default 'manual',
  add column if not exists alloc_ref text,
  add column if not exists reduce_balance boolean,
  add column if not exists verify_status text,
  add column if not exists note text;
-- Uang muka di sheet Alokasi boleh tanpa invoice
alter table public.ws_allocations alter column invoice_id drop not null;

-- Pengaman alokasi hanya untuk input manual. Baris dari sheet dicatat apa adanya (sheet = sumber kebenaran);
-- selisih/kelebihan ditampilkan sebagai temuan rekonsiliasi, bukan ditolak.
create or replace function public.ws_allocation_guard() returns trigger language plpgsql set search_path = public as $$
declare pay numeric; inv numeric; used_pay numeric; used_inv numeric;
begin
  if new.voided_at is not null or new.source = 'sheet' then return new; end if;
  select amount into pay from ws_payments where id = new.payment_id and voided_at is null;
  if pay is null then raise exception 'Pembayaran tidak ditemukan atau sudah dibatalkan'; end if;
  select amount into inv from ws_invoices where id = new.invoice_id and status = 'terbit';
  if inv is null then raise exception 'Invoice tidak ditemukan atau sudah dibatalkan'; end if;
  perform 1 from ws_payments where id = new.payment_id for update;
  select coalesce(sum(amount),0) into used_pay from ws_allocations where payment_id = new.payment_id and voided_at is null and id <> coalesce(new.id, -1);
  select coalesce(sum(amount),0) into used_inv from ws_allocations where invoice_id = new.invoice_id and voided_at is null and id <> coalesce(new.id, -1);
  if used_pay + new.amount > pay then raise exception 'Alokasi melebihi sisa pembayaran (sisa %)', pay - used_pay; end if;
  if used_inv + new.amount > inv then raise exception 'Alokasi melebihi sisa invoice (sisa %)', inv - used_inv; end if;
  return new;
end $$;

-- ---------------------------------------------------------------- pembaca nilai sel
-- Sheet dibaca dengan valueRenderOption=UNFORMATTED_VALUE: angka & tanggal asli datang sebagai angka
-- (tanggal = serial hari sejak 1899-12-30). Sel teks tetap diurai sebagai cadangan.
create or replace function public.ws_sv_num(v jsonb) returns numeric language plpgsql immutable set search_path = public as $$
declare s text;
begin
  if v is null or jsonb_typeof(v) = 'null' then return null; end if;
  if jsonb_typeof(v) = 'number' then return (v #>> '{}')::numeric; end if;
  s := regexp_replace(v #>> '{}', '[^0-9,.\-]', '', 'g');
  if s in ('', '-', '.', ',') then return null; end if;
  -- 1.234.567 / 1,234,567 = pemisah ribuan; selain itu koma = desimal
  if s ~ '^-?\d{1,3}([.,]\d{3})+$' then return replace(replace(s, '.', ''), ',', '')::numeric; end if;
  return replace(s, ',', '.')::numeric;
exception when others then return null;
end $$;

-- p_mdy = true bila teks tanggal bulan/tanggal/tahun (sheet Invoice); selain itu tanggal/bulan/tahun.
create or replace function public.ws_sv_date(v jsonb, p_mdy boolean default false) returns date language plpgsql immutable set search_path = public as $$
declare s text; m text[]; mon int; a int; b int;
begin
  if v is null or jsonb_typeof(v) = 'null' then return null; end if;
  if jsonb_typeof(v) = 'number' then return date '1899-12-30' + floor((v #>> '{}')::numeric)::int; end if;
  s := lower(btrim(v #>> '{}'));
  if s = '' then return null; end if;
  m := regexp_match(s, '^(\d{4})-(\d{1,2})-(\d{1,2})');
  if m is not null then return make_date(m[1]::int, m[2]::int, m[3]::int); end if;
  -- 2 Jan 2024, 01-Sep-2026, 13 Mei 2026
  m := regexp_match(s, '^(\d{1,2})[ \-/.]([a-z]{3,})[a-z]*[ \-/.,]+(\d{4})');
  if m is not null then
    mon := case left(m[2], 3) when 'jan' then 1 when 'feb' then 2 when 'mar' then 3 when 'apr' then 4 when 'mei' then 5 when 'may' then 5
      when 'jun' then 6 when 'jul' then 7 when 'agu' then 8 when 'agt' then 8 when 'aug' then 8 when 'sep' then 9 when 'okt' then 10
      when 'oct' then 10 when 'nov' then 11 when 'des' then 12 when 'dec' then 12 end;
    if mon is null then return null; end if;
    return make_date(m[3]::int, mon, m[1]::int);
  end if;
  m := regexp_match(s, '^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})');
  if m is not null then
    a := m[1]::int; b := m[2]::int;
    if p_mdy and a <= 12 then return make_date(m[3]::int, a, b); end if;
    if not p_mdy and b > 12 and a <= 12 then return make_date(m[3]::int, a, b); end if;  -- jelas bulan/tanggal
    return make_date(m[3]::int, b, a);
  end if;
  return null;
exception when others then return null;
end $$;

create or replace function public.ws_sv_text(v jsonb) returns text language sql immutable as $$
  select nullif(btrim(v #>> '{}'), '')
$$;

-- ---------------------------------------------------------------- terapkan baris sheet ke tabel modul
-- p_sources = sumber yang baru berhasil dibaca (null = semua). Setiap sumber berdiri sendiri: satu sumber gagal
-- (format berubah) tidak menghentikan sumber lain, dan datanya yang lama tetap dipakai.
create or replace function public.ws_sheets_apply(p_sources text[] default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  run_id bigint; res jsonb := '{}'::jsonb; src text; n int; v_po text; v_po_date date; v_err text;
  order_keys text[] := array['fin_param','stock','po','sj','retur','comp','lazada','fin_invoice','fin_payment','fin_alloc'];
begin
  insert into ops_sync_runs (source, module, job, mode) values ('normalize', 'wild', 'ws_sheets_apply', 'incremental') returning id into run_id;
  select sheet into v_po from ws_sheet_sources where key = 'po';

  foreach src in array order_keys loop
    -- Alokasi dibangun ulang juga saat invoice/pembayaran dibangun ulang (alokasi lama ikut terhapus karena FK)
    continue when p_sources is not null and not (src = any(p_sources))
      and not (src = 'fin_alloc' and p_sources && array['fin_invoice', 'fin_payment']);
    continue when not exists (select 1 from ws_sheet_rows where source = src);
    begin
      n := 0;
      if src = 'fin_param' then
        if not exists (select 1 from ws_sheet_rows where source = src and ws_sv_text(cells->0) = 'Parameter') then
          raise exception 'Judul kolom "Parameter" tidak ditemukan'; end if;
        delete from ws_sheet_params where true;   -- safeupdate menolak DELETE tanpa WHERE
        insert into ws_sheet_params (row_no, label, value_text, value_num, value_date, ref, approved_by, note)
        -- Baris tanggal dikenali dari labelnya (angka 49.100 untuk HPP tidak boleh terbaca sebagai tanggal serial)
        select r.row_no, ws_sv_text(r.cells->0),
          case when ws_sv_text(r.cells->0) ~* '(tanggal|po sah)' and ws_sv_date(r.cells->1) is not null then to_char(ws_sv_date(r.cells->1), 'DD-MM-YYYY')
               when jsonb_typeof(r.cells->1) = 'number' and ws_sv_num(r.cells->1) = trunc(ws_sv_num(r.cells->1)) and abs(ws_sv_num(r.cells->1)) >= 1000
                 then replace(to_char(ws_sv_num(r.cells->1), 'FM999,999,999,999,990'), ',', '.')
               else coalesce(ws_sv_text(r.cells->1), '') end,
          ws_sv_num(r.cells->1),
          case when ws_sv_text(r.cells->0) ~* '(tanggal|po sah)' then ws_sv_date(r.cells->1) end,
          ws_sv_text(r.cells->2), ws_sv_text(r.cells->3), ws_sv_text(r.cells->4)
        from ws_sheet_rows r
        where r.source = src and r.row_no > (select min(row_no) from ws_sheet_rows where source = src and ws_sv_text(cells->0) = 'Parameter')
          and ws_sv_text(r.cells->0) is not null;
        get diagnostics n = row_count;

      elsif src = 'stock' then
        if not exists (select 1 from ws_sheet_rows where source = src and ws_sv_text(cells->0) = 'SKU Pusat ERP') then
          raise exception 'Judul kolom "SKU Pusat ERP" tidak ditemukan'; end if;
        delete from ws_stock where true;
        insert into ws_stock (product, sku, erp, wacom, total, allocated, so_erp, so_wacom, physical, diff, sheet_updated)
        select distinct on (p.code) p.code, p.sku_code, ws_sv_num(r.cells->1), ws_sv_num(r.cells->2), ws_sv_num(r.cells->3), ws_sv_num(r.cells->4),
          ws_sv_num(r.cells->5), ws_sv_num(r.cells->6), ws_sv_num(r.cells->7), ws_sv_num(r.cells->8),
          (select concat_ws(' ', to_char(ws_sv_date(h.cells->1), 'DD-MM-YYYY'),
                  case when jsonb_typeof(h.cells->2) = 'number' then to_char(make_interval(secs => round(ws_sv_num(h.cells->2) * 86400)::int), 'HH24:MI') else ws_sv_text(h.cells->2) end)
             from ws_sheet_rows h where h.source = src and h.row_no = 1)
        from ws_sheet_rows r join ws_products p on p.sku_code = ws_sv_text(r.cells->0)
        where r.source = src order by p.code, r.row_no;
        get diagnostics n = row_count;

      elsif src = 'po' then
        if not exists (select 1 from ws_sheet_rows where source = src and row_no = 1 and ws_sv_text(cells->1) = 'SKU' and ws_sv_text(cells->3) = 'TOTAL PO') then
          raise exception 'Judul kolom SKU / TOTAL PO tidak ditemukan di baris 1'; end if;
        select value_date into v_po_date from ws_sheet_params where label ilike 'PO sah diterima vendor%' limit 1;
        if v_po_date is null then
          select min(ws_sv_date(d.v)) into v_po_date from ws_sheet_rows h, jsonb_array_elements(h.cells) with ordinality d(v, i)
          where h.source = src and h.row_no = 2 and d.i between 5 and 24;
        end if;
        -- PO lama dari sheet dengan nama lain (tab diganti) dibersihkan
        delete from ws_shipments where created_by = 'sheet' and po_no <> v_po;
        delete from ws_po_lines where po_no in (select po_no from ws_po where created_by = 'sheet' and po_no <> v_po);
        delete from ws_po where created_by = 'sheet' and po_no <> v_po;
        insert into ws_po (po_no, po_date, supplier, note, created_by)
        values (v_po, coalesce(v_po_date, current_date), 'NAI', 'Dari spreadsheet DATABASE PENJUALAN DAN PO (tab rekap)', 'sheet')
        on conflict (po_no) do update set po_date = excluded.po_date, supplier = excluded.supplier, note = excluded.note;
        delete from ws_po_lines where po_no = v_po;
        insert into ws_po_lines (po_no, product, qty, hpp_unit, qty_received_sheet, sample_qty, shortage, status_sheet, receipts)
        select v_po, p.code, ws_sv_num(r.cells->3)::int, null, ws_sv_num(r.cells->25)::int, ws_sv_num(r.cells->24)::int,
          ws_sv_num(r.cells->26)::int, ws_sv_text(r.cells->27),
          (select coalesce(jsonb_agg(jsonb_build_object('date', ws_sv_date(h.cells->(d.i::int - 1)), 'qty', ws_sv_num(d.v)) order by d.i), '[]')
             from ws_sheet_rows h, jsonb_array_elements(r.cells) with ordinality d(v, i)
             where h.source = src and h.row_no = 2 and d.i between 5 and 24 and coalesce(ws_sv_num(d.v), 0) > 0)
        from (select distinct on (p0.code) r0.* , p0.code from ws_sheet_rows r0 join ws_products p0 on p0.sku_code = ws_sv_text(r0.cells->1)
              where r0.source = src and r0.row_no between 3 and 12 order by p0.code, r0.row_no) r
        join ws_products p on p.code = r.code
        where coalesce(ws_sv_num(r.cells->3), 0) > 0;
        get diagnostics n = row_count;

      elsif src = 'sj' then
        if not exists (select 1 from ws_sheet_rows where source = src and ws_sv_text(cells->1) = 'Nomor Surat Jalan') then
          raise exception 'Judul kolom "Nomor Surat Jalan" tidak ditemukan'; end if;
        if not exists (select 1 from ws_po where po_no = v_po) then raise exception 'PO % belum ada (sinkron PO dulu)', v_po; end if;
        delete from ws_shipments where created_by = 'sheet';
        insert into ws_shipments (po_no, ship_no, product, qty_sent, sent_date, qty_received, received_date, note, created_by)
        select v_po, coalesce(ws_sv_text(r.cells->1), 'TANPA-NO-' || to_char(min(ws_sv_date(r.cells->0)), 'YYYYMMDD')), p.code,
          sum(ws_sv_num(r.cells->5))::int, min(ws_sv_date(r.cells->0)), sum(ws_sv_num(r.cells->5))::int, min(ws_sv_date(r.cells->0)),
          string_agg(distinct ws_sv_text(r.cells->6), ' | '), 'sheet'
        from ws_sheet_rows r join ws_products p on p.sku_code = ws_sv_text(r.cells->2)
        where r.source = src and coalesce(ws_sv_num(r.cells->5), 0) > 0
        group by ws_sv_text(r.cells->1), p.code;
        get diagnostics n = row_count;

      elsif src = 'retur' then
        if not exists (select 1 from ws_sheet_rows where source = src and ws_sv_text(cells->1) = 'SKU' and ws_sv_text(cells->3) = 'Kategori') then
          raise exception 'Judul kolom SKU / Kategori tidak ditemukan'; end if;
        delete from ws_adjustments where source = 'sheet' and kind = 'retur';
        -- Retur = retur pembeli (kategori Penjualan) yang barangnya kembali Layak
        insert into ws_adjustments (kind, adj_date, product, qty, ref, source, note, created_by)
        select 'retur', ws_sv_date(r.cells->0), p.code, ws_sv_num(r.cells->2)::int, 'Return OUT baris ' || r.row_no, 'sheet',
          concat_ws(' · ', ws_sv_text(r.cells->3), ws_sv_text(r.cells->4), ws_sv_text(r.cells->5)), 'sheet'
        from ws_sheet_rows r join ws_products p on p.sku_code = ws_sv_text(r.cells->1)
        where r.source = src and lower(ws_sv_text(r.cells->3)) = 'penjualan' and lower(ws_sv_text(r.cells->4)) = 'layak'
          and coalesce(ws_sv_num(r.cells->2), 0) > 0 and ws_sv_date(r.cells->0) is not null;
        get diagnostics n = row_count;

      elsif src = 'comp' then
        if not exists (select 1 from ws_sheet_rows where source = src and ws_sv_text(cells->2) = 'SKU' and ws_sv_text(cells->4) = 'Kategori') then
          raise exception 'Judul kolom SKU / Kategori tidak ditemukan'; end if;
        delete from ws_adjustments where source = 'sheet' and kind = 'complimentary';
        -- Complimentary = semua barang Wild keluar tanpa pembelian (Free Gift, Sample, Aset Konten, Aset Live, Keperluan Pribadi)
        insert into ws_adjustments (kind, adj_date, product, qty, ref, source, note, created_by)
        select 'complimentary', ws_sv_date(r.cells->1), p.code, ws_sv_num(r.cells->3)::int, 'Barang Keluar Tanpa Pembelian baris ' || r.row_no, 'sheet',
          concat_ws(' · ', ws_sv_text(r.cells->4), ws_sv_text(r.cells->9), ws_sv_text(r.cells->10)), 'sheet'
        from ws_sheet_rows r join ws_products p on p.sku_code = ws_sv_text(r.cells->2)
        where r.source = src and coalesce(ws_sv_num(r.cells->3), 0) > 0 and ws_sv_date(r.cells->1) is not null;
        get diagnostics n = row_count;

      elsif src = 'lazada' then
        -- cells: [tab, orderItemId, orderNumber, sellerSku, createTime, paidPrice, status]; satu baris = satu unit item
        delete from ws_manual_orders where channel = 'lazada';
        insert into ws_manual_orders (channel, order_id, seller_sku, order_date, qty, amount, status, uploaded_by)
        select 'lazada', ws_sv_text(r.cells->2), ws_sv_text(r.cells->3), min(ws_sv_date(r.cells->4)), count(*)::int,
          sum(coalesce(ws_sv_num(r.cells->5), 0)), string_agg(distinct ws_sv_text(r.cells->6), ', '), 'sheet'
        from ws_sheet_rows r
        where r.source = src and ws_sv_text(r.cells->2) is not null and ws_sv_text(r.cells->3) is not null and ws_sv_date(r.cells->4) is not null
          and upper(coalesce(ws_sv_text(r.cells->6), '')) not similar to '%(CANCEL|BATAL|FAIL|GAGAL|RETUR|RETURN)%'
        group by ws_sv_text(r.cells->2), ws_sv_text(r.cells->3);
        get diagnostics n = row_count;

      elsif src = 'fin_invoice' then
        if not exists (select 1 from ws_sheet_rows where source = src and ws_sv_text(cells->0) ilike 'Nomor invoice%') then
          raise exception 'Judul kolom "Nomor invoice" tidak ditemukan'; end if;
        delete from ws_allocations where source = 'sheet';
        delete from ws_invoices where source = 'sheet';
        insert into ws_invoices (inv_no, category, issued_date, amount, status, note, created_by, source, recipient, qty, hpp_unit, due_date, verify_status, evidence_name, pic)
        select distinct on (ws_sv_text(r.cells->0)) ws_sv_text(r.cells->0),
          case when lower(r.cells->>3) like '%rebrand%' then 'rebranding' when lower(r.cells->>3) like '%nai%' then 'nai' else 'produksi' end,
          ws_sv_date(r.cells->1, true), ws_sv_num(r.cells->7),
          case when lower(coalesce(r.cells->>12, '')) ~ '(tolak|batal)' then 'batal' else 'terbit' end,
          concat_ws(' · ', nullif('SKU ' || coalesce(ws_sv_text(r.cells->4), ''), 'SKU '), ws_sv_text(r.cells->16)), 'sheet', 'sheet',
          ws_sv_text(r.cells->2), ws_sv_num(r.cells->5), ws_sv_num(r.cells->6), ws_sv_date(r.cells->8, true), ws_sv_text(r.cells->12),
          ws_sv_text(r.cells->10), ws_sv_text(r.cells->11)
        from ws_sheet_rows r
        where r.source = src and r.row_no > (select min(row_no) from ws_sheet_rows where source = src and ws_sv_text(cells->0) ilike 'Nomor invoice%')
          and ws_sv_text(r.cells->0) is not null and ws_sv_date(r.cells->1, true) is not null and ws_sv_num(r.cells->7) >= 0
        order by ws_sv_text(r.cells->0), r.row_no
        on conflict (inv_no) do nothing;
        get diagnostics n = row_count;

      elsif src = 'fin_payment' then
        if not exists (select 1 from ws_sheet_rows where source = src and ws_sv_text(cells->0) ilike 'Referensi transfer%') then
          raise exception 'Judul kolom "Referensi transfer" tidak ditemukan'; end if;
        delete from ws_allocations where source = 'sheet';
        delete from ws_payments where source = 'sheet';
        insert into ws_payments (pay_date, amount, category, ref, note, created_by, source, recipient, verify_status, evidence_name, pic, voided_at, voided_by, void_reason)
        select ws_sv_date(r.cells->1), ws_sv_num(r.cells->4),
          case when lower(r.cells->>3) like '%rebrand%' then 'rebranding' when lower(r.cells->>3) like '%nai%' then 'nai'
               when lower(r.cells->>3) ~ '(produksi|pengadaan)' then 'produksi' end,
          ws_sv_text(r.cells->0), ws_sv_text(r.cells->10), 'sheet', 'sheet', ws_sv_text(r.cells->2), ws_sv_text(r.cells->7),
          ws_sv_text(r.cells->5), ws_sv_text(r.cells->6),
          case when lower(coalesce(r.cells->>7, '')) ~ '(tolak|batal)' then now() end,
          case when lower(coalesce(r.cells->>7, '')) ~ '(tolak|batal)' then 'sheet' end,
          case when lower(coalesce(r.cells->>7, '')) ~ '(tolak|batal)' then 'Status verifikasi di sheet: ' || (r.cells->>7) end
        from ws_sheet_rows r
        where r.source = src and r.row_no > (select min(row_no) from ws_sheet_rows where source = src and ws_sv_text(cells->0) ilike 'Referensi transfer%')
          and ws_sv_text(r.cells->0) is not null and ws_sv_date(r.cells->1) is not null and ws_sv_num(r.cells->4) > 0;
        get diagnostics n = row_count;

      elsif src = 'fin_alloc' then
        if not exists (select 1 from ws_sheet_rows where source = src and ws_sv_text(cells->0) ilike 'ID alokasi%') then
          raise exception 'Judul kolom "ID alokasi" tidak ditemukan'; end if;
        delete from ws_allocations where source = 'sheet';
        insert into ws_allocations (payment_id, invoice_id, amount, created_by, source, alloc_ref, reduce_balance, verify_status, note, voided_at, voided_by)
        select pay.id, inv.id, ws_sv_num(r.cells->4), 'sheet', 'sheet', ws_sv_text(r.cells->0),
          lower(coalesce(r.cells->>5, '')) = 'ya', ws_sv_text(r.cells->8), ws_sv_text(r.cells->6),
          case when lower(coalesce(r.cells->>8, '')) ~ '(tolak|batal)' then now() end,
          case when lower(coalesce(r.cells->>8, '')) ~ '(tolak|batal)' then 'sheet' end
        from ws_sheet_rows r
        join lateral (select id from ws_payments where source = 'sheet' and ref = ws_sv_text(r.cells->1) order by id limit 1) pay on true
        left join ws_invoices inv on inv.inv_no = ws_sv_text(r.cells->2)
        where r.source = src and r.row_no > (select min(row_no) from ws_sheet_rows where source = src and ws_sv_text(cells->0) ilike 'ID alokasi%')
          and ws_sv_text(r.cells->0) is not null and ws_sv_num(r.cells->4) > 0;
        get diagnostics n = row_count;
      end if;

      update ws_sheet_sources set last_apply_at = now(), last_status = 'ok', last_error = null, last_rows = n where key = src;
      res := res || jsonb_build_object(src, n);
    exception when others then
      v_err := sqlerrm;
      update ws_sheet_sources set last_apply_at = now(), last_status = 'error', last_error = v_err where key = src;
      res := res || jsonb_build_object(src, 'error: ' || v_err);
    end;
  end loop;

  update ops_sync_runs set finished_at = now(),
    status = case when exists (select 1 from jsonb_each_text(res) e where e.value like 'error:%') then 'partial' else 'ok' end,
    details = res where id = run_id;
  return res;
end $$;

-- Pemicu sinkron (cron + tombol "Sinkron spreadsheet" di halaman Wild)
create or replace function public.ws_sheets_trigger() returns bigint language sql security definer set search_path = public as $$
  select net.http_post(
    url := 'https://pmulgfhxpqlsdkqhzhbh.supabase.co/functions/v1/integrasi/internal/wild-sheets',
    headers := jsonb_build_object('content-type', 'application/json', 'x-cron-secret', public.read_secret('cron_secret')),
    body := '{}'::jsonb, timeout_milliseconds := 120000)
$$;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'wild-sheets';
    perform cron.schedule('wild-sheets', '*/15 * * * *', $c$select public.ws_sheets_trigger()$c$);
  end if;
end $$;

-- ---------------------------------------------------------------- hak akses
alter table public.ws_sheet_sources enable row level security;
alter table public.ws_sheet_rows enable row level security;
alter table public.ws_stock enable row level security;
alter table public.ws_sheet_params enable row level security;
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
