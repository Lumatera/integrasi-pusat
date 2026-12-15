import Link from 'next/link';
import { growth, int, pct, ratio, rp } from '@/lib/format';

export type Fmt = 'rp' | 'int' | 'pct' | 'ratio';

export function fmt(v: unknown, f: Fmt, compact = true): string {
  if (v == null) return '–';
  if (f === 'rp') return rp(v, compact);
  if (f === 'int') return int(v, compact);
  if (f === 'pct') return pct(v);
  return ratio(v);
}

export function Delta({ cur, prev, invert = false, abs = false }: { cur: unknown; prev: unknown; invert?: boolean; abs?: boolean }) {
  if (abs) {
    // Untuk rasio (persen), tampilkan selisih poin
    if (cur == null || prev == null) return <span className="delta flat">–</span>;
    const d = Number(cur) - Number(prev);
    const good = invert ? d < 0 : d > 0;
    const cls = Math.abs(d) < 0.0005 ? 'flat' : good ? 'up' : 'down';
    return <span className={`delta ${cls}`}>{d > 0 ? '+' : d < 0 ? '−' : ''}{Math.abs(d * 100).toLocaleString('id-ID', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} poin</span>;
  }
  const g = growth(cur, prev);
  if (g == null) return <span className="delta flat">–</span>;
  const good = invert ? g < 0 : g > 0;
  const cls = Math.abs(g) < 0.005 ? 'flat' : good ? 'up' : 'down';
  return <span className={`delta ${cls}`}><span aria-hidden="true">{g > 0 ? '▲' : g < 0 ? '▼' : ''}</span>{g !== 0 ? <span className="sr-only">{g > 0 ? 'naik' : 'turun'}</span> : null} {pct(Math.abs(g))}</span>;
}

export function Kpi({ label, cur, prev, f, invert, lead, note, ratioDelta, href }: {
  label: string; cur: unknown; prev?: unknown; f: Fmt; invert?: boolean; lead?: boolean; note?: string; ratioDelta?: boolean; href?: string;
}) {
  const body = (
    <>
      <span className="label">{label}</span>
      <span className="value" title={fmt(cur, f, false)}>{fmt(cur, f)}</span>
      <span className="sub">
        {prev !== undefined ? <><Delta cur={cur} prev={prev} invert={invert} abs={ratioDelta} /> <span>vs {fmt(prev, f)}</span></> : null}
        {note ? <span>{note}</span> : null}
      </span>
    </>
  );
  const cls = `kpi${lead ? ' lead' : ''}`;
  // Kartu dengan href menjadi tautan ke halaman modulnya (dipakai Overview untuk ringkasan lintas modul)
  return href ? <Link href={href} className={`${cls} kpi-link`}>{body}</Link> : <div className={cls}>{body}</div>;
}
