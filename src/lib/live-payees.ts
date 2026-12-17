import { db } from '@/lib/db';

// Data penerima Komisi Live (host & leader): nama lengkap + rekening. Tabel live_payees (migrasi 0131).
export interface Payee { kind: 'host' | 'leader'; ref: string; full_name: string | null; bank_name: string | null; account_no: string | null; account_name: string | null; updated_by: string | null; updated_at: string }

export const BANKS = ['BCA', 'BRI', 'BNI', 'Mandiri', 'BSI', 'CIMB Niaga', 'Permata', 'Danamon', 'BTN', 'Jago', 'SeaBank', 'Blu by BCA Digital', 'DANA', 'GoPay', 'OVO', 'ShopeePay'];

export async function loadPayees(): Promise<Map<string, Payee>> {
  const { data, error } = await db().from('live_payees').select('*');
  if (error) throw new Error(`Gagal memuat data rekening: ${error.message}`);
  return new Map(((data ?? []) as Payee[]).map((p) => [`${p.kind}:${p.ref}`, p]));
}

export const payeeKey = (kind: Payee['kind'], ref: string) => `${kind}:${ref}`;

// Nomor rekening untuk orang yang hanya boleh melihat (bukan editor modul Live).
// Dipakai di tabel Komisi Live; editor melihat nomor lengkap.
export function maskAccount(no: string | null): string | null {
  if (!no) return null;
  // Panjang asli tidak dibocorkan (selalu 4 titik). Nomor pendek (≤ 6 digit) hanya menampilkan 2 digit terakhir.
  return `•••• ${no.slice(no.length <= 6 ? -2 : -4)}`;
}

// "BCA 1234567890 a.n. Nama" untuk tampilan ringkas.
export function payeeLine(p: Payee | undefined, mask: boolean): string | null {
  if (!p?.account_no) return null;
  const no = mask ? maskAccount(p.account_no) : p.account_no;
  return [p.bank_name, no, p.account_name ? `a.n. ${p.account_name}` : null].filter(Boolean).join(' ');
}
