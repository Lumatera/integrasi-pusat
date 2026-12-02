-- Keuangan TikTok Shop (pindahan dari dashboard lama): settlement, penarikan, dan pesanan belum settle.
-- Settlement & penarikan dikumpulkan dari raw_api_responses (append-only) supaya riwayat tidak hilang saat halaman API berganti.
-- Pesanan belum settle: snapshot terbaru (affiliate_api_data tt.fin_unsettled). Ringkasan page_sums dari API adalah total
-- seluruh pesanan belum settle (nilainya sama di tiap halaman), jadi dibaca sekali, tidak dijumlahkan antarhalaman.

create table if not exists public.fin_tiktok_statements (
  statement_id text primary key,
  connection_id uuid not null,
  payment_time timestamptz,
  statement_time timestamptz,
  payment_date date,
  revenue numeric, fee numeric, adjustment numeric, shipping_cost numeric, net_sales numeric, settlement numeric,
  status text, currency text,
  normalized_at timestamptz not null default now()
);
create index if not exists fin_tiktok_statements_date on public.fin_tiktok_statements (payment_date);

create table if not exists public.fin_tiktok_withdrawals (
  withdrawal_id text primary key,
  connection_id uuid not null,
  create_time timestamptz,
  create_date date,
  amount numeric, status text, type text, currency text,
  normalized_at timestamptz not null default now()
);
create index if not exists fin_tiktok_withdrawals_date on public.fin_tiktok_withdrawals (create_date);

alter table public.fin_tiktok_statements enable row level security;
alter table public.fin_tiktok_withdrawals enable row level security;

create or replace function public.fin_normalize(p_since timestamptz default now() - interval '1 day')
returns jsonb language plpgsql security definer set search_path = public as $$
declare n1 int; n2 int;
begin
  insert into fin_tiktok_statements (statement_id, connection_id, payment_time, statement_time, payment_date, revenue, fee, adjustment,
    shipping_cost, net_sales, settlement, status, currency)
  select distinct on (s->>'id') s->>'id', r.connection_id,
    to_timestamp(nullif(s->>'payment_time', '')::bigint), to_timestamp(nullif(s->>'statement_time', '')::bigint),
    (to_timestamp(nullif(s->>'payment_time', '')::bigint) at time zone 'Asia/Jakarta')::date,
    to_num(s->>'revenue_amount'), to_num(s->>'fee_amount'), to_num(s->>'adjustment_amount'), to_num(s->>'shipping_cost_amount'),
    to_num(s->>'net_sales_amount'), to_num(s->>'settlement_amount'), s->>'payment_status', s->>'currency'
  from raw_api_responses r, jsonb_array_elements(coalesce(r.body->'data'->'statements', '[]')) s
  where r.platform = 'tiktok_shop' and r.endpoint = '/finance/202309/statements' and r.fetched_at >= p_since
    and r.connection_id is not null and s->>'id' is not null
  order by s->>'id', r.fetched_at desc
  on conflict (statement_id) do update set payment_time = excluded.payment_time, statement_time = excluded.statement_time,
    payment_date = excluded.payment_date, revenue = excluded.revenue, fee = excluded.fee, adjustment = excluded.adjustment,
    shipping_cost = excluded.shipping_cost, net_sales = excluded.net_sales, settlement = excluded.settlement,
    status = excluded.status, currency = excluded.currency, normalized_at = now()
  where (fin_tiktok_statements.settlement, fin_tiktok_statements.status) is distinct from (excluded.settlement, excluded.status);
  get diagnostics n1 = row_count;

  insert into fin_tiktok_withdrawals (withdrawal_id, connection_id, create_time, create_date, amount, status, type, currency)
  select distinct on (w->>'id') w->>'id', r.connection_id, to_timestamp(nullif(w->>'create_time', '')::bigint),
    (to_timestamp(nullif(w->>'create_time', '')::bigint) at time zone 'Asia/Jakarta')::date,
    to_num(w->>'amount'), w->>'status', w->>'type', w->>'currency'
  from raw_api_responses r, jsonb_array_elements(coalesce(r.body->'data'->'withdrawals', '[]')) w
  where r.platform = 'tiktok_shop' and r.endpoint = '/finance/202309/withdrawals' and r.fetched_at >= p_since
    and r.connection_id is not null and w->>'id' is not null
  order by w->>'id', r.fetched_at desc
  on conflict (withdrawal_id) do update set amount = excluded.amount, status = excluded.status, normalized_at = now()
  where (fin_tiktok_withdrawals.amount, fin_tiktok_withdrawals.status) is distinct from (excluded.amount, excluded.status);
  get diagnostics n2 = row_count;
  return jsonb_build_object('statements', n1, 'withdrawals', n2);
