'use client';

import { useEffect, useState } from 'react';
import { subscribePushAction, unsubscribePushAction } from '@/app/(dash)/saya/actions';

type St = 'cek' | 'tidak-didukung' | 'pasang-dulu' | 'ditolak' | 'mati' | 'aktif' | 'proses';

const keyBytes = (b64: string) => {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
const standalone = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;

// Tombol aktifkan notifikasi di perangkat (Web Push). iPhone wajib dipasang ke Layar Utama dulu (iOS 16.4+).
export function PushToggle({ vapidKey }: { vapidKey: string | null }) {
  const [st, setSt] = useState<St>('cek');
  const [msg, setMsg] = useState('');

  useEffect(() => {
    let alive = true;
    (async () => {
      let next: St;
      if (!vapidKey || !('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) next = isIos() && !standalone() ? 'pasang-dulu' : 'tidak-didukung';
      else if (Notification.permission === 'denied') next = 'ditolak';
      else {
        const reg = await navigator.serviceWorker.getRegistration('/');
        const sub = reg ? await reg.pushManager.getSubscription() : null;
        next = sub ? 'aktif' : 'mati';
      }
      if (alive) setSt(next);
    })();
    return () => { alive = false; };
  }, [vapidKey]);

  const enable = async () => {
    if (!vapidKey) return;
    setSt('proses'); setMsg('');
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') { setSt(perm === 'denied' ? 'ditolak' : 'mati'); return; }
      const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(vapidKey) });
      const r = await subscribePushAction(sub.toJSON() as { endpoint: string; keys?: { p256dh?: string; auth?: string } }, navigator.userAgent);
      if (r.error) { setMsg(r.error); setSt('mati'); return; }
      setSt('aktif'); setMsg('Notifikasi aktif di perangkat ini.');
    } catch (e) { setMsg(`Gagal mengaktifkan: ${(e as Error).message}. Coba lagi, atau periksa izin notifikasi di pengaturan browser.`); setSt('mati'); }
  };
  const disable = async () => {
    setSt('proses');
    try {
      const reg = await navigator.serviceWorker.getRegistration('/');
      const sub = reg ? await reg.pushManager.getSubscription() : null;
      if (sub) { await unsubscribePushAction(sub.endpoint); await sub.unsubscribe(); }
      setSt('mati'); setMsg('Notifikasi di perangkat ini dimatikan.');
    } catch (e) { setSt('aktif'); setMsg(`Gagal mematikan: ${(e as Error).message}. Coba lagi, atau matikan izin notifikasi di pengaturan browser.`); }
  };

  return (
    <div className="push-toggle">
      {st === 'cek' ? <span className="small muted">Memeriksa perangkat…</span>
        : st === 'proses' ? <span className="small muted">Memproses…</span>
        : st === 'aktif' ? <><span className="small pos">Notifikasi ponsel aktif di perangkat ini.</span><button type="button" className="btn ghost" onClick={disable}>Matikan notifikasi</button></>
        : st === 'mati' ? <button type="button" className="btn" onClick={enable}>Aktifkan notifikasi di ponsel</button>
        : st === 'ditolak' ? <span className="small">Izin notifikasi diblokir. Buka pengaturan browser untuk situs ini, izinkan Notifikasi, lalu muat ulang.</span>
        : st === 'pasang-dulu' ? <span className="small">Di iPhone: ketuk tombol Bagikan lalu <b>Tambah ke Layar Utama</b>, buka Pusat Integrasi dari ikon itu, lalu aktifkan notifikasi di sini.</span>
        : <span className="small muted">Browser ini belum mendukung notifikasi push.</span>}
      <span className="small muted" aria-live="polite">{msg ?? ''}</span>
    </div>
  );
}
