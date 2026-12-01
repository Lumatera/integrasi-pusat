-- Modul SKU & Bundling: penerapan import CSV (atomik), stok bundling, mapping SKU marketplace, pengurangan stok dari order.
-- Tidak ada penghapusan data: komponen yang tidak lagi ada di CSV ditandai active = false.

alter table public.sku_single add column if not exists stock_tracked boolean not null default false;
alter table public.sku_bundle_component add column if not exists active boolean not null default true;

-- Stok tersedia = stok - dialokasikan. Bundling: HPP = sum(HPP komponen x qty); stok = min(stok tersedia komponen / qty), dibulatkan ke bawah,
-- hanya dari komponen yang stoknya dilacak.
create or replace view public.sku_bundle_view as
select b.id, b.bundle_code, b.name, b.brand, b.category, b.unit, b.status, b.price, b.updated_at,
  coalesce(sum(s.hpp * c.qty), 0) as hpp,
  min(floor(greatest(s.stock - s.allocated, 0)::numeric / c.qty)) filter (where s.stock_tracked) as stock,
  count(*) filter (where not s.stock_tracked) as untracked_components,
  bool_or(s.sku_code in ('POUCH-ADD-ON','MERCH-POUCH-BC','MERCH-ECO-POUCH','TAS-FOCKSCO','STIKERPACK','STIKERPACK-RESIN')) as hpp_estimated,
  jsonb_agg(jsonb_build_object('sku_code', s.sku_code, 'name', s.name, 'qty', c.qty, 'hpp', s.hpp,
    'available', s.stock - s.allocated, 'tracked', s.stock_tracked) order by s.sku_code) as components
from public.sku_bundle b
left join public.sku_bundle_component c on c.bundle_id = b.id and c.active
left join public.sku_single s on s.id = c.sku_id
group by b.id;
alter view public.sku_bundle_view set (security_invoker = true);

