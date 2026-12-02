import { dateOnly, dateTime, platformLabel } from '@/lib/format';
import type { Filters } from '@/lib/filters';

export function PageHead({ title, desc, f, updated, source, bare }: { title: string; desc?: string; f?: Filters; updated?: unknown; source?: string; bare?: boolean }) {
  return (
    <div className="page-head">
      <div className="stack" style={{ gap: 4 }}>
        <h1>{title}</h1>
        {desc ? <p className="muted">{desc}</p> : null}
      </div>
      {bare ? null : <div className="meta" style={{ textAlign: 'right' }}>
        {f ? <div>{dateOnly(f.from)} – {dateOnly(f.to)} · {platformLabel(f.platform)}</div> : null}
        <div>Data terakhir diupdate: {updated ? dateTime(updated) : '–'}</div>
        {source ? <div className="source">Sumber: {source}</div> : null}
      </div>}
    </div>
  );
}

export function ErrorPanel({ error }: { error: unknown }) {
  return (
    <div className="notice" role="alert">
      Data gagal dimuat: {error instanceof Error ? error.message : String(error)}. Cek halaman Sync &amp; Data Health.
    </div>
  );
}
