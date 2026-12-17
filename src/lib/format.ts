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
  shopee: 'Shopee', tiktok_shop: 'TikTok Shop', whatsapp: 'WhatsApp', lazada: 'Lazada', shopee_ads: 'Shopee Ads', tiktok_ads: 'TikTok Ads', meta: 'Meta Ads', meta_ads: 'Meta Ads', meta_cpas: 'Meta CPAS', meta_wa: 'Meta WhatsApp', all: 'Semua platform',
};
export const platformLabel = (p: unknown) => PLATFORM_LABEL[String(p)] ?? String(p ?? '–');

// Rupiah dengan 2 desimal (komisi, PPh): Rp1.234.567,89
export const rp2 = (v: unknown) => `Rp${num(v).toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// "2026-07" → "Juli 2026"
const mf = new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric', timeZone: 'UTC' });
export const monthName = (ym: unknown) => (/^\d{4}-\d{2}/.test(String(ym ?? '')) ? mf.format(new Date(`${String(ym).slice(0, 7)}-01T00:00:00Z`)) : String(ym ?? '–'));

// Status mentah dari API/database → label Indonesia + nada warna tag. Nilai yang tidak dikenal tampil apa adanya.
// Ekspor CSV tetap memakai nilai asli supaya bisa dicocokkan dengan sumbernya.
type Tone = 'ok' | 'warn' | 'bad' | '';
const S: Record<string, [string, Tone]> = {
  connected: ['Terhubung', 'ok'], needs_reauth: ['Perlu otorisasi ulang', 'warn'], not_connected: ['Belum terhubung', 'bad'],
  ok: ['OK', 'ok'], success: ['Berhasil', 'ok'], succeeded: ['Berhasil', 'ok'], done: ['Selesai', 'ok'], running: ['Berjalan', 'warn'],
  failed: ['Gagal', 'bad'], error: ['Error', 'bad'], partial: ['Sebagian', 'warn'], skipped: ['Dilewati', ''],
  active: ['Aktif', 'ok'], inactive: ['Tidak aktif', ''], ongoing: ['Berjalan', 'warn'], completed: ['Selesai', 'ok'], complete: ['Selesai', 'ok'],
  pending: ['Menunggu', 'warn'], approved: ['Disetujui', 'ok'], rejected: ['Ditolak', 'bad'], cancelled: ['Dibatalkan', ''], canceled: ['Dibatalkan', ''],
  paid: ['Dibayar', 'ok'], unpaid: ['Belum dibayar', 'warn'], processing: ['Diproses', 'warn'], settled: ['Cair', 'ok'],
  open: ['Terbuka', 'warn'], closed: ['Selesai', ''], resolved: ['Selesai', 'ok'],
  critical: ['Kritis', 'bad'], high: ['Tinggi', 'bad'], medium: ['Sedang', 'warn'], low: ['Rendah', ''],
  created: ['Dibuat', ''], unpaid_order: ['Belum dibayar', 'warn'], ready_to_ship: ['Siap dikirim', 'warn'], shipped: ['Dikirim', 'warn'],
  in_transit: ['Dalam pengiriman', 'warn'], delivered: ['Terkirim', 'ok'], to_return: ['Retur', 'bad'], returned: ['Diretur', 'bad'],
  awaiting_shipment: ['Menunggu dikirim', 'warn'], awaiting_collection: ['Menunggu dijemput', 'warn'],
  berjalan: ['Berjalan', 'ok'], akan_datang: ['Akan datang', 'warn'], nonaktif: ['Nonaktif', ''], selesai: ['Selesai', ''],
  return_or_refund_request_pending: ['Pengajuan retur menunggu', 'warn'], refund_success: ['Refund berhasil', ''], return_success: ['Retur berhasil', ''],
};
const key = (v: unknown) => String(v ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');
export const statusLabel = (v: unknown) => S[key(v)]?.[0] ?? String(v ?? '–');
export const statusTone = (v: unknown): Tone => S[key(v)]?.[1] ?? '';
