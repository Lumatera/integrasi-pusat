-- Overview: spend & omzet iklan untuk WhatsApp dari iklan Meta Click-to-WhatsApp (CTWA).
--   spend  = meta_ads_daily untuk akun di ops_settings 'meta_wa_accounts' (default akun 9850, anggaran CTWA Tri)
--            akun Meta lain (mis. …0272, iklan katalog ke marketplace) TIDAK dihitung ke WhatsApp
--   omzet  = GMV pesanan WA lunas/retur yang sumbernya "Meta CTWA — …" (sama dengan Ringkasan CRM & KPI Tri)
insert into ops_settings (key, value) values ('meta_wa_accounts', '["1144595162769850"]'::jsonb)
on conflict (key) do nothing;

do $$
declare d text := pg_get_functiondef('public.mart_refresh_overview(date,date)'::regprocedure); n text;
begin
  n := replace(d, $q$  ), live as ($q$, $q$  ), wa_ads as (
    select m.stat_date date, sum(m.spend) spend from meta_ads_daily m
    where m.stat_date between p_from and p_to and m.currency = 'IDR'
      and m.account_id in (select jsonb_array_elements_text(coalesce((select value from ops_settings where key = 'meta_wa_accounts'), '[]'::jsonb)))
    group by 1
  ), wa_rev as (
    select order_date date, sum(gmv) rev from shop_orders
    where platform = 'whatsapp' and order_date between p_from and p_to and status_group in ('paid','returned') and channel ilike 'meta ctwa%'
    group by 1
  ), live as ($q$);
  n := replace(n, $q$coalesce(case when d.platform = 'tiktok_shop' then coalesce(ads_c.c_spend, ads_c.a_spend) else coalesce(ads_c.a_spend, ads_c.c_spend) end, 0)$q$,
    $q$coalesce(case when d.platform = 'tiktok_shop' then coalesce(ads_c.c_spend, ads_c.a_spend) else coalesce(ads_c.a_spend, ads_c.c_spend) end, case when d.platform = 'whatsapp' then wa_ads.spend end, 0)$q$);
  n := replace(n, $q$coalesce(case when d.platform = 'tiktok_shop' then coalesce(ads_c.c_rev, ads_c.a_rev) else coalesce(ads_c.a_rev, ads_c.c_rev) end, 0)$q$,
    $q$coalesce(case when d.platform = 'tiktok_shop' then coalesce(ads_c.c_rev, ads_c.a_rev) else coalesce(ads_c.a_rev, ads_c.c_rev) end, case when d.platform = 'whatsapp' then wa_rev.rev end, 0)$q$);
  n := replace(n, $q$  left join live on live.date = d.date$q$, $q$  left join wa_ads on wa_ads.date = d.date
  left join wa_rev on wa_rev.date = d.date
  left join live on live.date = d.date$q$);
  if n !~ 'wa_ads.spend' or n !~ 'wa_rev.rev' or n !~ 'left join wa_rev' or n !~ 'wa_rev as' then raise exception 'pola mart_refresh_overview tidak ditemukan'; end if;
  execute n;
end $$;

-- Hitung ulang sejak data Meta tersedia
select mart_refresh_overview('2026-09-01', (now() at time zone 'Asia/Jakarta')::date);
