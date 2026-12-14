'use client';

import { useActionState, useState } from 'react';
import { AccessFields, type Div } from './admin-forms';
import {
  approveSignupAction, createInviteAction, rejectSignupAction, resetLinkAction, revokeInviteAction, saveMyContactAction, setUserContactAction, type AccountState,
} from './account-actions';

type Action = (s: AccountState | undefined, f: FormData) => Promise<AccountState>;
const useForm = (a: Action) => useActionState<AccountState | undefined, FormData>(a, undefined);
export interface HostOpt { code: string; name: string }

function Msg({ s }: { s: AccountState | undefined }) {
  const [copied, setCopied] = useState(false);
  if (!s) return null;
  return (
    <div className="stack" style={{ gap: 4 }}>
      {s.error ? <span className="small neg" role="alert">{s.error}</span> : null}
      {s.ok ? <span className="small" role="status">{s.ok}</span> : null}
      {s.link ? (
        <div className="row" style={{ gap: 6 }}>
          <code style={{ userSelect: 'all', wordBreak: 'break-all' }}>{s.link}</code>
          <button type="button" className="btn ghost" onClick={() => navigator.clipboard?.writeText(s.link!).then(() => setCopied(true))}>
            {copied ? 'Tersalin' : 'Salin link'}
          </button>
        </div>
      ) : null}
    </div>
  );
}

function HostSelect({ hosts, required }: { hosts: HostOpt[]; required?: boolean }) {
  return (
    <select name="host_code" defaultValue="" aria-label="Host" required={required}>
      <option value="">{required ? 'Pilih host' : 'Bukan akun host'}</option>
      {hosts.map((h) => <option key={h.code} value={h.code}>{h.name} ({h.code})</option>)}
    </select>
  );
}

export function ApproveForm({ id, division, divisions, hosts, canDev }: { id: string; division: string | null; divisions: Div[]; hosts: HostOpt[]; canDev: boolean }) {
  const [s, act, pending] = useForm(approveSignupAction);
  return (
    <form action={act} className="stack" style={{ gap: 6 }}>
      <input type="hidden" name="id" value={id} />
      <div className="row" style={{ gap: 6 }}>
        <AccessFields divisions={divisions} division={division} divisionRole="staff" canDev={canDev} />
        <HostSelect hosts={hosts} />
        <button className="btn" type="submit" disabled={pending}>{pending ? 'Menyimpan…' : 'Setujui'}</button>
      </div>
      <Msg s={s} />
    </form>
  );
}

export function RejectForm({ id, name }: { id: string; name: string }) {
  const [s, act, pending] = useForm(rejectSignupAction);
  return (
    <form action={act} className="row" style={{ gap: 6 }}
      onSubmit={(e) => { if (!confirm(`Tolak permintaan akun "${name}"? Datanya dihapus.`)) e.preventDefault(); }}>
      <input type="hidden" name="id" value={id} />
      <input name="reason" placeholder="Alasan (opsional)" aria-label="Alasan penolakan" maxLength={200} />
      <button className="btn ghost" type="submit" disabled={pending}>{pending ? 'Memproses…' : 'Tolak'}</button>
      <Msg s={s} />
    </form>
  );
}

export function InviteForm({ divisions, hosts }: { divisions: Div[]; hosts: HostOpt[] }) {
  const [s, act, pending] = useForm(createInviteAction);
  const [kind, setKind] = useState<'divisi' | 'host'>('divisi');
  return (
    <form action={act} className="stack" style={{ gap: 8 }}>
      <div className="row" style={{ gap: 8 }}>
        <select name="kind" value={kind} onChange={(e) => setKind(e.target.value as 'divisi' | 'host')} aria-label="Jenis undangan">
          <option value="divisi">Anggota divisi</option>
          <option value="host">Akun host (portal Saya)</option>
        </select>
        {kind === 'host' ? <HostSelect hosts={hosts} required /> : (
          <>
            <select name="division" defaultValue="" aria-label="Divisi" required>
              <option value="">Pilih divisi</option>
              {divisions.map((d) => <option key={d.key} value={d.key}>{d.name}</option>)}
            </select>
            <select name="division_role" defaultValue="staff" aria-label="Peran divisi">
              <option value="staff">Staff (lihat saja)</option>
              <option value="leader">Leader (lihat + ubah)</option>
            </select>
          </>
        )}
        <label className="row small" style={{ gap: 6 }}>Berlaku
          <input name="days" type="number" min={1} max={30} defaultValue={7} style={{ width: 64 }} aria-label="Berlaku (hari)" /> hari
        </label>
        <input name="note" placeholder="Untuk siapa (opsional)" maxLength={200} aria-label="Catatan undangan" />
        <button className="btn" type="submit" disabled={pending}>{pending ? 'Membuat…' : 'Buat link undangan'}</button>
      </div>
      <Msg s={s} />
    </form>
  );
}

export function RevokeInviteButton({ id }: { id: string }) {
  const [s, act, pending] = useForm(revokeInviteAction);
  return (
    <form action={act} className="row" style={{ gap: 6 }}>
      <input type="hidden" name="id" value={id} />
      <button className="btn ghost" type="submit" disabled={pending}>{pending ? 'Mencabut…' : 'Cabut'}</button>
      <Msg s={s} />
    </form>
  );
}

export function ResetLinkButton({ id }: { id: string }) {
  const [s, act, pending] = useForm(resetLinkAction);
  return (
    <form action={act} className="stack" style={{ gap: 4 }}>
      <input type="hidden" name="id" value={id} />
      <button className="btn ghost" type="submit" disabled={pending}>{pending ? 'Membuat…' : 'Link reset'}</button>
      <Msg s={s} />
    </form>
  );
}

// Nomor WA ditampilkan dalam bentuk lokal (0812…) supaya mudah dibaca; disimpan sebagai 62812….
const localPhone = (p: string | null) => (p ? `0${p.slice(2)}` : '');

export function ContactForm({ id, phone, email, compact }: { id?: string; phone: string | null; email: string | null; compact?: boolean }) {
  const [s, act, pending] = useForm(id ? setUserContactAction : saveMyContactAction);
  return (
    <form action={act} className="stack" style={{ gap: 6 }}>
      {id ? <input type="hidden" name="id" value={id} /> : null}
      <div className="row" style={{ gap: 6 }}>
        <input name="phone" type="tel" inputMode="tel" autoComplete={id ? 'off' : 'tel'} placeholder="0812 3456 7890"
          defaultValue={localPhone(phone)} aria-label="Nomor WhatsApp" style={compact ? { width: 150 } : undefined} />
        <input name="email" type="email" autoComplete={id ? 'off' : 'email'} placeholder="Email" defaultValue={email ?? ''}
          aria-label="Email" style={compact ? { width: 190 } : undefined} />
        {id ? null : <input name="current_password" type="password" autoComplete="current-password" placeholder="Password saat ini" aria-label="Password saat ini" required />}
        <button className={compact ? 'btn ghost' : 'btn'} type="submit" disabled={pending}>{pending ? 'Menyimpan…' : 'Simpan'}</button>
      </div>
      <Msg s={s} />
    </form>
  );
}