create or replace function public.sku_apply_import(p_kind text, p_filename text, p_content text, p_rows jsonb, p_warnings jsonb default '[]')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  run_id bigint; imp_id bigint; n int := 0; r jsonb; bid bigint; old_row sku_single%rowtype; changed int := 0;
begin
  if p_kind not in ('single','hpp','stock','bundle') then raise exception 'jenis import tidak dikenal: %', p_kind; end if;
  insert into ops_sync_runs (source, module, job, mode) values ('csv', 'sku', 'import:' || p_kind, 'incremental') returning id into run_id;
  insert into raw_csv_imports (module, filename, content, rows_total, status, warnings, sync_run_id)
  values ('sku:' || p_kind, p_filename, p_content, jsonb_array_length(p_rows), 'accepted', p_warnings, run_id) returning id into imp_id;

  if p_kind = 'single' then
    for r in select * from jsonb_array_elements(p_rows) loop
      insert into sku_single (sku_code, name, brand, category, unit, barcode, status, source)
      values (r->>'sku_code', r->>'name', r->>'brand', r->>'category', r->>'unit', nullif(r->>'barcode',''), coalesce(r->>'status','AKTIF'), 'csv')
      on conflict (sku_code) do update set name = excluded.name, brand = excluded.brand, category = excluded.category,
        unit = excluded.unit, barcode = excluded.barcode, status = excluded.status, updated_at = now();
      n := n + 1;
    end loop;

  elsif p_kind = 'hpp' then
    for r in select * from jsonb_array_elements(p_rows) loop
      if coalesce((r->>'create')::boolean, false) then
        insert into sku_single (sku_code, name, brand, category, unit, status, source)
        values (r->>'sku_code', r->>'name', r->>'brand', r->>'category', coalesce(r->>'unit','PCS'), 'AKTIF', 'csv')
        on conflict (sku_code) do nothing;
      end if;
      select * into old_row from sku_single where sku_code = r->>'sku_code';
      if found then
        if old_row.hpp is distinct from (r->>'hpp')::numeric then
          insert into sku_price_log (target_type, target_id, old_price, new_price) values ('single_hpp', old_row.id, old_row.hpp, (r->>'hpp')::numeric);
          update sku_single set hpp = (r->>'hpp')::numeric, updated_at = now() where id = old_row.id;
          changed := changed + 1;
        end if;
        n := n + 1;
      end if;
    end loop;

  elsif p_kind = 'stock' then
    for r in select * from jsonb_array_elements(p_rows) loop
      select * into old_row from sku_single where sku_code = r->>'sku_code';
      if found then
        if old_row.stock is distinct from (r->>'stock')::int then
          insert into sku_stock_log (sku_id, old_qty, new_qty, reason, ref) values (old_row.id, old_row.stock, (r->>'stock')::int, 'csv', 'import ' || imp_id);
          changed := changed + 1;
        end if;
        update sku_single set stock = (r->>'stock')::int, allocated = coalesce((r->>'allocated')::int, 0), stock_tracked = true, updated_at = now()
        where id = old_row.id;
        n := n + 1;
      end if;
    end loop;
    -- SKU yang tidak ada di file stok: stok 0, tidak dilacak
    insert into sku_stock_log (sku_id, old_qty, new_qty, reason, ref)
    select id, stock, 0, 'csv', 'import ' || imp_id || ' (tidak ada di file stok)' from sku_single
    where sku_code not in (select x->>'sku_code' from jsonb_array_elements(p_rows) x) and stock <> 0;
    update sku_single set stock = 0, allocated = 0, stock_tracked = false, updated_at = now()
    where sku_code not in (select x->>'sku_code' from jsonb_array_elements(p_rows) x) and (stock <> 0 or allocated <> 0 or stock_tracked);
    -- Titik cutoff: pengurangan stok dari order hanya untuk order setelah import stok ini
    insert into ops_settings (key, value) values ('stock_cutoff_at', to_jsonb(now())) on conflict (key) do update set value = excluded.value, updated_at = now();

  elsif p_kind = 'bundle' then
    for r in select * from jsonb_array_elements(p_rows) loop
      insert into sku_bundle (bundle_code, name, brand, category, unit, status, source)
      values (r->>'bundle_code', r->>'name', nullif(r->>'brand',''), nullif(r->>'category',''), coalesce(nullif(r->>'unit',''),'PACK'), coalesce(nullif(r->>'status',''),'AKTIF'), 'csv')
      on conflict (bundle_code) do update set name = excluded.name, brand = excluded.brand, category = excluded.category,
        unit = excluded.unit, status = excluded.status, updated_at = now()
      returning id into bid;
      update sku_bundle_component set active = false
      where bundle_id = bid and sku_id not in (
        select s.id from jsonb_array_elements(r->'components') c join sku_single s on s.sku_code = c->>'sku_code');
      insert into sku_bundle_component (bundle_id, sku_id, qty, active)
      select bid, s.id, (c->>'qty')::int, true from jsonb_array_elements(r->'components') c join sku_single s on s.sku_code = c->>'sku_code'
      on conflict (bundle_id, sku_id) do update set qty = excluded.qty, active = true;
      n := n + 1;
    end loop;
  end if;

  update ops_sync_runs set finished_at = now(), status = 'success', rows_ok = n,
    details = jsonb_build_object('import_id', imp_id, 'changed', changed, 'warnings', jsonb_array_length(p_warnings)) where id = run_id;
  insert into ops_action_log (action, source, details) values ('sku_import:' || p_kind, 'manual', jsonb_build_object('import_id', imp_id, 'rows', n, 'file', p_filename));
  return jsonb_build_object('import_id', imp_id, 'run_id', run_id, 'rows', n, 'changed', changed);
end $$;

-- Edit dari dashboard: stok, harga, HPP. Semua tercatat di log.
create or replace function public.sku_set_stock(p_sku_id bigint, p_stock int, p_reason text default 'manual', p_ref text default null)
returns void language plpgsql security definer set search_path = public as $$
declare old_qty int;
begin
  if p_stock < 0 then raise exception 'stok tidak boleh negatif'; end if;
  select stock into old_qty from sku_single where id = p_sku_id for update;
  if not found then raise exception 'SKU tidak ditemukan'; end if;
  if old_qty is distinct from p_stock then
    insert into sku_stock_log (sku_id, old_qty, new_qty, reason, ref) values (p_sku_id, old_qty, p_stock, p_reason, p_ref);
    update sku_single set stock = p_stock, stock_tracked = true, updated_at = now() where id = p_sku_id;
  end if;
end $$;

create or replace function public.sku_set_price(p_type text, p_id bigint, p_price numeric)
returns void language plpgsql security definer set search_path = public as $$
declare old_price numeric;
begin
  if p_price is not null and p_price < 0 then raise exception 'harga tidak boleh negatif'; end if;
  if p_type = 'single' then
    select price into old_price from sku_single where id = p_id for update;
    if not found then raise exception 'SKU tidak ditemukan'; end if;
    update sku_single set price = p_price, updated_at = now() where id = p_id;
  elsif p_type = 'bundle' then
    select price into old_price from sku_bundle where id = p_id for update;
    if not found then raise exception 'bundling tidak ditemukan'; end if;
    update sku_bundle set price = p_price, updated_at = now() where id = p_id;
  else raise exception 'tipe harus single atau bundle'; end if;
  if old_price is distinct from p_price then
    insert into sku_price_log (target_type, target_id, old_price, new_price) values (p_type, p_id, old_price, p_price);
  end if;
