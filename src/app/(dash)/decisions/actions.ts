'use server';

import { editGuard } from '@/lib/access';
import { revalidatePath } from 'next/cache';
import { db } from '@/lib/db';

export interface DecState { ok?: string; error?: string }

export async function logDecision(_: DecState | undefined, form: FormData): Promise<DecState> {
  { const g = await editGuard('sistem'); if ('error' in g) return { error: g.error }; }
  const decision = String(form.get('decision') ?? '').trim();
  const moduleName = String(form.get('module') ?? '').trim();
  if (!decision || !moduleName) return { error: 'Isi modul dan keputusan.' };
  const alertId = Number(form.get('alert_id')) || null;
  const before = String(form.get('metric_before') ?? '').trim();
  const { error } = await db().from('ops_decision_log').insert({
    module: moduleName, alert_id: alertId, context: String(form.get('context') ?? '').trim() || null, decision,
    metric_before: before ? { catatan: before } : null,
  });
  if (error) return { error: error.message };
  revalidatePath('/decisions');
  return { ok: 'Keputusan dicatat.' };
}

export async function saveOutcome(_: DecState | undefined, form: FormData): Promise<DecState> {
  { const g = await editGuard('sistem'); if ('error' in g) return { error: g.error }; }
  const id = Number(form.get('id'));
  const outcome = String(form.get('outcome') ?? '').trim();
  const after = String(form.get('metric_after') ?? '').trim();
  if (!id || !outcome) return { error: 'Isi outcome.' };
  const { error } = await db().from('ops_decision_log').update({ outcome, metric_after: after ? { catatan: after } : null, reviewed_at: new Date().toISOString() }).eq('id', id);
  if (error) return { error: error.message };
  revalidatePath('/decisions');
  return { ok: 'Outcome disimpan.' };
}

export async function resolveAlert(form: FormData): Promise<void> {
  if ('error' in (await editGuard('sistem'))) return;
  const id = Number(form.get('id'));
  if (id) await db().from('ops_alerts').update({ resolved_at: new Date().toISOString() }).eq('id', id).is('resolved_at', null);
  revalidatePath('/decisions');
}
