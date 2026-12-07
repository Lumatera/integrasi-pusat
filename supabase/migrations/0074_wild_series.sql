-- Wild Series Control: penjualan DOMW & SIDEFW, target PKS, stok & PO, finance, report NAI.
-- Spesifikasi: docs/WILD-SERIES.md. Semua tabel memakai prefix ws_ dan hanya dibaca/ditulis lewat server (RLS tanpa policy).
-- Prinsip: SKU dicocokkan persis (tanpa fuzzy), bundle diurai lewat sku_bundle_component, parameter punya tanggal berlaku,
-- laporan Final tidak bisa diubah (revisi = versi baru), koreksi tidak menghapus data (void + alasan).

-- ---------------------------------------------------------------- master produk
create table if not exists public.ws_products (
  code text primary key,                 -- DOMW50, DOMW100, SIDEFW50, SIDEFW100
  name text not null,
  line text not null check (line in ('DOMW','SIDEFW')),
  size_ml int not null check (size_ml in (50,100)),
  sku_code text not null unique,         -- kode di sku_single (exact match)
  sort int not null default 0
);
insert into public.ws_products (code, name, line, size_ml, sku_code, sort) values
  ('DOMW50',   'Dominant Wild 50ml',     'DOMW',   50,  'SCNT-DOMW-50-BOX-U',    1),
  ('SIDEFW50', 'Side Effect Wild 50ml',  'SIDEFW', 50,  'SCNT-SIDEFW-50-BOX-U',  2),
  ('DOMW100',  'Dominant Wild 100ml',    'DOMW',   100, 'SCNT-DOMW-100-BOX-U',   3),
  ('SIDEFW100','Side Effect Wild 100ml', 'SIDEFW', 100, 'SCNT-SIDEFW-100-BOX-U', 4)
on conflict (code) do nothing;

-- ---------------------------------------------------------------- parameter bertanggal berlaku
-- Nilai yang dipakai untuk tanggal D = baris dengan effective_from <= D paling akhir (per key + product).
create table if not exists public.ws_params (
  id bigserial primary key,
  key text not null,                     -- target_qty, hpp, nai_pct, akn_pct, harga_dasar, invoice_formula, launch_date, ...
  product text references public.ws_products(code),
  value numeric,
  value_text text,
  effective_from date not null,
  note text,
  created_by text not null default 'system',
  created_at timestamptz not null default now()
);
create index if not exists ws_params_key_idx on public.ws_params (key, product, effective_from desc);

insert into public.ws_params (key, product, value, value_text, effective_from, note)
select * from (values
  ('target_qty', 'DOMW50',    1788::numeric, null::text, date '2026-06-15', 'PKS: 32,5% dari 5.500 pcs/bulan'),
  ('target_qty', 'SIDEFW50',  1787, null, date '2026-06-15', 'PKS: 32,5% dari 5.500 pcs/bulan'),
  ('target_qty', 'DOMW100',   962,  null, date '2026-06-15', 'PKS: 17,5% dari 5.500 pcs/bulan'),
  ('target_qty', 'SIDEFW100', 963,  null, date '2026-06-15', 'PKS: 17,5% dari 5.500 pcs/bulan'),
  ('hpp', 'DOMW50',    49100, null, date '2026-06-15', 'HPP produksi 50ml'),
  ('hpp', 'SIDEFW50',  49100, null, date '2026-06-15', 'HPP produksi 50ml'),
  ('hpp', 'DOMW100',   73000, null, date '2026-06-15', 'HPP produksi 100ml'),
  ('hpp', 'SIDEFW100', 73000, null, date '2026-06-15', 'HPP produksi 100ml'),
  ('nai_pct', null, 0.65, null, date '2026-06-15', 'Hak NAI sesuai PKS'),
  ('akn_pct', null, 0.35, null, date '2026-06-15', 'Porsi AKN (bukan laba bersih)'),
  ('invoice_formula', null, null, 'sales_minus_return_plus_comp', date '2026-06-15', 'Juni–Juli: (Sales − Retur + Complimentary) × 65%'),
  ('invoice_formula', null, null, 'sales_only', date '2026-08-01', 'Agustus dst.: Sales × 65%; retur & complimentary dicatat terpisah'),
  ('launch_date', null, null, '2026-06-15', date '2026-06-15', 'Tanggal launching (tahun perlu verifikasi)'),
  ('first_report_days', null, 14, null, date '2026-06-15', 'Laporan pertama paling lambat 14 hari'),
  ('report_every_days', null, 7, null, date '2026-06-15', 'Setelah laporan pertama, tiap 7 hari'),
  ('po_total_ref', null, 72500, null, date '2026-06-15', 'Total PO historis (perlu dicocokkan dengan PO final)'),
  ('po_min_shipment', null, 20000, null, date '2026-06-15', 'Minimum per pengiriman (historis)'),
  ('po_lead_days', null, 45, null, date '2026-06-15', 'Lead time produksi maksimal (historis)')
) v(key, product, value, value_text, effective_from, note)
where not exists (select 1 from public.ws_params);

