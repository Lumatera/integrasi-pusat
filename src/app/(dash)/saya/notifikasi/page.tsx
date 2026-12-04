import Link from 'next/link';
import { requireHost } from '@/lib/access';
import { ErrorPanel } from '@/components/page-head';
import { db } from '@/lib/db';
import { dateTime } from '@/lib/format';
import { myNotices, relTime } from '../_lib';
import { PreviewBanner } from '../preview';

export default async function SayaNotifikasi({ searchParams }: PageProps<'/saya/notifikasi'>) {
  const sp = await searchParams;
  const { me, host, preview } = await requireHost(sp);
  let rows;
  try { rows = await myNotices(me, host, 100); } catch (e) { return <ErrorPanel error={e} />; }
  // Membuka halaman ini menandai semua notifikasi dibaca (kecuali pratinjau leader)
  const unread = rows.filter((r) => !r.read);
  if (!preview && unread.length) {
    await db().from('app_notification_reads').upsert(unread.map((r) => ({ notification_id: r.id, admin_id: me.id })), { onConflict: 'notification_id,admin_id', ignoreDuplicates: true });
  }
  const q = preview ? `?sebagai=${host}` : '';
  return (
    <>
      {preview ? <PreviewBanner host={host} /> : null}
      <div className="page-head"><div className="stack" style={{ gap: 4 }}>
        <h1>Notifikasi</h1>
        <p className="muted">{unread.length ? `${unread.length} baru` : 'Semua sudah dibaca'} · 60 hari terakhir</p>
      </div></div>
      <section className="panel">
        {rows.length ? (
          <ul className="portal-list notif">
            {rows.map((n) => (
              <li key={n.id} className={n.read ? '' : 'unread'}>
                <div className="stack" style={{ gap: 2 }}>
                  <b>{n.title}</b>
                  {n.body ? <span className="small">{n.body}</span> : null}
                  <span className="small muted" title={dateTime(n.created_at)}>{relTime(n.created_at)}</span>
                </div>
                {n.link ? <Link className="small" href={`${n.link}${q}`}>Buka</Link> : null}
              </li>
            ))}
          </ul>
        ) : <p className="small muted">Belum ada notifikasi. Perubahan jadwal, libur, dan persetujuan akan muncul di sini.</p>}
      </section>
    </>
  );
}
