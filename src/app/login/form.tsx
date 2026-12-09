'use client';

import { useActionState } from 'react';
import { loginAction } from './actions';

export function LoginForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState(loginAction, undefined);
  return (
    <form action={action}>
      <div>
        <h1>Pusat Integrasi</h1>
        <p className="muted small">Masuk dengan akun admin.</p>
      </div>
      <input type="hidden" name="next" value={next} />
      <label>Login<input name="login" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} required aria-describedby={state?.error ? "login-err" : undefined} /></label>
      <label>Password<input name="password" type="password" autoComplete="current-password" required aria-describedby={state?.error ? "login-err" : undefined} /></label>
      {state?.error ? <p className="err" id="login-err" role="alert">{state.error}</p> : null}
      <button className="btn" type="submit" disabled={pending}>{pending ? 'Memeriksa…' : 'Masuk'}</button>
    </form>
  );
}
