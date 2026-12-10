-- Server MCP Pusat Integrasi: daftar kolom untuk tabel yang diizinkan (daftar izin dijaga di server Next.js /api/mcp).
-- Hanya membaca information_schema untuk nama tabel yang diminta; tidak membaca isi tabel.
create or replace function public.mcp_table_columns(p_tables text[])
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_object_agg(t, cols), '{}'::jsonb)
  from (
    select c.table_name as t, jsonb_agg(jsonb_build_object('kolom', c.column_name, 'tipe', c.data_type) order by c.ordinal_position) as cols
    from information_schema.columns c
    where c.table_schema = 'public' and c.table_name = any(p_tables)
    group by c.table_name
  ) x;
$$;
revoke all on function public.mcp_table_columns(text[]) from public, anon, authenticated;
