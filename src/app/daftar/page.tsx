import { Suspense } from 'react';
import { db } from '@/lib/db';
import { TOKEN_RE, hashToken } from '@/lib/account';
import { SignupForm, type InviteView } from './form';

export const metadata = { title: 'Daftar · Pusat Integrasi', referrer: 'no-referrer' as const };

export default function SignupPage({ searchParams }: PageProps<'/daftar'>) {
  return (
    <main className="login">
      <Suspense fallback={null}>
        <Inner searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Inner({ searchParams }: { searchParams: PageProps<'/daftar'>['searchParams'] }) {
  const sp = await searchParams;
  const token = typeof sp.undangan === 'string' ? sp.undangan : '';
  const sb = db();
  const { data: divisions } = await sb.from('divisions').select('key, name').order('sort');
  let invite: InviteView | null = null;
  if (token) {
    invite = { valid: false, label: '' };
    if (TOKEN_RE.test(token)) {
      const { data: inv } = await sb.from('account_invites').select('division, division_role, host_code, expires_at, used_at, revoked_at')
        .eq('token_hash', hashToken(token)).maybeSingle();
      if (inv && !inv.used_at && !inv.revoked_at && new Date(inv.expires_at).getTime() > Date.now()) {
        if (inv.host_code) {
          const { data: h } = await sb.from('live_hosts').select('name').eq('code', inv.host_code).maybeSingle();
          invite = { valid: true, label: `akun host ${h?.name ?? inv.host_code}` };
        } else {
          const div = (divisions ?? []).find((d) => d.key === inv.division)?.name ?? inv.division;
          invite = { valid: true, label: `divisi ${div} sebagai ${inv.division_role === 'leader' ? 'Leader' : 'Staff'}` };
        }
      }
    }
  }
  return <SignupForm divisions={divisions ?? []} invite={invite} token={invite?.valid ? token : ''} />;
}
