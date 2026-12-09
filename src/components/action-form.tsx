'use client';

import { useActionState } from 'react';

type State = { ok?: string; error?: string } | undefined;

// Form generik untuk server action: tombol simpan, status menyimpan, dan pesan hasil. Isi form dikirim dari server.
// label: nama lengkap tombol untuk pembaca layar bila teks tombol sama di banyak baris (mis. "Simpan" per CS).
// pendingLabel: teks saat proses (default "Menyimpan…"). Wilayah pesan selalu ada (aria-live) supaya hasil diumumkan.
export function ActionForm({ action, submit, children, confirmText, inline, danger, label, pendingLabel = 'Menyimpan…' }: {
  action: (s: State, f: FormData) => Promise<State>; submit: string; children?: React.ReactNode; confirmText?: string; inline?: boolean; danger?: boolean;
  label?: string; pendingLabel?: string;
}) {
  const [s, act, pending] = useActionState<State, FormData>(action, undefined);
  return (
    <form action={act} className={inline ? 'row' : 'stack'} style={{ gap: 8, flexWrap: 'wrap' }}
      onSubmit={confirmText ? (e) => { if (!confirm(confirmText)) e.preventDefault(); } : undefined}>
      {children}
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button className={`btn${danger ? ' ghost neg' : inline ? ' ghost' : ''}`} type="submit" disabled={pending} aria-label={label}>{pending ? pendingLabel : submit}</button>
        <span className={`small${s?.error ? ' neg' : s?.ok ? ' pos' : ''}`} aria-live="polite">{s?.error ?? s?.ok ?? ''}</span>
      </div>
    </form>
  );
}
