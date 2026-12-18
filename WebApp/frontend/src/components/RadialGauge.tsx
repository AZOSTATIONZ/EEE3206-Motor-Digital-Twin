/**
 * Semicircular gauge. Zones are display guides only (placeholder thresholds); the value's
 * colour comes from the LabVIEW level. A null value shows "---" and no needle.
 */
import type { Level } from "@mdt/shared";
import { fmt } from "@mdt/shared";
import { LEVEL_STYLE } from "@/lib/levels";

interface Zone {
  from: number;
  to: number;
  color: string;
}

export function RadialGauge({
  value,
  min,
  max,
  unit,
  label,
  level,
  zones,
  digits = 1,
  stale,
  size = 220,
}: {
  value: number | null;
  min: number;
  max: number;
  unit: string;
  label: string;
  level: Level;
  zones: Zone[];
  digits?: number;
  stale?: boolean;
  size?: number;
}) {
  const w = size;
  const h = size * 0.62;
  const cx = w / 2;
  const cy = h - 8;
  const r = w / 2 - 14;
  const angle = (v: number) => Math.PI * (1 - (Math.min(max, Math.max(min, v)) - min) / (max - min));
  const pt = (a: number, rr: number) => [cx + rr * Math.cos(a), cy - rr * Math.sin(a)] as const;
  const arc = (from: number, to: number, rr: number) => {
    const [x1, y1] = pt(angle(from), rr);
    const [x2, y2] = pt(angle(to), rr);
    return `M${x1},${y1} A${rr},${rr} 0 0 1 ${x2},${y2}`;
  };
  const ticks = Array.from({ length: 7 }, (_, i) => min + (i * (max - min)) / 6);
  const valueColor = level !== "Normal" ? LEVEL_STYLE[level].text : "text-plant-text";
  const needle = value !== null ? pt(angle(value), r - 18) : null;

  return (
    <div className="flex flex-col items-center" role="meter" aria-label={label} aria-valuemin={min} aria-valuemax={max} aria-valuenow={value ?? undefined} aria-valuetext={value === null ? "no current value" : `${fmt(value, digits)} ${unit}`}>
      <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="max-w-full">
        <path d={arc(min, max, r)} stroke="#2a3441" strokeWidth={12} fill="none" />
        {zones.map((z) => (
          <path key={`${z.from}-${z.to}`} d={arc(z.from, z.to, r)} stroke={z.color} strokeWidth={12} fill="none" />
        ))}
        {ticks.map((t) => {
          const [x1, y1] = pt(angle(t), r - 9);
          const [x2, y2] = pt(angle(t), r - 15);
          const [lx, ly] = pt(angle(t), r - 26);
          return (
            <g key={t}>
              <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#8b98a9" strokeWidth={1.5} />
              <text x={lx} y={ly + 3} textAnchor="middle" className="fill-plant-muted text-[9px]">
                {Math.round(t)}
              </text>
            </g>
          );
        })}
        {needle && (
          <>
            <line x1={cx} y1={cy} x2={needle[0]} y2={needle[1]} stroke={stale ? "#8b98a9" : "#e6edf3"} strokeWidth={3} strokeLinecap="round" />
            <circle cx={cx} cy={cy} r={6} fill={stale ? "#8b98a9" : "#e6edf3"} />
          </>
        )}
      </svg>
      <div className={`-mt-2 font-mono text-3xl font-semibold tabular-nums ${stale ? "text-plant-muted" : valueColor}`} data-testid="gauge-value">
        {fmt(value, digits)}
        {value !== null && <span className="ml-1 text-base font-normal text-plant-muted">{unit}</span>}
      </div>
      <div className="text-xs uppercase tracking-wider text-plant-muted">{stale && value !== null ? `${label} · last known` : label}</div>
    </div>
  );
}