create or replace function public.ws_param(p_key text, p_product text, p_date date)
returns numeric language sql stable set search_path = public as $$
  select value from ws_params where key = p_key and product is not distinct from p_product and effective_from <= p_date
  order by effective_from desc, id desc limit 1
$$;
create or replace function public.ws_param_text(p_key text, p_date date)
returns text language sql stable set search_path = public as $$
  select value_text from ws_params where key = p_key and product is null and effective_from <= p_date
  order by effective_from desc, id desc limit 1
$$;

-- ---------------------------------------------------------------- penjualan manual (Lazada / Blibli dari spreadsheet)
create table if not exists public.ws_manual_orders (
  channel text not null check (channel in ('lazada','blibli')),
  order_id text not null,
  seller_sku text not null,
  order_date date not null,
  qty int not null check (qty > 0),
  amount numeric,
  status text,
  upload_id bigint,
  uploaded_by text,
  uploaded_at timestamptz not null default now(),
  primary key (channel, order_id, seller_sku)
);

-- ---------------------------------------------------------------- riwayat status WhatsApp (COD)
-- Data WhatsApp tidak punya waktu kirim. Waktu kirim = pertama kali resi terlihat oleh sinkronisasi ini.
-- Pesanan yang sudah punya resi saat modul dipasang memakai tanggal pesanan sebagai perkiraan (estimated = true).
create table if not exists public.ws_wa_state (
  connection_id uuid not null,
  order_id text not null,
  cod boolean not null,
  status text not null,                  -- CREATED / SHIPPED / PAID / CANCELLED / FAILED
  shipped_at timestamptz,
  shipped_estimated boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (connection_id, order_id)
);
create table if not exists public.ws_order_events (
  id bigserial primary key,
  channel text not null,
  order_id text not null,
  at timestamptz not null default now(),
  status text not null,
  note text
);
create index if not exists ws_order_events_order_idx on public.ws_order_events (channel, order_id, at);

-- ---------------------------------------------------------------- hasil penjualan per komponen produk Wild
create table if not exists public.ws_sales_lines (
  channel text not null,                 -- shopee / tiktok_shop / whatsapp / lazada / blibli
  order_id text not null,
  line_key text not null,
  product text not null references public.ws_products(code),
  order_date date not null,              -- tanggal pengakuan penjualan (WIB)
  date_basis text not null,              -- order / paid / cod_shipped / cod_shipped_estimated / upload
  qty int not null,                      -- pcs produk Wild (sudah dikali isi bundle)
  parent_sku text,
  parent_type text not null,             -- single / bundle
  parent_qty int not null,
  comp_qty int not null,
  line_value numeric,                    -- nilai baris induk (untuk bundle = nilai seluruh bundle)
  status text,
  cod boolean not null default false,
  refreshed_at timestamptz not null default now(),
  primary key (channel, order_id, line_key, product)
);
create index if not exists ws_sales_lines_date_idx on public.ws_sales_lines (order_date, channel, product);

