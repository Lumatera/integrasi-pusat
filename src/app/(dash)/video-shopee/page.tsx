import { redirect } from 'next/navigation';

// Video Shopee digabung ke halaman Video (tab Brand Shopee). Alamat lama tetap berfungsi.
export default async function VideoShopeeRedirect({ searchParams }: PageProps<'/video-shopee'>) {
  const sp = await searchParams;
  redirect(sp.periode === '7d' ? '/video?tab=shopee&periode=7d' : '/video?tab=shopee');
}
