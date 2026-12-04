import { db } from './db';

// Notifikasi di dalam aplikasi. Kegagalan menulis notifikasi tidak boleh menggagalkan aksi utama.
export interface Notice { kind: string; title: string; body?: string | null; link?: string | null }

export async function notifyHost(hostCode: string | null | undefined, n: Notice): Promise<void> {
  if (!hostCode || hostCode === 'PART_TIME') return;
  const { error } = await db().from('app_notifications').insert({ audience: 'host', host_code: hostCode, kind: n.kind, title: n.title, body: n.body ?? null, link: n.link ?? null });
  if (error) console.error(`notifyHost ${hostCode}: ${error.message}`);
}

export async function notifyLiveLeaders(n: Notice): Promise<void> {
  const { error } = await db().from('app_notifications').insert({ audience: 'live_leader', kind: n.kind, title: n.title, body: n.body ?? null, link: n.link ?? null });
  if (error) console.error(`notifyLiveLeaders: ${error.message}`);
}

const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
export const tglPendek = (d: string) => `${Number(d.slice(8, 10))} ${BULAN[Number(d.slice(5, 7)) - 1]}`;

// Kirim ke banyak host sekaligus (mis. tawaran shift ke semua host berakun)
export async function notifyHosts(hostCodes: string[], n: Notice): Promise<void> {
  const codes = [...new Set(hostCodes.filter((c) => c && c !== 'PART_TIME'))];
  if (!codes.length) return;
  const { error } = await db().from('app_notifications').insert(codes.map((c) => ({ audience: 'host', host_code: c, kind: n.kind, title: n.title, body: n.body ?? null, link: n.link ?? null })));
  if (error) console.error(`notifyHosts: ${error.message}`);
}
export async function hostsWithAccount(): Promise<string[]> {
  const { data } = await db().from('admin_users').select('host_code').not('host_code', 'is', null);
  return (data ?? []).map((r) => r.host_code as string);
}
