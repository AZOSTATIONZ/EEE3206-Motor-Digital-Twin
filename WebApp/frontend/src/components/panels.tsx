"use client";
/**
 * Monitoring panels. Every value comes from the LabVIEW snapshot; nothing is calculated here.
 * Rules applied throughout (DATA_INTERFACE.md section 10):
 *  - null shows "---", never 0
 *  - unmeasured voltage channels are shown as NOT MEASURED, never as a value
 *  - when motor.data_fresh is false, motor state is UNKNOWN (LabVIEW already says so)
 *  - when the feed/connection is not current, values are greyed and tagged NOT CURRENT
 */
import { useMemo, useState } from "react";
import {
  channelDisplayVolts,
  DOCUMENTED_ALARM_CODES,
  fmt,
  levelRank,
  type Alarm,
  type AlarmEvent,
  type Level,
  type MotorSnapshot,
  type StarterState,
} from "@mdt/shared";
import { useTelemetry } from "@/lib/TelemetryProvider";
import { LEVEL_STYLE } from "@/lib/levels";
import { DISPLAY_CONFIG } from "@/lib/displayConfig";
import { ageText, clockTime } from "@/lib/format";
import { EmptyState, KeyValue, Lamp, LevelBadge, Note, Panel, Readout } from "./ui";
import { RadialGauge } from "./RadialGauge";

export function useSnapshot(): { s: MotorSnapshot | null; stale: boolean } {
  const { latest, display } = useTelemetry();
  return { s: latest?.snapshot ?? null, stale: !!latest && !display.current };
}

function NoData({ title }: { title: string }) {
  return (
    <Panel title={title}>
      <EmptyState>No telemetry received yet.</EmptyState>
    </Panel>
  );
}

/* ------------------------------------------------------------------ Motor ---------------- */

export function MotorStatusPanel({ compact = false }: { compact?: boolean }) {
  const { s, stale } = useSnapshot();
  if (!s) return <NoData title="Motor & starter" />;
  const m = s.motor;
  const running = m.run_status === "Running";
  return (
    <Panel title="Motor & starter" level={m.starter_level} stale={stale}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-[11px] uppercase tracking-wider text-plant-muted">Status</div>
          <div
            data-testid="motor-status-text"
            className={`font-mono text-xl font-bold sm:text-2xl ${m.data_fresh ? (m.starter_level !== "Normal" ? LEVEL_STYLE[m.starter_level].text : "text-plant-text") : "text-plant-muted"}`}
          >
            {m.status_text}
          </div>
          {m.starter_message && <div className={`mt-1 text-sm ${LEVEL_STYLE[m.starter_level].text}`}>{m.starter_message}</div>}
        </div>
        <div className="flex flex-col gap-1.5">
          <Lamp on={running} label={m.run_status === "Unknown" ? "RUN STATE UNKNOWN" : running ? "RUNNING" : "STOPPED"} level="Normal" />
          <Lamp on={!m.data_fresh} level="Warning" label={m.data_fresh ? "Data fresh" : "DATA NOT FRESH"} />
        </div>
      </div>
      <div className="mt-4">
        <StarterSequence state={m.starter_state} level={m.starter_level} known={m.data_fresh} />
      </div>
      {!compact && (
        <dl className="mt-4">
          <KeyValue k="Starter state" v={m.starter_state} />
          <KeyValue k="Run status" v={m.run_status} />
          <KeyValue k="Last star stage duration" v={m.last_star_duration_s ? `${fmt(m.last_star_duration_s, 1)} s` : "none measured"} />
          <KeyValue k="Starter level" v={<LevelBadge level={m.starter_level} />} />
        </dl>
      )}
    </Panel>
  );
}

const SEQ: { state: StarterState; label: string; sub: string }[] = [
  { state: "Off", label: "OFF", sub: "main open" },
  { state: "Star", label: "STAR", sub: "main + star" },
  { state: "Transition", label: "CHANGE\u00ADOVER", sub: "gap" },
  { state: "Delta", label: "DELTA", sub: "main + delta" },
];

