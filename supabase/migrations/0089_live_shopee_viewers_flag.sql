-- Audit 10 Des 2026 (P1, live Shopee):
-- 1) API Shopee tidak menyediakan "viewers" untuk sesi live; live_normalize mengisinya 0 (coalesce), sehingga CVR selalu
--    kosong dan analisis membaca "0 penonton". Trigger di bawah menyimpan viewers Shopee 0 sebagai NULL (tidak tersedia)
--    dan menghitung conversion_rate dari views bila viewers tidak ada.
-- 2) Sesi Shopee dengan views = 0 dan peak_viewers kosong = metrik sesi tidak tertarik (API hanya memberi metrik saat
--    siaran berlangsung), bukan sesi tanpa penjualan. Ditandai lewat kolom metrics_ok = false.
-- viewers semula NOT NULL; kosong (NULL) = tidak tersedia dari sumber
alter table public.live_sessions alter column viewers drop not null;

create or replace function public.live_sessions_shopee_fix()
returns trigger language plpgsql as $$
begin
  if new.platform = 'shopee' and new.source_table = 'shopee_live_sessions' then
    if coalesce(new.viewers, 0) = 0 then new.viewers := null; end if;
    if new.viewers is null then
      new.conversion_rate := case when coalesce(new.views, 0) > 0 then coalesce(new.orders, 0)::numeric / new.views end;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists live_sessions_shopee_fix on public.live_sessions;
create trigger live_sessions_shopee_fix before insert or update on public.live_sessions
  for each row execute function public.live_sessions_shopee_fix();

alter table public.live_sessions add column if not exists metrics_ok boolean
  generated always as (not (platform = 'shopee' and coalesce(views, 0) = 0 and peak_viewers is null)) stored;

-- Terapkan ke data yang sudah ada (trigger ikut berjalan)
update public.live_sessions set viewers = viewers where platform = 'shopee' and source_table = 'shopee_live_sessions';

-- Keamanan (temuan review 10 Des): view berikut berjalan dengan hak pemilik (bukan security_invoker) dan bisa dipilih
-- oleh anon/authenticated, sehingga melewati RLS tabel di bawahnya dan terbaca lewat API publik Supabase.
-- Dashboard & MCP memakai service role, jadi tidak terpengaruh.
alter view public.connection_permission_errors set (security_invoker = true);
alter view public.kol_crm_kols set (security_invoker = true);
alter view public.kol_crm_campaigns set (security_invoker = true);
alter view public.kol_crm_contents set (security_invoker = true);
alter view public.kol_crm_payments set (security_invoker = true);
alter view public.kol_crm_seedings set (security_invoker = true);
alter view public.kol_crm_social set (security_invoker = true);
revoke all on public.connection_permission_errors, public.kol_crm_kols, public.kol_crm_campaigns, public.kol_crm_contents,
  public.kol_crm_payments, public.kol_crm_seedings, public.kol_crm_social from anon, authenticated;
revoke all on function public.live_sessions_shopee_fix() from public, anon, authenticated;
