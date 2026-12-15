'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useTransition } from 'react';
import { parseFilters } from '@/lib/filters';

const PRESETS = [
  { id: 'today', label: 'Hari ini' },
  { id: 'yesterday', label: 'Kemarin' },
  { id: '7d', label: '7 hari' },
  { id: '30d', label: '30 hari' },
  { id: 'mtd', label: 'Bulan ini' },
  { id: 'last_month', label: 'Bulan lalu' },
  { id: '90d', label: '90 hari' },
];

export interface ShopOption { id: string; label: string; platform: string }

// Halaman tanpa filter tanggal (master data & operasional)
const NO_FILTER = ['/sku', '/health', '/settings', '/decisions', '/promo/campaign'];

// Mengetik tahun lewat keyboard menghasilkan 0002 → 0020 → 0202 → 2026; muat ulang data hanya untuk tahun yang masuk akal.
const okDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && Number(v.slice(0, 4)) >= 2000;

export function FilterBar({ shops }: { shops: ShopOption[] }) {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const [pending, start] = useTransition();
  if (path.startsWith('/happiness') || path.startsWith('/creative')) return null;
  if (NO_FILTER.some((p) => path.startsWith(p))) return <span className="muted small">Data master dan operasional tidak memakai filter tanggal.</span>;

  const f = parseFilters(Object.fromEntries(sp.entries()));
  function update(patch: Record<string, string | null>) {
    const qs = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(patch)) { if (v == null || v === '') qs.delete(k); else qs.set(k, v); }
    start(() => router.push(`${path}?${qs}`));
  }

  return (
    <div className="filters" aria-busy={pending}>
      <div className="seg" role="group" aria-label="Rentang tanggal">
        {PRESETS.map((p) => (
          <button key={p.id} type="button" aria-pressed={f.preset === p.id} onClick={() => update({ preset: p.id, from: null, to: null })}>
            {p.label}
          </button>
        ))}
      </div>
      <select className="fb-select fb-preset" aria-label="Rentang tanggal" value={PRESETS.some((p) => p.id === f.preset) ? f.preset : 'custom'}
        onChange={(e) => e.target.value !== 'custom' && update({ preset: e.target.value, from: null, to: null })}>
        {PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
        <option value="custom" disabled>Kustom</option>
      </select>
      <div className="fb-range" role="group" aria-label="Rentang tanggal kustom (WIB)" title="Tanggal dalam WIB">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M8 2v4M16 2v4M3 9h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z" /></svg>
        <input type="date" aria-label="Dari tanggal" value={f.from} max={f.to} onChange={(e) => okDate(e.target.value) && update({ preset: 'custom', from: e.target.value, to: f.to })} />
        <span aria-hidden="true">–</span>
        <input type="date" aria-label="Sampai tanggal" value={f.to} min={f.from} onChange={(e) => okDate(e.target.value) && update({ preset: 'custom', from: f.from, to: e.target.value })} />
        <span className="fb-tz" aria-hidden="true">WIB</span>
      </div>
      <select className="fb-select" aria-label="Platform" value={f.platform} onChange={(e) => update({ platform: e.target.value === 'all' ? null : e.target.value, shop: null })}>
        <option value="all">Semua platform</option>
        <option value="shopee">Shopee</option>
        <option value="tiktok_shop">TikTok Shop</option>
        <option value="whatsapp">WhatsApp</option>
        <option value="lazada">Lazada</option>
      </select>
      <select className="fb-select fb-shop" aria-label="Toko" value={f.shop ?? ''} onChange={(e) => update({ shop: e.target.value || null })}>
        <option value="">Semua toko</option>
        {shops.filter((s) => f.platform === 'all' || s.platform === f.platform).map((s) => (
          <option key={s.id} value={s.id}>{s.label}</option>
        ))}
      </select>
      <span className={pending ? 'fb-pending' : 'sr-only'} role="status">{pending ? 'Memuat…' : ''}</span>
    </div>
  );
}
