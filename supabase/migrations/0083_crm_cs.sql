-- Modul CRM › Komisi CS. Sumber: Public API Wacommerce.
--   wa_orders (sudah ada)            : omzet valid per CS = total − ongkir, pesanan PAID, bulan dari paid_at (WIB)
--   /metrics/cs-breakdown + outbound : poin, jumlah per tahap, dan outbound per CS per bulan  -> crm_cs_metrics
--   /metrics/closing + total-leads   : closing unik dan total lead kumulatif tim per bulan    -> crm_team_metrics
-- Target omzet tim per bulan diisi leader di modul (crm_targets).

create table if not exists public.crm_cs_metrics (
  month text not null check (month ~ '^\d{4}-\d{2}$'),
  user_id integer not null,
  name text,
  role text,
  counts jsonb,
  points jsonb,
  total_points integer,
  outbound integer,
  fetched_at timestamptz not null default now(),
  primary key (month, user_id)
);

create table if not exists public.crm_team_metrics (
  month text primary key check (month ~ '^\d{4}-\d{2}$'),
  closing integer,
  total_leads integer,
  outbound integer,
  conversations integer,
  weights jsonb,
  fetched_at timestamptz not null default now()
);

create table if not exists public.crm_targets (
  month text primary key check (month ~ '^\d{4}-\d{2}$'),
  target numeric not null check (target >= 0),
  updated_by text,
  updated_at timestamptz not null default now()
);

-- Nilai awal dari dashboard Team Dea (dbcscrm)
insert into public.crm_targets (month, target, updated_by) values
  ('2026-07', 100000000, 'awal'), ('2026-08', 280000000, 'awal'), ('2026-09', 300000000, 'awal'),
  ('2026-10', 280000000, 'awal'), ('2026-11', 500000000, 'awal'), ('2026-12', 500000000, 'awal')
on conflict (month) do nothing;

alter table public.crm_cs_metrics enable row level security;
alter table public.crm_team_metrics enable row level security;
alter table public.crm_targets enable row level security;
revoke all on public.crm_cs_metrics, public.crm_team_metrics, public.crm_targets from anon, authenticated;

-- Data satu bulan untuk perhitungan komisi CS: omzet per CS bulan ini dan bulan lalu, metrik, target.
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
  o as (
    select (w.raw->'handledBy'->>'id')::int as user_id,
           coalesce(w.raw->'handledBy'->>'name', 'Tanpa CS') as name,
           (w.paid_at at time zone 'Asia/Jakarta')::date as d,
           greatest(coalesce(w.total, 0) - coalesce(w.shipping_fee, 0), 0) as omzet,
           w.customer_phone
    from wa_orders w, b
    where w.payment_status = 'PAID' and w.paid_at is not null
      and (w.paid_at at time zone 'Asia/Jakarta')::date >= b.dp
      and (w.paid_at at time zone 'Asia/Jakarta')::date < b.d1
  ),
  per_cs as (
    select o.user_id, max(o.name) as name,
           count(*) filter (where o.d >= b.d0) as orders,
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
    'synced_at', (select max(fetched_at) from crm_cs_metrics where month = p_month)
  );
$$;

revoke all on function public.dash_crm_cs(text) from public, anon, authenticated;
