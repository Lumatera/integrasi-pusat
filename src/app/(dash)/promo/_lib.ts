// Label bersama modul Promosi & Campaign.
export const DIVISI: Record<string, string> = { marketplace: 'Marketplace', live: 'Live', kol: 'KOL & Affiliate', crm: 'CRM / WA Commerce' };
export const divisiLabel = (k: string) => DIVISI[k] ?? k;

export const KIND: Record<string, string> = {
  discount: 'Diskon', voucher: 'Voucher', flash_sale: 'Flash sale', bundle: 'Bundle', add_on: 'Add-on', activity: 'Promosi toko', coupon: 'Kupon',
};

// promo_raw memakai 'tiktok'; tabel & filter lain memakai 'tiktok_shop'
export const mpPlatform = (p: string) => (p === 'tiktok' ? 'tiktok_shop' : p);