end $$;
revoke all on function public.fin_normalize(timestamptz) from public, anon, authenticated;

create or replace function public.dash_finance(p_from date, p_to date)
returns jsonb language sql stable security definer set search_path = public as $$
  with prm as (select p_from f, p_to t, p_from - (p_to - p_from + 1) pf, p_from - 1 pt),
  st as (select s.*, case when s.payment_date >= (select f from prm) then 'cur' else 'prev' end per
    from fin_tiktok_statements s, prm where s.payment_date between prm.pf and prm.t),
  wd as (select w.*, case when w.create_date >= (select f from prm) then 'cur' else 'prev' end per
    from fin_tiktok_withdrawals w, prm where w.create_date between prm.pf and prm.t),
  agg as (
    select p.per, (select count(*) from st where st.per = p.per) statements,
      (select sum(revenue) from st where st.per = p.per) revenue, (select sum(fee) from st where st.per = p.per) fee,
      (select sum(adjustment) from st where st.per = p.per) adjustment, (select sum(shipping_cost) from st where st.per = p.per) shipping_cost,
      (select sum(settlement) from st where st.per = p.per) settlement,
      (select count(*) from wd where wd.per = p.per and wd.status = 'SUCCESS') withdrawals,
      (select sum(amount) from wd where wd.per = p.per and wd.status = 'SUCCESS') withdrawn
    from (values ('cur'), ('prev')) p(per)
  ),
  us_pages as (select payload, fetched_at from affiliate_api_data where api = 'tt.fin_unsettled'),
  us_tx as (select distinct on (x->>'order_id') x from us_pages, jsonb_array_elements(coalesce(payload->'transactions', '[]')) x where x->>'order_id' is not null)
  select jsonb_build_object(
    'cur', (select to_jsonb(a) - 'per' from agg a where per = 'cur'),
    'prev', (select to_jsonb(a) - 'per' from agg a where per = 'prev'),
    'daily', (select coalesce(jsonb_agg(x order by x.date), '[]') from (
      select payment_date date, sum(revenue) revenue, sum(fee) fee, sum(settlement) settlement
      from st where per = 'cur' group by 1) x),
    'statements', (select coalesce(jsonb_agg(x), '[]') from (
      select statement_id, payment_time, revenue, fee, adjustment, shipping_cost, settlement, status
      from st where per = 'cur' order by payment_time desc limit 300) x),
    'withdrawals', (select coalesce(jsonb_agg(x), '[]') from (
      select withdrawal_id, create_time, amount, status from wd where per = 'cur' order by create_time desc limit 300) x),
    'unsettled', (select jsonb_build_object(
        'orders', (select to_num(payload->>'total_count') from us_pages order by fetched_at desc limit 1),
        'est_revenue', (select to_num(payload->'page_sums'->>'sum_est_revenue_amount') from us_pages order by fetched_at desc limit 1),
        'est_fee', (select to_num(payload->'page_sums'->>'sum_est_fee_amount') from us_pages order by fetched_at desc limit 1),
        'est_settlement', (select to_num(payload->'page_sums'->>'sum_est_settlement_amount') from us_pages order by fetched_at desc limit 1),
        'snapshot_at', (select max(fetched_at) from us_pages),
        'by_reason', (select coalesce(jsonb_agg(y order by y.orders desc), '[]') from (
          select coalesce(x->>'unsettled_reason', '-') reason, count(*) orders from us_tx group by 1) y),
        'sampled_orders', (select count(*) from us_tx))),
    'history_from', (select min(payment_date) from fin_tiktok_statements),
    'computed_at', (select max(normalized_at) from fin_tiktok_statements)
  )
$$;
revoke all on function public.dash_finance(date, date) from public, anon, authenticated;

-- Isi riwayat dari seluruh log mentah, lalu jadwalkan tiap 10 menit
select public.fin_normalize('2000-01-01');
select cron.schedule('fin-normalize', '3,13,23,33,43,53 * * * *', $$select public.fin_normalize(now() - interval '1 hour')$$);