/** Star-delta sequence diagram: highlights the current stage. */
export function StarterSequence({ state, level, known }: { state: StarterState; level: Level; known: boolean }) {
  return (
    <div>
      <ol className="grid grid-cols-4 gap-1.5" aria-label="Star-delta starter sequence">
        {SEQ.map((step, i) => {
          const active = known && state === step.state;
          return (
            <li
              key={step.state}
              aria-current={active ? "step" : undefined}
              className={`relative rounded border px-1 py-2 text-center ${
                active ? "border-lvl-normal bg-lvl-normal/15 text-plant-text" : "border-plant-line bg-plant-raised/50 text-plant-muted"
              }`}
            >
              <div className="break-words text-[10px] font-bold leading-tight tracking-wide sm:text-[11px]">{step.label}</div>
              <div className="text-[10px] opacity-80">{step.sub}</div>
              {i < SEQ.length - 1 && <span aria-hidden className="absolute -right-[9px] top-1/2 z-10 -translate-y-1/2 text-plant-muted">›</span>}
            </li>
          );
        })}
      </ol>
      {known && state === "Invalid" && (
        <div className={`mt-2 rounded border px-2 py-1.5 text-center text-sm font-bold ${LEVEL_STYLE[level].border} ${LEVEL_STYLE[level].text} animate-critical`}>
          ◆ INVALID CONTACTOR COMBINATION
        </div>
      )}
      {!known && <div className="mt-2 text-center text-xs text-plant-muted">Starter state unknown: no current data from the motor node.</div>}
    </div>
  );
}

/* --------------------------------------------------------------- Overload ---------------- */

export function OverloadPanel() {
  const { s, stale } = useSnapshot();
  if (!s) return <NoData title="Overload relay" />;
  const o = s.overload;
  return (
    <Panel title="Overload relay" level={o.level} stale={stale}>
      <div className="flex items-center justify-between gap-3">
        <div data-testid="overload-state" className={`font-mono text-lg font-bold ${o.level !== "Normal" ? LEVEL_STYLE[o.level].text : o.state_text === "UNKNOWN" ? "text-plant-muted" : "text-plant-text"}`}>
          {o.state_text}
        </div>
        <Lamp on={o.tripped} level="Alarm" label={o.tripped ? "TRIPPED" : "Not tripped"} />
      </div>
      <dl className="mt-3">
        <KeyValue k="Trip record: starter state" v={o.trip_starter_state} />
        <KeyValue k="Trip record: temperature" v={o.tripped || o.trip_starter_state !== "Unknown" ? `${fmt(o.trip_temperature_c)} °C` : "---"} />
      </dl>
    </Panel>
  );
}

/* ---------------------------------------------------------------- Voltage ---------------- */

