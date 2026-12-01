'use client';

import { useActionState } from 'react';
import { authorizeAction, type AuthState } from './actions';

export function AuthorizeButton({ id, label }: { id: string; label: string }) {
  const [state, action, pending] = useActionState<AuthState | undefined, FormData>(authorizeAction, undefined);
  return (
    <form action={action} className="row" style={{ gap: 6 }}>
      <input type="hidden" name="id" value={id} />
      <button className="btn ghost" type="submit" disabled={pending}>{pending ? 'Menyiapkan…' : label}</button>
      {state?.error ? <span className="small neg" role="alert">{state.error}</span> : null}
    </form>
  );
}
