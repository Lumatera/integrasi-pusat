-- Tambah jenis marketplace TikTok Ads (TikTok for Business), terpisah dari TikTok Shop.
-- Koneksi TikTok Ads yang sebelumnya dibuat sebagai 'tiktok' dipindahkan ke 'tiktok_ads'.

alter table public.marketplace_connections drop constraint if exists marketplace_connections_marketplace_check;
alter table public.marketplace_connections add constraint marketplace_connections_marketplace_check
  check (marketplace = any (array['shopee'::text, 'tiktok'::text, 'tiktok_ads'::text, 'tokopedia'::text, 'lazada'::text, 'blibli'::text, 'wacommerce'::text]));

update public.marketplace_connections set marketplace = 'tiktok_ads'
 where marketplace = 'tiktok' and label = 'tiktok_ads' and shop_cipher is null;
