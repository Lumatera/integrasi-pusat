import Link from 'next/link';

export function HappinessTabs({ active }: { active: 'overview' | 'cdp' }) {
  return (
    <nav className="tabs" aria-label="Sub-tab Customer Happiness">
      <Link href="/happiness" aria-current={active === 'overview' ? 'page' : undefined}>
        Overview
      </Link>
      <Link href="/happiness/cdp" aria-current={active === 'cdp' ? 'page' : undefined}>
        CDP
      </Link>
      <span className="chip" title="Tahap migrasi berikutnya">
        Live Chat (Segera)
      </span>
      <span className="chip" title="Tahap migrasi berikutnya">
        Broadcast Center (Segera)
      </span>
    </nav>
  );
}
