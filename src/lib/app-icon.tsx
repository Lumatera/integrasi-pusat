import { ImageResponse } from 'next/og';
import { SCENTPLUS_MARK_WHITE } from './brand-mark';

// Ikon aplikasi (Add to Home Screen, notifikasi, Apple): logo Scentplus putih di latar Dark Slate Grey
export function appIcon(size: number): ImageResponse {
  const mark = Math.round(size * 0.64);
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#283d3b' }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={SCENTPLUS_MARK_WHITE} width={mark} height={mark} alt="" />
      </div>
    ),
    { width: size, height: size },
  );
}
