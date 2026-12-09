-- Komisi CS: aturan omzet sesuai perhitungan Commission CRM (Business Control), kunci periode, dan pemeriksaan CS.
--   omzet = pesanan PAID dan COD, totalPayment − ongkir, bulan dari tanggal pesanan dibuat (WIB)
--   crm_locks     : salinan data saat periode dikunci; halaman memakai salinan ini, bukan data live
--   crm_cs_checks : pemeriksaan leader per CS per bulan (pelanggaran / komplain menggugurkan kelayakan)

create table if not exists public.crm_locks (
  month text primary key check (month ~ '^\d{4}-\d{2}$'),
  snapshot jsonb not null,
  locked_by text,
  locked_at timestamptz not null default now()
);

create table if not exists public.crm_cs_checks (
  month text not null check (month ~ '^\d{4}-\d{2}$'),
  user_id integer not null,
  pelanggaran boolean not null default false,
  komplain boolean not null default false,
  note text,
  updated_by text,
  updated_at timestamptz not null default now(),
  primary key (month, user_id)
);

alter table public.crm_locks enable row level security;
alter table public.crm_cs_checks enable row level security;
revoke all on public.crm_locks, public.crm_cs_checks from anon, authenticated;

-- Target Oktober final 450 jt; November dan Desember disamakan sampai ada target resmi
update public.crm_targets set target = 450000000, updated_by = 'keputusan 9 Des 2026', updated_at = now()
where month in ('2026-10', '2026-11', '2026-12');

create or replace function public.dash_crm_cs(p_month text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with b as (
    select (p_month || '-01')::date as d0,
           ((p_month || '-01')::date + interval '1 month')::date as d1,
           ((p_month || '-01')::date - interval '1 month')::date as dp
  ),
  w as (
    select (w.raw->'handledBy'->>'id')::int as user_id,
           coalesce(w.raw->'handledBy'->>'name', 'Tanpa CS') as name,
           (case when w.raw->>'createdAt' ~ '^\d+$' then to_timestamp((w.raw->>'createdAt')::bigint / 1000.0)
                 else (w.raw->>'createdAt')::timestamptz end at time zone 'Asia/Jakarta')::date as d,
           greatest(coalesce(w.total, 0) - coalesce(w.shipping_fee, 0), 0) as omzet,
           w.payment_method,
           w.customer_phone
    from wa_orders w
    where (w.payment_status = 'PAID' or w.payment_method = 'cod') and w.raw->>'createdAt' is not null
  ),
  o as (select w.* from w, b where w.d >= b.dp and w.d < b.d1),
  per_cs as (
    select o.user_id, max(o.name) as name,
           count(*) filter (where o.d >= b.d0) as orders,
           count(*) filter (where o.d >= b.d0 and o.payment_method = 'cod') as cod_orders,
           count(distinct o.customer_phone) filter (where o.d >= b.d0) as buyers,
           coalesce(sum(o.omzet) filter (where o.d >= b.d0), 0) as omzet,
           coalesce(sum(o.omzet) filter (where o.d < b.d0), 0) as omzet_prev
    from o, b
    group by o.user_id
  )
  select jsonb_build_object(
    'month', p_month,
    'orders', coalesce((select jsonb_agg(to_jsonb(per_cs)) from per_cs), '[]'::jsonb),
    'metrics', coalesce((select jsonb_agg(to_jsonb(m)) from crm_cs_metrics m where m.month = p_month), '[]'::jsonb),
    'team', (select to_jsonb(t) from crm_team_metrics t where t.month = p_month),
    'target', (select target from crm_targets where month = p_month),
    'checks', coalesce((select jsonb_agg(to_jsonb(c)) from crm_cs_checks c where c.month = p_month), '[]'::jsonb),
    'synced_at', (select max(fetched_at) from crm_cs_metrics where month = p_month)
  );
$$;

revoke all on function public.dash_crm_cs(text) from public, anon, authenticated;
