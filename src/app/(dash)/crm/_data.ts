import { db, rpc } from '@/lib/db';
import type { CrmMonth } from '@/lib/crm-commission';

export interface CrmLock { locked_by: string | null; locked_at: string }

// Data satu periode: salinan saat dikunci bila ada, selain itu data live.
export async function loadCrmMonth(month: string): Promise<{ d: CrmMonth; lock: CrmLock | null }> {
  const { data: l, error } = await db().from('crm_locks').select('snapshot, locked_by, locked_at').eq('month', month).maybeSingle();
  if (error) throw new Error(error.message);
  if (l) return { d: l.snapshot as CrmMonth, lock: { locked_by: l.locked_by, locked_at: l.locked_at } };
  return { d: await rpc<CrmMonth>('dash_crm_cs', { p_month: month }), lock: null };
}
