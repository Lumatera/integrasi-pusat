'use client';

import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { int, pct, rp } from '@/lib/format';

export interface Series { key: string; label: string; color: string }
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
      {series.map((s) => <span key={s.key}><i style={{ background: s.color }} />{s.label}</span>)}
    </div>
  );
}

export function TrendChart({ data, series, x = 'date', kind = 'line', format = 'rp', height = 260, stacked = false }: {
  data: Record<string, unknown>[]; series: Series[]; x?: string; kind?: 'line' | 'bar' | 'area'; format?: VF; height?: number; stacked?: boolean;
}) {
  if (!data.length) return <div className="empty">Belum ada data pada rentang ini.</div>;
  const common = {
    data, margin: { top: 8, right: 8, bottom: 0, left: 0 },
  };
  const axes = (
    <>
      <CartesianGrid stroke="var(--line)" vertical={false} />
      <XAxis dataKey={x} tickFormatter={fmtX} tick={{ fontSize: 11, fill: 'var(--muted)' }} axisLine={{ stroke: 'var(--line)' }} tickLine={false} minTickGap={16} />
      <YAxis tickFormatter={(v) => fmtV(Number(v), format)} tick={{ fontSize: 11, fill: 'var(--muted)' }} axisLine={false} tickLine={false} width={72} />
      <Tooltip
        formatter={(v, name) => [fmtV(Number(v), format, false), series.find((s) => s.key === name)?.label ?? String(name)]}
        labelFormatter={(l) => String(l)}
        contentStyle={{ background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 8, fontSize: 12 }}
      />
    </>
  );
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
              {series.map((s) => <Line key={s.key} dataKey={s.key} stroke={s.color} strokeWidth={2} dot={false} type="monotone" />)}
            </LineChart>
          )}
        </ResponsiveContainer>
      </div>
    </div>
  );
}
