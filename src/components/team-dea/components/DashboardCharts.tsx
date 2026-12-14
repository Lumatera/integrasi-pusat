'use client';

import React, { useState } from 'react';

export interface FunnelStageItem {
  label: string;
  value: number;
  pct: number;
  sublabel?: string;
  color: string;
}

export const TrapezoidFunnelChart: React.FC<{
  stages: FunnelStageItem[];
  formatValue?: (v: number) => string;
}> = ({ stages, formatValue = (v) => v.toLocaleString('id-ID') }) => {
  const [hovered, setHovered] = useState<number | null>(null);
  const count = stages.length;
  if (count === 0) return null;

  const svgWidth = 280;
  const rowH = 38;
  const gap = 6;
  const totalH = count * rowH + (count - 1) * gap;

  return (
    <div className="flex flex-col sm:flex-row items-center gap-4 min-w-0">
      <svg
        viewBox={`0 0 ${svgWidth} ${totalH}`}
        className="w-full max-w-[200px] shrink-0 overflow-visible"
        role="img"
        aria-label="Diagram funnel konversi"
      >
        {stages.map((stage, idx) => {
          const topRatio = 1 - (idx / count) * 0.56;
          const bottomRatio = 1 - ((idx + 1) / count) * 0.56;
          const topW = svgWidth * topRatio;
          const botW = Math.max(svgWidth * bottomRatio, 76);
          const x1 = (svgWidth - topW) / 2;
          const x2 = x1 + topW;
          const x3 = (svgWidth - botW) / 2 + botW;
          const x4 = (svgWidth - botW) / 2;
          const y1 = idx * (rowH + gap);
          const y2 = y1 + rowH;
          const isHovered = hovered === idx;

          return (
            <g
              key={stage.label}
              onMouseEnter={() => setHovered(idx)}
              onMouseLeave={() => setHovered(null)}
              className="cursor-pointer transition-opacity duration-150"
              opacity={hovered !== null && !isHovered ? 0.55 : 1}
            >
              <polygon
                points={`${x1},${y1} ${x2},${y1} ${x3},${y2} ${x4},${y2}`}
                fill={stage.color}
                rx="4"
              />
              <text
                x={svgWidth / 2}
                y={y1 + rowH / 2 + 4}
                textAnchor="middle"
                fill="#ffffff"
                fontSize="12"
                fontWeight="700"
                className="tabular-nums pointer-events-none select-none"
              >
                {formatValue(stage.value)}
              </text>
            </g>
          );
        })}
      </svg>

      <div className="flex-1 min-w-0 w-full space-y-2">
        {stages.map((stage, idx) => {
          const isHovered = hovered === idx;
          return (
            <div
              key={stage.label}
              onMouseEnter={() => setHovered(idx)}
              onMouseLeave={() => setHovered(null)}
              className={`flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl border transition-colors cursor-pointer ${
                isHovered
                  ? 'bg-emerald-50/70 border-emerald-200'
                  : 'bg-slate-50/70 border-slate-100 hover:border-slate-200'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className="w-2.5 h-2.5 rounded-sm shrink-0"
                  style={{ backgroundColor: stage.color }}
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-800 truncate">
                    {stage.label}
                  </div>
                  {stage.sublabel && (
                    <div className="text-3xs text-slate-500 truncate">{stage.sublabel}</div>
                  )}
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-xs font-bold text-slate-900 font-mono tabular-nums">
                  {formatValue(stage.value)}
                </div>
                <div className="text-3xs font-semibold text-slate-500 font-mono tabular-nums">
                  {stage.pct.toFixed(1)}%
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export interface DonutSliceItem {
  label: string;
  value: number;
  color: string;
  sublabel?: string;
}

export const DonutShareChart: React.FC<{
  slices: DonutSliceItem[];
  centerValue: string;
  centerLabel: string;
  formatValue?: (v: number) => string;
}> = ({
  slices,
  centerValue,
  centerLabel,
  formatValue = (v) => v.toLocaleString('id-ID'),
}) => {
  const [hovered, setHovered] = useState<number | null>(null);
  const valid = slices.filter((s) => s.value > 0);
  const total = valid.reduce((sum, s) => sum + s.value, 0);

  const size = 168;
  const strokeW = 24;
  const r = (size - strokeW) / 2;
  const circ = 2 * Math.PI * r;

  let cumulative = 0;

  return (
    <div className="flex flex-col sm:flex-row items-center gap-5">
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        <svg viewBox={`0 0 ${size} ${size}`} className="w-full h-full -rotate-90" role="img" aria-label={centerLabel}>
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke="#f1f5f9"
            strokeWidth={strokeW}
          />
          {total > 0 &&
            valid.map((s, idx) => {
              const frac = s.value / total;
              const dash = Math.max(0, frac * circ - 2);
              const offset = -cumulative * circ;
              cumulative += frac;
              const isHovered = hovered === idx;
              return (
                <circle
                  key={s.label}
                  cx={size / 2}
                  cy={size / 2}
                  r={r}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={isHovered ? strokeW + 3 : strokeW}
                  strokeDasharray={`${dash} ${circ}`}
                  strokeDashoffset={offset}
                  onMouseEnter={() => setHovered(idx)}
                  onMouseLeave={() => setHovered(null)}
                  className="transition-all duration-150 cursor-pointer"
                  opacity={hovered !== null && !isHovered ? 0.45 : 1}
                />
              );
            })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-3 pointer-events-none">
          <div className="text-sm font-bold text-slate-900 tabular-nums leading-tight">
            {hovered !== null && valid[hovered]
              ? `${((valid[hovered].value / total) * 100).toFixed(1)}%`
              : centerValue}
          </div>
          <div className="text-3xs text-slate-500 font-medium mt-0.5 truncate max-w-[100px]">
            {hovered !== null && valid[hovered] ? valid[hovered].label : centerLabel}
          </div>
        </div>
      </div>

      <div className="flex-1 w-full space-y-2">
        {valid.length === 0 ? (
          <div className="text-xs text-slate-400">Belum ada data pada periode ini.</div>
        ) : (
          valid.map((s, idx) => {
            const pct = total > 0 ? (s.value / total) * 100 : 0;
            const isHovered = hovered === idx;
            return (
              <div
                key={s.label}
                onMouseEnter={() => setHovered(idx)}
                onMouseLeave={() => setHovered(null)}
                className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl transition-colors cursor-pointer ${
                  isHovered ? 'bg-slate-100' : 'hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: s.color }}
                    aria-hidden="true"
                  />
                  <span className="text-xs font-medium text-slate-700 truncate">{s.label}</span>
                </div>
                <div className="flex items-center gap-2.5 shrink-0 font-mono text-2xs tabular-nums">
                  <span className="text-slate-500">{formatValue(s.value)}</span>
                  <span className="font-bold text-slate-900 w-10 text-right">
                    {pct.toFixed(0)}%
                  </span>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};

export interface BarItem {
  label: string;
  value: number;
  color: string;
  sublabel?: string;
}

export const VerticalBarChart: React.FC<{
  bars: BarItem[];
  formatValue?: (v: number) => string;
  height?: number;
}> = ({ bars, formatValue = (v) => v.toLocaleString('id-ID'), height = 152 }) => {
  const [hovered, setHovered] = useState<number | null>(null);
  const maxVal = Math.max(1, ...bars.map((b) => b.value));

  return (
    <div className="w-full">
      <div
        className="relative flex items-end justify-around gap-3 pt-6 pb-0 px-2 border-b border-slate-200/80"
        style={{ height }}
      >
        {/* Subtle horizontal reference lines */}
        <div className="pointer-events-none absolute inset-x-2 top-6 bottom-0 flex flex-col justify-between" aria-hidden="true">
          <div className="border-t border-dashed border-slate-100 w-full" />
          <div className="border-t border-dashed border-slate-100 w-full" />
          <div className="w-full" />
        </div>

        {bars.map((bar, idx) => {
          const pct = bar.value > 0 ? Math.max(8, Math.round((bar.value / maxVal) * 100)) : 4;
          const isHovered = hovered === idx;
          return (
            <div
              key={bar.label}
              onMouseEnter={() => setHovered(idx)}
              onMouseLeave={() => setHovered(null)}
              className="relative z-10 flex-1 flex flex-col items-center justify-end h-full max-w-[84px] cursor-pointer group"
            >
              <span
                className={`text-2xs font-mono font-bold tabular-nums mb-1 transition-colors ${
                  isHovered ? 'text-[#127a60]' : 'text-slate-800'
                }`}
              >
                {formatValue(bar.value)}
              </span>
              <div
                className="w-full max-w-[38px] rounded-t-lg transition-all duration-200 shadow-xs"
                style={{
                  height: `${pct}%`,
                  backgroundColor: bar.color,
                  opacity: hovered !== null && !isHovered ? 0.55 : 1,
                }}
              />
            </div>
          );
        })}
      </div>
      <div className="flex items-start justify-around gap-3 pt-2.5 px-2">
        {bars.map((bar) => (
          <div key={bar.label} className="flex-1 text-center max-w-[84px] min-w-0">
            <div className="text-2xs font-semibold text-slate-800 truncate">{bar.label}</div>
            {bar.sublabel && (
              <div className="text-3xs text-slate-400 truncate mt-0.5">{bar.sublabel}</div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};

export interface TrendPoint {
  label: string;
  value: number;
  tooltipLabel?: string;
}

export const AreaTrendChart: React.FC<{
  points: TrendPoint[];
  formatValue?: (v: number) => string;
  strokeColor?: string;
}> = ({
  points,
  formatValue = (v) => v.toLocaleString('id-ID'),
  strokeColor = '#127a60',
}) => {
  const [hovered, setHovered] = useState<number | null>(null);

  if (points.length === 0) {
    return (
      <div className="h-[172px] flex items-center justify-center text-xs text-slate-400">
        Belum ada data tren harian pada periode ini.
      </div>
    );
  }

  const w = 440;
  const h = 160;
  const padX = 16;
  const padY = 18;
  const maxVal = Math.max(1, ...points.map((p) => p.value));
  const stepX = points.length > 1 ? (w - padX * 2) / (points.length - 1) : 0;

  const coords = points.map((p, i) => ({
    x: points.length > 1 ? padX + i * stepX : w / 2,
    y: h - padY - (p.value / maxVal) * (h - padY * 2),
    ...p,
  }));

  const linePath = coords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x} ${c.y}`).join(' ');
  const areaPath =
    coords.length > 1
      ? `${linePath} L ${coords[coords.length - 1].x} ${h - padY} L ${coords[0].x} ${h - padY} Z`
      : '';

  const activePoint = hovered !== null ? coords[hovered] : coords[coords.length - 1];

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-2xs">
        <span className="text-slate-500">
          {activePoint?.tooltipLabel || activePoint?.label}
        </span>
        <span className="font-mono font-bold text-[#127a60] bg-emerald-50 border border-emerald-200/70 px-2 py-0.5 rounded-lg tabular-nums">
          {formatValue(activePoint?.value || 0)}
        </span>
      </div>

      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="w-full h-[148px] overflow-visible"
        role="img"
        aria-label="Grafik tren harian"
      >
        <defs>
          <linearGradient id="trendAreaFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={strokeColor} stopOpacity="0.24" />
            <stop offset="100%" stopColor={strokeColor} stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {[0.25, 0.5, 0.75, 1].map((g) => {
          const gy = h - padY - g * (h - padY * 2);
          return (
            <line
              key={g}
              x1={padX}
              y1={gy}
              x2={w - padX}
              y2={gy}
              stroke="#e2e8f0"
              strokeDasharray="3 3"
              strokeWidth="1"
            />
          );
        })}

        {areaPath && <path d={areaPath} fill="url(#trendAreaFill)" />}
        {coords.length > 1 && (
          <path
            d={linePath}
            fill="none"
            stroke={strokeColor}
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {coords.map((c, idx) => {
          const isActive = hovered === idx || (hovered === null && idx === coords.length - 1);
          return (
            <g
              key={idx}
              onMouseEnter={() => setHovered(idx)}
              onMouseLeave={() => setHovered(null)}
              className="cursor-pointer"
            >
              <circle cx={c.x} cy={c.y} r="10" fill="transparent" />
              <circle
                cx={c.x}
                cy={c.y}
                r={isActive ? 4.5 : 2.8}
                fill={isActive ? strokeColor : '#ffffff'}
                stroke={strokeColor}
                strokeWidth="2"
              />
            </g>
          );
        })}
      </svg>

      <div className="flex items-center justify-between text-3xs text-slate-400 font-mono px-1">
        <span>{points[0]?.label}</span>
        {points.length > 2 && <span>{points[Math.floor(points.length / 2)]?.label}</span>}
        <span>{points[points.length - 1]?.label}</span>
      </div>
    </div>
  );
};

