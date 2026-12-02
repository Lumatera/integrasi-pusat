'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';

const GROUPS: { title: string; items: { href: string; label: string }[] }[] = [
  { title: 'Ringkasan', items: [{ href: '/', label: 'Overview' }] },
  {
    title: 'Modul',
    items: [
      { href: '/shop', label: 'Shop' },
      { href: '/live', label: 'Live Commerce' },
      { href: '/video', label: 'Video' },
      { href: '/kol', label: 'KOL & Affiliate' },
      { href: '/ads', label: 'Ads' },
      { href: '/sku', label: 'SKU & Bundling' },
      { href: '/finance', label: 'Keuangan' },
    ],
  },
  {
    title: 'Operasional',
    items: [
      { href: '/health', label: 'Sync & Data Health' },
      { href: '/decisions', label: 'Decision Center' },
      { href: '/settings', label: 'Settings' },
    ],
  },
];

// Filter global ikut terbawa saat pindah halaman
const KEEP = ['preset', 'from', 'to', 'platform', 'shop'];

export function Nav() {
  const path = usePathname();
  const sp = useSearchParams();
  const qs = new URLSearchParams();
  for (const k of KEEP) { const v = sp.get(k); if (v) qs.set(k, v); }
  const suffix = qs.toString() ? `?${qs}` : '';
  return (
    <>
      {GROUPS.map((g) => (
        <div className="nav-group" key={g.title}>
          <p>{g.title}</p>
          {g.items.map((it) => {
            const active = it.href === '/' ? path === '/' : path.startsWith(it.href);
            return (
              <Link key={it.href} href={`${it.href}${suffix}`} aria-current={active ? 'page' : undefined}>
                <span className="dot" aria-hidden />
                {it.label}
              </Link>
            );
          })}
        </div>
      ))}
    </>
  );
}
