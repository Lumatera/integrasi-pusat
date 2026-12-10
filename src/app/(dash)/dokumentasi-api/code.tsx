'use client';

import { useState } from 'react';

// Blok kode dengan tombol salin; bila lebih dari satu contoh, tampil sebagai tab (curl / JavaScript / Python).
export function Code({ samples, label }: { samples: { lang: string; code: string }[]; label?: string }) {
  const [i, setI] = useState(0);
  const [copied, setCopied] = useState(false);
  const cur = samples[i];
  const copy = async () => {
    try { await navigator.clipboard.writeText(cur.code); setCopied(true); setTimeout(() => setCopied(false), 1600); } catch { /* izin clipboard ditolak */ }
  };
  return (
    <div className="codeblock">
      <div className="codeblock-bar">
        {samples.length > 1 ? (
          <div className="codeblock-tabs" role="tablist" aria-label={label ?? 'Contoh kode'}>
            {samples.map((s, k) => (
              <button key={s.lang} type="button" role="tab" aria-selected={k === i} onClick={() => setI(k)}>{s.lang}</button>
            ))}
          </div>
        ) : <span className="codeblock-lang">{cur.lang}</span>}
        <button type="button" className="codeblock-copy" onClick={copy} aria-live="polite">{copied ? 'Tersalin' : 'Salin'}</button>
      </div>
      <pre><code>{cur.code}</code></pre>
    </div>
  );
}
