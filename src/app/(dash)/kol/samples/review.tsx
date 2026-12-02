'use client';

import { useActionState, useState } from 'react';
import { reviewSampleAction, type ReviewState } from './actions';

const REASONS: [string, string][] = [
  ['NOT_MATCH', 'Kreator tidak cocok'], ['OFFLINE', 'Produk tidak dijual lagi'], ['OUT_OF_STOCK', 'Stok habis'], ['OTHER', 'Lainnya'],
];

export function ReviewButtons({ id, creator }: { id: string; creator: string }) {
  const [state, action, pending] = useActionState<ReviewState | undefined, FormData>(reviewSampleAction, undefined);
  const [reason, setReason] = useState('NOT_MATCH');
  if (state?.ok) return <span className="small">{state.ok}</span>;
  const confirmIt = (e: React.FormEvent<HTMLFormElement>) => {
    const btn = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const approve = btn?.value === 'APPROVE';
    if (!confirm(`${approve ? 'Setujui' : 'Tolak'} permintaan sampel dari ${creator}? Tindakan ini langsung dikirim ke TikTok.`)) e.preventDefault();
  };
  return (
    <form action={action} onSubmit={confirmIt} className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
      <input type="hidden" name="id" value={id} />
      <button className="btn" type="submit" name="result" value="APPROVE" disabled={pending}>Setujui</button>
      <select name="reason" value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Alasan penolakan">
        {REASONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
      <button className="btn ghost neg" type="submit" name="result" value="REJECT" disabled={pending}>Tolak</button>
      {pending ? <span className="small muted">Mengirim…</span> : null}
      {state?.error ? <span className="small neg" role="alert">{state.error}</span> : null}
    </form>
  );
}
