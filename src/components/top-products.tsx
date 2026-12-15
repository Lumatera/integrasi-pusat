'use client';

import { useEffect, useRef, useState } from 'react';
import { int, num, pct, rp, safeDiv } from '@/lib/format';

export interface TopItem { seller_sku: string; name: string | null; sku_type: string | null; orders: number; units: number; gmv: number; hpp_unit: number | null }
export interface MarketGroup { platform: 'tiktok_shop' | 'shopee' | 'whatsapp' | 'lazada'; label: string; gmv: number | null; items: TopItem[] }

interface Open { g: MarketGroup; it: TopItem; rank: number; pos: React.CSSProperties }

const margin = (it: TopItem) => (it.hpp_unit != null && it.units ? safeDiv(num(it.gmv) - num(it.hpp_unit) * num(it.units), it.gmv) : null);
const MAP: Record<string, string> = { single: 'SKU tunggal', bundle: 'Bundling' };

// Tiga kartu marketplace (TikTok, Shopee, Wacommerce), masing-masing 5 produk teratas menurut GMV.
// Klik produk → kartu melayang berisi performa produk itu (di ponsel muncul sebagai lembar dari bawah).
export function TopProducts({ groups }: { groups: MarketGroup[] }) {
  const [open, setOpen] = useState<Open | null>(null);
  const dlg = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (open && dlg.current && !dlg.current.open) dlg.current.showModal(); }, [open]);

  const show = (e: React.MouseEvent<HTMLButtonElement>, g: MarketGroup, it: TopItem, rank: number) => {
    // Posisi kartu melayang di samping produk yang diklik (dibaca saat klik, bukan saat render)
    const r = e.currentTarget.getBoundingClientRect();
    const W = 340, gap = 12, vw = window.innerWidth, vh = window.innerHeight;
    const left = r.right + gap + W <= vw - 16 ? r.right + gap : Math.max(16, r.left - gap - W);
    const top = Math.min(Math.max(16, r.top - 8), vh - 440);
    setOpen({ g, it, rank, pos: { left, top: Math.max(16, top) } });
  };

  return (
    <>
      <div className="mp-grid">
        {groups.map((g) => {
          const max = Math.max(1, ...g.items.map((x) => num(x.gmv)));
          return (
            <section key={g.platform} className={`mp-card ${g.platform}`} aria-labelledby={`mp-${g.platform}`}>
              <header className="mp-head">
                <h3 id={`mp-${g.platform}`}><i aria-hidden="true" />{g.label}</h3>
                <span className="mp-total">{g.gmv != null ? <>GMV {rp(g.gmv, true)}</> : null}</span>
              </header>
              <p className="mp-cap">5 produk teratas menurut GMV</p>
              {g.items.length ? (
                <ol className="mp-list">
                  {g.items.map((it, i) => (
                    <li key={it.seller_sku}>
                      <button type="button" className="mp-item" onClick={(e) => show(e, g, it, i + 1)} aria-haspopup="dialog"
                        aria-label={`Peringkat ${i + 1}: ${it.name ?? it.seller_sku}, GMV ${rp(it.gmv)}. Lihat performa`}>
                        <span className="mp-rank" aria-hidden="true">{i + 1}</span>
                        <span className="mp-body">
                          <span className="mp-name">{it.name ?? it.seller_sku}</span>
                          <span className="mp-meta">{it.seller_sku} · {int(it.units)} unit</span>
                          <span className="mp-bar" aria-hidden="true"><i style={{ width: `${(num(it.gmv) / max) * 100}%` }} /></span>
                        </span>
                        <span className="mp-gmv">{rp(it.gmv, true)}</span>
                      </button>
                    </li>
                  ))}
                </ol>
              ) : <p className="mp-empty">Belum ada penjualan {g.label} di rentang ini. Coba perluas rentang tanggal di atas.</p>}
            </section>
          );
        })}
      </div>

      <dialog ref={dlg} className="mp-float" style={open?.pos} aria-labelledby="mp-float-title" onClose={() => setOpen(null)}
        onClick={(e) => { if (e.target === e.currentTarget) dlg.current?.close(); }}>
        {open ? (() => {
          const { g, it, rank } = open;
          const m = margin(it);
          const profit = it.hpp_unit != null ? num(it.gmv) - num(it.hpp_unit) * num(it.units) : null;
          const share = safeDiv(it.gmv, g.gmv);
          const facts: [string, string][] = [
            ['GMV', rp(it.gmv)],
            ['Porsi GMV ' + g.label, share == null ? '–' : pct(share)],
            ['Order', int(it.orders)],
            ['Unit terjual', int(it.units)],
            ['Harga rata-rata/unit', rp(safeDiv(it.gmv, it.units))],
            ['Nilai per order', rp(safeDiv(it.gmv, it.orders))],
            ['HPP/unit', it.hpp_unit == null ? 'belum ada' : rp(it.hpp_unit)],
            ['Margin kotor', m == null ? '–' : pct(m)],
          ];
          return (
            <div className={`mp-float-body ${g.platform}`}>
              <div className="mp-float-head">
                <div className="stack" style={{ gap: 4, minWidth: 0 }}>
                  <span className="small muted">{g.label} · peringkat {rank}</span>
                  <h2 id="mp-float-title">{it.name ?? it.seller_sku}</h2>
                  <span className="small muted">{it.seller_sku}{it.sku_type ? ` · ${MAP[it.sku_type] ?? it.sku_type}` : ' · belum ter-mapping'}</span>
                </div>
                <button type="button" className="btn ghost" onClick={() => dlg.current?.close()} aria-label="Tutup detail produk">✕</button>
              </div>
              <dl className="mp-facts">
                {facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
              </dl>
              <p className="mp-profit">
                {profit == null ? 'Laba kotor belum bisa dihitung: HPP produk ini belum ada di modul SKU.' : <>Perkiraan laba kotor <b>{rp(profit)}</b> (GMV − HPP × unit).</>}
              </p>
            </div>
          );
        })() : null}
      </dialog>
    </>
  );
}
