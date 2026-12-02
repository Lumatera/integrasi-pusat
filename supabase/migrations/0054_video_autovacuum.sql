-- video_metrics_daily terus di-upsert sinkron: vacuum lebih sering supaya index-only scan tidak membaca ulang baris (heap fetch).
alter table public.video_metrics_daily set (autovacuum_vacuum_scale_factor = 0.01, autovacuum_analyze_scale_factor = 0.02, autovacuum_vacuum_insert_scale_factor = 0.01);
alter table public.kol_affiliate_orders set (autovacuum_vacuum_scale_factor = 0.02, autovacuum_vacuum_insert_scale_factor = 0.02);
