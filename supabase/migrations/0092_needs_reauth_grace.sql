-- Peringatan needs_reauth: jangan bunyi hanya karena access token Shopee (berlaku 4 jam) lewat masa berlaku.
-- Token di-refresh otomatis (edge function, ±30 menit sebelum habis; refresh token berlaku 30 hari).
-- Bunyi bila: koneksi tidak aktif, token sudah lewat >2 jam (refresh berulang gagal), atau error terakhir menandakan token ditolak.
-- Hanya mengganti kondisi WHERE needs_reauth di alerts_candidates(date); sisa fungsi tidak berubah.
do $mig$
declare def text; old text := 'from marketplace_connections c where c.status <> ''aktif'' or (c.token_expires_at is not null and c.token_expires_at < now());';
  new text := 'from marketplace_connections c where c.status <> ''aktif'' or (c.token_expires_at is not null and c.token_expires_at < now() - interval ''2 hours'')
    or c.last_error ilike any (array[''%refresh token%'', ''%refresh:%'', ''%invalid_acc%ss_token%'', ''%otorisasi ulang%'']);';
begin
  def := pg_get_functiondef('public.alerts_candidates(date)'::regprocedure);
  if position(old in def) = 0 then
    if position('interval ''2 hours''' in def) > 0 then return; end if; -- sudah diterapkan
    raise exception 'Kondisi needs_reauth lama tidak ditemukan di alerts_candidates';
  end if;
  execute replace(def, old, new);
end $mig$;
