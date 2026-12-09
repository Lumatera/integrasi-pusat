'use client';

import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { useSyncExternalStore } from 'react';
import { int, pct, rp } from '@/lib/format';

// Animasi Recharts digerakkan JavaScript (tidak ikut reset CSS); matikan bila pengguna memilih kurangi gerakan.
const RM = '(prefers-reduced-motion: reduce)';
const useReducedMotion = () => useSyncExternalStore(
  (cb) => { const m = window.matchMedia(RM); m.addEventListener('change', cb); return () => m.removeEventListener('change', cb); },
  () => window.matchMedia(RM).matches, () => false);

export interface Series { key: string; label: string; color: string; dash?: string }
type VF = 'rp' | 'int' | 'pct';

const COLORS = {
  s1: 'var(--s1)', s2: 'var(--s2)', s3: 'var(--s3)', s4: 'var(--s4)', s5: 'var(--s5)', other: 'var(--s-other)', shopee: 'var(--shopee)', tiktok: 'var(--tiktok)',
};
export const C = COLORS;

const fmtV = (v: number, f: VF, compact = true) => (f === 'rp' ? rp(v, compact) : f === 'pct' ? pct(v) : int(v, compact));
const fmtX = (v: unknown) => {
  const s = String(v);
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return `${s.slice(8, 10)}/${s.slice(5, 7)}`;
  return s;
};

function Legend({ series, kind }: { series: Series[]; kind: 'line' | 'bar' | 'area' }) {
  const line = kind !== 'bar';
  return (
    <div className="legend" role="list" aria-label="Legenda">
      {series.map((s) => (
        <span key={s.key} role="listitem">
          <i className={line ? 'line' : undefined} aria-hidden="true"
            style={s.dash ? { background: `repeating-linear-gradient(90deg, ${s.color} 0 4px, transparent 4px 7px)` } : { background: s.color }} />
          {s.label}
        </span>
      ))}
    </div>
  );
}

// Segmen tumpuk: ujung atas membulat pada segmen teratas yang BERNILAI di batang itu (bukan selalu seri terakhir),
// jadi kalau seri paling atas bernilai 0 pada suatu tanggal, segmen di bawahnya yang mendapat ujung bulat.
interface BarShapeProps { x?: number; y?: number; width?: number; height?: number; fill?: string; stroke?: string; strokeWidth?: number; payload?: Record<string, unknown> }
function stackShape(keys: string[], idx: number) {
  const StackSeg = ({ x = 0, y = 0, width = 0, height = 0, fill, stroke, strokeWidth, payload = {} }: BarShapeProps) => {
    if (height <= 0 || width <= 0) return <g />;
    const top = keys.slice(idx + 1).every((k) => !Number(payload[k]));
    const r = top ? Math.min(4, width / 2, height) : 0;
    const d = `M${x},${y + height}V${y + r}Q${x},${y} ${x + r},${y}H${x + width - r}Q${x + width},${y} ${x + width},${y + r}V${y + height}Z`;
    return <path d={d} fill={fill} stroke={stroke} strokeWidth={strokeWidth} />;
  };
  return StackSeg;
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

// Spesifikasi tanda (skill dataviz): batang maks 24px dengan ujung data membulat 4px dan pangkal persegi,
// garis 2px, titik aktif >= 8px dengan cincin 2px warna permukaan, area 10%, grid garis rambut solid,
// celah 2px warna permukaan antar segmen tumpuk. Legenda selalu ada untuk >= 2 seri.
export function TrendChart({ data, series, x = 'date', kind = 'line', format = 'rp', height = 260, stacked = false, hint, xInterval }: {
  data: Record<string, unknown>[]; series: Series[]; x?: string; kind?: 'line' | 'bar' | 'area'; format?: VF; height?: number; stacked?: boolean;
  hint?: Hint; xInterval?: number;
}) {
  const still = useReducedMotion();
  if (!data.length) return <div className="empty">Belum ada data pada rentang ini. Coba perluas rentang tanggal di atas.</div>;
  const anim = still ? { isAnimationActive: false } : { animationDuration: 450 };
  const common = { data, margin: { top: 10, right: 12, bottom: 0, left: 0 }, accessibilityLayer: true };
  const tick = { fontSize: 11.5, fill: 'var(--muted)' };
  const cursor = kind === 'bar'
    ? { fill: 'color-mix(in srgb, var(--accent) 7%, transparent)', radius: 6 }
    : { stroke: 'var(--line-strong)', strokeWidth: 1 };
  // Recharts 2 hanya membaca anak langsung (bukan Fragment): sumbu, grid, dan tooltip dikirim sebagai array.
  const axes = [
    <CartesianGrid key="grid" stroke="var(--chart-grid)" strokeWidth={1} vertical={false} />,
    <XAxis key="x" dataKey={x} tickFormatter={fmtX} tick={tick} axisLine={{ stroke: 'var(--line)' }} tickLine={false} tickMargin={8}
      minTickGap={16} interval={xInterval ?? 'preserveStartEnd'} />,
    <YAxis key="y" tickFormatter={(v) => fmtV(Number(v), format)} tick={tick} axisLine={false} tickLine={false} width={72} tickCount={5} tickMargin={4} />,
    <Tooltip key="tip" cursor={cursor} animationDuration={120} content={(p) => <Tip {...(p as unknown as TipProps)} series={series} format={format} hint={hint} />} />,
  ];
  const activeDot = (color: string) => ({ r: 5, fill: color, stroke: 'var(--surface)', strokeWidth: 2 });
  const keys = series.map((s) => s.key);
  return (
    <div className="stack chart">
      {series.length > 1 ? <Legend series={series} kind={kind} /> : null}
      <div style={{ width: '100%', height }}>
        <ResponsiveContainer>
          {kind === 'bar' ? (
            <BarChart {...common} barGap={4} barCategoryGap="22%">
              {axes}
              {series.map((s, i) => (
                <Bar key={s.key} dataKey={s.key} name={s.label} fill={s.color} maxBarSize={24} {...anim}
                  stackId={stacked ? 'a' : undefined}
                  radius={stacked ? undefined : [4, 4, 0, 0]} shape={stacked ? stackShape(keys, i) : undefined}
                  stroke={stacked ? 'var(--surface)' : undefined} strokeWidth={stacked ? 2 : 0}
                  activeBar={stacked ? stackShape(keys, i) : { fillOpacity: 0.85 }} />
              ))}
            </BarChart>
          ) : kind === 'area' ? (
            <AreaChart {...common}>
              {axes}
              {series.map((s) => (
                <Area key={s.key} dataKey={s.key} name={s.label} stroke={s.color} fill={s.color} fillOpacity={0.1} strokeWidth={2}
                  strokeLinecap="round" strokeLinejoin="round" stackId={stacked ? 'a' : undefined} type="monotone" dot={false}
                  activeDot={activeDot(s.color)} {...anim} />
              ))}
            </AreaChart>
          ) : (
            <LineChart {...common}>
              {axes}
              {series.map((s) => (
                <Line key={s.key} dataKey={s.key} name={s.label} stroke={s.color} strokeWidth={2} strokeDasharray={s.dash} strokeLinecap="round"
                  strokeLinejoin="round" dot={false} activeDot={s.dash ? false : activeDot(s.color)} type="monotone" connectNulls={false} {...anim} />
              ))}
            </LineChart>
          )}
        </ResponsiveContainer>
      </div>
    </div>
  );
}
