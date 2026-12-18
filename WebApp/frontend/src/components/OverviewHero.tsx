"use client";
import Link from "next/link";
import { channelDisplayVolts, fmt, type Level } from "@mdt/shared";
import { useTelemetry } from "@/lib/TelemetryProvider";
import { LEVEL_STYLE } from "@/lib/levels";
import { ageText, clockTime } from "@/lib/format";
import { LevelBadge } from "./ui";

function Kpi({ label, value, unit, level, sub, href }: { label: string; value: string; unit?: string; level: Level; sub?: string; href: string }) {
  const st = LEVEL_STYLE[level];
  return (
    <Link href={href} className={`block rounded-lg border bg-plant-panel p-3 hover:bg-plant-raised ${level !== "Normal" ? st.border : "border-plant-line"}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium uppercase tracking-wider text-plant-muted">{label}</span>
        {level !== "Normal" && <LevelBadge level={level} />}
      </div>
      <div className={`mt-1 font-mono text-2xl font-semibold tabular-nums ${level !== "Normal" ? st.text : "text-plant-text"}`}>
        {value}
        {unit && value !== "---" && <span className="ml-1 text-sm font-normal text-plant-muted">{unit}</span>}
      </div>
      {sub && <div className="truncate text-[11px] text-plant-muted">{sub}</div>}
    </Link>
  );
}

export function OverviewHero() {
  const { latest, display, now } = useTelemetry();
  if (!latest) {
    return (
      <div className="rounded-lg border border-plant-line bg-plant-panel p-6 text-center">
        <div className="font-mono text-2xl font-bold text-plant-muted">NO DATA</div>
        <div className="mt-1 text-sm text-plant-muted">{display.detail}</div>
      </div>
    );
  }
  const s = latest.snapshot;
  const cur = display.current;
  const st = LEVEL_STYLE[s.overall_level];
  const lineVals = s.voltage.channels.slice(3).map(channelDisplayVolts);
  const activeAlarms = s.alarms.filter((a) => a.active);
  return (
    <div className={`space-y-3 ${cur ? "" : "stale-data"}`}>
      <div className={`rounded-lg border bg-plant-panel p-4 sm:p-5 ${s.overall_level !== "Normal" ? st.border : "border-plant-line"} ${s.overall_level === "Critical" && cur ? "animate-critical" : ""}`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[11px] font-semibold uppercase tracking-[0.15em] text-plant-muted">Motor status</div>
            <div data-testid="hero-status" className={`font-mono text-3xl font-bold sm:text-4xl ${cur ? (s.motor.data_fresh ? (s.overall_level !== "Normal" ? st.text : "text-plant-text") : "text-plant-muted") : "text-plant-muted"}`}>
              {cur ? s.motor.status_text : "NO CURRENT DATA"}
            </div>
            <div className="mt-1 text-xs text-plant-muted">
              {cur ? "" : `Last known: ${s.motor.status_text} · `}LabVIEW time {clockTime(s.time)} · received {ageText(now - Date.parse(latest.meta.received_at))} ago
            </div>
          </div>
          <div className="flex flex-col items-end gap-1">
            <span className="text-[11px] uppercase tracking-wider text-plant-muted">Overall</span>
            <LevelBadge level={s.overall_level} size="md" />
          </div>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi
          label="Line voltage (avg)"
          value={fmt(s.voltage.line_average_v)}
          unit="V"
          level={s.voltage.level}
          sub={`${s.voltage.line_average_estimated ? "estimated · " : ""}${lineVals.some((v) => v !== null) ? lineVals.map((v) => fmt(v, 0)).join(" / ") + " V" : s.voltage.arrangement}`}
          href="/electrical"
        />
        <Kpi label="Temperature" value={fmt(s.temperature.sensor_fault ? null : s.temperature.c)} unit="°C" level={s.temperature.level} sub={s.temperature.sensor_fault ? "sensor fault" : s.temperature.message || "motor frame"} href="/temperature" />
        <Kpi label="Overload" value={s.overload.state_text} level={s.overload.level} sub={s.overload.tripped ? `tripped in ${s.overload.trip_starter_state}` : "relay 97-98"} href="/motor" />
        <Kpi label="Active alarms" value={String(activeAlarms.length)} level={activeAlarms.reduce<Level>((w, a) => (LEVEL_ORDER.indexOf(a.level) > LEVEL_ORDER.indexOf(w) ? a.level : w), "Normal")} sub={`${s.alarms.filter((a) => !a.acknowledged).length} unacknowledged · link ${s.link.state_text}`} href="/alarms" />
      </div>
    </div>
  );
}

const LEVEL_ORDER: Level[] = ["Normal", "Info", "Warning", "Alarm", "Critical"];
