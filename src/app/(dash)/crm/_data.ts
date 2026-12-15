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
