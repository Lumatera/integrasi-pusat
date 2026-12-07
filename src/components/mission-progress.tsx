import { int, rp } from '@/lib/format';
import { METRICS, type Criterion } from '@/lib/live-mission';

// Bar progres per kriteria misi (dipakai di portal host dan halaman Misi Host)
export function CriteriaBars({ criteria, compact }: { criteria: Criterion[]; compact?: boolean }) {
  return (
    <ul className={`mission-bars${compact ? ' compact' : ''}`}>
      {criteria.map((c) => {
        const ratio = c.target > 0 ? Math.min(1, c.actual / c.target) : 0;
        const fmtV = (v: number) => (c.metric === 'gmv' ? rp(v, true) : int(v, true));
        return (
          <li key={c.metric}>
            <div className="mission-bar-label">
              <span>{METRICS[c.metric]?.label ?? c.metric}</span>
              <span className={c.done ? 'pos' : 'muted'}>{fmtV(c.actual)} / {fmtV(c.target)}</span>
            </div>
            <div className="mission-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(ratio * 100)}
              aria-label={`${METRICS[c.metric]?.label ?? c.metric}: ${Math.round(ratio * 100)}%`}>
              <i style={{ width: `${ratio * 100}%` }} className={c.done ? 'done' : ''} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}
