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
          <option value="shopee">Shopee</option><option value="tiktok">TikTok</option><option value="meta_cpas">Meta CPAS</option><option value="meta_wa">Meta WhatsApp</option>
        </select>
        <input aria-label="Budget bulanan (Rp)" name="budget" inputMode="numeric" placeholder="Budget bulanan (Rp)" />
        <input aria-label="Target GMV iklan (Rp)" name="target_gmv" inputMode="numeric" placeholder="Target GMV iklan (Rp)" />
        <input aria-label="Target ROAS, mis. 10" name="target_roas" inputMode="decimal" placeholder="Target ROAS, mis. 10" />
        <input aria-label="Target order" name="target_orders" inputMode="numeric" placeholder="Target order" />
        <input aria-label="Catatan (opsional)" name="note" placeholder="Catatan (opsional)" />
        <button className="btn" type="submit" disabled={pending}>{pending ? 'Menyimpan…' : 'Simpan target'}</button>
      </div>
      {s?.error ? <span className="small neg" role="alert">{s.error}</span> : null}
      {s?.ok ? <span className="small" role="status">{s.ok}</span> : null}
    </form>
  );
}
