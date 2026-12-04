'use client';

import { useRouter } from 'next/navigation';

const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

// Pilihan bulan & tahun untuk Pengaturan Live; mengganti pilihan langsung membuka bulan itu
export function MonthYearPicker({ month, baseQuery, anchor }: { month: string; baseQuery: string; anchor?: string }) {
  const router = useRouter();
  const [y, m] = month.split('-').map(Number);
  const now = new Date().getFullYear();
  const years = Array.from({ length: Math.max(now + 1, y) - 2024 + 1 }, (_, i) => 2024 + i);
  const go = (yy: number, mm: number) => {
    const q = new URLSearchParams(baseQuery); q.set('bulan', `${yy}-${String(mm).padStart(2, '0')}`); q.delete('edit');
    router.push(`/live/pengaturan?${q}${anchor ? `#${anchor}` : ''}`);
  };
  return (
    <span className="row" style={{ gap: 6 }}>
      <select aria-label="Bulan" value={m} onChange={(e) => go(y, Number(e.target.value))}>
        {BULAN.map((b, i) => <option key={b} value={i + 1}>{b}</option>)}
      </select>
      <select aria-label="Tahun" value={y} onChange={(e) => go(Number(e.target.value), m)}>
        {years.map((yy) => <option key={yy} value={yy}>{yy}</option>)}
      </select>
    </span>
  );
}
