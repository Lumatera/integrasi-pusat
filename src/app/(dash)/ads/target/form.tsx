'use client';

import { useActionState } from 'react';
import { saveAdsTarget, type TargetState } from './actions';

export function TargetForm({ defaultMonth }: { defaultMonth: string }) {
  const [s, act, pending] = useActionState<TargetState | undefined, FormData>(saveAdsTarget, undefined);
  return (
    <form action={act} className="stack" style={{ gap: 8 }}>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <input type="month" name="month" defaultValue={defaultMonth} aria-label="Bulan" required />
        <select name="channel" defaultValue="shopee" aria-label="Kanal">
          <option value="shopee">Shopee</option><option value="tiktok">TikTok</option><option value="meta">Meta</option>
        </select>
        <input name="budget" inputMode="numeric" placeholder="Budget bulanan (Rp)" />
        <input name="target_gmv" inputMode="numeric" placeholder="Target GMV iklan (Rp)" />
        <input name="target_roas" inputMode="decimal" placeholder="Target ROAS, mis. 10" />
        <input name="target_orders" inputMode="numeric" placeholder="Target order" />
        <input name="note" placeholder="Catatan (opsional)" />
        <button className="btn" type="submit" disabled={pending}>{pending ? 'Menyimpan…' : 'Simpan target'}</button>
      </div>
      {s?.error ? <span className="small neg" role="alert">{s.error}</span> : null}
      {s?.ok ? <span className="small" role="status">{s.ok}</span> : null}
    </form>
  );
}
