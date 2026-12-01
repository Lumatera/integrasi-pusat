import { Suspense } from 'react';
import { LoginForm } from './form';

export const metadata = { title: 'Masuk · Pusat Integrasi' };

export default function LoginPage({ searchParams }: PageProps<'/login'>) {
  return (
    <main className="login">
      <Suspense fallback={null}>
        <Inner searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Inner({ searchParams }: { searchParams: PageProps<'/login'>['searchParams'] }) {
  const sp = await searchParams;
  const next = typeof sp.next === 'string' ? sp.next : '/';
  return <LoginForm next={next} />;
}
