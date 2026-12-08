'use client';

import { useRef, useState } from 'react';
import { formatIdNumber } from '@/components/number-inputs';

// Isi target TikTok/Shopee yang sama ke semua host satu tipe kerja di form Target
// (belum tersimpan sampai klik "Simpan target"). Kolom host ditandai data-wt="full_time" / "freelance" / "part_time".
type WT = 'full_time' | 'freelance' | 'part_time';
const LABEL: Record<WT, string> = { full_time: 'Full-Time', freelance: 'Freelance', part_time: 'Part-Time' };

export function TargetFill({ counts }: { counts: Record<WT, number> }) {
  const ref = useRef<HTMLDivElement>(null);
  const [onlyEmpty, setOnlyEmpty] = useState(false);
  const [msg, setMsg] = useState('');
  const apply = (wt: WT) => {
    const form = ref.current?.closest('form'); if (!form) return;
    // Isian tidak dikendalikan React (pemformat angka mengubah nilainya saat diketik), jadi dibaca langsung
    const read = (pl: string) => ref.current?.querySelector<HTMLInputElement>(`input[data-fill="${wt}:${pl}"]`)?.value ?? '';
    const tt = read('tiktok'); const sp = read('shopee');
    let n = 0;
    form.querySelectorAll<HTMLInputElement>(`input[data-wt="${wt}"]`).forEach((el) => {
      const v = el.name.endsWith(':tiktok') ? tt : sp;
      if (!v.trim() || (onlyEmpty && el.value.trim())) return;
      el.value = formatIdNumber(v, false); n += 1;
    });
    setMsg(n ? `${n} kolom host ${LABEL[wt]} terisi. Periksa lalu klik "Simpan target".` : `Isi target TikTok atau Shopee untuk ${LABEL[wt]} dulu.`);
  };
  return (
    <div ref={ref} className="target-fill">
      {(['full_time', 'freelance', 'part_time'] as WT[]).map((wt) => (
        <div key={wt} className="row" style={{ gap: 8, flexWrap: 'wrap', width: '100%' }}>
          <b style={{ minWidth: 120 }}>{LABEL[wt]} <span className="small muted">({counts[wt]} host)</span></b>
          {(['tiktok', 'shopee'] as const).map((pl) => (
            <input key={pl} data-fill={`${wt}:${pl}`}
              placeholder={`Target ${pl === 'tiktok' ? 'TikTok' : 'Shopee'} per host`} inputMode="numeric" aria-label={`Target ${pl} per host ${LABEL[wt]}`} />
          ))}
          <button type="button" className="btn ghost" disabled={!counts[wt]} onClick={() => apply(wt)}>Terapkan ke host {LABEL[wt]}</button>
        </div>
      ))}
      <label className="row small" style={{ gap: 6 }}><input type="checkbox" checked={onlyEmpty} onChange={(e) => setOnlyEmpty(e.target.checked)} /> Hanya isi host yang targetnya masih kosong</label>
      {msg ? <span className="small muted">{msg}</span> : null}
    </div>
  );
}
