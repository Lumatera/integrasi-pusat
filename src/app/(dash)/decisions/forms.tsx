'use client';

import { useActionState } from 'react';
import { logDecision, saveOutcome } from './actions';

const MODULES = ['shop', 'live', 'video', 'kol', 'ads', 'sku', 'ops'];
const MODULE_LABEL: Record<string, string> = { shop: 'Shop', live: 'Live', video: 'Video', kol: 'KOL & Affiliate', ads: 'Ads', sku: 'SKU & Bundling', ops: 'Operasional' };

export function DecisionForm({ alertId, module, context }: { alertId?: number; module?: string; context?: string }) {
  const [state, action, pending] = useActionState(logDecision, undefined);
  return (
    <form action={action} className="stack">
      <input type="hidden" name="alert_id" value={alertId ?? ''} />
      <div className="row">
        <label className="field">Modul
          <select name="module" defaultValue={module ?? 'shop'}>{MODULES.map((m) => <option key={m} value={m}>{MODULE_LABEL[m]}</option>)}</select>
        </label>
        <input aria-label="Konteks / alasan" className="input" name="context" defaultValue={context} placeholder="Konteks / alasan" style={{ flex: 1, minWidth: 200 }} />
      </div>
      <input aria-label="Apa yang diputuskan" className="input" name="decision" placeholder="Apa yang diputuskan" required />
      <input aria-label="Metrik sebelum (mis. ROAS 1,6; GMV Rp12 jt/hari)" className="input" name="metric_before" placeholder="Metrik sebelum (mis. ROAS 1,6; GMV Rp12 jt/hari)" />
      <div className="row">
        <button className="btn" type="submit" disabled={pending}>{pending ? 'Menyimpan…' : 'Catat keputusan'}</button>
        {state?.error ? <span className="small neg">{state.error}</span> : state?.ok ? <span className="small pos">{state.ok}</span> : null}
      </div>
    </form>
  );
}

export function OutcomeForm({ id }: { id: number }) {
  const [state, action, pending] = useActionState(saveOutcome, undefined);
  return (
    <form action={action} className="row" style={{ gap: 6 }}>
      <input type="hidden" name="id" value={id} />
      <input aria-label="Outcome" className="input" name="outcome" placeholder="Outcome" required style={{ width: 200 }} />
      <input aria-label="Metrik sesudah" className="input" name="metric_after" placeholder="Metrik sesudah" style={{ width: 160 }} />
      <button className="btn ghost" type="submit" disabled={pending}>Simpan</button>
      {state?.error ? <span className="small neg">{state.error}</span> : state?.ok ? <span className="small pos">{state.ok}</span> : null}
    </form>
  );
}
