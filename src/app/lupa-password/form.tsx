'use client';

import Link from 'next/link';
import { useActionState } from 'react';
import { forgotAction } from './actions';

export function ForgotForm() {
  const [state, action, pending] = useActionState(forgotAction, undefined);
  if (state?.ok) {
    return (
      <div className="login-card" role="status">
        <h1>Cek email atau WhatsApp</h1>
        <p>{state.ok}</p>
        <div className="login-links"><Link href="/login">Kembali ke halaman masuk</Link></div>
      </div>
    );
  }
  return (
    <form action={action}>
      <div>
        <h1>Lupa password</h1>
        <p className="muted small">Kami kirim link untuk membuat password baru ke email atau WhatsApp yang terdaftar di akunmu.</p>
      </div>
      <label>Username, email, atau nomor WhatsApp
        <input name="login" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} required
          aria-describedby={state?.error ? 'lupa-err' : undefined} />
      </label>
      {state?.error ? <p className="err" id="lupa-err" role="alert">{state.error}</p> : null}
      <button className="btn" type="submit" disabled={pending}>{pending ? 'Mengirim…' : 'Kirim link reset'}</button>
      <div className="login-links"><Link href="/login">Kembali ke halaman masuk</Link></div>
    </form>
  );
}
