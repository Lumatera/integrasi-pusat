'use client';

import { useRef, useState } from 'react';

// Isi target TikTok/Shopee yang sama ke semua host di form Target (belum tersimpan sampai klik "Simpan target")
export function TargetFill() {
  const ref = useRef<HTMLDivElement>(null);
  const [tt, setTt] = useState(''); const [sp, setSp] = useState(''); const [msg, setMsg] = useState('');
  const apply = (onlyEmpty: boolean) => {
    const form = ref.current?.closest('form'); if (!form) return;
    let n = 0;
    form.querySelectorAll<HTMLInputElement>('input[name^="t:"]').forEach((el) => {
      const m = el.name.match(/^t:([A-Z0-9_]+):(tiktok|shopee)$/); if (!m) return; // lewati baris Divisi (t::...)
      const v = m[2] === 'tiktok' ? tt : sp;
      if (!v.trim() || (onlyEmpty && el.value.trim())) return;
      el.value = v; n += 1;
    });
    setMsg(n ? `${n} kolom terisi. Periksa lalu klik "Simpan target".` : 'Isi nilai TikTok atau Shopee dulu.');
  };
  return (
    <div ref={ref} className="target-fill">
      <b style={{ minWidth: 120 }}>Isi semua host</b>
      <input value={tt} onChange={(e) => setTt(e.target.value)} placeholder="Target TikTok per host" inputMode="numeric" aria-label="Target TikTok untuk semua host" />
      <input value={sp} onChange={(e) => setSp(e.target.value)} placeholder="Target Shopee per host" inputMode="numeric" aria-label="Target Shopee untuk semua host" />
      <button type="button" className="btn ghost" onClick={() => apply(false)}>Terapkan ke semua</button>
      <button type="button" className="btn ghost" onClick={() => apply(true)}>Isi yang kosong saja</button>
      {msg ? <span className="small muted">{msg}</span> : null}
    </div>
  );
}
