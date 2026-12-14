'use client';

import Link from 'next/link';
import { useActionState } from 'react';
import { resetAction } from './actions';

export function ResetForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState(resetAction, undefined);
  if (state?.ok) {
    return (
      <div className="login-card" role="status">
        <h1>Password diganti</h1>
        <p>{state.ok}</p>
        <Link className="btn" href="/login">Masuk</Link>
      </div>
    );
  }
  const err = state?.error ? 'reset-err' : undefined;
  return (
    <form action={action}>
      <div>
        <h1>Buat password baru</h1>
        <p className="muted small">Minimal 8 karakter. Setelah disimpan, semua perangkat yang masih masuk akan dikeluarkan.</p>
      </div>
      <input type="hidden" name="token" value={token} />
      <label>Password baru<input name="password" type="password" autoComplete="new-password" minLength={8} required aria-describedby={err} /></label>
      <label>Ulangi password baru<input name="again" type="password" autoComplete="new-password" minLength={8} required aria-describedby={err} /></label>
      {state?.error ? <p className="err" id="reset-err" role="alert">{state.error}</p> : null}
      <button className="btn" type="submit" disabled={pending}>{pending ? 'Menyimpan…' : 'Simpan password baru'}</button>
    </form>
  );
}