export function VoltageChannels() {
  const { s, stale } = useSnapshot();
  if (!s) return <NoData title="Supply voltage channels" />;
  const v = s.voltage;
  const groups = [
    { title: "Phase-to-neutral", chans: v.channels.slice(0, 3) },
    { title: "Line-to-line", chans: v.channels.slice(3) },
  ];
  return (
    <Panel title="Supply voltage channels" level={v.level} stale={stale} right={<span className="text-xs text-plant-muted">{v.arrangement}</span>}>
      <div className="grid gap-4 md:grid-cols-2">
        {groups.map((g) => (
          <div key={g.title}>
            <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-plant-muted">{g.title}</div>
            <div className="grid grid-cols-3 gap-2">
              {g.chans.map((ch) => {
                const val = channelDisplayVolts(ch);
                const st = LEVEL_STYLE[ch.level];
                return (
                  <div
                    key={ch.name}
                    data-testid={`channel-${ch.name}`}
                    data-measured={ch.measured}
                    className={`rounded border p-2 ${ch.measured ? (ch.level !== "Normal" ? `${st.border} ${st.bg}` : "border-plant-line bg-plant-raised/60") : "border-dashed border-plant-line bg-transparent"}`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-semibold text-plant-text">{ch.name}</span>
                      {ch.measured && ch.level !== "Normal" && <LevelBadge level={ch.level} />}
                    </div>
                    {ch.measured ? (
                      <>
                        <div className={`font-mono text-xl font-semibold tabular-nums ${ch.level !== "Normal" ? st.text : "text-plant-text"}`}>
                          {fmt(val)}
                          {val !== null && <span className="ml-0.5 text-xs font-normal text-plant-muted">V</span>}
                        </div>
                        <div className="text-[10px] uppercase text-plant-muted">
                          {ch.sensor_fault ? "sensor fault" : ch.phase_loss ? "phase loss" : val === null ? "no current value" : "measured"}
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="font-mono text-xl text-plant-muted">---</div>
                        <div className="text-[10px] font-semibold uppercase text-plant-muted">not measured</div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      <Note>
        Arrangement “{v.arrangement}”. Channels that are not measured in this arrangement are shown as NOT MEASURED; their individual values
        cannot be derived and are never displayed. Only the average of the other set is estimated by LabVIEW (×/÷ √3, assumes a balanced supply).
      </Note>
    </Panel>
  );
}

export function VoltageSummary() {
  const { s, stale } = useSnapshot();
  if (!s) return <NoData title="Voltage summary" />;
  const v = s.voltage;
  return (
    <Panel title="Voltage summary" level={worse(v.level, v.unbalance_level)} stale={stale}>
      <div className="grid grid-cols-2 gap-4">
        <Readout label="Line average" value={fmt(v.line_average_v)} unit="V" sub={v.line_average_estimated ? "estimated (√3 × phase avg.)" : "measured"} testId="line-average" />
        <Readout label="Phase average" value={fmt(v.phase_average_v)} unit="V" sub={v.phase_average_estimated ? "estimated (line avg. ÷ √3)" : "measured"} testId="phase-average" />
      </div>
      <div className="mt-4">
        <UnbalanceMeter pct={v.unbalance_pct} level={v.unbalance_level} basis={v.unbalance_basis} />
      </div>
    </Panel>
  );
}

export function UnbalanceMeter({ pct, level, basis }: { pct: number | null; level: Level; basis: string }) {
  const max = 8;
  const w = pct === null ? 0 : Math.min(100, (pct / max) * 100);
  const warn = (DISPLAY_CONFIG.unbalanceWarningPct / max) * 100;
  const alarm = (DISPLAY_CONFIG.unbalanceAlarmPct / max) * 100;
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <span className="text-[11px] uppercase tracking-wider text-plant-muted">Voltage unbalance</span>
        <span className={`font-mono text-lg font-semibold tabular-nums ${level !== "Normal" ? LEVEL_STYLE[level].text : "text-plant-text"}`} data-testid="unbalance">
          {fmt(pct)}
          {pct !== null && " %"}
        </span>
      </div>
      <div className="relative mt-1 h-2.5 rounded bg-plant-raised" role="meter" aria-label="Voltage unbalance" aria-valuenow={pct ?? undefined} aria-valuemin={0} aria-valuemax={max}>
        <div className={`h-full rounded ${level === "Normal" ? "bg-plant-muted" : LEVEL_STYLE[level].dot}`} style={{ width: `${w}%` }} />
        <span className="absolute top-[-3px] h-4 w-0.5 bg-lvl-warning" style={{ left: `${warn}%` }} aria-hidden />
        <span className="absolute top-[-3px] h-4 w-0.5 bg-lvl-alarm" style={{ left: `${alarm}%` }} aria-hidden />
      </div>
      <div className="mt-1 flex justify-between text-[10px] text-plant-muted">
        <span>{basis}</span>
        <span>
          guides {DISPLAY_CONFIG.unbalanceWarningPct}% / {DISPLAY_CONFIG.unbalanceAlarmPct}% (placeholder)
        </span>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------ Temperature ---------------- */

export function TemperaturePanel({ size = 240 }: { size?: number }) {
  const { s, stale } = useSnapshot();
  if (!s) return <NoData title="Motor temperature" />;
  const t = s.temperature;
  const c = DISPLAY_CONFIG;
  return (
    <Panel title="Motor temperature" level={t.level} stale={stale}>
      <div className="flex flex-col items-center">
        <RadialGauge
          value={t.sensor_fault ? null : t.c}
          min={c.temperatureScaleMinC}
          max={c.temperatureScaleMaxC}
          unit="°C"
          label="Winding / frame"
          level={t.level}
          stale={stale}
          size={size}
          zones={[
            { from: c.temperatureWarningC, to: c.temperatureAlarmC, color: "#f2b40099" },
            { from: c.temperatureAlarmC, to: c.temperatureScaleMaxC, color: "#f8514999" },
          ]}
        />
        {t.sensor_fault && <div className="mt-2 rounded border border-lvl-alarm px-2 py-1 text-sm font-bold text-lvl-alarm">■ SENSOR FAULT: reading unavailable</div>}
        {!t.sensor_fault && t.c === null && <div className="mt-2 text-sm text-plant-muted">No current temperature value</div>}
        {t.message && <div className={`mt-2 text-center text-sm ${LEVEL_STYLE[t.level].text}`}>{t.message}</div>}
      </div>
      <div className="mt-2 text-center text-[10px] text-plant-muted">
        Gauge zones: warning {c.temperatureWarningC} °C, alarm {c.temperatureAlarmC} °C (placeholder guides; status from LabVIEW)
      </div>
    </Panel>
  );
}

/* ------------------------------------------------------------------- Link ---------------- */

export function LinkPanel({ compact = false }: { compact?: boolean }) {
  const { s, stale } = useSnapshot();
  if (!s) return <NoData title="Motor node link (LoRa)" />;
  const l = s.link;
  return (
    <Panel title="Motor node link (LoRa)" level={l.level} stale={stale}>
      <div className="flex items-center justify-between gap-2">
        <div data-testid="link-state" className={`font-mono text-lg font-bold ${l.level !== "Normal" ? LEVEL_STYLE[l.level].text : "text-plant-text"}`}>
          {l.state_text}
        </div>
        <Lamp on={l.state === "OK"} label={l.state === "OK" ? "Link OK" : "Link not OK"} />
      </div>
      {l.message && <div className={`mt-1 text-sm ${LEVEL_STYLE[l.level].text}`}>{l.message}</div>}
      <dl className="mt-3">
        <KeyValue k="Data age (last data frame)" v={ageText(l.data_age_ms)} />
        <KeyValue k="Gateway age (any serial traffic)" v={ageText(l.gateway_age_ms)} />
        {!compact && (
          <>
            <KeyValue k="Frames accepted" v={l.frames_accepted} />
            <KeyValue k="Heartbeats" v={l.heartbeats} />
            <KeyValue k="Missed frames" v={l.missed_frames} />
            <KeyValue k="Duplicates rejected" v={l.duplicates} />
            <KeyValue k="Invalid packets" v={l.invalid_packets} />
            <KeyValue k="Node restarts" v={l.restarts} />
          </>
        )}
      </dl>
    </Panel>
  );
}

/* ----------------------------------------------------------------- Alarms ---------------- */

function alarmSort(a: Alarm, b: Alarm) {
  if (a.active !== b.active) return a.active ? -1 : 1;
  if (a.acknowledged !== b.acknowledged) return a.acknowledged ? 1 : -1;
  return levelRank(b.level) - levelRank(a.level);
}

export function AlarmTable({ limit }: { limit?: number }) {
  const { s, stale } = useSnapshot();
  if (!s) return <NoData title="Alarm list" />;
  const alarms = [...s.alarms].sort(alarmSort).slice(0, limit);
  const active = s.alarms.filter((a) => a.active).length;
  const unack = s.alarms.filter((a) => !a.acknowledged).length;
  const worst = s.alarms.filter((a) => a.active).reduce<Level>((w, a) => (levelRank(a.level) > levelRank(w) ? a.level : w), "Normal");
  return (
    <Panel
      title="Alarm list (from LabVIEW)"
      level={worst}
      stale={stale}
      right={
        <span className="text-xs text-plant-muted" data-testid="alarm-counts">
          {active} active · {unack} unack.
        </span>
      }
    >
      {alarms.length === 0 ? (
        <EmptyState>No alarms in the LabVIEW alarm list.</EmptyState>
      ) : (
        <ul className="divide-y divide-plant-line/70" data-testid="alarm-list">
          {alarms.map((a) => {
            const st = LEVEL_STYLE[a.level];
            return (
              <li
                key={a.code}
                data-active={a.active}
                className={`py-2 ${a.active ? "" : "opacity-70"} ${a.active && !a.acknowledged && a.level === "Critical" && !stale ? "animate-critical rounded" : ""}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                  <div className="flex min-w-0 items-center gap-2">
                    <LevelBadge level={a.level} />
                    <span className="truncate font-mono text-xs text-plant-text">{a.code}</span>
                  </div>
                  <div className="flex shrink-0 gap-1.5 text-[10px] font-semibold uppercase">
                    <span className={`rounded px-1.5 py-0.5 ${a.active ? "bg-plant-raised text-plant-text" : "border border-dashed border-plant-line text-plant-muted"}`}>
                      {a.active ? "active" : "cleared"}
                    </span>
                    {a.latched && <span className="rounded bg-plant-raised px-1.5 py-0.5 text-plant-muted">latched</span>}
                    <span className={`rounded px-1.5 py-0.5 ${a.acknowledged ? "bg-plant-raised text-plant-muted" : "bg-lvl-warning/15 text-lvl-warning"}`}>
                      {a.acknowledged ? "ack." : "unack."}
                    </span>
                  </div>
                </div>
                <div className={`mt-1 text-sm ${a.active ? st.text : "text-plant-muted"}`}>
                  {a.message || DOCUMENTED_ALARM_CODES[a.code]?.description || a.code}
                  <span className="ml-2 text-xs text-plant-muted">{a.source}</span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <Note>Alarms are acknowledged on the LabVIEW Main Dashboard. The web dashboard is read-only.</Note>
    </Panel>
  );
}

const EVENT_STYLE: Record<AlarmEvent["event"], string> = {
  Raised: "text-plant-text",
  Escalated: "text-lvl-warning",
  Cleared: "text-lvl-normal",
  Acknowledged: "text-lvl-info",
  Removed: "text-plant-muted",
};

export function EventLog() {
  const { events } = useTelemetry();
  const [minLevel, setMinLevel] = useState<Level>("Normal");
  const [source, setSource] = useState("All");
  const sources = useMemo(() => ["All", ...Array.from(new Set(events.map((e) => e.source))).sort()], [events]);
  const shown = events.filter((e) => levelRank(e.level) >= levelRank(minLevel) && (source === "All" || e.source === source));
  return (
    <Panel title="Alarm event log" right={<span className="text-xs text-plant-muted">{events.length} {events.length === 1 ? "event" : "events"}</span>}>
      <div className="mb-3 flex flex-wrap gap-2 text-xs">
        <label className="flex items-center gap-1 text-plant-muted">
          Min level
          <select value={minLevel} onChange={(e) => setMinLevel(e.target.value as Level)} className="rounded border border-plant-line bg-plant-raised px-1.5 py-1 text-plant-text">
            {(["Normal", "Info", "Warning", "Alarm", "Critical"] as Level[]).map((l) => (
              <option key={l}>{l}</option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1 text-plant-muted">
          Source
          <select value={source} onChange={(e) => setSource(e.target.value)} className="rounded border border-plant-line bg-plant-raised px-1.5 py-1 text-plant-text">
            {sources.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
      </div>
      {shown.length === 0 ? (
        <EmptyState>No alarm events recorded since the server started.</EmptyState>
      ) : (
        <div className="max-h-[28rem] overflow-auto">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-plant-panel text-plant-muted">
              <tr>
                <th className="py-1 pr-2 font-medium">Time</th>
                <th className="py-1 pr-2 font-medium">Event</th>
                <th className="py-1 pr-2 font-medium">Level</th>
                <th className="py-1 pr-2 font-medium">Code</th>
                <th className="hidden py-1 pr-2 font-medium sm:table-cell">Message</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((e) => (
                <tr key={e.id} className="border-t border-plant-line/60 align-top">
                  <td className="py-1.5 pr-2 font-mono tabular-nums text-plant-muted">{clockTime(e.received_at)}</td>
                  <td className={`py-1.5 pr-2 font-semibold ${EVENT_STYLE[e.event]}`}>{e.event}</td>
                  <td className="py-1.5 pr-2">
                    <LevelBadge level={e.level} />
                  </td>
                  <td className="py-1.5 pr-2 font-mono text-plant-text">
                    {e.code}
                    {e.origin === "mock" && <span className="ml-1 text-[10px] text-lvl-info">(mock)</span>}
                  </td>
                  <td className="hidden py-1.5 pr-2 text-plant-muted sm:table-cell">{e.message}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Note>
        Events are observed by the web server by comparing successive LabVIEW snapshots (same rules as MDT Alarm History.vi) and are
        time-stamped on arrival. Changes that start and end between two snapshots are not visible here; the LabVIEW Alarm History tab is
        authoritative. The log is kept in server memory and is cleared when the server restarts.
      </Note>
    </Panel>
  );
}

function worse(a: Level, b: Level): Level {
  return levelRank(a) >= levelRank(b) ? a : b;
}
