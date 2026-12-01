-- Data WhatsApp Commerce (Wacommerce) yang ditarik dari Public API.
-- Satu baris per pesanan dan per chat, per koneksi. Kolom utama diambil dari field respons; raw menyimpan respons asli.

create table if not exists public.wa_orders (
  connection_id uuid not null references public.marketplace_connections(id) on delete cascade,
  order_id text not null,
  billing_type text,
  status text,
  payment_status text,
  payment_method text,
  customer_name text,
  customer_phone text,
  subtotal numeric,
  shipping_fee numeric,
  discount numeric,
  total numeric,
  currency text not null default 'IDR',
  shipping_provider text,
  shipping_service text,
  tracking_number text,
  source text,
  source_label text,
  campaign_name text,
  paid_at timestamptz,
  items jsonb,
  raw jsonb,
  fetched_at timestamptz not null default now(),
  primary key (connection_id, order_id)
);
create index if not exists wa_orders_paid_idx on public.wa_orders (connection_id, paid_at desc);

create table if not exists public.wa_chats (
  connection_id uuid not null references public.marketplace_connections(id) on delete cascade,
  wa_id text not null,
  name text,
  status text,
  msg_count integer,
  unread_count integer,
  updated_at timestamptz,
  raw jsonb,
  fetched_at timestamptz not null default now(),
  primary key (connection_id, wa_id)
);
create index if not exists wa_chats_updated_idx on public.wa_chats (connection_id, updated_at desc);

-- Hanya service role (Edge Function) yang akses, sama seperti tabel lain.
alter table public.wa_orders enable row level security;
alter table public.wa_chats enable row level security;
