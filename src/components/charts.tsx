'use client';

import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { int, pct, rp } from '@/lib/format';

export interface Series { key: string; label: string; color: string; dash?: string }
type VF = 'rp' | 'int' | 'pct';

const COLORS = {
  ink: 'var(--ink)', accent: 'var(--accent)', shopee: 'var(--shopee)', tiktok: 'var(--tiktok)', pos: 'var(--pos)', neg: 'var(--neg)', muted: 'var(--muted)',
};
export const C = COLORS;

const fmtV = (v: number, f: VF, compact = true) => (f === 'rp' ? rp(v, compact) : f === 'pct' ? pct(v) : int(v, compact));
const fmtX = (v: unknown) => {
  const s = String(v);
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return `${s.slice(8, 10)}/${s.slice(5, 7)}`;
  return s;
};

function Legend({ series }: { series: Series[] }) {
  return (
    <div className="legend">
      {series.map((s) => <span key={s.key}><i style={s.dash ? { background: `repeating-linear-gradient(90deg, ${s.color} 0 4px, transparent 4px 7px)` } : { background: s.color }} />{s.label}</span>)}
    </div>
  );
}

export interface Hint { key: string; label: string; format: VF }
interface TipProps { active?: boolean; label?: unknown; payload?: { dataKey?: unknown; value?: unknown; payload?: Record<string, unknown> }[] }

// Tooltip: nilai tiap seri + satu angka pendukung opsional (mis. jumlah sesi) dari baris data yang sama.
function Tip({ active, label, payload, series, format, hint }: TipProps & { series: Series[]; format: VF; hint?: Hint }) {
  if (!active || !payload?.length) return null;
  const row = payload[0]?.payload ?? {};
  return (
    <div className="chart-tip">
      <b>{fmtX(label)}</b>
      {payload.filter((p) => p.value != null).map((p) => {
        const s = series.find((x) => x.key === p.dataKey);
        return <span key={String(p.dataKey)}><i style={{ background: s?.color }} />{s?.label ?? String(p.dataKey)}: {fmtV(Number(p.value), format, false)}</span>;
      })}
      {hint ? <span className="muted">{hint.label}: {fmtV(Number(row[hint.key] ?? 0), hint.format, false)}</span> : null}
    </div>
  );
}

export function TrendChart({ data, series, x = 'date', kind = 'line', format = 'rp', height = 260, stacked = false, hint, xInterval }: {
  data: Record<string, unknown>[]; series: Series[]; x?: string; kind?: 'line' | 'bar' | 'area'; format?: VF; height?: number; stacked?: boolean;
  hint?: Hint; xInterval?: number;
}) {
  if (!data.length) return <div className="empty">Belum ada data pada rentang ini.</div>;
  const common = {
    data, margin: { top: 8, right: 8, bottom: 0, left: 0 },
  };
  // Recharts 2 hanya membaca anak langsung (bukan Fragment): sumbu, grid, dan tooltip dikirim sebagai array.
  const axes = [
    <CartesianGrid key="grid" stroke="var(--line)" vertical={false} />,
    <XAxis key="x" dataKey={x} tickFormatter={fmtX} tick={{ fontSize: 11, fill: 'var(--muted)' }} axisLine={{ stroke: 'var(--line)' }} tickLine={false}
      minTickGap={16} interval={xInterval ?? 'preserveStartEnd'} />,
    <YAxis key="y" tickFormatter={(v) => fmtV(Number(v), format)} tick={{ fontSize: 11, fill: 'var(--muted)' }} axisLine={false} tickLine={false} width={72} />,
    <Tooltip key="tip" cursor={{ fill: 'var(--line)', opacity: 0.4 }} content={(p) => <Tip {...(p as unknown as TipProps)} series={series} format={format} hint={hint} />} />,
  ];
  return (
    <div className="stack">
      {series.length > 1 ? <Legend series={series} /> : null}
      <div style={{ width: '100%', height }}>
        <ResponsiveContainer>
          {kind === 'bar' ? (
            <BarChart {...common}>
              {axes}
              {series.map((s) => <Bar key={s.key} dataKey={s.key} fill={s.color} stackId={stacked ? 'a' : undefined} radius={stacked ? 0 : [3, 3, 0, 0]} />)}
            </BarChart>
          ) : kind === 'area' ? (
            <AreaChart {...common}>
              {axes}
              {series.map((s) => <Area key={s.key} dataKey={s.key} stroke={s.color} fill={s.color} fillOpacity={0.15} strokeWidth={2} stackId={stacked ? 'a' : undefined} type="monotone" />)}
            </AreaChart>
          ) : (
            <LineChart {...common}>
              {axes}
              {series.map((s) => <Line key={s.key} dataKey={s.key} stroke={s.color} strokeWidth={2} strokeDasharray={s.dash} dot={false} type="monotone" />)}
            </LineChart>
          )}
        </ResponsiveContainer>
      </div>
    </div>
  );
}
