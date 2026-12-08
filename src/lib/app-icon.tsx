import { ImageResponse } from 'next/og';

// Ikon aplikasi (Add to Home Screen dan notifikasi): huruf "PI" di latar gelap
export function appIcon(size: number): ImageResponse {
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#283d3b', color: '#ffffff', fontSize: Math.round(size * 0.42), fontWeight: 700, letterSpacing: -size * 0.01 }}>
        PI
      </div>
    ),
    { width: size, height: size },
  );
}
