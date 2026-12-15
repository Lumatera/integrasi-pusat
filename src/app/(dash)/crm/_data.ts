import { db, rpc } from '@/lib/db';
import type { CrmMonth } from '@/lib/crm-commission';
import type { Me } from '@/lib/access';

export interface CrmLock { locked_by: string | null; locked_at: string }

// Data satu periode: salinan saat dikunci bila ada, selain itu data live.
export async function loadCrmMonth(month: string): Promise<{ d: CrmMonth; lock: CrmLock | null }> {
  const { data: l, error } = await db().from('crm_locks').select('snapshot, locked_by, locked_at').eq('month', month).maybeSingle();
  if (error) throw new Error(error.message);
  if (l) return { d: l.snapshot as CrmMonth, lock: { locked_by: l.locked_by, locked_at: l.locked_at } };
  return { d: await rpc<CrmMonth>('dash_crm_cs', { p_month: month }), lock: null };
}

// Portal CS: akun CS (crm_user_id terisi) selalu melihat dirinya sendiri. Leader CRM dan akun akses penuh
// boleh melihat seorang CS lewat ?sebagai=<ID CS Wacommerce> (pratinjau, hanya baca).
export function resolveCs(me: Me, sp: Record<string, string | string[] | undefined>): { csId: number | null; preview: boolean; canPreview: boolean } {
  if (me.crmUserId != null) return { csId: me.crmUserId, preview: false, canPreview: false };
  const canPreview = me.full || me.ceo || (me.modules.has('crm') && me.divisionRole === 'leader');
  const as = typeof sp.sebagai === 'string' && /^\d{1,9}$/.test(sp.sebagai) ? Number(sp.sebagai) : null;
  return { csId: canPreview ? as : null, preview: canPreview && as != null, canPreview };
}

// Rekening penerima komisi (tabel server-only crm_cs_bank). Kunci: ID CS Wacommerce, atau 'leader'.
// Halaman pemanggil wajib sudah menyaring siapa yang boleh melihat: Komisi CS (leaderOnly: leader CRM,
// CEO, akses penuh) melihat semua; portal Performa Saya hanya mengambil milik CS itu sendiri.
export interface CrmBank { full_name: string; bank: string; account_no: string; account_name: string }
export async function loadCrmBanks(only?: number): Promise<{ byCs: Map<number, CrmBank>; leader: CrmBank | null }> {
  let q = db().from('crm_cs_bank').select('cs_user_id, is_leader, full_name, bank, account_no, account_name');
  if (only != null) q = q.eq('cs_user_id', only);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  const byCs = new Map<number, CrmBank>();
  let leader: CrmBank | null = null;
  for (const r of data ?? []) {
    const b = { full_name: r.full_name, bank: r.bank, account_no: r.account_no, account_name: r.account_name };
    if (r.is_leader) leader = b; else if (r.cs_user_id != null) byCs.set(r.cs_user_id, b);
  }
  return { byCs, leader };
}
