import type { MetadataRoute } from 'next';

// Manifest PWA supaya portal host bisa dipasang ke Layar Utama (wajib di iPhone untuk notifikasi push)
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Pusat Integrasi',
    short_name: 'Pusat Integrasi',
    description: 'Portal host dan dashboard Pusat Integrasi',
    start_url: '/saya',
    scope: '/',
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: '#1a4be0',
    lang: 'id',
    icons: [
      { src: '/pwa/192', sizes: '192x192', type: 'image/png' },
      { src: '/pwa/512', sizes: '512x512', type: 'image/png' },
      { src: '/pwa/512', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
