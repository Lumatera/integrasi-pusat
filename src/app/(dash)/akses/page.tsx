import Link from 'next/link';
import { redirect } from 'next/navigation';
import { firstHref, getMe } from '@/lib/access';
import { PageHead } from '@/components/page-head';

export default async function NoAccessPage() {
  const me = await getMe();
  if (!me) redirect('/login');
  const home = firstHref(me);
  return (
    <>
      <PageHead title="Tidak ada akses" bare />
      <section className="panel stack">
        {home ? (
          <p>Halaman ini tidak termasuk modul divisi kamu. <Link href={home}>Buka halaman yang tersedia untuk kamu</Link>.</p>
        ) : (
          <p>Akun kamu belum punya divisi atau divisinya belum diberi modul. Minta Developer atau Superadmin mengaturnya di Settings.</p>
        )}
      </section>
    </>
  );
}
