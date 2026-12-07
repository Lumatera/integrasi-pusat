'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

// Tab bawah portal host (gaya aplikasi ponsel). Menu samping tidak dipakai untuk akun host.
const I = (d: string) => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d} />
  </svg>
);
const TABS = [
  { href: '/saya', label: 'Beranda', icon: I('M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z') },
  { href: '/saya/jadwal', label: 'Jadwal', icon: I('M8 2v4M16 2v4M3 9h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z') },
  { href: '/saya/kehadiran', label: 'Kehadiran', icon: I('M12 7v5l3 2M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z') },
  { href: '/saya/cuti', label: 'Cuti', icon: I('M9 11l3 3 8-8M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9') },
  { href: '/saya/tukar', label: 'Tukar', icon: I('M17 3l4 4-4 4M21 7H9M7 21l-4-4 4-4M3 17h12') },
];

export function HostTabs() {
  const path = usePathname();
  const active = TABS.filter((t) => path === t.href || (t.href !== '/saya' && path.startsWith(`${t.href}/`))).map((t) => t.href)[0];
  return (
    <nav className="host-tabs" aria-label="Menu portal host">
      {TABS.map((t) => (
        <Link key={t.href} href={t.href} aria-current={t.href === active ? 'page' : undefined}>
          {t.icon}<span>{t.label}</span>
        </Link>
      ))}
    </nav>
  );
}
