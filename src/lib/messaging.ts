// Pengirim pesan untuk link reset password dan kabar persetujuan akun. Hanya dipakai di server.
// Aktif bila env-nya diisi di Vercel (nilai tidak pernah ditulis di kode):
//   Email:    RESEND_API_KEY + RESEND_FROM (mis. "Pusat Integrasi <noreply@domain-terverifikasi>")
//   WhatsApp: FONNTE_TOKEN (token perangkat dari dashboard Fonnte)
// Tanpa env, pengiriman dianggap tidak tersedia dan admin memakai tombol "Link reset" di Settings.

export function senders(): { email: boolean; wa: boolean } {
  return { email: !!(process.env.RESEND_API_KEY && process.env.RESEND_FROM), wa: !!process.env.FONNTE_TOKEN };
}

export async function sendEmail(to: string, subject: string, text: string): Promise<boolean> {
  const key = process.env.RESEND_API_KEY; const from = process.env.RESEND_FROM;
  if (!key || !from) return false;
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(10_000),
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to: [to], subject, text }),
  }).catch(() => null);
  return !!res?.ok;
}

// phone sudah dalam bentuk baku 62xxxxxxxxxx (normPhone).
export async function sendWa(phone: string, text: string): Promise<boolean> {
  const token = process.env.FONNTE_TOKEN;
  if (!token) return false;
  const body = new FormData();
  body.set('target', phone); body.set('message', text); body.set('countryCode', '62');
  const res = await fetch('https://api.fonnte.com/send', {
    method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(10_000), headers: { Authorization: token }, body,
  }).catch(() => null);
  if (!res?.ok) return false;
  const j = await res.json().catch(() => null);
  return j?.status === true;
}

// Kirim ke semua kanal yang tersedia untuk akun ini. Mengembalikan kanal yang berhasil.
export async function sendToAccount(to: { email: string | null; phone: string | null }, subject: string, text: string): Promise<string[]> {
  const s = senders(); const sent: string[] = [];
  const jobs: Promise<void>[] = [];
  if (s.email && to.email) jobs.push(sendEmail(to.email, subject, text).then((ok) => { if (ok) sent.push('email'); }));
  if (s.wa && to.phone) jobs.push(sendWa(to.phone, text).then((ok) => { if (ok) sent.push('WhatsApp'); }));
  await Promise.all(jobs);
  return sent;
}
