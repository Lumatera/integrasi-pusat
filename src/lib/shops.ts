import type { ShopOption } from '@/components/filter-bar';

// Toko = koneksi API toko (bukan koneksi Ads/Affiliate/Live yang memakai toko yang sama)
const SHOP_LABELS: Record<string, { platform: string; name: string }> = {
  shopee_shop: { platform: 'shopee', name: 'Shopee' },
  tiktok_shop: { platform: 'tiktok_shop', name: 'TikTok Shop' },
  whatsapp_shop: { platform: 'whatsapp', name: 'WhatsApp' },
};

export function shopOptions(rows: { id: string; label: string; shop_id: string | null }[]): ShopOption[] {
  return rows
    .filter((c) => SHOP_LABELS[c.label])
    .map((c) => ({ id: c.id, platform: SHOP_LABELS[c.label].platform, label: `${SHOP_LABELS[c.label].name}${c.shop_id ? ` · ${c.shop_id}` : ''}` }));
}