end $$;

create or replace function public.sku_set_hpp(p_sku_id bigint, p_hpp numeric)
returns void language plpgsql security definer set search_path = public as $$
declare old_hpp numeric;
begin
  if p_hpp < 0 then raise exception 'HPP tidak boleh negatif'; end if;
  select hpp into old_hpp from sku_single where id = p_sku_id for update;
  if not found then raise exception 'SKU tidak ditemukan'; end if;
  if old_hpp is distinct from p_hpp then
    insert into sku_price_log (target_type, target_id, old_price, new_price) values ('single_hpp', p_sku_id, old_hpp, p_hpp);
    update sku_single set hpp = p_hpp, updated_at = now() where id = p_sku_id;
  end if;
end $$;

-- Daftar SKU marketplace (dari item order) beserta status mapping
create or replace view public.sku_marketplace_skus as
select i.platform, coalesce(i.platform_sku_id, i.seller_sku) as platform_sku_id, max(i.seller_sku) as seller_sku,
  max(i.name) as name, max(i.variation) as variation, count(*) as order_items, sum(i.qty) as units, max(i.order_date) as last_order_date,
  m.target_type, m.target_id, m.source as mapping_source
from public.shop_order_items i
left join public.sku_platform_mapping m on m.platform = i.platform and m.platform_sku_id = coalesce(i.platform_sku_id, i.seller_sku)
where coalesce(i.platform_sku_id, i.seller_sku) is not null
group by i.platform, coalesce(i.platform_sku_id, i.seller_sku), m.target_type, m.target_id, m.source;
alter view public.sku_marketplace_skus set (security_invoker = true);

-- Mapping otomatis: SKU ID marketplace yang seller SKU-nya sama persis dengan kode SKU tunggal / bundling.
-- Mapping manual tidak ditimpa.
create or replace function public.sku_auto_map()
returns jsonb language plpgsql security definer set search_path = public as $$
declare n int;
begin
  with src as (
    select distinct on (i.platform, coalesce(i.platform_sku_id, i.seller_sku))
      i.platform, coalesce(i.platform_sku_id, i.seller_sku) as psid, i.seller_sku
    from shop_order_items i
    where i.seller_sku is not null and coalesce(i.platform_sku_id, i.seller_sku) is not null
    order by i.platform, coalesce(i.platform_sku_id, i.seller_sku), i.order_date desc nulls last
  ), cand as (
    select src.platform, src.psid, src.seller_sku,
      case when s.id is not null then 'single' when b.id is not null then 'bundle' end as ttype,
      coalesce(s.id, b.id) as tid
    from src
    left join sku_single s on upper(s.sku_code) = upper(trim(src.seller_sku))
    left join sku_bundle b on upper(b.bundle_code) = upper(trim(src.seller_sku))
  )
  insert into sku_platform_mapping (platform, platform_sku_id, seller_sku, target_type, target_id, source)
  select platform, psid, seller_sku, ttype, tid, 'auto' from cand where tid is not null
  on conflict (platform, platform_sku_id) do update set seller_sku = excluded.seller_sku, target_type = excluded.target_type,
    target_id = excluded.target_id, updated_at = now()
  where sku_platform_mapping.source = 'auto';
  get diagnostics n = row_count;
  return jsonb_build_object('mapped', n);
end $$;

