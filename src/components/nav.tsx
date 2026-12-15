'use client';

import Link from 'next/link';
import { useState } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';

export interface NavGroup { key: string; label: string; subs: { key: string; label: string; href: string }[] }

// Ikon garis per modul (24px, stroke mengikuti warna teks)
const ICON_PATHS: Record<string, string> = {
  saya: 'M20 21a8 8 0 0 0-16 0M12 13a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  ringkasan: 'M3 13h8V3H3zM13 21h8V11h-8zM3 21h8v-6H3zM13 3v6h8V3z',
  penjualan: 'M3 9l1.5-5h15L21 9M3 9h18M3 9v11h18V9M9 20v-6h6v6',
  konten: 'M23 7l-7 5 7 5zM1 5h15v14H1z',
  promosi: 'M3 11l18-8v18L3 13zM7 13v5a2 2 0 0 0 4 0v-4',
  crm: 'M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21.2l7.8-7.7 1-1.1a5.5 5.5 0 0 0 0-7.8z',
  wild: 'M12 2l3 7h7l-5.5 4.5 2 7.5L12 16.5 5.5 21l2-7.5L2 9h7z',
  live: 'M12 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2zM16.2 7.8a6 6 0 0 1 0 8.4M7.8 16.2a6 6 0 0 1 0-8.4M19 5a10 10 0 0 1 0 14M5 19A10 10 0 0 1 5 5',
  kol: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8',
  gudang: 'M21 8l-9-5-9 5v8l9 5 9-5zM3 8l9 5 9-5M12 13v8',
  creative: 'M15 10l4.55-2.28A1 1 0 0 1 21 8.62v6.76a1 1 0 0 1-1.45.9L15 14M5 8h8a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2z',
  happiness: 'M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21.2l7.8-7.7 1-1.1a5.5 5.5 0 0 0 0-7.8z',
  sistem: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
};
function NavIcon({ k }: { k: string }) {
  const d = ICON_PATHS[k] ?? ICON_PATHS.ringkasan;
  return (
    <span className="nav-ico" aria-hidden="true">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
    </span>
  );
}

// Filter global ikut terbawa saat pindah halaman
const KEEP = ['preset', 'from', 'to', 'platform', 'shop'];

// Menu Modul > Sub-modul. Klik nama modul untuk membuka/menutup sub-modulnya.
// Daftarnya sudah disaring di server sesuai akses akun.
export function Nav({ groups }: { groups: NavGroup[] }) {
  const path = usePathname();
  const sp = useSearchParams();
  const qs = new URLSearchParams();
  for (const k of KEEP) { const v = sp.get(k); if (v) qs.set(k, v); }
  const suffix = qs.toString() ? `${qs}` : '';
  const tab = sp.get('tab');
  const curFull = tab ? `${path}?tab=${tab}` : path;
  // Sub-modul aktif = alamat terpanjang yang cocok (supaya /kol/samples tidak ikut menandai /kol)
  const hrefs = groups.flatMap((g) => g.subs.map((s) => s.href));
  const active = hrefs.filter((h) => {
    if (h.includes('?')) return curFull === h;
    if (h === '/') return path === '/';
    return path === h || path.startsWith(`${h}/`);
  }).sort((a, b) => b.length - a.length)[0];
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
            <button type="button" className="nav-mod" aria-expanded={o} aria-controls={id} title={g.label} onClick={() => setOpen((x) => ({ ...x, [g.key]: !o }))}>
              <NavIcon k={g.key} />
              <span className="nav-label">{g.label}</span>
              <span className="nav-caret" aria-hidden>›</span>
            </button>
            {o ? (
              <div className="nav-subs" id={id}>
                {g.subs.map((it) => {
                  const href = suffix ? `${it.href}${it.href.includes('?') ? '&' : '?'}${suffix}` : it.href;
                  return (
                    <Link key={it.href} href={href} aria-current={it.href === active ? 'page' : undefined}>
                      {it.label}
                    </Link>
                  );
                })}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
