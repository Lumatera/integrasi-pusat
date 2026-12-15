import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { Nav } from '@/components/nav';
import { RailToggle, ShellFrame } from '@/components/shell-frame';
import { NotifBell } from '@/components/notif-bell';
import { PushToggle } from '@/components/push-toggle';
import { HostTabs } from '@/components/host-tabs';
import { HostAccount } from '@/components/host-account';
import { NumberInputs } from '@/components/number-inputs';
import { FilterBar } from '@/components/filter-bar';
import { getMe, visibleTree } from '@/lib/access';
import { shopOptions } from '@/lib/shops';
import { logoutAction } from '../login/actions';

// Semua halaman dashboard membaca sesi dan data saat request, jadi dirender di server per request.
export const instant = false;

function ROLE_LABEL(me: { role: string; division: string | null; divisionRole: string | null; hostCode: string | null }) {
  if (me.hostCode) return `Host ${me.hostCode}`;
  if (me.role === 'developer') return 'Developer';
  if (me.role === 'superadmin') return 'Superadmin';
  if (me.role === 'ceo') return 'CEO';
  return me.division ? `${me.division} · ${me.divisionRole === 'leader' ? 'Leader' : 'Staff'}` : 'Belum ada divisi';
}

export default function DashLayout({ children }: LayoutProps<'/'>) {
  return (
    <Suspense fallback={<div className="login"><p className="muted">Memuat dashboard…</p></div>}>
      <Shell>{children}</Shell>
    </Suspense>
  );
}

async function Shell({ children }: { children: React.ReactNode }) {
  const me = await getMe();
  if (!me) redirect('/login');
  // Leader: jumlah pengajuan belum dibaca di menu Pengajuan Host. Host: angka ada di lonceng notifikasi.
  // Developer/Superadmin: jumlah permintaan akun yang menunggu di menu Settings.
  const badge = (href: string) => (href === '/live/pengajuan' ? me.unread : href === '/settings' ? me.pendingSignups : 0);
  const groups = visibleTree(me).map((g) => ({ ...g, subs: g.subs.map((s) => (badge(s.href) ? { ...s, label: `${s.label} (${badge(s.href)})` } : s)) }));
  // Portal host: tampilan ponsel. Header tetap di atas, menu berupa tab di bawah (tanpa menu samping).
  if (me.hostCode) {
    return (
      <div className="host-shell">
        <a className="skip-link" href="#konten">Lompat ke konten</a>
        <NumberInputs />
        <header className="host-header">
          <p className="host-title">Live Commerce – My Performance</p>
          <div className="row" style={{ gap: 8 }}>
            <NotifBell unread={me.unread ?? 0}><PushToggle vapidKey={process.env.VAPID_PUBLIC_KEY ?? null} /></NotifBell>
            <HostAccount code={me.hostCode} logout={logoutAction} />
          </div>
        </header>
        <main id="konten" tabIndex={-1} className="host-content">
          <Suspense fallback={<div className="empty">Memuat data…</div>}>{children}</Suspense>
        </main>
        <HostTabs />
      </div>
    );
  }
  const shops = shopOptions(me.shops);
  const brand = (
    <div className="brand">
      <span className="brand-mark" aria-hidden="true" />
      <span className="brand-text"><b>Pusat Integrasi</b><span>Marketplace control</span></span>
    </div>
  );
  return (
    <ShellFrame brand={brand}>
      <a className="skip-link" href="#konten">Lompat ke konten</a>
      <NumberInputs />
      <nav className="nav" id="nav-utama" aria-label="Navigasi utama">
        <div className="nav-top">{brand}<RailToggle /></div>
        <Suspense fallback={null}><Nav groups={groups} /></Suspense>
        <div className="nav-foot">
          <a href="/akun" className="nav-user" title={`${me.username} · ${ROLE_LABEL(me)}`}>
            <span className="nav-avatar" aria-hidden="true">{me.username.slice(0, 2).toUpperCase()}</span>
            <span className="nav-user-text"><b>{me.username}</b><span>{ROLE_LABEL(me)}</span></span>
          </a>
          <form action={logoutAction}><button type="submit" className="nav-logout">Keluar</button></form>
        </div>
      </nav>
      <div className="main">
        <header className="topbar">
          <Suspense fallback={null}><FilterBar shops={shops} /></Suspense>
        </header>
        <main id="konten" tabIndex={-1} className="content">
          <Suspense fallback={<div className="empty">Memuat data…</div>}>{children}</Suspense>
        </main>
      </div>
    </ShellFrame>
  );
}
