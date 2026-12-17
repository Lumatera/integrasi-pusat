-- 0123–0125 hanya revoke dari anon/authenticated; fungsi baru di Postgres juga
-- di-grant EXECUTE ke PUBLIC, jadi anon tetap bisa memanggil lewat PostgREST.
-- Samakan dengan pola RPC dashboard lain: hanya service role.
revoke all on function public.report_final_sale(date) from public, anon, authenticated;
revoke all on function public.ads_campaign_detail(text, text, text) from public, anon, authenticated;
revoke all on function public.promo_detail(text, text, text) from public, anon, authenticated;