-- Terapkan mapping + HPP ke item dan order dalam rentang tanggal (dipakai setelah mapping/HPP berubah dan oleh job harian)
create or replace function public.shop_apply_mapping(p_from date, p_to date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare n_items int; n_orders int;
begin
  update shop_order_items i set sku_type = x.ttype, sku_target_id = x.tid
  from (
    select i2.platform, i2.order_id, i2.item_key, coalesce(m.target_type, 'unmapped') ttype, m.target_id tid
    from shop_order_items i2
    left join sku_platform_mapping m on m.platform = i2.platform and m.platform_sku_id = coalesce(i2.platform_sku_id, i2.seller_sku)
    where i2.order_date between p_from and p_to
  ) x
  where i.platform = x.platform and i.order_id = x.order_id and i.item_key = x.item_key
    and (i.sku_type is distinct from x.ttype or i.sku_target_id is distinct from x.tid);
  get diagnostics n_items = row_count;

  update shop_orders o set hpp = x.hpp
  from (
    select i.platform, i.order_id,
      case when bool_and(i.sku_type in ('single','bundle')) then
        sum(i.qty * coalesce(case when i.sku_type = 'single' then s.hpp else bv.hpp end, 0)) end as hpp
    from shop_order_items i
    left join sku_single s on i.sku_type = 'single' and s.id = i.sku_target_id
    left join sku_bundle_view bv on i.sku_type = 'bundle' and bv.id = i.sku_target_id
    where i.order_date between p_from and p_to
    group by i.platform, i.order_id
  ) x
  where o.platform = x.platform and o.order_id = x.order_id and o.hpp is distinct from x.hpp;
  get diagnostics n_orders = row_count;
  return jsonb_build_object('items', n_items, 'orders', n_orders);
end $$;

-- Pengurangan stok dari order (idempoten per platform + order_id + item). Hanya order setelah cutoff stok.
-- Order dibayar → stok berkurang. Order batal setelah dikurangi → stok dikembalikan (baris ':cancel').
-- Tidak ada push ke marketplace.
create or replace function public.sku_apply_order_stock()
returns jsonb language plpgsql security definer set search_path = public as $$
declare cutoff timestamptz; n_out int := 0; n_back int := 0; rec record;
begin
  select (value #>> '{}')::timestamptz into cutoff from ops_settings where key = 'stock_cutoff_at';
  if cutoff is null then return jsonb_build_object('skipped', 'stok awal belum diimport'); end if;

  for rec in
    with comp as (
      select i.platform, i.order_id, i.item_key, o.created_at, o.status_group, i.qty as qty, i.sku_target_id as sku_id
      from shop_order_items i join shop_orders o on o.platform = i.platform and o.order_id = i.order_id
      where o.created_at >= cutoff and i.sku_type = 'single'
      union all
      select i.platform, i.order_id, i.item_key, o.created_at, o.status_group, i.qty * c.qty, c.sku_id
      from shop_order_items i join shop_orders o on o.platform = i.platform and o.order_id = i.order_id
      join sku_bundle_component c on c.bundle_id = i.sku_target_id and c.active
      where o.created_at >= cutoff and i.sku_type = 'bundle'
    )
    select comp.* from comp join sku_single s on s.id = comp.sku_id and s.stock_tracked
  loop
    if rec.status_group in ('paid','returned') then
      insert into sku_stock_movements (platform, order_id, item_key, sku_id, qty, order_time)
      values (rec.platform, rec.order_id, rec.item_key, rec.sku_id, rec.qty, rec.created_at) on conflict do nothing;
      if found then
        perform sku_set_stock(rec.sku_id, greatest((select stock from sku_single where id = rec.sku_id) - rec.qty, 0), 'order', rec.platform || ':' || rec.order_id);
        n_out := n_out + 1;
      end if;
    elsif rec.status_group = 'cancelled' and exists (select 1 from sku_stock_movements m where m.platform = rec.platform and m.order_id = rec.order_id
        and m.item_key = rec.item_key and m.sku_id = rec.sku_id) then
      insert into sku_stock_movements (platform, order_id, item_key, sku_id, qty, order_time)
      values (rec.platform, rec.order_id, rec.item_key || ':cancel', rec.sku_id, -rec.qty, rec.created_at) on conflict do nothing;
      if found then
        perform sku_set_stock(rec.sku_id, (select stock from sku_single where id = rec.sku_id) + rec.qty, 'order_cancel', rec.platform || ':' || rec.order_id);
        n_back := n_back + 1;
      end if;
    end if;
  end loop;
  return jsonb_build_object('deducted', n_out, 'restored', n_back, 'cutoff', cutoff);
end $$;

revoke all on function public.sku_apply_import(text, text, text, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.sku_set_stock(bigint, int, text, text) from public, anon, authenticated;
revoke all on function public.sku_set_price(text, bigint, numeric) from public, anon, authenticated;
revoke all on function public.sku_set_hpp(bigint, numeric) from public, anon, authenticated;
revoke all on function public.sku_auto_map() from public, anon, authenticated;
revoke all on function public.shop_apply_mapping(date, date) from public, anon, authenticated;
revoke all on function public.sku_apply_order_stock() from public, anon, authenticated;
