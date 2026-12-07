import { redirect } from 'next/navigation';

// Halaman ini sudah digabung ke Beranda portal (performa) dan lonceng notifikasi di atas.
// Tetap ada supaya tautan lama (mis. di notifikasi) tidak mati.
export default async function Pindah({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const q = new URLSearchParams();
  if (typeof sp.sebagai === 'string') q.set('sebagai', sp.sebagai);
  if (typeof sp.bulan === 'string') q.set('bulan', sp.bulan);
  redirect(`/saya${q.size ? `?${q}` : ''}#performa`);
}