-- ---------------------------------------------------------------- retur & complimentary (sumber: Barang In/Out)
create table if not exists public.ws_adjustments (
  id bigserial primary key,
  kind text not null check (kind in ('retur','complimentary')),
  adj_date date not null,
  product text not null references public.ws_products(code),
  qty int not null check (qty > 0),
  channel text,
  order_id text,
  ref text,
  source text not null default 'manual',
  note text,
  created_by text not null,
  created_at timestamptz not null default now(),
  voided_at timestamptz,
  voided_by text,
  void_reason text
);
create index if not exists ws_adjustments_date_idx on public.ws_adjustments (adj_date) where voided_at is null;

-- ---------------------------------------------------------------- PO, pengiriman, penerimaan
create table if not exists public.ws_po (
  po_no text primary key,
  po_date date not null,
  supplier text,
  note text,
  created_by text not null,
  created_at timestamptz not null default now()
);
create table if not exists public.ws_po_lines (
  po_no text not null references public.ws_po(po_no),
  product text not null references public.ws_products(code),
  qty int not null check (qty > 0),
  hpp_unit numeric,                      -- kosong = pakai parameter hpp
  primary key (po_no, product)
);
create table if not exists public.ws_shipments (
  id bigserial primary key,
  po_no text not null references public.ws_po(po_no),
  ship_no text not null,
  product text not null references public.ws_products(code),
  qty_sent int not null check (qty_sent >= 0),
  sent_date date,
  qty_received int check (qty_received >= 0),
  received_date date,
  pic text,
  evidence_url text,
  note text,
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (po_no, ship_no, product)
);

-- ---------------------------------------------------------------- finance
create table if not exists public.ws_invoices (
  id bigserial primary key,
  inv_no text not null unique,
  category text not null check (category in ('nai','produksi','rebranding')),
  issued_date date not null,
  period_from date,
  period_to date,
  amount numeric not null check (amount >= 0),
  report_id bigint,
  evidence_url text,
  status text not null default 'terbit' check (status in ('terbit','batal')),
  note text,
  created_by text not null,
  created_at timestamptz not null default now()
);
create table if not exists public.ws_payments (
  id bigserial primary key,
  pay_date date not null,
  amount numeric not null check (amount > 0),
  category text check (category in ('nai','produksi','rebranding')),
  ref text,                              -- nomor referensi transfer
  evidence_url text,
  note text,
  created_by text not null,
  created_at timestamptz not null default now(),
  voided_at timestamptz,
  voided_by text,
  void_reason text
);
create unique index if not exists ws_payments_ref_uniq on public.ws_payments (ref) where ref is not null and voided_at is null;
create table if not exists public.ws_allocations (
  id bigserial primary key,
  payment_id bigint not null references public.ws_payments(id),
  invoice_id bigint not null references public.ws_invoices(id),
  amount numeric not null check (amount > 0),
  created_by text not null,
  created_at timestamptz not null default now(),
  voided_at timestamptz,
  voided_by text
);

-- Alokasi tidak boleh melebihi nilai pembayaran maupun sisa invoice (mencegah pembayaran terhitung dua kali).
create or replace function public.ws_allocation_guard() returns trigger language plpgsql set search_path = public as $$
declare pay numeric; inv numeric; used_pay numeric; used_inv numeric;
begin
  if new.voided_at is not null then return new; end if;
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
drop trigger if exists ws_allocation_guard on public.ws_allocations;
create trigger ws_allocation_guard before insert or update on public.ws_allocations for each row execute function public.ws_allocation_guard();

