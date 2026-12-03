import { redirect } from 'next/navigation';

// Jadwal Host sekarang tab "Sesi" di Kalender
export default async function JadwalRedirect({ searchParams }: PageProps<'/live/jadwal'>) {
  const sp = await searchParams;
  const qs = new URLSearchParams(Object.entries(sp).filter(([, v]) => typeof v === 'string') as [string, string][]);
  qs.set('bagian', 'jadwal');
  redirect(`/live/kalender?${qs}`);
}
