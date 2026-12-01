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
const NO_FILTER = ['/sku', '/health', '/settings', '/decisions'];

export function FilterBar({ shops }: { shops: ShopOption[] }) {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const [pending, start] = useTransition();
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
      <label className="field">
        Dari
        <input type="date" value={f.from} max={f.to} onChange={(e) => e.target.value && update({ preset: 'custom', from: e.target.value, to: f.to })} />
      </label>
      <label className="field">
        sampai
        <input type="date" value={f.to} min={f.from} onChange={(e) => e.target.value && update({ preset: 'custom', from: f.from, to: e.target.value })} />
      </label>
      <label className="field">
        Platform
        <select value={f.platform} onChange={(e) => update({ platform: e.target.value === 'all' ? null : e.target.value, shop: null })}>
          <option value="all">Semua</option>
          <option value="shopee">Shopee</option>
          <option value="tiktok_shop">TikTok Shop</option>
          <option value="whatsapp">WhatsApp</option>
        </select>
      </label>
      <label className="field">
        Toko
        <select value={f.shop ?? ''} onChange={(e) => update({ shop: e.target.value || null })}>
          <option value="">Semua toko</option>
          {shops.filter((s) => f.platform === 'all' || s.platform === f.platform).map((s) => (
            <option key={s.id} value={s.id}>{s.label}</option>
          ))}
        </select>
      </label>
      <span className="muted small">WIB</span>
      {pending ? <span className="muted small">Memuat…</span> : null}
    </div>
  );
}
