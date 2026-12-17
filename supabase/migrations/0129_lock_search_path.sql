-- Audit 17 Des (Tahap 3): kunci search_path pada fungsi yang belum punya (advisor function_search_path_mutable).
-- Tidak satu pun SECURITY DEFINER, jadi risikonya kecil; ini pengerasan.
-- Sengaja DILEWATI: to_num(text), parse_id_num(text), shop_status_group(text,text) — helper SQL yang dipanggil
-- per baris di view/normalize. SET pada fungsi SQL mematikan inlining Postgres, jadi query besar bisa melambat.
-- Ketiganya bukan SECURITY DEFINER dan tidak membaca tabel, jadi warning advisor untuk mereka aman diabaikan.
alter function public.ads_track() set search_path = public, pg_temp;
alter function public.live_sessions_shopee_fix() set search_path = public, pg_temp;
alter function public.live_sessions_track() set search_path = public, pg_temp;
alter function public.raw_block_change() set search_path = public, pg_temp;
alter function public.shop_orders_track() set search_path = public, pg_temp;
alter function public.ext_channel(text) set search_path = public, pg_temp;
alter function public.kol_source_group(text, text) set search_path = public, pg_temp;
alter function public.live_week_start(date) set search_path = public, pg_temp;
alter function public.permission_error_kind(text, integer, text, text) set search_path = public, pg_temp;
alter function public.ws_sv_text(jsonb) set search_path = public, pg_temp;
alter function public.ws_wa_status(text, boolean, text) set search_path = public, pg_temp;
