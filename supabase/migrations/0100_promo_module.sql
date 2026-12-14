-- Modul Promosi & Campaign (permintaan Ajay 14 Des 2026): kontrol promo per divisi + campaign dengan target.
-- Hanya membaca dari marketplace (promo_raw, via promo-sync) dan WhatsApp (wa_orders.campaign_name).
-- Tidak ada penulisan ke marketplace dari dashboard (keputusan Ajay: read-only dulu).

-- Campaign yang dipantau, diisi leader: periode, target, divisi, kata kunci promo & produk.
create table if not exists public.promo_plans (
  id bigint generated always as identity primary key,
  name text not null check (length(trim(name)) between 2 and 120),
  start_date date not null,
  end_date date not null,
  target_gmv numeric check (target_gmv is null or target_gmv >= 0),
  divisions text[] not null default '{}',
  promo_keywords text[] not null default '{}',
  product_keywords text[] not null default '{}',
  note text,
  active boolean not null default true,
  created_by text, created_at timestamptz not null default now(),
  updated_by text, updated_at timestamptz not null default now(),
  check (end_date >= start_date)
);
alter table public.promo_plans enable row level security;
revoke all on public.promo_plans from anon, authenticated;

-- Divisi pemilik promo marketplace, ditebak dari nama/tipe: promo live, affiliate/KOL, sisanya marketplace.
create or replace function public.promo_division(p_name text, p_detail text, p_is_live boolean)
returns text language sql immutable set search_path = public as $$
  select case
    when coalesce(p_is_live, false) or coalesce(p_detail, '') ilike '%live%' or coalesce(p_name, '') ~* '\mlive\M' then 'live'
    when coalesce(p_name, '') ~* '(\maff|affiliate|creator|\mkol\M)' then 'kol'
    else 'marketplace' end
$$;

-- Halaman Promosi: promo marketplace yang aktif di rentang tanggal + penjualan per promo WhatsApp.
create or replace function public.dash_promo(p_from date, p_to date, p_platform text default 'all')
returns jsonb language sql stable security definer set search_path = public as $$
  with rng as (
    select (p_from::timestamp at time zone 'Asia/Jakarta') a, ((p_to + 1)::timestamp at time zone 'Asia/Jakarta') b
  ),
  mp as (
    select c.platform, c.kind, c.promo_id, c.name, c.start_at, c.end_at, c.status, c.detail,
      promo_division(c.name, c.detail, c.is_live) division,
      case
        when upper(coalesce(c.status, '')) in ('DEACTIVATED', 'EXPIRED', 'ENDED', 'STOPPED') and c.end_at > now() then 'nonaktif'
        when c.end_at <= now() then 'selesai'
        when c.start_at > now() then 'akan datang'
        else 'berjalan' end state
    from promo_campaigns c, rng
    where c.start_at < rng.b and c.end_at >= rng.a
      and (p_platform = 'all' or (p_platform = 'tiktok_shop' and c.platform = 'tiktok') or c.platform = p_platform)
  ),
  wa as (
    select coalesce(nullif(trim(w.campaign_name), ''), nullif(trim(w.source_label), ''), '(tanpa promo)') name,
      count(*) orders, sum(w.total) total, sum(w.discount) discount, min(w.paid_at) first_at, max(w.paid_at) last_at
    from wa_orders w, rng
    where w.payment_status = 'PAID' and w.paid_at >= rng.a and w.paid_at < rng.b and p_platform in ('all', 'whatsapp')
    group by 1
  )
  select jsonb_build_object(
    'marketplace', coalesce((select jsonb_agg(to_jsonb(mp) order by mp.start_at desc) from mp), '[]'),
    'whatsapp', coalesce((select jsonb_agg(to_jsonb(wa) order by wa.total desc) from wa), '[]'),
    'synced_at', (select max(synced_at) from promo_raw)
  )
$$;

