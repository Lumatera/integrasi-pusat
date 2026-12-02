'use client';

import { useActionState } from 'react';

type State = { ok?: string; error?: string } | undefined;

// Form generik untuk server action: tombol simpan, status menyimpan, dan pesan hasil. Isi form dikirim dari server.
export function ActionForm({ action, submit, children, confirmText, inline, danger }: {
  action: (s: State, f: FormData) => Promise<State>; submit: string; children?: React.ReactNode; confirmText?: string; inline?: boolean; danger?: boolean;
}) {
  const [s, act, pending] = useActionState<State, FormData>(action, undefined);
  return (
    <form action={act} className={inline ? 'row' : 'stack'} style={{ gap: 8, flexWrap: 'wrap' }}
      onSubmit={confirmText ? (e) => { if (!confirm(confirmText)) e.preventDefault(); } : undefined}>
      {children}
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button className={`btn${danger ? ' ghost neg' : inline ? ' ghost' : ''}`} type="submit" disabled={pending}>{pending ? 'Menyimpan…' : submit}</button>
        {s?.error ? <span className="small neg" role="alert">{s.error}</span> : null}
        {s?.ok ? <span className="small" role="status">{s.ok}</span> : null}
      </div>
    </form>
  );
}
