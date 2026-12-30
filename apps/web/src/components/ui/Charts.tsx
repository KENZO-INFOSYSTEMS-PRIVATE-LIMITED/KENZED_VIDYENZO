'use client';
import React, { useState } from 'react';
import { fdate, num } from '@/lib/format';

export interface ChartRow {
  label: string;
  value: number;
}

export function BarsChart({ rows, fmt = num }: { rows: ChartRow[]; fmt?: (n: number) => string }) {
  if (!rows.length) return <p className="nil">No data yet.</p>;
  const m = Math.max(...rows.map(r => r.value), 0) || 1;
  return (
    <div className="bars">
      {rows.map((r, i) => (
        <div key={i} className="bar" title={`${r.label}: ${fmt(r.value)}`}>
          <span>{r.label}</span>
          <div>
            <i style={{ width: `${((r.value / m) * 100).toFixed(1)}%` }} />
          </div>
          <b>{fmt(r.value)}</b>
        </div>
      ))}
    </div>
  );
}

export function ColumnsChart({ rows, fmt = num }: { rows: ChartRow[]; fmt?: (n: number) => string }) {
  if (!rows.length) return <p className="nil">No data yet.</p>;
  const m = Math.max(...rows.map(r => r.value), 0) || 1;
  return (
    <div className="columns">
      {rows.map((r, i) => (
        <div key={i} title={`${r.label}: ${fmt(r.value)}`}>
          <b>{fmt(r.value)}</b>
          <i style={{ height: `${Math.max(1, (r.value / m) * 120).toFixed(0)}px` }} />
          <span>{r.label}</span>
        </div>
      ))}
    </div>
  );
}

export function LineChart({ rows, unit = '%' }: { rows: ChartRow[]; unit?: string }) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  if (rows.length < 2) return <p className="nil">Not enough data yet.</p>;

  const W = 640;
  const H = 190;
  const L = 40;
  const B = 24;
  const v = rows.map(r => r.value);
  const lo = Math.floor(Math.min(...v) / 10) * 10;
  const hi = Math.min(100, Math.ceil(Math.max(...v) / 10) * 10) || 100;
  const X = (i: number) => L + (i * (W - L - 14)) / (rows.length - 1);
  const Y = (n: number) => 10 + ((hi - n) / (hi - lo || 1)) * (H - B - 14);
  const ticks = [lo, (lo + hi) / 2, hi];
  const active = hoverIdx ?? rows.length - 1;

  return (
    <div className="line">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`From ${fdate(rows[0].label)} to ${fdate(rows.at(-1)!.label)}; latest ${v.at(-1)}${unit}`}
        onPointerMove={e => {
          const b = e.currentTarget.getBoundingClientRect();
          const idx = Math.max(0, Math.min(rows.length - 1, Math.round((((e.clientX - b.left) / b.width) * W - L) / (W - L - 14) * (rows.length - 1))));
          setHoverIdx(idx);
        }}
      >
        {ticks.map((t, i) => (
          <g key={i}>
            <line x1={L} x2={W} y1={Y(t)} y2={Y(t)} className="gl" />
            <text x={L - 6} y={Y(t) + 4} textAnchor="end">
              {t}
              {unit}
            </text>
          </g>
        ))}
        <polyline points={rows.map((r, i) => `${X(i).toFixed(1)},${Y(r.value).toFixed(1)}`).join(' ')} />
        {hoverIdx !== null && <line className="ch" x1={X(hoverIdx)} x2={X(hoverIdx)} y1={10} y2={H - B} />}
        <circle r="5" cx={X(active)} cy={Y(v[active])} />
        <text x={L} y={H - 4}>
          {fdate(rows[0].label)}
        </text>
        <text x={W} y={H - 4} textAnchor="end">
          {fdate(rows.at(-1)!.label)}
        </text>
      </svg>
      <div className="tip">
        {fdate(rows[active].label)}: <b>{v[active]}{unit}</b>
      </div>
    </div>
  );
}
