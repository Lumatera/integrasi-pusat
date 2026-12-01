'use client';

import { useActionState } from 'react';
import { saveSettings } from './actions';

const W = [['shop', 'Shop'], ['live', 'Live'], ['video', 'Video'], ['kol', 'KOL & Affiliate'], ['ads', 'Ads']];
const T = [
  ['gmv_drop_pct', 'GMV turun lebih dari (%)'], ['roas_min', 'ROAS minimum'], ['roas_days', 'ROAS rendah berturut (hari)'],
  ['spend_jump_pct', 'Lonjakan spend (%)'], ['stale_hours', 'Data basi setelah (jam)'], ['margin_min_pct', 'Margin minimum (%)'], ['stock_min', 'Stok minimum (unit)'],
];

export function SettingsForm({ weights, thresholds, labels = [], required = {} }: { weights: Record<string, number>; thresholds: Record<string, number>; labels?: string[]; required?: Record<string, string[]> }) {
  const [state, action, pending] = useActionState(saveSettings, undefined);
  return (
    <form action={action} className="stack">
      <h2>Bobot health score</h2>
      <div className="row">
        {W.map(([k, l]) => (
          <label key={k} className="field">{l}<input name={`w_${k}`} defaultValue={weights[k] ?? 0} inputMode="decimal" style={{ width: 70 }} /></label>
        ))}
      </div>
      <h2>Threshold alert</h2>
      <div className="row">
        {T.map(([k, l]) => (
          <label key={k} className="field">{l}<input name={`t_${k}`} defaultValue={thresholds[k] ?? ''} inputMode="decimal" style={{ width: 70 }} /></label>
        ))}
      </div>
      <h2>Scope wajib per aplikasi</h2>
      <p className="small muted">Pisahkan dengan koma. Bila scope ini tidak ada di token, muncul alert. Kosongkan bila belum ditentukan.</p>
      <div className="stack">
        {labels.map((l) => (
          <label key={l} className="field" style={{ alignItems: 'flex-start' }}>
            <span style={{ width: 140 }}>{l}</span>
            <input name={`rs_${l}`} defaultValue={(required[l] ?? []).join(', ')} style={{ flex: 1, minWidth: 260 }} />
          </label>
        ))}
      </div>
      <div className="row">
        <button className="btn" type="submit" disabled={pending}>{pending ? 'Menyimpan…' : 'Simpan pengaturan'}</button>
        {state?.error ? <span className="small neg">{state.error}</span> : state?.ok ? <span className="small pos">{state.ok}</span> : null}
      </div>
    </form>
  );
}
