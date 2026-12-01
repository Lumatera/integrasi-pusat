import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { Nav } from '@/components/nav';
import { FilterBar } from '@/components/filter-bar';
import { getSession } from '@/lib/auth';
import { listShops } from '@/lib/shops';
import { logoutAction } from '../login/actions';

// Semua halaman dashboard membaca sesi dan data saat request, jadi dirender di server per request.
export const instant = false;

export default function DashLayout({ children }: LayoutProps<'/'>) {
  return (
    <Suspense fallback={<div className="login"><p className="muted">Memuat dashboard…</p></div>}>
      <Shell>{children}</Shell>
    </Suspense>
  );
}

async function Shell({ children }: { children: React.ReactNode }) {
  const session = await getSession();
  if (!session) redirect('/login');
  const shops = await listShops();
  return (
    <div className="shell">
      <nav className="nav" aria-label="Navigasi utama">
        <div className="brand">
          <b>Pusat Integrasi</b>
          <span>Marketplace control</span>
        </div>
        <Suspense fallback={null}><Nav /></Suspense>
        <div className="nav-foot">
          <a href="/admin/" className="small">Dashboard lama (koneksi OAuth)</a>
          <form action={logoutAction}><button type="submit">Keluar</button></form>
        </div>
      </nav>
      <div className="main">
        <header className="topbar">
          <Suspense fallback={null}><FilterBar shops={shops} /></Suspense>
        </header>
        <main className="content">
          <Suspense fallback={<div className="empty">Memuat data…</div>}>{children}</Suspense>
        </main>
      </div>
    </div>
  );
}
