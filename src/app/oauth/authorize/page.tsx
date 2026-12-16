import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth';
import { loadUser, scopesFor } from '@/lib/mcp/oauth';
import { decideAction } from './actions';
import { parseAuthz } from './_lib';

export const metadata = { title: 'Sambungkan aplikasi AI · Pusat Integrasi' };

const SCOPE_TEXT: Record<string, string> = {
  'mcp:read': 'Penjualan, produk, live, video, iklan, KOL & affiliate, traffic, listing, dan promo',
  'finance:read': 'Keuangan: settlement, penarikan, pesanan belum settle',
  'buyers:read': 'Data pribadi pembeli (nama, telepon, alamat)',
  'hr:read': 'Kehadiran host dan komisi CS',
  'wild:read': 'Data Wild Series',
};

export default function AuthorizePage({ searchParams }: PageProps<'/oauth/authorize'>) {
  return (
    <main className="login">
      <Suspense fallback={null}>
        <Inner searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Inner({ searchParams }: { searchParams: PageProps<'/oauth/authorize'>['searchParams'] }) {
  const raw = await searchParams;
  const sp = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, typeof v === 'string' ? v : undefined]));
  const parsed = await parseAuthz(sp);
  if ('error' in parsed) {
    return (
      <div className="oauth-card">
        <h1>Tidak bisa menyambungkan</h1>
        <p className="err" role="alert">{parsed.error}</p>
      </div>
    );
  }
  const session = await getSession();
  if (!session) {
    const qs = new URLSearchParams(Object.entries(sp).filter(([, v]) => v) as [string, string][]);
    redirect('/login?next=' + encodeURIComponent('/oauth/authorize?' + qs));
  }
  const user = await loadUser(session.adminId);
  const scopes = user ? scopesFor(user) : null;
  const r = parsed.ok;
  if (!user || !scopes) {
    return (
      <div className="oauth-card">
        <h1>Akun belum bisa menyambungkan AI</h1>
        <p className="muted">Akses AI ke data Pusat Integrasi saat ini untuk leader divisi, CEO, dan akun akses penuh. Hubungi tim Data &amp; Sistem bila kamu membutuhkannya.</p>
      </div>
    );
  }
  return (
    <form action={decideAction} className="oauth-card">
      <div>
        <h1>Sambungkan {r.clientName}</h1>
        <p className="muted small">Masuk sebagai <strong>{user.username}</strong></p>
      </div>
      <p className="small">Akses dikirim ke <strong>{new URL(r.redirectUri).host}</strong>. Nama aplikasi diisi sendiri oleh aplikasinya; pastikan kamu sedang menyambungkan dari situs itu.</p>
      <p><strong>{r.clientName}</strong> akan bisa <strong>membaca</strong> data Pusat Integrasi atas nama kamu:</p>
      <ul className="oauth-scopes">
        {scopes.map((s) => <li key={s}>{SCOPE_TEXT[s] ?? s}</li>)}
      </ul>
      <p className="muted small">
        Aplikasi ini tidak bisa mengubah data apa pun. Data yang dibacanya ikut terkirim ke penyedia AI tersebut,
        jadi pakai akun AI perusahaan. Akses berakhir otomatis bila tidak dipakai 30 hari.
      </p>
      {(['client_id', 'redirect_uri', 'response_type', 'state', 'code_challenge', 'code_challenge_method', 'resource'] as const).map((k) =>
        sp[k] ? <input key={k} type="hidden" name={k} value={sp[k]} /> : null)}
      <div className="oauth-actions">
        <button className="btn ghost" type="submit" name="decision" value="deny">Tolak</button>
        <button className="btn" type="submit" name="decision" value="allow">Izinkan</button>
      </div>
    </form>
  );
}
