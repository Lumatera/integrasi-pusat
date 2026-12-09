import Link from 'next/link';
import { dateOnly, dateTime, platformLabel } from '@/lib/format';
import type { Filters } from '@/lib/filters';

export function PageHead({ title, desc, f, updated, source, bare }: { title: string; desc?: string; f?: Filters; updated?: unknown; source?: string; bare?: boolean }) {
  return (
    <div className="page-head">
      <div className="stack" style={{ gap: 4 }}>
        <h1>{title}</h1>
        {desc ? <p className="muted">{desc}</p> : null}
      </div>
      {bare ? null : <div className="page-meta">
        {f ? <span className="chip">{dateOnly(f.from)} – {dateOnly(f.to)} · {platformLabel(f.platform)}</span> : null}
        <span className={`chip${updated ? ' live' : ''}`}>Update: {updated ? dateTime(updated) : '–'}</span>
        {source ? <span className="chip src">Sumber: {source}</span> : null}
      </div>}
    </div>
  );
}

export function ErrorPanel({ error }: { error: unknown }) {
  return (
    <div className="notice" role="alert">
      Data gagal dimuat. Muat ulang halaman; bila masih gagal, cek <Link href="/health">Sync &amp; Data Health</Link>.
      <details className="small muted"><summary>Detail teknis</summary>{error instanceof Error ? error.message : String(error)}</details>
    </div>
  );
}
