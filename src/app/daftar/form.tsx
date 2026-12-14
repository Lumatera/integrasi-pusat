'use client';

import Link from 'next/link';
import { useActionState } from 'react';
import { signupAction } from './actions';

export interface InviteView { valid: boolean; label: string }

export function SignupForm({ divisions, invite, token }: { divisions: { key: string; name: string }[]; invite: InviteView | null; token: string }) {
  const [state, action, pending] = useActionState(signupAction, undefined);

  if (state?.ok) {
    return (
      <div className="login-card" role="status">
        <h1>{state.active ? 'Akun aktif' : 'Pendaftaran terkirim'}</h1>
        <p>{state.ok}</p>
        <Link className="btn" href="/login">Ke halaman masuk</Link>
      </div>
    );
  }

  if (invite && !invite.valid) {
    return (
      <div className="login-card" role="alert">
        <h1>Link undangan tidak berlaku</h1>
        <p>Link ini sudah dipakai, dicabut, atau kedaluwarsa. Minta link baru ke Developer atau Superadmin, atau daftar biasa dengan persetujuan.</p>
        <div className="login-links"><Link href="/daftar">Daftar dengan persetujuan</Link><Link href="/login">Masuk</Link></div>
      </div>
    );
  }

  const err = state?.error ? 'daftar-err' : undefined;
  return (
    <form action={action}>
      <div>
        <h1>Daftar akun</h1>
        <p className="muted small">
          {invite?.valid
            ? `Kamu diundang untuk ${invite.label}. Akun langsung aktif setelah dibuat.`
            : 'Akun baru bisa dipakai setelah disetujui Developer atau Superadmin.'}
        </p>
      </div>
      <input type="hidden" name="undangan" value={token} />
      <div className="hp-field" aria-hidden="true">
        <label>Website<input name="website" tabIndex={-1} autoComplete="off" /></label>
      </div>
      <label>Nama lengkap<input name="full_name" autoComplete="name" required maxLength={80} aria-describedby={err} /></label>
      <label>Username<input name="username" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} required
        pattern="[a-z0-9._\-]{3,40}" title="3–40 karakter: huruf kecil, angka, titik, minus, garis bawah" aria-describedby={err} /></label>
      <label>Email<input name="email" type="email" autoComplete="email" autoCapitalize="none" spellCheck={false} aria-describedby="kontak-hint" /></label>
      <label>Nomor WhatsApp<input name="phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="0812 3456 7890" aria-describedby="kontak-hint" /></label>
      <p className="muted small" id="kontak-hint">Isi minimal salah satu. Link reset password dikirim ke sini.</p>
      {invite?.valid ? null : (
        <>
          <label>Divisi yang dituju
            <select name="division" defaultValue="">
              <option value="">Belum tahu</option>
              {divisions.map((d) => <option key={d.key} value={d.key}>{d.name}</option>)}
            </select>
          </label>
          <label>Catatan untuk admin (opsional)<textarea name="note" rows={2} maxLength={500} placeholder="mis. host baru shift malam" /></label>
        </>
      )}
      <label>Password<input name="password" type="password" autoComplete="new-password" minLength={8} required aria-describedby={err} /></label>
      <label>Ulangi password<input name="again" type="password" autoComplete="new-password" minLength={8} required aria-describedby={err} /></label>
      {state?.error ? <p className="err" id="daftar-err" role="alert">{state.error}</p> : null}
      <button className="btn" type="submit" disabled={pending}>{pending ? 'Mengirim…' : invite?.valid ? 'Buat akun' : 'Kirim pendaftaran'}</button>
      <div className="login-links"><span className="muted">Sudah punya akun?</span><Link href="/login">Masuk</Link></div>
    </form>
  );
}
