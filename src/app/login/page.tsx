import { LoginForm } from './form';

export const metadata = { title: 'Masuk · Pusat Integrasi' };

export default async function LoginPage({ searchParams }: PageProps<'/login'>) {
  const sp = await searchParams;
  const next = typeof sp.next === 'string' ? sp.next : '/';
  return (
    <main className="login">
      <LoginForm next={next} />
    </main>
  );
}
