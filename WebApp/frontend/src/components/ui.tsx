import type { ReactNode } from "react";
import type { Level } from "@mdt/shared";
import { LEVEL_ICON, LEVEL_STYLE } from "@/lib/levels";

export function Panel({
  title,
  level,
  stale,
  right,
  children,
  className = "",
  id,
}: {
  title: string;
  level?: Level;
  stale?: boolean;
  right?: ReactNode;
  children: ReactNode;
  className?: string;
  id?: string;
}) {
  // Data that is not current must not look like a live abnormal state: level styling is neutralised.
  const st = level && !stale ? LEVEL_STYLE[level] : null;
  const crit = level === "Critical" && !stale;
  return (
    <section
      id={id}
      aria-label={title}
      className={`relative rounded-lg border bg-plant-panel ${st && level !== "Normal" ? st.border : "border-plant-line"} ${crit ? "animate-critical" : ""} ${className}`}
    >
      <header className="flex items-center justify-between gap-2 border-b border-plant-line px-3 py-2 sm:px-4">
        <h2 className="text-xs font-semibold uppercase tracking-[0.12em] text-plant-muted">{title}</h2>
        <div className="flex items-center gap-2">
          {stale && <StaleTag />}
          {level && level !== "Normal" && (
            <span className={stale ? "opacity-50 grayscale" : ""} title={stale ? "Last known level" : undefined}>
              <LevelBadge level={level} />
            </span>
          )}
          {right}
        </div>
      </header>
      <div className={`p-3 sm:p-4 ${stale ? "stale-data" : ""}`}>{children}</div>
    </section>
  );
}

export function StaleTag({ text = "NOT CURRENT" }: { text?: string }) {
  return (
    <span className="rounded border border-dashed border-plant-muted px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-plant-muted" title="This value is not current">
      {text}
    </span>
  );
}

export function LevelBadge({ level, size = "sm" }: { level: Level; size?: "sm" | "md" }) {
  const st = LEVEL_STYLE[level];
  return (
    <span
      data-level={level}
      className={`inline-flex items-center gap-1 rounded border font-bold uppercase tracking-wider ${st.text} ${st.bg} ${st.border} ${
        size === "md" ? "px-2 py-1 text-xs" : "px-1.5 py-0.5 text-[10px]"
      } ${level === "Critical" ? "animate-critical-text" : ""}`}
    >
      <span aria-hidden>{LEVEL_ICON[level]}</span>
      {st.label}
    </span>
  );
}

/** Indicator lamp. Colour is never the only cue: the label always carries the state. */
export function Lamp({ on, level = "Normal", label, sub }: { on: boolean; level?: Level; label: string; sub?: string }) {
  const color = on ? (level === "Normal" ? "bg-lvl-normal" : LEVEL_STYLE[level].dot) : "bg-plant-raised";
  return (
    <div className="flex items-center gap-2" data-on={on}>
      <span
        aria-hidden
        className={`inline-block h-3.5 w-3.5 shrink-0 rounded-full border border-black/40 ${color} ${on ? "shadow-[0_0_8px_currentColor]" : ""} ${
          on && level === "Critical" ? "animate-critical" : ""
        }`}
      />
      <span className={`text-sm font-semibold ${on ? "text-plant-text" : "text-plant-muted"}`}>
        {label}
        <span className="sr-only">{on ? " (on)" : " (off)"}</span>
      </span>
      {sub && <span className="text-xs text-plant-muted">{sub}</span>}
    </div>
  );
}

/** Big numeric readout. `value` null renders the placeholder, never 0. */
export function Readout({
  label,
  value,
  unit,
  sub,
  level,
  muted,
  testId,
}: {
  label: string;
  value: string;
  unit?: string;
  sub?: ReactNode;
  level?: Level;
  muted?: boolean;
  testId?: string;
}) {
  const color = level && level !== "Normal" ? LEVEL_STYLE[level].text : muted ? "text-plant-muted" : "text-plant-text";
  return (
    <div className="min-w-0" data-testid={testId}>
      <div className="text-[11px] font-medium uppercase tracking-wider text-plant-muted">{label}</div>
      <div className={`font-mono text-2xl font-semibold tabular-nums leading-tight sm:text-3xl ${color}`}>
        {value}
        {unit && value !== "---" && <span className="ml-1 text-sm font-normal text-plant-muted">{unit}</span>}
      </div>
      {sub && <div className="mt-0.5 text-xs text-plant-muted">{sub}</div>}
    </div>
  );
}

export function KeyValue({ k, v, mono = true }: { k: string; v: ReactNode; mono?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-plant-line/60 py-1.5 last:border-0">
      <dt className="text-xs text-plant-muted">{k}</dt>
      <dd className={`text-right text-sm text-plant-text ${mono ? "font-mono tabular-nums" : ""}`}>{v}</dd>
    </div>
  );
}

export function EmptyState({ children }: { children: ReactNode }) {
  return <div className="py-6 text-center text-sm text-plant-muted">{children}</div>;
}

export function Note({ children }: { children: ReactNode }) {
  return <p className="mt-3 border-l-2 border-plant-line pl-2 text-xs leading-relaxed text-plant-muted">{children}</p>;
}
