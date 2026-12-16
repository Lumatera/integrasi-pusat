-- Fitur tulis Shopee Video: upload → pilih cover → atur info (draf) → posting / hapus.
-- Alur resmi Shopee: v2.media.init_video_upload → upload_video_part → complete_video_upload →
-- get_video_upload_result (SUCCEEDED) → v2.video.get_cover_list → edit_video_info → post_video.
-- File dari browser ditaruh sementara di bucket privat `video-upload` (signed upload URL), lalu Edge Function
-- mengirimnya per bagian ke Shopee dan menghapus file setelah Shopee selesai memproses.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('video-upload', 'video-upload', false, 52428800, array['video/mp4', 'video/quicktime'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create table if not exists public.video_uploads (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid references public.admin_users(id) on delete set null,
  username text,
  connection_id uuid references public.marketplace_connections(id) on delete set null,
  video_upload_id text unique,
  storage_path text,
  file_name text not null,
  file_size bigint not null,
  duration int not null,
  part_size bigint,
  parts_total int,
  parts_done int not null default 0,
  -- uploading: file di bucket / dikirim per bagian · processing: Shopee transcode · ready: cover tersedia
  -- draft: info tersimpan (edit_video_info) · posted / scheduled · deleted · failed
  status text not null default 'uploading'
    check (status in ('uploading', 'processing', 'ready', 'draft', 'posted', 'scheduled', 'deleted', 'failed')),
  covers text[],
  video_url text,
  thumbnail_url text,
  caption text,
  cover_image_url text,
  items jsonb not null default '[]'::jsonb,
  allow_duet boolean not null default false,
  allow_stitch boolean not null default false,
  aigc_label boolean not null default false,
  scheduled_post_time timestamptz,
  post_id text,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists video_uploads_created_idx on public.video_uploads (created_at desc);

alter table public.video_uploads enable row level security;
revoke all on public.video_uploads from anon, authenticated;
