'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { checkUpload, initUpload, stepUpload } from './actions';

const MAX_BYTES = 50 * 1024 * 1024;
const POLL_MS = 5000;
const POLL_MAX = 120; // ±10 menit menunggu Shopee memproses video

function readDuration(file: File): Promise<number> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    v.preload = 'metadata';
    v.onloadedmetadata = () => { URL.revokeObjectURL(url); resolve(v.duration); };
    v.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Durasi video tidak terbaca. Pastikan file MP4/MOV yang valid.')); };
    v.src = url;
  });
}

// Upload langsung dari browser ke bucket Supabase lewat signed URL (tidak melewati server Vercel).
function putFile(url: string, file: File, onPct: (p: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('PUT', url);
    x.setRequestHeader('content-type', file.type);
    x.upload.onprogress = (e) => { if (e.lengthComputable) onPct(Math.round((e.loaded / e.total) * 100)); };
    x.onload = () => (x.status >= 200 && x.status < 300 ? resolve() : reject(new Error(`Upload ke penyimpanan gagal (HTTP ${x.status}).`)));
    x.onerror = () => reject(new Error('Koneksi terputus saat upload.'));
    x.send(file);
  });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Lanjutkan proses sebuah upload: kirim bagian ke Shopee lalu tunggu Shopee selesai memproses. */
async function drive(id: string, say: (s: string) => void): Promise<void> {
  for (;;) {
    const r = await stepUpload(id);
    if ('error' in r) throw new Error(r.error);
    if (r.status !== 'uploading') break;
    say(`Mengirim ke Shopee… bagian ${r.parts_done}/${r.parts_total}`);
  }
  for (let i = 0; i < POLL_MAX; i++) {
    const r = await checkUpload(id);
    if ('error' in r) throw new Error(r.error);
    if (r.status === 'failed') throw new Error('Shopee gagal memproses video. Coba upload ulang.');
    if (r.status !== 'processing') return;
    say('Shopee sedang memproses video dan menyiapkan frame cover…');
    await sleep(POLL_MS);
  }
  throw new Error('Shopee belum selesai memproses. Klik "Lanjutkan" di daftar video beberapa menit lagi.');
}

export function Uploader() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const file = (e.currentTarget.elements.namedItem('file') as HTMLInputElement).files?.[0];
    setErr('');
    if (!file) return setErr('Pilih file video dulu.');
    if (!['video/mp4', 'video/quicktime'].includes(file.type)) return setErr('Format video harus MP4 atau MOV.');
    if (file.size > MAX_BYTES) return setErr('Ukuran video maksimal 50 MB.');
    setBusy(true);
    try {
      setMsg('Membaca durasi video…');
      const duration = await readDuration(file);
      const init = await initUpload({ file_name: file.name, file_size: file.size, duration, mime: file.type });
      if ('error' in init) throw new Error(init.error);
      await putFile(init.upload_url, file, (p) => setMsg(`Mengunggah file… ${p}%`));
      await drive(init.id, setMsg);
      setMsg('Video siap. Pilih cover dan isi info di bawah.');
      router.refresh();
    } catch (x) {
      setErr((x as Error).message);
      setMsg('');
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="stack" style={{ gap: 8 }} onSubmit={onSubmit}>
      <label className="stack" style={{ gap: 4 }}>
        <span>File video (MP4/MOV, maks. 50 MB, 4–180 detik)</span>
        <input type="file" name="file" accept="video/mp4,video/quicktime" disabled={busy} required />
      </label>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button className="btn" type="submit" disabled={busy}>{busy ? 'Mengunggah…' : 'Unggah video'}</button>
        <span className={`small${err ? ' neg' : ''}`} aria-live="polite">{err || msg}</span>
      </div>
    </form>
  );
}

/** Untuk upload yang terhenti (tab ditutup / Shopee lama memproses). */
export function ResumeButton({ id }: { id: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  async function run() {
    setBusy(true); setErr('');
    try { await drive(id, setMsg); setMsg('Selesai.'); } catch (x) { setErr((x as Error).message); setMsg(''); }
    finally { setBusy(false); router.refresh(); }
  }
  return (
    <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
      <button className="btn ghost" type="button" onClick={run} disabled={busy}>{busy ? 'Memproses…' : 'Lanjutkan'}</button>
      <span className={`small${err ? ' neg' : ''}`} aria-live="polite">{err || msg}</span>
    </div>
  );
}
