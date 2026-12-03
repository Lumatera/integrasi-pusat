'use client';

import Link from 'next/link';
import { useState } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';

export interface NavGroup { key: string; label: string; subs: { key: string; label: string; href: string }[] }

// Filter global ikut terbawa saat pindah halaman
const KEEP = ['preset', 'from', 'to', 'platform', 'shop'];

// Menu Modul > Sub-modul. Klik nama modul untuk membuka/menutup sub-modulnya.
// Daftarnya sudah disaring di server sesuai akses akun.
export function Nav({ groups }: { groups: NavGroup[] }) {
  const path = usePathname();
  const sp = useSearchParams();
  const qs = new URLSearchParams();
  for (const k of KEEP) { const v = sp.get(k); if (v) qs.set(k, v); }
  const suffix = qs.toString() ? `?${qs}` : '';
  // Sub-modul aktif = alamat terpanjang yang cocok (supaya /kol/samples tidak ikut menandai /kol)
  const hrefs = groups.flatMap((g) => g.subs.map((s) => s.href));
  const active = hrefs.filter((h) => (h === '/' ? path === '/' : path === h || path.startsWith(`${h}/`))).sort((a, b) => b.length - a.length)[0];
  const activeGroup = groups.find((g) => g.subs.some((s) => s.href === active))?.key;
  // Modul yang sedang dibuka terbuka otomatis; sisanya mengikuti klik pengguna
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const isOpen = (k: string) => open[k] ?? k === activeGroup;
  return (
    <div className="nav-mods">
      {groups.map((g) => {
        const o = isOpen(g.key);
        const id = `nav-sub-${g.key}`;
        return (
          <div className={`nav-group${g.key === activeGroup ? ' has-active' : ''}`} key={g.key}>
            <button type="button" className="nav-mod" aria-expanded={o} aria-controls={id} onClick={() => setOpen((x) => ({ ...x, [g.key]: !o }))}>
              <span>{g.label}</span>
              <span className="nav-caret" aria-hidden>{o ? '▾' : '▸'}</span>
            </button>
            {o ? (
              <div className="nav-subs" id={id}>
                {g.subs.map((it) => (
                  <Link key={it.href} href={`${it.href}${suffix}`} aria-current={it.href === active ? 'page' : undefined}>
                    {it.label}
                  </Link>
                ))}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
