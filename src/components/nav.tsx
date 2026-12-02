'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';

export interface NavGroup { key: string; label: string; subs: { key: string; label: string; href: string }[] }

// Filter global ikut terbawa saat pindah halaman
const KEEP = ['preset', 'from', 'to', 'platform', 'shop'];

// Menu Modul > Sub-modul. Daftarnya sudah disaring di server sesuai akses akun.
export function Nav({ groups }: { groups: NavGroup[] }) {
  const path = usePathname();
  const sp = useSearchParams();
  const qs = new URLSearchParams();
  for (const k of KEEP) { const v = sp.get(k); if (v) qs.set(k, v); }
  const suffix = qs.toString() ? `?${qs}` : '';
  // Sub-modul aktif = alamat terpanjang yang cocok (supaya /kol/samples tidak ikut menandai /kol)
  const hrefs = groups.flatMap((g) => g.subs.map((s) => s.href));
  const active = hrefs.filter((h) => (h === '/' ? path === '/' : path === h || path.startsWith(`${h}/`))).sort((a, b) => b.length - a.length)[0];
  return (
    <>
      {groups.map((g) => (
        <div className="nav-group" key={g.key}>
          <p>{g.label}</p>
          {g.subs.map((it) => (
            <Link key={it.href} href={`${it.href}${suffix}`} aria-current={it.href === active ? 'page' : undefined}>
              <span className="dot" aria-hidden />
              {it.label}
            </Link>
          ))}
        </div>
      ))}
    </>
  );
}
