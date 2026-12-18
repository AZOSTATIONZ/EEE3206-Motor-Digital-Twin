"use client";
import { useState } from "react";
import { CHANNEL_NAMES, type HistoryPoint, type StarterState } from "@mdt/shared";
import { useTelemetry } from "@/lib/TelemetryProvider";
import { DISPLAY_CONFIG } from "@/lib/displayConfig";
import { TrendChart, type Series } from "./TrendChart";
import { Panel } from "./ui";

const COLORS = ["#338ced", "#00a888", "#9887ef"];
const WINDOWS = [
  { label: "2 min", ms: 120_000 },
  { label: "5 min", ms: 300_000 },
  { label: "15 min", ms: 900_000 },
  { label: "30 min", ms: 1_800_000 },
];

export function WindowPicker({ value, onChange }: { value: number; onChange: (ms: number) => void }) {
  return (
    <div className="flex rounded border border-plant-line text-[11px]" role="group" aria-label="Time window">
      {WINDOWS.map((w) => (
        <button key={w.ms} type="button" onClick={() => onChange(w.ms)} aria-pressed={value === w.ms} className={`px-2 py-0.5 ${value === w.ms ? "bg-plant-raised text-plant-text" : "text-plant-muted hover:text-plant-text"}`}>
          {w.label}
        </button>
      ))}
    </div>
  );
}

function channelSeries(idx: number[]): Series[] {
  return idx.map((i, k) => ({ key: CHANNEL_NAMES[i]!, label: CHANNEL_NAMES[i]!, color: COLORS[k]!, get: (p: HistoryPoint) => p.volts[i] ?? null }));
}

/** Plots only channels that are measured in the current arrangement. */
export function VoltageTrend({ defaultWindow = 300_000 }: { defaultWindow?: number }) {
  const { history, now, latest } = useTelemetry();
  const [win, setWin] = useState(defaultWindow);
  const ch = latest?.snapshot.voltage.channels;
  const lineMeasured = ch ? ch.slice(3).some((c) => c.measured) : true;
  const phaseMeasured = ch ? ch.slice(0, 3).some((c) => c.measured) : false;
  const c = DISPLAY_CONFIG;
  return (
    <Panel title="Voltage trend" right={<WindowPicker value={win} onChange={setWin} />}>
      <div className="space-y-6">
        {lineMeasured && (
          <TrendChart
            title="Line-to-line voltage"
            points={history}
            series={channelSeries([3, 4, 5])}
            unit="V"
            windowMs={win}
            nowMs={now}
            refLines={[
              { y: c.ratedLineVoltageV * (1 - c.voltageAlarmPct / 100), label: `−${c.voltageAlarmPct}% (guide)`, level: "Alarm" },
              { y: c.ratedLineVoltageV, label: `${c.ratedLineVoltageV} V rated (placeholder)`, level: "Normal" },
              { y: c.ratedLineVoltageV * (1 + c.voltageAlarmPct / 100), label: `+${c.voltageAlarmPct}% (guide)`, level: "Alarm" },
            ]}
          />
        )}
        {phaseMeasured && (
          <TrendChart
            title="Phase-to-neutral voltage"
            points={history}
            series={channelSeries([0, 1, 2])}
            unit="V"
            windowMs={win}
            nowMs={now}
            refLines={[{ y: c.ratedPhaseVoltageV, label: `${c.ratedPhaseVoltageV} V rated (placeholder)`, level: "Normal" }]}
          />
        )}
      </div>
    </Panel>
  );
}

export function TemperatureTrend({ defaultWindow = 900_000 }: { defaultWindow?: number }) {
  const { history, now } = useTelemetry();
  const [win, setWin] = useState(defaultWindow);
  const c = DISPLAY_CONFIG;
  return (
    <Panel title="Temperature trend" right={<WindowPicker value={win} onChange={setWin} />}>
      <TrendChart
        title="Motor temperature"
        points={history}
        series={[{ key: "t", label: "Temperature", color: COLORS[0]!, get: (p) => p.temperature_c }]}
        unit="°C"
        windowMs={win}
        nowMs={now}
        yDomain={[0, 110]}
        refLines={[
          { y: c.temperatureWarningC, label: `Warning ${c.temperatureWarningC} °C (placeholder)`, level: "Warning" },
          { y: c.temperatureAlarmC, label: `Alarm ${c.temperatureAlarmC} °C (placeholder)`, level: "Alarm" },
        ]}
      />
    </Panel>
  );
}

const STATE_FILL: Record<StarterState, string> = {
  Unknown: "#2a3441",
  Off: "#3b4654",
  Star: "#338ced",
  Transition: "#f2b400",
  Delta: "#00a888",
  Invalid: "#ff2d2d",
};

/** Starter-state strip: one band per received snapshot, coloured and labelled by state. */
export function StarterTimeline({ windowMs = 300_000 }: { windowMs?: number }) {
  const { history, now } = useTelemetry();
  const t0 = now - windowMs;
  const pts = history.filter((p) => Date.parse(p.received_at) >= t0);
  const segs: { state: StarterState; from: number; to: number }[] = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    const from = Date.parse(p.received_at);
    const next = pts[i + 1];
    const to = next ? Math.min(Date.parse(next.received_at), from + 6000) : Math.min(now, from + 6000);
    const last = segs[segs.length - 1];
    if (last && last.state === p.starter_state && Math.abs(last.to - from) < 1) last.to = to;
    else segs.push({ state: p.starter_state, from, to });
  }
  return (
    <Panel title="Starter state timeline">
      <div className="relative h-9 w-full overflow-hidden rounded bg-plant-raised" role="img" aria-label="Starter state over the last 5 minutes">
        {segs.map((s, i) => (
          <div
            key={i}
            title={s.state}
            className="absolute inset-y-0 border-r-2 border-plant-panel"
            style={{ left: `${((s.from - t0) / windowMs) * 100}%`, width: `${Math.max(0.3, ((s.to - s.from) / windowMs) * 100)}%`, background: STATE_FILL[s.state] }}
          />
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[10px] text-plant-muted">
        <span>−{Math.round(windowMs / 60000)} min</span>
        <span>now</span>
      </div>
      <ul className="mt-2 flex flex-wrap gap-3 text-xs text-plant-text">
        {(Object.keys(STATE_FILL) as StarterState[]).map((s) => (
          <li key={s} className="flex items-center gap-1.5">
            <span className="inline-block h-3 w-3 rounded-sm" style={{ background: STATE_FILL[s] }} />
            {s}
          </li>
        ))}
      </ul>
      <p className="mt-2 text-[11px] text-plant-muted">Gaps mean no snapshot was received. The changeover gap (50 to 100 ms) is usually shorter than one snapshot and may not appear.</p>
    </Panel>
  );
}