-- ---------------------------------------------------------------- laporan Final (snapshot tidak bisa diubah)
create table if not exists public.ws_reports (
  id bigserial primary key,
  kind text not null check (kind in ('daily','weekly','monthly')),
  period_from date not null,
  period_to date not null,
  version int not null default 1,
  status text not null default 'final' check (status in ('final','digantikan')),
  payload jsonb not null,
  note text,
  supersedes bigint references public.ws_reports(id),
  created_by text not null,
  created_at timestamptz not null default now(),
  unique (kind, period_from, period_to, version)
);
create or replace function public.ws_reports_guard() returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'DELETE' then raise exception 'Laporan Final tidak boleh dihapus. Buat revisi.'; end if;
  if new.payload is distinct from old.payload or new.period_from <> old.period_from or new.period_to <> old.period_to
     or new.kind <> old.kind or new.version <> old.version or new.created_at <> old.created_at then
    raise exception 'Isi laporan Final tidak boleh diubah. Buat revisi.';
  end if;
  if not (old.status = 'final' and new.status = 'digantikan') and new.status <> old.status then
    raise exception 'Status laporan hanya bisa berubah dari final ke digantikan';
  end if;
  return new;
end $$;
drop trigger if exists ws_reports_guard on public.ws_reports;
create trigger ws_reports_guard before update or delete on public.ws_reports for each row execute function public.ws_reports_guard();

-- ---------------------------------------------------------------- audit log
create table if not exists public.ws_audit (
  id bigserial primary key,
  at timestamptz not null default now(),
  actor text not null,
  action text not null,
  entity text,
  entity_id text,
  before jsonb,
  after jsonb,
  reason text
);
create index if not exists ws_audit_at_idx on public.ws_audit (at desc);

alter table public.ws_products enable row level security;
alter table public.ws_params enable row level security;
alter table public.ws_manual_orders enable row level security;
alter table public.ws_wa_state enable row level security;
alter table public.ws_order_events enable row level security;
alter table public.ws_sales_lines enable row level security;
alter table public.ws_adjustments enable row level security;
alter table public.ws_po enable row level security;
alter table public.ws_po_lines enable row level security;
alter table public.ws_shipments enable row level security;
alter table public.ws_invoices enable row level security;
alter table public.ws_payments enable row level security;
alter table public.ws_allocations enable row level security;
alter table public.ws_reports enable row level security;
alter table public.ws_audit enable row level security;

-- ---------------------------------------------------------------- resolusi SKU (exact match)
-- Kode SKU induk -> komponen produk Wild. Single: sku_code persis. Bundle: bundle_code persis, diurai lewat komponen aktif.
create or replace view public.ws_sku_components as
  select s.sku_code as parent_sku, 'single'::text as parent_type, s.id as target_id, p.code as product, 1 as comp_qty
  from sku_single s join ws_products p on p.sku_code = s.sku_code
  union all
  select b.bundle_code, 'bundle', b.id, p.code, c.qty
  from sku_bundle b join sku_bundle_component c on c.bundle_id = b.id and c.active
  join sku_single s on s.id = c.sku_id join ws_products p on p.sku_code = s.sku_code;

-- ---------------------------------------------------------------- status WhatsApp internal
create or replace function public.ws_wa_status(p_payment text, p_cod boolean, p_awb text)
returns text language sql immutable as $$
  select case
    when upper(coalesce(p_payment,'')) in ('CANCELLED','CANCELED') then 'CANCELLED'
    when upper(coalesce(p_payment,'')) in ('FAILED','ERROR') then 'FAILED'
    when upper(coalesce(p_payment,'')) = 'PAID' then 'PAID'
    when p_cod and coalesce(p_awb,'') <> '' then 'SHIPPED'
    else 'CREATED' end
$$;

