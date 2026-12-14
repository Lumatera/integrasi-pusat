'use client';

import Link from 'next/link';
import { useActionState, useState } from 'react';
import { loginAction } from './actions';

export function LoginForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState(loginAction, undefined);
  const [show, setShow] = useState(false);
  return (
    <form action={action}>
      <div>
        <h1>Pusat Integrasi</h1>
        <p className="muted small">Masuk dengan akun kamu.</p>
      </div>
      <input type="hidden" name="next" value={next} />
      <label>Login<input name="login" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} required aria-describedby={state?.error ? "login-err" : undefined} /></label>
      <div className="login-field">
        <label htmlFor="login-pw">Password</label>
        <div className="pw-field">
          <input id="login-pw" name="password" type={show ? 'text' : 'password'} autoComplete="current-password" autoCapitalize="none" autoCorrect="off" spellCheck={false} required aria-describedby={state?.error ? "login-err" : undefined} />
          <button type="button" className="pw-toggle" onClick={() => setShow((v) => !v)} aria-pressed={show} aria-controls="login-pw"
            aria-label={show ? 'Sembunyikan password' : 'Tampilkan password'} title={show ? 'Sembunyikan password' : 'Tampilkan password'}>
            {show ? (
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.9 5.1A10.4 10.4 0 0 1 12 5c6.5 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.2M6.6 6.6C3.9 8.3 2 12 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6" /></svg>
            ) : (
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>
            )}
          </button>
        </div>
      </div>
      {state?.error ? <p className="err" id="login-err" role="alert">{state.error}</p> : null}
      <button className="btn" type="submit" disabled={pending}>{pending ? 'Memeriksa…' : 'Masuk'}</button>
      <div className="login-links">
        <Link href="/lupa-password">Lupa password?</Link>
        <span><span className="muted">Belum punya akun?</span> <Link href="/daftar">Daftar</Link></span>
      </div>
    </form>
  );
}
