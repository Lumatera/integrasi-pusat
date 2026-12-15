'use client';

import { useActionState } from 'react';
import {
  addConnectionAction, addUserAction, changePasswordAction, saveDivisionModulesAction, setUserAccessAction, createApiClientAction, deleteConnectionAction, deleteUserAction,
  savePushKeyAction, saveSecretAction, testWaAction, testMetaAction, type AdminState,
} from './admin-actions';

type Action = (s: AdminState | undefined, f: FormData) => Promise<AdminState>;

function Msg({ s }: { s: AdminState | undefined }) {
  if (!s) return null;
  return (
    <div className="stack" style={{ gap: 4 }}>
      {s.error ? <span className="small neg" role="alert">{s.error}</span> : null}
      {s.ok ? <span className="small" role="status">{s.ok}</span> : null}
      {s.apiKey ? <code style={{ userSelect: 'all', wordBreak: 'break-all' }}>{s.apiKey}</code> : null}
    </div>
  );
}

function useForm(action: Action) {
  return useActionState<AdminState | undefined, FormData>(action, undefined);
}

export interface Div { key: string; name: string }

export function AccessFields({ divisions, role, division, divisionRole, canDev }: { divisions: Div[]; role?: string; division?: string | null; divisionRole?: string | null; canDev: boolean }) {
  return (
    <>
      <select name="role" defaultValue={role ?? 'member'} aria-label="Peran">
        <option value="member">Anggota divisi</option>
        <option value="superadmin">Superadmin</option>
        <option value="ceo">CEO (lihat semua, Sistem hanya baca)</option>
        {canDev || role === 'developer' ? <option value="developer">Developer</option> : null}
      </select>
      <select name="division" defaultValue={division ?? ''} aria-label="Divisi">
        <option value="">Tanpa divisi</option>
        {divisions.map((d) => <option key={d.key} value={d.key}>{d.name}</option>)}
      </select>
      <select name="division_role" defaultValue={divisionRole ?? ''} aria-label="Peran divisi">
        <option value="">–</option>
        <option value="leader">Leader (lihat + ubah)</option>
        <option value="staff">Staff (lihat saja)</option>
      </select>
    </>
  );
}

export function AddUserForm({ divisions, canDev }: { divisions: Div[]; canDev: boolean }) {
  const [s, act, pending] = useForm(addUserAction);
  return (
    <form action={act} className="stack" style={{ gap: 8 }}>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <input aria-label="Username (min. 3 karakter)" name="username" placeholder="Username (min. 3 karakter)" autoComplete="off" required />
        <input aria-label="Email (opsional)" name="email" type="email" placeholder="Email (opsional)" autoComplete="off" />
        <input aria-label="Password awal (min. 8 karakter)" name="password" type="password" placeholder="Password awal (min. 8 karakter)" autoComplete="new-password" required />
        <AccessFields divisions={divisions} canDev={canDev} />
        <button className="btn" type="submit" disabled={pending}>{pending ? 'Menyimpan…' : 'Tambah akun'}</button>
      </div>
      <Msg s={s} />
    </form>
  );
}

export function UserAccessForm({ id, role, division, divisionRole, divisions, canDev }: { id: string; role: string; division: string | null; divisionRole: string | null; divisions: Div[]; canDev: boolean }) {
  const [s, act, pending] = useForm(setUserAccessAction);
  return (
    <form action={act} className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
      <input type="hidden" name="id" value={id} />
      <AccessFields divisions={divisions} role={role} division={division} divisionRole={divisionRole} canDev={canDev} />
      <button className="btn ghost" type="submit" disabled={pending}>{pending ? 'Menyimpan…' : 'Simpan'}</button>
      <Msg s={s} />
    </form>
  );
}

