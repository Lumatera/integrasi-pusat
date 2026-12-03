-- Sesi Shopee Live yang sudah selesai (status 2) tidak perlu dipanggil ulang tiap 5 menit.
alter table public.shopee_live_watch add column if not exists finished_at timestamptz;
update public.shopee_live_watch w set finished_at = coalesce(s.end_time, now())
from public.shopee_live_sessions s
where s.connection_id = w.connection_id and s.session_id = w.session_id and s.status = 2 and w.finished_at is null;
