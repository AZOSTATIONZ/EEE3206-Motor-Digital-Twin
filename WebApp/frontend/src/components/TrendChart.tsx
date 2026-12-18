"use client";
/**
 * Time-series trend chart (SVG). Values that are null (unmeasured, sensor fault, data not
 * fresh) and gaps in reception break the line, so stale data never looks like a flat trace.
 * Hover / touch shows a crosshair and a tooltip; a table view is always available.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import type { HistoryPoint, Level } from "@mdt/shared";
import { fmt } from "@mdt/shared";
import { clockTime } from "@/lib/format";

export interface Series {
  key: string;
  label: string;
  color: string;
  get: (p: HistoryPoint) => number | null;
}

export interface RefLine {
  y: number;
  label: string;
  level: Level;
}

interface Props {
  title: string;
  points: HistoryPoint[];
  series: Series[];
  unit: string;
  windowMs: number;
  nowMs: number;
  yDomain?: [number, number];
  refLines?: RefLine[];
  height?: number;
  digits?: number;
  /** A reception gap larger than this breaks the line. */
  gapMs?: number;
}

const M = { top: 12, right: 64, bottom: 26, left: 48 };
const REF_COLOR: Record<Level, string> = {
  Normal: "#8b98a9",
  Info: "#58a6ff",
  Warning: "#f2b400",
  Alarm: "#f85149",
  Critical: "#ff2d2d",
};

function niceTicks(min: number, max: number, count = 5): number[] {
  const span = max - min || 1;
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= count) ?? raw;
  const out: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) out.push(Math.round(v * 1000) / 1000);
  return out;
}