export function DivisionModulesForm({ divisions, modules, current }: { divisions: Div[]; modules: { key: string; label: string }[]; current: string[] }) {
  const [s, act, pending] = useForm(saveDivisionModulesAction);
  const has = new Set(current);
  return (
    <form action={act} className="stack" style={{ gap: 8 }}>
      <div className="table-wrap">
        <table className="t">
          <thead><tr><th>Divisi</th>{modules.map((m) => <th key={m.key} style={{ textAlign: 'center' }}>{m.label}</th>)}</tr></thead>
          <tbody>
            {divisions.map((d) => (
              <tr key={d.key}>
                <td>{d.name}</td>
                {modules.map((m) => (
                  <td key={m.key} style={{ textAlign: 'center' }}>
                    <input type="checkbox" name={`dm:${d.key}:${m.key}`} defaultChecked={has.has(`${d.key}:${m.key}`)} aria-label={`${d.name} boleh membuka ${m.label}`} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="row" style={{ gap: 8 }}>
        <button className="btn" type="submit" disabled={pending}>{pending ? 'Menyimpan…' : 'Simpan akses modul'}</button>
        <Msg s={s} />
      </div>
    </form>
  );
}

export function DeleteButton({ kind, id, name }: { kind: 'user' | 'connection'; id: string; name: string }) {
  const [s, act, pending] = useForm(kind === 'user' ? deleteUserAction : deleteConnectionAction);
  const question = kind === 'user'
    ? `Hapus akun admin "${name}"? Akun ini tidak bisa login lagi.`
    : `Hapus koneksi "${name}"? Kunci rahasia dan token di Vault ikut dihapus. Tindakan ini tidak bisa dibatalkan.`;
  return (
    <form action={act} onSubmit={(e) => { if (!confirm(question)) e.preventDefault(); }} className="row" style={{ gap: 6 }}>
      <input type="hidden" name="id" value={id} />
      <button className="btn ghost neg" type="submit" disabled={pending}>{pending ? 'Menghapus…' : 'Hapus'}</button>
      <Msg s={s} />
    </form>
  );
}

export function AddConnectionForm() {
  const [s, act, pending] = useForm(addConnectionAction);
  return (
    <form action={act} className="stack" style={{ gap: 8 }}>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <select name="marketplace" defaultValue="shopee" aria-label="Marketplace">
          <option value="shopee">Shopee</option>
          <option value="tiktok">TikTok Shop</option>
          <option value="wacommerce">WhatsApp Commerce</option>
          <option value="meta_ads">Meta Ads (Facebook &amp; Instagram)</option>
        </select>
        <select name="environment" defaultValue="production" aria-label="Lingkungan">
          <option value="production">Production</option>
          <option value="sandbox">Sandbox</option>
        </select>
        <input aria-label="Label aplikasi" name="label" placeholder="Label aplikasi" />
        <input aria-label="Partner ID" name="partner_id" placeholder="Partner ID" />
        <input aria-label="App Key (opsional)" name="app_key" placeholder="App Key (opsional)" />
        <button className="btn" type="submit" disabled={pending}>{pending ? 'Menyimpan…' : 'Tambah koneksi'}</button>
      </div>
      <Msg s={s} />
    </form>
  );
}

export function SecretForm({ conns }: { conns: { id: string; name: string }[] }) {
  const [s, act, pending] = useForm(saveSecretAction);
  return (
    <form action={act} className="stack" style={{ gap: 8 }}>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <select name="id" defaultValue="" aria-label="Koneksi" required>
          <option value="" disabled>Pilih koneksi</option>
          {conns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <input aria-label="Partner Key / App Secret / API key WhatsApp / token Meta" name="secret" type="password" placeholder="Partner Key / App Secret / API key / token Meta" autoComplete="off" size={34} />
        <input aria-label="Service ID (TikTok, opsional)" name="service_id" placeholder="Service ID (TikTok, opsional)" autoComplete="off" />
        <button className="btn" type="submit" disabled={pending}>{pending ? 'Menyimpan…' : 'Simpan ke Vault'}</button>
      </div>
      <Msg s={s} />
    </form>
  );
}

export function PushKeyForm() {
  const [s, act, pending] = useForm(savePushKeyAction);
  return (
    <form action={act} className="stack" style={{ gap: 8 }}>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <input aria-label="Push Key" name="secret" type="password" placeholder="Push Key" autoComplete="off" size={30} required />
        <button className="btn" type="submit" disabled={pending}>{pending ? 'Menyimpan…' : 'Simpan Push Key'}</button>
      </div>
      <Msg s={s} />
    </form>
  );
}

export function ApiClientForm() {
  const [s, act, pending] = useForm(createApiClientAction);
  return (
    <form action={act} className="stack" style={{ gap: 8 }}>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <input aria-label="Nama sistem, mis. Dashboard KOL" name="name" placeholder="Nama sistem, mis. Dashboard KOL" required />
        <input aria-label="Scope, pisahkan dengan koma" name="scopes" defaultValue="connections:read" placeholder="Scope, pisahkan dengan koma" size={40} />
        <button className="btn" type="submit" disabled={pending}>{pending ? 'Membuat…' : 'Buat kunci API'}</button>
      </div>
      <p className="small muted">
        Untuk AI (Hermes, Claude, ChatGPT) lewat server MCP <code>/api/mcp</code>: isi scope <code>mcp:read</code>. Tambah <code>buyers:read</code> bila
        AI boleh membaca data pribadi pembeli, <code>finance:read</code> untuk keuangan, <code>hr:read</code> untuk komisi &amp; kehadiran, dan <code>wild:read</code> untuk Wild Series. Buat satu kunci per aplikasi AI agar bisa dicabut terpisah.
      </p>
      <Msg s={s} />
    </form>
  );
}

export function WaTestButton({ id }: { id: string }) {
  const [s, act, pending] = useForm(testWaAction);
  return (
    <form action={act} className="row" style={{ gap: 6 }}>
      <input type="hidden" name="id" value={id} />
      <button className="btn ghost" type="submit" disabled={pending}>{pending ? 'Mengetes…' : 'Tes koneksi'}</button>
      <Msg s={s} />
    </form>
  );
}

export function ChangePasswordForm() {
  const [s, act, pending] = useForm(changePasswordAction);
  return (
    <form action={act} className="stack" style={{ gap: 8 }}>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <input aria-label="Password lama" name="old" type="password" placeholder="Password lama" autoComplete="current-password" required />
        <input aria-label="Password baru (min. 8 karakter)" name="new" type="password" placeholder="Password baru (min. 8 karakter)" autoComplete="new-password" required />
        <input aria-label="Ulangi password baru" name="again" type="password" placeholder="Ulangi password baru" autoComplete="new-password" required />
        <button className="btn" type="submit" disabled={pending}>{pending ? 'Menyimpan…' : 'Ganti password'}</button>
      </div>
      <Msg s={s} />
    </form>
  );
}

export function MetaTestButton({ id }: { id: string }) {
  const [s, act, pending] = useForm(testMetaAction);
  return (
    <form action={act} className="row" style={{ gap: 6 }}>
      <input type="hidden" name="id" value={id} />
      <button className="btn ghost" type="submit" disabled={pending}>{pending ? 'Mengetes…' : 'Tes token & tarik data'}</button>
      <Msg s={s} />
    </form>
  );
}
