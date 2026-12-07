import type { Metadata, Viewport } from 'next';
import { Plus_Jakarta_Sans } from 'next/font/google';
import './globals.css';

const jakarta = Plus_Jakarta_Sans({ variable: '--font-jakarta', subsets: ['latin'], weight: ['400', '500', '600', '700'] });

export const metadata: Metadata = {
  title: 'Pusat Integrasi',
  description: 'Dashboard kontrol marketplace: Shop, Live, Video, KOL & Affiliate, Ads, SKU & Bundling.',
  robots: { index: false, follow: false },
};

// viewport-fit=cover supaya tab bawah portal host bisa memakai area aman (safe area) di iPhone
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#14201c' };

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="id" className={jakarta.variable}>
      <body>{children}</body>
    </html>
  );
}
