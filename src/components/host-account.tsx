'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';

// Tombol akun di header portal host: buka Akun saya (ganti password) atau keluar
export function HostAccount({ code, logout }: { code: string; logout: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  return (
    <div className="notif-bell" ref={box}>
      <button type="button" className="notif-btn host-avatar" aria-label={`Akun ${code}`} aria-expanded={open} onClick={() => setOpen(!open)}>
        {code.slice(0, 2)}
      </button>
      {open ? (
        <div className="notif-pop host-menu" role="menu">
          <b>Host {code}</b>
          <Link href="/akun" onClick={() => setOpen(false)}>Akun & ganti password</Link>
          <form action={logout}><button type="submit" className="btn ghost">Keluar</button></form>
        </div>
      ) : null}
    </div>
  );
}
