-- Agregasi pesanan langsung di database (dipakai ringkasan dashboard & overview).
-- Mengembalikan jumlah dan total per hari (WIB), status, dan mata uang, sehingga tidak perlu membaca seluruh baris.

create or replace function public.agg_orders(p_table text, p_date_col text, p_conn uuid, p_from timestamptz, p_to timestamptz)
returns table(day date, status text, currency text, n bigint, amount numeric)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if p_table not in ('shopee_orders', 'tiktok_orders', 'wa_orders') then
    raise exception 'tabel tidak diizinkan';
  end if;
  if p_date_col not in ('create_time', 'paid_at') then
    raise exception 'kolom tanggal tidak diizinkan';
  end if;
  return query execute format(
    'select (t.%1$I at time zone ''Asia/Jakarta'')::date, t.status, coalesce(t.currency, ''IDR''), count(*), coalesce(sum(t.total), 0)
       from public.%2$I t
      where ($1 is null or t.connection_id = $1)
        and t.%1$I >= $2 and t.%1$I <= $3
      group by 1, 2, 3',
    p_date_col, p_table)
  using p_conn, p_from, p_to;
end;
$$;

revoke all on function public.agg_orders(text, text, uuid, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.agg_orders(text, text, uuid, timestamptz, timestamptz) to service_role;
