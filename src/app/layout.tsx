import type { Metadata, Viewport } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import './globals.css';

// Huruf dari taste-skill (pairing geist): Geist untuk teks dan angka, Geist Mono untuk ID/kode
const geist = Geist({ variable: '--font-geist', subsets: ['latin'] });
const geistMono = Geist_Mono({ variable: '--font-geist-mono', subsets: ['latin'] });

export const metadata: Metadata = {
  title: 'Pusat Integrasi',
  description: 'Dashboard kontrol marketplace: Shop, Live, Video, KOL & Affiliate, Ads, SKU & Bundling.',
  robots: { index: false, follow: false },
};

// viewport-fit=cover supaya tab bawah portal host bisa memakai area aman (safe area) di iPhone
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: [{ media: '(prefers-color-scheme: light)', color: '#ffffff' }, { media: '(prefers-color-scheme: dark)', color: '#0b0d11' }] };

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="id" className={`${geist.variable} ${geistMono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
