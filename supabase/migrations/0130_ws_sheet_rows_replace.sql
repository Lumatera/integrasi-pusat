-- Audit 17 Des (Tahap 3): ganti baris satu sumber Wild Sheets secara atomik.
-- Sebelumnya Edge Function menghapus lalu menyisipkan per 500 baris; gagal di tengah = sumber kosong/setengah.
-- p_rows: [{ "row_no": int, "cells": jsonb }, ...]
create or replace function public.ws_sheet_rows_replace(p_source text, p_rows jsonb)
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare n integer;
begin
  if p_source is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception 'ws_sheet_rows_replace: sumber atau baris kosong';
  end if;
  delete from ws_sheet_rows where source = p_source;
  insert into ws_sheet_rows (source, row_no, cells)
  select p_source, (r->>'row_no')::int, r->'cells' from jsonb_array_elements(p_rows) r;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.ws_sheet_rows_replace(text, jsonb) from public, anon, authenticated;