-- Progres campaign: penjualan dalam periode (semua produk, atau hanya produk yang cocok kata kunci),
-- penjualan WA yang memakai promo dengan kata kunci campaign, dan jumlah promo marketplace terkait.
create or replace function public.promo_plan_progress()
returns table(
  id bigint, name text, start_date date, end_date date, target_gmv numeric, divisions text[],
  promo_keywords text[], product_keywords text[], note text, active boolean, updated_by text, updated_at timestamptz,
  gmv numeric, gmv_tiktok numeric, gmv_shopee numeric, gmv_whatsapp numeric, orders bigint,
  wa_promo_gmv numeric, wa_promo_orders bigint, mp_promos int, days_total int, days_elapsed int
) language sql stable security definer set search_path = public as $$
  with t as (select (now() at time zone 'Asia/Jakarta')::date today),
  p as (
    select pl.*,
      array(select '%' || k || '%' from unnest(pl.product_keywords) k) pk,
      array(select '%' || k || '%' from unnest(pl.promo_keywords) k) prk,
      (pl.start_date::timestamp at time zone 'Asia/Jakarta') a, ((pl.end_date + 1)::timestamp at time zone 'Asia/Jakarta') b
    from promo_plans pl
  )
  select p.id, p.name, p.start_date, p.end_date, p.target_gmv, p.divisions, p.promo_keywords, p.product_keywords,
    p.note, p.active, p.updated_by, p.updated_at,
    coalesce(s.gmv, 0), coalesce(s.gmv_tiktok, 0), coalesce(s.gmv_shopee, 0), coalesce(s.gmv_whatsapp, 0), coalesce(s.orders, 0),
    coalesce(w.total, 0), coalesce(w.orders, 0), coalesce(m.n, 0),
    (p.end_date - p.start_date + 1), greatest(0, least(t.today, p.end_date) - p.start_date + 1)
  from p cross join t
  left join lateral (
    select sum(i.gmv - i.cancelled_qty * i.price) gmv,
      sum(i.gmv - i.cancelled_qty * i.price) filter (where i.platform = 'tiktok_shop') gmv_tiktok,
      sum(i.gmv - i.cancelled_qty * i.price) filter (where i.platform = 'shopee') gmv_shopee,
      sum(i.gmv - i.cancelled_qty * i.price) filter (where i.platform = 'whatsapp') gmv_whatsapp,
      count(distinct (i.platform, i.order_id)) orders
    from shop_order_items i
    join shop_orders o on o.platform = i.platform and o.order_id = i.order_id and o.status_group in ('paid', 'returned')
    where i.order_date between p.start_date and least(p.end_date, t.today)
      and (cardinality(p.pk) = 0 or i.name ilike any(p.pk) or i.seller_sku ilike any(p.pk))
  ) s on true
  left join lateral (
    select sum(x.total) total, count(*) orders from wa_orders x
    where cardinality(p.prk) > 0 and x.payment_status = 'PAID' and x.paid_at >= p.a and x.paid_at < p.b
      and (x.campaign_name ilike any(p.prk) or x.source_label ilike any(p.prk))
  ) w on true
  left join lateral (
    select count(*)::int n from promo_campaigns c
    where cardinality(p.prk) > 0 and c.name ilike any(p.prk) and c.start_at < p.b and c.end_at >= p.a
  ) m on true
  order by p.active desc, p.end_date desc, p.id desc
$$;

revoke all on function public.promo_division(text, text, boolean) from public, anon, authenticated;
revoke all on function public.dash_promo(date, date, text) from public, anon, authenticated;
revoke all on function public.promo_plan_progress() from public, anon, authenticated;

-- Akses modul: divisi yang menjalankan promo (Marketplace/Zahara, Live/Tommy & Karin, KOL, CRM/WA Commerce).
insert into public.division_modules (division, module)
select d, 'promo' from unnest(array['marketplace', 'live', 'kol', 'crm']) d
where exists (select 1 from public.divisions where key = d)
on conflict do nothing;
