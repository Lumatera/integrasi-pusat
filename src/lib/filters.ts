// Filter global: rentang tanggal (WIB), platform, toko. Default 7 hari terakhir (termasuk hari ini).
export type Platform = 'all' | 'shopee' | 'tiktok_shop' | 'whatsapp' | 'lazada';
export interface Filters { from: string; to: string; platform: Platform; shop: string | null; preset: string }

const PLATFORMS: Platform[] = ['all', 'shopee', 'tiktok_shop', 'whatsapp', 'lazada'];
const ISO = /^\d{4}-\d{2}-\d{2}$/;

export function todayWib(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(now);
}

export function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function presetRange(preset: string, today = todayWib()): { from: string; to: string } {
  switch (preset) {
    case 'today': return { from: today, to: today };
    case 'yesterday': return { from: addDays(today, -1), to: addDays(today, -1) };
    case '30d': return { from: addDays(today, -29), to: today };
    case 'mtd': return { from: `${today.slice(0, 8)}01`, to: today };
    case 'last_month': {
      const first = `${today.slice(0, 8)}01`;
      const end = addDays(first, -1);
      return { from: `${end.slice(0, 8)}01`, to: end };
    }
    case '90d': return { from: addDays(today, -89), to: today };
    default: return { from: addDays(today, -6), to: today };
  }
}

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export function parseFilters(sp: SP): Filters {
  const preset = one(sp.preset) ?? '7d';
  let from = one(sp.from); let to = one(sp.to);
  if (preset !== 'custom' || !from || !to || !ISO.test(from) || !ISO.test(to)) ({ from, to } = presetRange(preset));
  if (from! > to!) [from, to] = [to, from];
  const p = one(sp.platform) as Platform | undefined;
  const shop = one(sp.shop);
  return {
    from: from!, to: to!, preset: preset === 'custom' ? 'custom' : preset,
    platform: p && PLATFORMS.includes(p) ? p : 'all',
    shop: shop && /^[0-9a-f-]{36}$/i.test(shop) ? shop : null,
  };
}

export function rangeDays(f: Filters): number {
  return Math.round((Date.parse(`${f.to}T00:00:00Z`) - Date.parse(`${f.from}T00:00:00Z`)) / 86400000) + 1;
}

export function prevRange(f: Filters): { from: string; to: string } {
  const n = rangeDays(f);
  return { from: addDays(f.from, -n), to: addDays(f.from, -1) };
}