export function TrendChart({ title, points, series, unit, windowMs, nowMs, yDomain, refLines = [], height = 220, digits = 1, gapMs = 6000 }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0); // 0 until measured, so the SVG never forces its container wider
  const [hover, setHover] = useState<number | null>(null);
  const [showTable, setShowTable] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(Math.max(240, el.getBoundingClientRect().width));
    const ro = new ResizeObserver((entries) => setWidth(Math.max(240, entries[0]!.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const t1 = nowMs;
  const t0 = nowMs - windowMs;
  const pts = useMemo(() => points.filter((p) => Date.parse(p.received_at) >= t0), [points, t0]);

  const [yMin, yMax] = useMemo(() => {
    if (yDomain) return yDomain;
    const vals: number[] = [];
    for (const p of pts) for (const s of series) {
      const v = s.get(p);
      if (v !== null) vals.push(v);
    }
    for (const r of refLines) vals.push(r.y);
    if (!vals.length) return [0, 1];
    let lo = Math.min(...vals);
    let hi = Math.max(...vals);
    const pad = Math.max((hi - lo) * 0.1, Math.abs(hi) * 0.01, 1);
    lo -= pad;
    hi += pad;
    return [lo, hi];
  }, [pts, series, refLines, yDomain]);

  const iw = width - M.left - M.right;
  const ih = height - M.top - M.bottom;
  const x = (t: number) => M.left + ((t - t0) / (t1 - t0)) * iw;
  const y = (v: number) => M.top + (1 - (v - yMin) / (yMax - yMin || 1)) * ih;

  const paths = useMemo(
    () =>
      series.map((s) => {
        let d = "";
        let prevT: number | null = null;
        let open = false;
        for (const p of pts) {
          const t = Date.parse(p.received_at);
          const v = s.get(p);
          if (v === null || (prevT !== null && t - prevT > gapMs)) open = false;
          if (v !== null) {
            const yy = Math.min(M.top + ih, Math.max(M.top, y(v)));
            d += `${open ? "L" : "M"}${x(t).toFixed(1)},${yy.toFixed(1)}`;
            open = true;
          }
          prevT = t;
        }
        return d;
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pts, series, width, yMin, yMax, t0],
  );

  // Direct end labels (<= 4 series), pushed apart so they never overlap.
  const endLabels = useMemo(() => {
    if (series.length > 4) return [];
    const last = pts[pts.length - 1];
    if (!last) return [];
    const items = series
      .map((s) => ({ s, v: s.get(last) }))
      .filter((i): i is { s: Series; v: number } => i.v !== null)
      .map((i) => ({ ...i, yy: y(i.v) }))
      .sort((a, b) => a.yy - b.yy);
    for (let i = 1; i < items.length; i++) if (items[i]!.yy - items[i - 1]!.yy < 13) items[i]!.yy = items[i - 1]!.yy + 13;
    return items;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pts, series, width, yMin, yMax]);

  const hoverPoint = hover !== null ? pts[hover] : undefined;
  const onMove = (clientX: number) => {
    const rect = ref.current?.getBoundingClientRect();
    if (!rect || !pts.length) return;
    const t = t0 + ((clientX - rect.left - M.left) / iw) * (t1 - t0);
    let best = 0;
    let bestD = Infinity;
    pts.forEach((p, i) => {
      const d = Math.abs(Date.parse(p.received_at) - t);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    setHover(best);
  };

  const yTicks = niceTicks(yMin, yMax, Math.max(3, Math.floor(ih / 40)));
  const xTicks = Array.from({ length: 5 }, (_, i) => t0 + (i * (t1 - t0)) / 4);
  const hasData = paths.some((d) => d.length > 0);

  return (
    <figure className="w-full" aria-label={title}>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        {series.length >= 2 ? (
          <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-plant-text" aria-label="Legend">
            {series.map((s) => (
              <li key={s.key} className="flex items-center gap-1.5">
                <span className="inline-block h-0.5 w-4 rounded" style={{ background: s.color }} aria-hidden />
                {s.label}
              </li>
            ))}
          </ul>
        ) : (
          <span className="text-xs text-plant-muted">{series[0]?.label}</span>
        )}
        <button
          type="button"
          onClick={() => setShowTable((v) => !v)}
          className="rounded border border-plant-line px-2 py-0.5 text-xs text-plant-muted hover:text-plant-text"
        >
          {showTable ? "Chart view" : "Table view"}
        </button>
      </div>

      {showTable ? (
        <div className="max-h-64 overflow-auto rounded border border-plant-line">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-plant-raised text-plant-muted">
              <tr>
                <th className="px-2 py-1 font-medium">Received</th>
                {series.map((s) => (
                  <th key={s.key} className="px-2 py-1 text-right font-medium">
                    {s.label} ({unit})
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="font-mono tabular-nums">
              {[...pts].reverse().slice(0, 60).map((p) => (
                <tr key={p.seq} className="border-t border-plant-line/60">
                  <td className="px-2 py-1 text-plant-muted">{clockTime(p.received_at)}</td>
                  {series.map((s) => (
                    <td key={s.key} className="px-2 py-1 text-right">
                      {fmt(s.get(p), digits)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div
          ref={ref}
          className="relative w-full min-w-0 touch-pan-y select-none"
          style={{ minHeight: height }}
          onMouseMove={(e) => onMove(e.clientX)}
          onMouseLeave={() => setHover(null)}
          onTouchStart={(e) => onMove(e.touches[0]!.clientX)}
          onTouchMove={(e) => onMove(e.touches[0]!.clientX)}
          onTouchEnd={() => setHover(null)}
        >
          {width > 0 && <svg width={width} height={height} role="img" aria-label={`${title} trend`} className="block">
            {yTicks.map((v) => (
              <g key={v}>
                <line x1={M.left} x2={M.left + iw} y1={y(v)} y2={y(v)} stroke="#2a3441" strokeWidth={1} />
                <text x={M.left - 6} y={y(v) + 3} textAnchor="end" className="fill-plant-muted text-[10px]">
                  {v}
                </text>
              </g>
            ))}
            <text x={8} y={M.top + 2} className="fill-plant-muted text-[10px]" dominantBaseline="hanging">
              {unit}
            </text>
            {xTicks.map((t, i) => (
              <text key={i} x={x(t)} y={height - 8} textAnchor={i === 0 ? "start" : i === 4 ? "end" : "middle"} className="fill-plant-muted text-[10px]">
                {i === 4 ? "now" : `-${Math.round((t1 - t) / 1000)} s`}
              </text>
            ))}
            {refLines.map((r) => (
              <g key={r.label}>
                <line x1={M.left} x2={M.left + iw} y1={y(r.y)} y2={y(r.y)} stroke={REF_COLOR[r.level]} strokeDasharray="4 4" strokeWidth={1} opacity={0.8} />
                <text x={M.left + 4} y={y(r.y) - 3} className="text-[10px]" fill={REF_COLOR[r.level]}>
                  {r.label}
                </text>
              </g>
            ))}
            {paths.map((d, i) => (
              <path key={series[i]!.key} d={d} fill="none" stroke={series[i]!.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            ))}
            {endLabels.map(({ s, yy }) => (
              <text key={s.key} x={M.left + iw + 6} y={yy + 3} className="fill-plant-text text-[11px]">
                {s.label}
              </text>
            ))}
            {hoverPoint && (
              <g>
                <line x1={x(Date.parse(hoverPoint.received_at))} x2={x(Date.parse(hoverPoint.received_at))} y1={M.top} y2={M.top + ih} stroke="#8b98a9" strokeWidth={1} />
                {series.map((s) => {
                  const v = s.get(hoverPoint);
                  return v === null ? null : (
                    <circle key={s.key} cx={x(Date.parse(hoverPoint.received_at))} cy={y(v)} r={4} fill={s.color} stroke="#151b23" strokeWidth={2} />
                  );
                })}
              </g>
            )}
            {!hasData && (
              <text x={M.left + iw / 2} y={M.top + ih / 2} textAnchor="middle" className="fill-plant-muted text-xs">
                No current values in this window
              </text>
            )}
          </svg>}
          {hoverPoint && width > 0 && (
            <div
              className="pointer-events-none absolute top-2 z-10 min-w-[140px] rounded border border-plant-line bg-plant-raised/95 px-2 py-1.5 text-xs shadow-lg"
              style={{ left: Math.min(Math.max(x(Date.parse(hoverPoint.received_at)) + 10, 0), width - 160) }}
            >
              <div className="mb-1 text-plant-muted">{clockTime(hoverPoint.received_at)}</div>
              {series.map((s) => (
                <div key={s.key} className="flex items-center justify-between gap-3">
                  <span className="flex items-center gap-1.5 text-plant-text">
                    <span className="inline-block h-2 w-2 rounded-full" style={{ background: s.color }} />
                    {s.label}
                  </span>
                  <span className="font-mono tabular-nums text-plant-text">
                    {fmt(s.get(hoverPoint), digits)} {unit}
                  </span>
                </div>
              ))}
              {!hoverPoint.data_fresh && <div className="mt-1 text-lvl-warning">data not fresh ({hoverPoint.link_state})</div>}
            </div>
          )}
        </div>
      )}
    </figure>
  );
}
