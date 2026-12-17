'use client';

import { useRef, useState } from 'react';
import { promoSignal } from '@/lib/ads/promo-signal';
import { promoDetailAction, type PromoDetail } from './actions';
import { OpForm } from './campaign-row';
import type { Op } from './ops';

// Baris promo yang bisa diklik → modal "Performa Detail" promo (angka dari API + indikasi penjualan toko).
type Props = { platform: string; kind: string; kindLabel: string; id: string; name: string; state: string; ops: Op[]; canEdit: boolean; children: React.ReactNode };

const rp = (v: number | null | undefined) => (v == null || !Number.isFinite(Number(v)) ? 'N/A' : `Rp${Math.round(Number(v)).toLocaleString('id-ID')}`);
const dt = (v: string | null) => (v ? new Date(v).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' }) : '–');

export function PromoRow({ platform, kind, kindLabel, id, name, state, ops, canEdit, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [data, setData] = useState<PromoDetail | { error: string } | null>(null);
  const [elapsed, setElapsed] = useState(0);  // porsi periode promo yang sudah lewat, dihitung saat data dimuat
  const open = async () => {
    ref.current?.showModal(); setData(null);
    const r = await promoDetailAction(platform, kind, id);
    if (!('error' in r) && r.start_at && r.end_at) {
      const a = Date.parse(r.start_at), b = Date.parse(r.end_at);
      setElapsed(b > a ? Math.min(1, Math.max(0, (Date.now() - a) / (b - a))) : 0);
    }
    setData(r);
  };

  const d = data && !('error' in data) ? data : null;
  const sig = d ? promoSignal(kind, d.raw, d.during, d.before, d.hours, elapsed) : null;
  const max = d ? Math.max(1, ...d.series.map((r) => Number(r.gmv) || 0)) : 1;

  return (
    <tr className="row-click" onClick={(e) => { if (!(e.target as HTMLElement).closest('button, a, input, form, dialog')) void open(); }}>
      {children}
      <td>
        <button type="button" className="btn ghost" onClick={() => void open()} aria-haspopup="dialog">Detail</button>
        <dialog ref={ref} className="cm" aria-labelledby={`pm-${platform}-${id}`} onClick={(e) => { if (e.target === ref.current) ref.current?.close(); }}>
          <div className="cm-card stack">
            <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
              <div>
                <h2 id={`pm-${platform}-${id}`} style={{ margin: 0 }}>Performa Detail</h2>
                <div>{name}</div>
                <div className="small muted">{platform === 'tiktok' ? 'TikTok Shop' : 'Shopee'} · {kindLabel} · ID {id} · {state}</div>
              </div>
              <button type="button" className="btn ghost" onClick={() => ref.current?.close()} aria-label="Tutup">×</button>
            </div>

            {!data ? <p className="muted" aria-live="polite">Memuat performa…</p> : 'error' in data ? <p className="neg">{data.error}</p> : sig ? <>
              <div className={`cm-verdict ${sig.tone}`}>
                <strong>{sig.title}</strong>
                {sig.lines.map((l) => <div key={l} className="small">{l}</div>)}
                <div className="small muted">Keputusan tetap di tim. Data order tidak mencatat promo yang dipakai pembeli, jadi angka toko hanya indikasi.</div>
              </div>

              <div className="cm-kpis">
                <div><span className="small muted">Periode</span><strong className="small">{dt(d!.start_at)}</strong><span className="small muted">s/d {dt(d!.end_at)} · {Math.round(elapsed * 100)}% berjalan</span></div>
                <div><span className="small muted">Omzet toko selama promo</span><strong>{rp(d!.during?.gmv)}</strong><span className="small muted">{d!.hours ?? 0} jam · {d!.during?.orders ?? 0} order</span></div>
                <div><span className="small muted">Omzet toko sebelum promo</span><strong>{rp(d!.before?.gmv)}</strong><span className="small muted">{d!.hours ?? 0} jam · {d!.before?.orders ?? 0} order</span></div>
              </div>

              {d!.series.length ? <div>
                <div className="small muted">Omzet toko harian (batang gelap = selama promo)</div>
                <svg viewBox="0 0 100 40" preserveAspectRatio="none" className="cm-bars" role="img" aria-label="Omzet toko harian sebelum dan selama promo">
                  {d!.series.map((r, i) => {
                    const w = 100 / d!.series.length, h = ((Number(r.gmv) || 0) / max) * 38;
                    return <rect key={r.date} x={i * w + w * 0.15} y={40 - h} width={w * 0.7} height={h} rx="0.6" className="cm-rev" style={{ opacity: r.in_promo ? 0.9 : 0.35 }}><title>{`${r.date}: ${rp(r.gmv)} · ${r.orders} order`}</title></rect>;
                  })}
                </svg>
              </div> : null}

              {canEdit && ops.length ? (
                <div className="stack" style={{ gap: 6 }}>
                  <div className="small muted">Aksi ke marketplace (minta konfirmasi, tercatat atas nama akunmu)</div>
                  <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>{ops.map((op) => <OpForm key={op} op={op} id={id} name={name} />)}</div>
                </div>
              ) : <div className="small muted">{ops.length ? 'Akunmu hanya bisa melihat. Aksi promo untuk leader divisi yang punya modul Promosi.' : 'Tidak ada aksi yang tersedia untuk promo ini.'}</div>}
            </> : null}
          </div>
        </dialog>
      </td>
    </tr>
  );
}
