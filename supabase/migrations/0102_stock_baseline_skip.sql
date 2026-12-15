-- 0102: pemotongan stok dari pesanan tidak boleh menghitung ulang pesanan yang sudah
-- tercermin di angka stok yang diisi manual.
--
-- Kasus 14 Des 2026: SCNT-SIDE-30/50-BOX baru dibuat dan diisi dari sheet Master Stock
-- (angka per 17.01). Begitu pesanan 11–14 Des terpetakan ke SKU itu, sku_apply_order_stock()
-- memotong stok untuk semua pesanan sejak stock_cutoff_at global, sehingga 370 dan 556 unit
-- terpotong dua kali.
--
-- Aturan baru: per SKU, "baseline" = waktu terakhir stoknya diisi bukan oleh pesanan
-- (sku_stock_log.reason selain 'order' / 'order_cancel': manual, koreksi, csv, sheet_sync, ...).
-- Pesanan dengan created_at sebelum baseline dilewati: angka yang diisi dianggap stok "per saat
-- diisi", jadi sudah termasuk penjualan sebelumnya. Pesanan yang sudah tercatat di
-- sku_stock_movements tidak berubah (pencatatan tetap sekali per item), dan pembatalan hanya
-- mengembalikan stok bila pesanannya dulu memang memotong.

create index if not exists sku_stock_log_baseline_idx
  on public.sku_stock_log (sku_id, changed_at desc)
  where reason not in ('order', 'order_cancel');

create or replace function public.sku_apply_order_stock()
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare cutoff timestamptz; n_out int := 0; n_back int := 0; n_skip int := 0; rec record;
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
    ), baseline as (
      select sku_id, max(changed_at) as at
      from sku_stock_log
      where reason not in ('order', 'order_cancel')
      group by sku_id
    )
    select comp.*, b.at as baseline_at
    from comp
    join sku_single s on s.id = comp.sku_id and s.stock_tracked
    left join baseline b on b.sku_id = comp.sku_id
  loop
    if rec.status_group in ('paid','returned') then
      if rec.baseline_at is not null and rec.created_at < rec.baseline_at
         and not exists (select 1 from sku_stock_movements m where m.platform = rec.platform and m.order_id = rec.order_id
           and m.item_key = rec.item_key and m.sku_id = rec.sku_id) then
        n_skip := n_skip + 1;  -- sudah termasuk di angka stok yang diisi manual
        continue;
      end if;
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
  return jsonb_build_object('deducted', n_out, 'restored', n_back, 'skipped_before_baseline', n_skip, 'cutoff', cutoff);
end $function$;

revoke execute on function public.sku_apply_order_stock() from public, anon, authenticated;
