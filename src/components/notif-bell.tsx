'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { loadNoticesAction, markNoticesReadAction } from '@/app/(dash)/saya/actions';
import type { NoticeRow } from '@/app/(dash)/saya/_lib';

const relTime = (iso: string) => {
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'baru saja';
  if (s < 3600) return `${Math.floor(s / 60)} menit lalu`;
  if (s < 86400) return `${Math.floor(s / 3600)} jam lalu`;
  return `${Math.floor(s / 86400)} hari lalu`;
};

// Lonceng notifikasi portal host: angka belum dibaca di ikon, daftar di popover.
// Membuka popover menandai notifikasi yang tampil sebagai dibaca.
export function NotifBell({ unread, children }: { unread: number; children?: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<NoticeRow[] | null>(null);
  // Setelah dibuka, angka disembunyikan sampai server melaporkan jumlah belum dibaca yang berbeda (ada notifikasi baru)
  const [clearedAt, setClearedAt] = useState<number | null>(null);
  const count = clearedAt === unread ? 0 : unread;
  const [, start] = useTransition();
  const router = useRouter();
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open]);

  const toggle = () => {
    const next = !open; setOpen(next);
    if (!next) return;
    start(async () => {
      const r = await loadNoticesAction();
      setRows(r.rows);
      const ids = r.rows.filter((n) => !n.read).map((n) => n.id);
      if (ids.length) { setClearedAt(unread); await markNoticesReadAction(ids); router.refresh(); }
    });
  };

  return (
    <div className="notif-bell" ref={box}>
      <button type="button" className="notif-btn" aria-label={`Notifikasi${count ? `, ${count} belum dibaca` : ''}`} aria-expanded={open} onClick={toggle}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
        </svg>
        {count ? <span className="notif-count">{count > 99 ? '99+' : count}</span> : null}
      </button>
      {open ? (
        <div className="notif-pop" role="dialog" aria-label="Notifikasi">
          <div className="notif-head"><b>Notifikasi</b><span className="small muted">60 hari terakhir</span></div>
          {rows == null ? <p className="small muted">Memuat…</p> : rows.length ? (
            <ul className="portal-list notif">
              {rows.map((n) => (
                <li key={n.id} className={n.read ? '' : 'unread'}>
                  <div className="stack" style={{ gap: 2 }}>
                    <b>{n.title}</b>
                    {n.body ? <span className="small">{n.body}</span> : null}
                    <span className="small muted">{relTime(n.created_at)}</span>
                  </div>
                  {n.link ? <Link className="small" href={n.link} onClick={() => setOpen(false)}>Buka</Link> : null}
                </li>
              ))}
            </ul>
          ) : <p className="small muted">Belum ada notifikasi. Perubahan jadwal, libur, misi, dan persetujuan akan muncul di sini.</p>}
          {children}
        </div>
      ) : null}
    </div>
  );
}
