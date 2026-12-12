import Link from 'next/link';

// Tab halaman Video: semua video (TikTok + Shopee affiliate, ikut filter tanggal) dan video brand toko Shopee (periode tetap dari Shopee).
// qs = filter dashboard yang sedang aktif, dibawa saat kembali ke tab Semua video.
export function VideoTabs({ active, qs }: { active: 'all' | 'shopee'; qs: string }) {
  return (
    <nav className="tabs" aria-label="Jenis video">
      <Link href={qs ? `/video?${qs}` : '/video'} aria-current={active === 'all' ? 'page' : undefined}>Semua video</Link>
      <Link href="/video?tab=shopee" aria-current={active === 'shopee' ? 'page' : undefined}>Brand Shopee</Link>
    </nav>
  );
}
