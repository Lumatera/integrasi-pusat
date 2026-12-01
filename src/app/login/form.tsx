'use client';

import { useActionState } from 'react';
import { loginAction } from './actions';

export function LoginForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState(loginAction, undefined);
  return (
    <form action={action}>
      <div>
        <h1>Pusat Integrasi</h1>
        <p className="muted small">Masuk dengan akun admin yang sama dengan dashboard lama.</p>
      </div>
      <input type="hidden" name="next" value={next} />
      <label>Login<input name="login" autoComplete="username" required /></label>
      <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
      {state?.error ? <p className="err" role="alert">{state.error}</p> : null}
      <button className="btn" type="submit" disabled={pending}>{pending ? 'Memeriksa…' : 'Masuk'}</button>
    </form>
  );
}
