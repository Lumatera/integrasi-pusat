import Link from 'next/link';
import { Suspense } from 'react';
import { db } from '@/lib/db';
import { TOKEN_RE, hashToken } from '@/lib/account';
import { ResetForm } from './form';

// Token ada di URL: jangan bocor lewat header Referer ke situs lain.
export const metadata = { title: 'Password baru · Pusat Integrasi', referrer: 'no-referrer' as const };

export default function ResetPage({ searchParams }: PageProps<'/reset-password'>) {
  return (
    <main className="login">
      <Suspense fallback={null}>
        <Inner searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Inner({ searchParams }: { searchParams: PageProps<'/reset-password'>['searchParams'] }) {
  const sp = await searchParams;
  const token = typeof sp.token === 'string' ? sp.token : '';
  let valid = false;
  if (TOKEN_RE.test(token)) {
    const { data } = await db().from('password_resets').select('expires_at, used_at').eq('token_hash', hashToken(token)).maybeSingle();
    valid = !!data && !data.used_at && new Date(data.expires_at).getTime() > Date.now();
  }
  if (!valid) {
    return (
      <div className="login-card" role="alert">
        <h1>Link tidak berlaku</h1>
        <p>Link reset sudah dipakai, sudah diganti link yang lebih baru, atau lewat dari 60 menit.</p>
        <div className="login-links"><Link href="/lupa-password">Minta link baru</Link><Link href="/login">Masuk</Link></div>
      </div>
    );
  }
  return <ResetForm token={token} />;
}
