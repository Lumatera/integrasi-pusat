// Format angka Indonesia. Semua nilai uang dalam IDR.
const idr0 = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 });
const idr1 = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 });
const idr2 = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 });

export const num = (v: unknown): number => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
};

export function rp(v: unknown, compact = false): string {
  const n = num(v);
  const sign = n < 0 ? '-' : '';
  const a = Math.abs(n);
  if (compact) {
    if (a >= 1e12) return `${sign}Rp${idr2.format(a / 1e12)} T`;
    if (a >= 1e9) return `${sign}Rp${idr2.format(a / 1e9)} M`;
    if (a >= 1e6) return `${sign}Rp${idr1.format(a / 1e6)} jt`;
    if (a >= 1e3) return `${sign}Rp${idr0.format(a / 1e3)} rb`;
  }
  return `${sign}Rp${idr0.format(a)}`;
}

export function int(v: unknown, compact = false): string {
  const n = num(v);
  if (compact) {
    const a = Math.abs(n);
    if (a >= 1e9) return `${idr2.format(n / 1e9)} M`;
    if (a >= 1e6) return `${idr1.format(n / 1e6)} jt`;
    if (a >= 1e4) return `${idr1.format(n / 1e3)} rb`;
  }
  return idr0.format(n);
}

export function pct(v: unknown, digits = 1): string {
  if (v == null || !Number.isFinite(Number(v))) return '–';
  return `${new Intl.NumberFormat('id-ID', { maximumFractionDigits: digits, minimumFractionDigits: digits }).format(num(v) * 100)}%`;
}

export function ratio(v: unknown, digits = 2): string {
  if (v == null || !Number.isFinite(Number(v))) return '–';
  return new Intl.NumberFormat('id-ID', { maximumFractionDigits: digits, minimumFractionDigits: digits }).format(num(v));
}

export function growth(cur: unknown, prev: unknown): number | null {
  const c = num(cur); const p = num(prev);
  if (!p) return null;
  return (c - p) / Math.abs(p);
}

export function safeDiv(a: unknown, b: unknown): number | null {
  const d = num(b);
  return d ? num(a) / d : null;
}

const dtf = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const df = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', day: '2-digit', month: 'short', year: 'numeric' });
export const dateTime = (v: unknown) => (v ? dtf.format(new Date(String(v))) : '–');
export const dateOnly = (v: unknown) => (v ? df.format(new Date(String(v).length === 10 ? `${v}T00:00:00+07:00` : String(v))) : '–');

export const PLATFORM_LABEL: Record<string, string> = {
  shopee: 'Shopee', tiktok_shop: 'TikTok Shop', whatsapp: 'WhatsApp', shopee_ads: 'Shopee Ads', tiktok_ads: 'TikTok Ads', meta: 'Meta Ads', meta_ads: 'Meta Ads', all: 'Semua platform',
};
export const platformLabel = (p: unknown) => PLATFORM_LABEL[String(p)] ?? String(p ?? '–');
