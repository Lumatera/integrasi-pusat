'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { usePathname } from 'next/navigation';

// Status menu samping untuk seluruh dashboard:
// - Desktop (> 860px): menu penuh atau "rel" ikon. Di mode rel, menu melebar sebagai overlay saat diarahkan/difokus,
//   tanpa menggeser konten. Pilihan disimpan per browser.
// - Ponsel/tablet (≤ 860px): menu berupa laci (drawer) dari kiri dengan latar gelap; tertutup saat pindah halaman,
//   menekan Esc, atau mengetuk latar.
interface ShellCtx { rail: boolean; toggleRail: () => void; drawer: boolean; setDrawer: (v: boolean) => void; holdPeek: () => void }
const Ctx = createContext<ShellCtx>({ rail: false, toggleRail: () => {}, drawer: false, setDrawer: () => {}, holdPeek: () => {} });
export const useShell = () => useContext(Ctx);

const KEY = 'pi-nav-rail';

// Pilihan rel disimpan di localStorage dan dibaca lewat useSyncExternalStore: di server selalu "menu penuh",
// di browser mengikuti pilihan tersimpan (tanpa setState di effect dan tanpa hydration mismatch).
const subscribe = (cb: () => void) => { window.addEventListener('storage', cb); window.addEventListener(KEY, cb); return () => { window.removeEventListener('storage', cb); window.removeEventListener(KEY, cb); }; };
const readRail = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };

export function ShellFrame({ brand, children }: { brand: React.ReactNode; children: React.ReactNode }) {
  const rail = useSyncExternalStore(subscribe, readRail, () => false);
  const [drawer, setDrawer] = useState(false);
  // Setelah menu diciutkan lewat tombol, kursor masih di atas menu sehingga :hover langsung membukanya lagi sebagai overlay.
  // Tahan overlay sampai kursor keluar dari area menu.
  const [hold, setHold] = useState(false);
  const holdPeek = useCallback(() => setHold(true), []);
  useEffect(() => {
    if (!hold) return;
    const nav = document.getElementById('nav-utama');
    const release = () => setHold(false);
    nav?.addEventListener('mouseleave', release);
    return () => nav?.removeEventListener('mouseleave', release);
  }, [hold]);
  const toggleRail = useCallback(() => {
    try { localStorage.setItem(KEY, readRail() ? '0' : '1'); } catch { /* penyimpanan diblokir: tetap menu penuh */ }
    window.dispatchEvent(new Event(KEY));
  }, []);
  // Laci ponsel tertutup otomatis setelah pindah halaman
  const path = usePathname();
  const [lastPath, setLastPath] = useState(path);
  if (lastPath !== path) { setLastPath(path); setDrawer(false); }
  // Di ponsel, laci yang tertutup dikeluarkan dari urutan Tab (inert) supaya fokus keyboard tidak masuk ke menu tersembunyi.
  // Saat dibuka, fokus pindah ke tautan pertama; saat ditutup, kembali ke tombol Menu.
  const menuBtn = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  useEffect(() => {
    const nav = document.getElementById('nav-utama');
    if (!nav) return;
    const mq = window.matchMedia('(max-width: 860px)');
    const sync = () => { if (mq.matches && !drawer) nav.setAttribute('inert', ''); else nav.removeAttribute('inert'); };
    sync();
    if (drawer) nav.querySelector<HTMLElement>('a, button')?.focus();
    else if (wasOpen.current && mq.matches) menuBtn.current?.focus();
    wasOpen.current = drawer;
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, [drawer]);
  useEffect(() => {
    if (!drawer) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setDrawer(false); };
    window.addEventListener('keydown', onKey);
    // Kunci gulir halaman selama laci terbuka
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [drawer]);
  return (
    <Ctx.Provider value={{ rail, toggleRail, drawer, setDrawer, holdPeek }}>
      <div className="shell" data-nav={rail ? 'rail' : 'full'} data-drawer={drawer ? 'open' : undefined} data-hold={hold ? '' : undefined}>
        <header className="mhead">
          {brand}
          <button ref={menuBtn} type="button" className="mhead-menu" aria-expanded={drawer} aria-controls="nav-utama" onClick={() => setDrawer(!drawer)}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              {drawer ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
            </svg>
            <span>{drawer ? 'Tutup' : 'Menu'}</span>
          </button>
        </header>
        {children}
        <div className="nav-backdrop" aria-hidden="true" onClick={() => setDrawer(false)} />
      </div>
    </Ctx.Provider>
  );
}

// Tombol ciutkan/lebarkan menu (desktop)
export function RailToggle() {
  const { rail, toggleRail, holdPeek } = useShell();
  return (
    <button type="button" className="rail-toggle" onClick={(e) => { if (!rail) holdPeek(); toggleRail(); if (e.detail > 0) e.currentTarget.blur(); }} aria-pressed={rail}
      aria-label={rail ? 'Lebarkan menu' : 'Ciutkan menu'} title={rail ? 'Lebarkan menu' : 'Ciutkan menu'}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3.5" y="4" width="17" height="16" rx="2.5" /><path d="M9.5 4v16" />{rail ? <path d="M13.5 10l2 2-2 2" /> : <path d="M15.5 10l-2 2 2 2" />}
      </svg>
    </button>
  );
}
