import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { Nav } from '@/components/nav';
import { FilterBar } from '@/components/filter-bar';
import { getSession } from '@/lib/auth';
import { listShops } from '@/lib/shops';
import { logoutAction } from '../login/actions';

export default async function DashLayout({ children }: LayoutProps<'/'>) {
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
        <main className="content">{children}</main>
      </div>
    </div>
  );
}
