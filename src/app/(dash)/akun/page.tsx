import { redirect } from 'next/navigation';
import { getMe } from '@/lib/access';
import { db } from '@/lib/db';
import { PageHead } from '@/components/page-head';
import { ChangePasswordForm } from '../settings/admin-forms';
import { ContactForm } from '../settings/account-forms';

const ROLE: Record<string, string> = { developer: 'Developer', superadmin: 'Superadmin', ceo: 'CEO', member: 'Anggota divisi' };

export default async function AccountPage() {
  const me = await getMe();
  if (!me) redirect('/login');
  const { data: contact } = await db().from('admin_users').select('phone, email').eq('id', me.id).maybeSingle();
  const { data: div } = me.division ? await db().from('divisions').select('name').eq('key', me.division).maybeSingle() : { data: null };
  return (
    <>
      <PageHead title="Akun saya" bare />
      <section className="panel stack">
        <div className="kpis" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
          <div className="kpi"><span className="label">Username</span><span className="value" style={{ fontSize: 20 }}>{me.username}</span></div>
          <div className="kpi"><span className="label">Peran</span><span className="value" style={{ fontSize: 20 }}>{ROLE[me.role] ?? me.role}</span></div>
          <div className="kpi"><span className="label">Divisi</span><span className="value" style={{ fontSize: 20 }}>{div?.name ?? (me.full || me.ceo ? 'Semua modul' : 'Belum diatur')}</span>
            {me.ceo ? <span className="sub">CEO: lihat semua data bisnis · Sistem hanya baca</span>
              : me.full ? (div ? <span className="sub">{me.divisionRole === 'leader' ? 'Leader' : 'Staff'} · akses penuh ke semua modul</span> : null)
              : me.division ? <span className="sub">{me.divisionRole === 'leader' ? 'Leader: bisa melihat dan mengubah' : 'Staff: hanya melihat'}</span> : null}</div>
        </div>
      </section>
      <section className="panel stack">
        <h2>Kontak untuk lupa password</h2>
        <p className="small muted">Kalau kamu lupa password, link untuk membuat password baru dikirim ke nomor WhatsApp atau email ini. Untuk mengubahnya, masukkan password kamu saat ini.</p>
        {!contact?.phone && !contact?.email ? <p className="small neg" role="status">Belum ada kontak. Isi minimal nomor WhatsApp supaya kamu bisa memakai Lupa password.</p> : null}
        <ContactForm phone={contact?.phone ?? null} email={contact?.email ?? null} />
      </section>
      <section className="panel stack">
        <h2>Ganti password</h2>
        <ChangePasswordForm />
      </section>
    </>
  );
}