-- Rekam status WhatsApp terbaru + waktu kirim COD. Idempoten; hanya mencatat event bila status berubah.
create or replace function public.ws_capture_wa(p_initial boolean default false)
returns int language plpgsql security definer set search_path = public as $$
declare n int := 0;
begin
  with cur as (
    select o.connection_id, o.order_id,
      coalesce(o.billing_type = 'cod' or o.payment_method = 'cod', false) as cod,
      coalesce(nullif(o.tracking_number,''), nullif(o.raw->'shipping'->>'trackingNumber',''), nullif(o.raw->'shipment'->>'trackingNumber','')) as awb,
      o.payment_status, nullif(o.raw->>'createdAt','')::timestamptz as created_at
    from wa_orders o
  ), st as (
    select c.*, ws_wa_status(c.payment_status, c.cod, c.awb) as status from cur c
  ), up as (
    insert into ws_wa_state as w (connection_id, order_id, cod, status, shipped_at, shipped_estimated, updated_at)
    select st.connection_id, st.order_id, st.cod, st.status,
      case when st.awb is not null then case when p_initial then coalesce(st.created_at, now()) else now() end end,
      st.awb is not null and p_initial, now()
    from st
    on conflict (connection_id, order_id) do update set
      status = excluded.status, cod = excluded.cod, updated_at = now(),
      -- waktu kirim hanya diisi sekali (pertama kali resi terlihat)
      shipped_at = coalesce(w.shipped_at, excluded.shipped_at),
      shipped_estimated = case when w.shipped_at is null then excluded.shipped_estimated else w.shipped_estimated end
    where w.status is distinct from excluded.status or (w.shipped_at is null and excluded.shipped_at is not null)
    returning w.order_id, w.status
  )
  insert into ws_order_events (channel, order_id, status, note)
  select 'whatsapp', up.order_id, up.status, case when p_initial then 'status awal saat modul dipasang' end from up
  where not exists (select 1 from ws_order_events e where e.channel = 'whatsapp' and e.order_id = up.order_id
                    and e.id = (select max(id) from ws_order_events e2 where e2.channel = 'whatsapp' and e2.order_id = up.order_id)
                    and e.status = up.status);
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------------------------------------------------------------- refresh penjualan Wild
-- Shopee/TikTok: dihitung ulang untuk rentang tanggal; WhatsApp & upload manual: dihitung ulang seluruhnya (volumenya kecil).
-- Kelayakan penjualan:
--   Shopee/TikTok : order status_group paid atau returned (retur ditangani lewat penyesuaian bulanan), qty − qty batal, tanggal order WIB.
--   WhatsApp      : non-COD dihitung saat PAID (tanggal bayar); COD dihitung sejak dikirim (resi ada), tanggal kirim,
--                   tetap satu kali walau kemudian PAID; COD batal/gagal tidak dihitung.
--   Lazada/Blibli : baris upload yang statusnya bukan batal/gagal/retur.
create or replace function public.ws_refresh(p_from date, p_to date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare run_id bigint; n_mp int := 0; n_wa int := 0; n_man int := 0;
begin
  insert into ops_sync_runs (source, module, job, mode) values ('normalize', 'wild', 'ws_refresh', 'incremental') returning id into run_id;
  begin
    perform ws_capture_wa(false);

    delete from ws_sales_lines where channel in ('shopee','tiktok_shop') and order_date between p_from and p_to;
    insert into ws_sales_lines (channel, order_id, line_key, product, order_date, date_basis, qty, parent_sku, parent_type, parent_qty, comp_qty, line_value, status)
    select i.platform, i.order_id, i.item_key, c.product, i.order_date, 'order',
      (i.qty - coalesce(i.cancelled_qty,0)) * c.comp_qty, c.parent_sku, c.parent_type, i.qty - coalesce(i.cancelled_qty,0), c.comp_qty,
      i.price * (i.qty - coalesce(i.cancelled_qty,0)), o.status
    from shop_order_items i
    join shop_orders o on o.platform = i.platform and o.order_id = i.order_id
    join ws_sku_components c on c.parent_type = i.sku_type and c.target_id = i.sku_target_id
    where i.platform in ('shopee','tiktok_shop') and i.order_date between p_from and p_to
      and o.status_group in ('paid','returned') and o.currency = 'IDR'
      and i.qty - coalesce(i.cancelled_qty,0) > 0;
    get diagnostics n_mp = row_count;

    delete from ws_sales_lines where channel = 'whatsapp';
    insert into ws_sales_lines (channel, order_id, line_key, product, order_date, date_basis, qty, parent_sku, parent_type, parent_qty, comp_qty, line_value, status, cod)
    select 'whatsapp', o.order_id, x.ord::text, c.product,
      case when s.cod then (s.shipped_at at time zone 'Asia/Jakarta')::date else (o.paid_at at time zone 'Asia/Jakarta')::date end,
      case when s.cod then case when s.shipped_estimated then 'cod_shipped_estimated' else 'cod_shipped' end else 'paid' end,
      coalesce((x.e->>'qty')::numeric::int, 0) * c.comp_qty, c.parent_sku, c.parent_type, coalesce((x.e->>'qty')::numeric::int, 0), c.comp_qty,
      coalesce((x.e->>'price')::numeric, 0) * coalesce((x.e->>'qty')::numeric::int, 0), s.status, s.cod
    from wa_orders o
    join ws_wa_state s on s.connection_id = o.connection_id and s.order_id = o.order_id
    cross join lateral jsonb_array_elements(case when jsonb_typeof(o.items) = 'array' then o.items else '[]' end) with ordinality x(e, ord)
    join ws_sku_components c on c.parent_sku = coalesce(
      (select case m.target_type when 'single' then (select sku_code from sku_single where id = m.target_id) else (select bundle_code from sku_bundle where id = m.target_id) end
         from sku_platform_mapping m where m.platform = 'whatsapp' and m.seller_sku = x.e->>'sku' and m.target_type is not null limit 1),
      x.e->>'sku')
    where coalesce(o.currency,'IDR') = 'IDR'
      and ((not s.cod and s.status = 'PAID' and o.paid_at is not null)
        or (s.cod and s.status in ('SHIPPED','PAID') and s.shipped_at is not null))
      and coalesce((x.e->>'qty')::numeric::int, 0) > 0
    on conflict do nothing;
    get diagnostics n_wa = row_count;

    delete from ws_sales_lines where channel in ('lazada','blibli');
    insert into ws_sales_lines (channel, order_id, line_key, product, order_date, date_basis, qty, parent_sku, parent_type, parent_qty, comp_qty, line_value, status)
    select m.channel, m.order_id, m.seller_sku, c.product, m.order_date, 'upload', m.qty * c.comp_qty, c.parent_sku, c.parent_type, m.qty, c.comp_qty, m.amount, m.status
    from ws_manual_orders m join ws_sku_components c on c.parent_sku = m.seller_sku
    where upper(coalesce(m.status,'')) not similar to '%(CANCEL|BATAL|FAIL|GAGAL|RETUR|RETURN)%';
    get diagnostics n_man = row_count;

    update ops_sync_runs set finished_at = now(), status = 'ok', rows_ok = n_mp + n_wa + n_man,
      details = jsonb_build_object('from', p_from, 'to', p_to, 'marketplace', n_mp, 'whatsapp', n_wa, 'upload', n_man) where id = run_id;
  exception when others then
    update ops_sync_runs set finished_at = now(), status = 'error', error = sqlerrm where id = run_id;
    raise;
  end;
  return jsonb_build_object('marketplace', n_mp, 'whatsapp', n_wa, 'upload', n_man);
end $$;

-- ---------------------------------------------------------------- fungsi baca
-- Agregat qty & nilai per tanggal x kanal x produk, untuk dashboard dan laporan.
create or replace function public.ws_agg(p_from date, p_to date)
returns table (d date, channel text, product text, qty bigint, orders bigint, value numeric)
language sql stable set search_path = public as $$
  select order_date, channel, product, sum(qty), count(distinct order_id), sum(case when parent_type = 'single' then line_value end)
  from ws_sales_lines where order_date between p_from and p_to group by 1,2,3
$$;

-- Penyesuaian (retur & complimentary) aktif per produk pada rentang.
create or replace function public.ws_adj_agg(p_from date, p_to date)
returns table (kind text, product text, qty bigint)
language sql stable set search_path = public as $$
  select kind, product, sum(qty) from ws_adjustments where voided_at is null and adj_date between p_from and p_to group by 1,2
$$;

-- Rekap per kanal × dasar tanggal (untuk penelusuran sumber).
create or replace function public.ws_basis_agg(p_from date, p_to date)
returns table (channel text, date_basis text, orders bigint, qty bigint)
language sql stable set search_path = public as $$
  select channel, date_basis, count(distinct order_id), sum(qty) from ws_sales_lines
  where order_date between p_from and p_to group by 1,2 order by 1,2
$$;

-- Daftar pengecualian: baris order yang kodenya mirip Wild (DOMW/SIDEFW/WILD) tetapi tidak ter-mapping ke komponen Wild.
-- Hanya untuk diperiksa; TIDAK pernah masuk total penjualan.
create or replace function public.ws_exceptions(p_from date, p_to date)
returns table (channel text, seller_sku text, name text, lines bigint, units bigint, last_date date, reason text)
language sql stable set search_path = public as $$
  select i.platform, i.seller_sku, max(i.name), count(*), sum(i.qty), max(i.order_date),
    case when i.sku_type is null or i.sku_type = 'unmapped' then 'SKU belum ter-mapping'
         else 'Ter-mapping ke SKU tanpa komponen Wild' end
  from shop_order_items i
  where i.platform in ('shopee','tiktok_shop') and i.order_date between p_from and p_to
    and (i.seller_sku ~* '(DOMW|SIDEFW)' or i.name ~* 'wild')
    and not exists (select 1 from ws_sku_components c where c.parent_type = i.sku_type and c.target_id = i.sku_target_id)
    and (i.sku_type is null or i.sku_type = 'unmapped' or i.seller_sku ~* '(DOMW|SIDEFW)')
  group by i.platform, i.seller_sku, i.sku_type
  union all
  select 'whatsapp', x.e->>'sku', max(x.e->>'name'), count(*), sum(coalesce((x.e->>'qty')::numeric::int,0)),
    max(coalesce(o.paid_at, nullif(o.raw->>'createdAt','')::timestamptz)::date), 'SKU WhatsApp tidak dikenal'
  from wa_orders o cross join lateral jsonb_array_elements(case when jsonb_typeof(o.items) = 'array' then o.items else '[]' end) x(e)
  where (x.e->>'sku') ~* '(DOMW|SIDEFW)'
    and not exists (select 1 from ws_sku_components c where c.parent_sku = x.e->>'sku')
    and not exists (select 1 from sku_platform_mapping m where m.platform = 'whatsapp' and m.seller_sku = x.e->>'sku' and m.target_type is not null)
  group by x.e->>'sku'
  union all
  select m.channel, m.seller_sku, null, count(*), sum(m.qty), max(m.order_date), 'SKU upload tidak dikenal'
  from ws_manual_orders m where not exists (select 1 from ws_sku_components c where c.parent_sku = m.seller_sku)
  group by m.channel, m.seller_sku
$$;

-- ---------------------------------------------------------------- jadwal
-- Status WhatsApp + penjualan 45 hari terakhir dihitung ulang tiap 5 menit (berjalan di server, tidak bergantung browser).
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'wild-refresh';
    perform cron.schedule('wild-refresh', '*/5 * * * *',
      $c$select public.ws_refresh((now() at time zone 'Asia/Jakarta')::date - 45, (now() at time zone 'Asia/Jakarta')::date)$c$);
  end if;
end $$;

-- ---------------------------------------------------------------- hak akses
-- Supabase memberi anon/authenticated hak bawaan atas objek baru. Cabut semuanya: hanya service role (server) yang membaca/menulis.
-- Penting untuk fungsi security definer (ws_refresh, ws_capture_wa) dan view ws_sku_components (view berjalan dengan hak pemiliknya).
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

-- ---------------------------------------------------------------- isi awal
-- Status WhatsApp awal (resi yang sudah ada saat modul dipasang memakai tanggal pesanan sebagai perkiraan waktu kirim),
-- lalu penjualan sejak launching.
select public.ws_capture_wa(true);
select public.ws_refresh(date '2026-06-01', (now() at time zone 'Asia/Jakarta')::date);
