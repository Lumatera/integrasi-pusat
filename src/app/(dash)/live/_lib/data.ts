import { db, rpc } from '@/lib/db';
import type { Attendance, MonthData, Params, TargetRow } from '@/lib/live-commission';
import { loadPayees, payeeKey, type Payee } from '@/lib/live-payees';

export interface LiveMonth {
  month: string; params: Params & { excluded?: string[] };
  hosts: { code: string; name: string | null; active: boolean; note: string | null }[];
  aliases: { alias: string; host_code: string }[];
  history: MonthData[]; targets: TargetRow[]; attendance: Attendance[];
  unmapped: { sessions: number; gmv: number | null; detected: { name: string; n: number; gmv: number }[] };
  daily: { date: string; tiktok: number | null; shopee: number | null }[];
}


export async function loadLiveMonth(month: string): Promise<LiveMonth> {
  return rpc<LiveMonth>('dash_live_hosts', { p_month: `${month}-01` });
}

// Kunci Komisi Live (tabel live_commission_locks, 0133): salinan data + rekening saat bulan difinalkan.
export interface LiveLock { locked_by: string | null; locked_at: string }

export async function loadLiveLock(month: string) {
  const { data, error } = await db().from('live_commission_locks').select('snapshot, payees, locked_by, locked_at').eq('month', month).maybeSingle();
  if (error) throw new Error(`Gagal memuat status kunci: ${error.message}`);
  return data as { snapshot: LiveMonth; payees: Payee[]; locked_by: string | null; locked_at: string } | null;
}

// Data komisi satu bulan: salinan saat dikunci bila ada, selain itu data live. Dipakai halaman Komisi,
// PDF, dan portal host supaya semuanya menunjukkan angka yang sama setelah bulan difinalkan.
// withPayees=false (portal host): rekening tidak dimuat sama sekali.
export async function loadLiveMonthFinal(month: string, withPayees = true): Promise<{ d: LiveMonth; lock: LiveLock | null; payees: Map<string, Payee> }> {
  const l = await loadLiveLock(month);
  if (l) {
    const payees = withPayees ? new Map(l.payees.map((p) => [payeeKey(p.kind, p.ref), p])) : new Map<string, Payee>();
    return { d: l.snapshot, lock: { locked_by: l.locked_by, locked_at: l.locked_at }, payees };
  }
  const [d, payees] = await Promise.all([loadLiveMonth(month), withPayees ? loadPayees() : Promise.resolve(new Map<string, Payee>())]);
  return { d, lock: null, payees };
}

// Target divisi (baris live_targets dengan host_code kosong) untuk satu bulan; null bila belum diisi
export async function divisionTargets(month: string): Promise<{ tiktok: number | null; shopee: number | null; total: number | null }> {
  const { data, error } = await db().from('live_targets').select('platform, target').eq('month', `${month}-01`).eq('host_code', '');
  if (error) throw new Error(error.message);
  const get = (pf: string) => { const r = (data ?? []).find((x) => x.platform === pf); return r ? Number(r.target) : null; };
  const tiktok = get('tiktok'); const shopee = get('shopee');
  return { tiktok, shopee, total: tiktok == null && shopee == null ? null : (tiktok ?? 0) + (shopee ?? 0) };
}

export function monthLabel(m: string): string {
  return new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${m}-01T00:00:00Z`));
}

// Bulan-bulan yang tercakup rentang filter, dengan jumlah hari irisan (untuk prorata target bulanan)
export function monthsInRange(from: string, to: string): { month: string; overlap: number; days: number }[] {
  const out: { month: string; overlap: number; days: number }[] = [];
  let y = Number(from.slice(0, 4)); let m = Number(from.slice(5, 7));
  const endKey = to.slice(0, 7);
  for (let i = 0; i < 24; i++) {
    const key = `${y}-${String(m).padStart(2, '0')}`;
    const days = new Date(y, m, 0).getDate();
    const start = key === from.slice(0, 7) ? Number(from.slice(8, 10)) : 1;
    const end = key === endKey ? Number(to.slice(8, 10)) : days;
    out.push({ month: key, overlap: Math.max(0, end - start + 1), days });
    if (key === endKey) break;
    m += 1; if (m > 12) { m = 1; y += 1; }
  }
  return out;
}

// Bulan acuan untuk perhitungan bulanan (komisi, pengaturan): bulan dari tanggal akhir filter
export function monthOf(to: string): string { return to.slice(0, 7); }
