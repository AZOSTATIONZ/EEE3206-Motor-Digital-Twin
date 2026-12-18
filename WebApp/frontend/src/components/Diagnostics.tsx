"use client";
import { useEffect, useState } from "react";
import type { HealthReport, Level } from "@mdt/shared";
import { useTelemetry } from "@/lib/TelemetryProvider";
import { LEVEL_STYLE } from "@/lib/levels";
import { ageText, clockTime } from "@/lib/format";
import { KeyValue, LevelBadge, Note, Panel } from "./ui";

type Health = HealthReport & {
  duplicates_ignored?: number;
  file_watcher?: { path: string; reads: number; parse_errors: number; missing: boolean; last_error: string | null } | null;
  mock?: { active: boolean; scenario: string } | null;
};

export function useHealth(intervalMs = 5000): { health: Health | null; error: string | null } {
  const { backendUrl, conn } = useTelemetry();
  const [health, setHealth] = useState<Health | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!backendUrl) return;
    let alive = true;
    const load = async () => {
      try {
        const r = await fetch(`${backendUrl}/api/health`, { cache: "no-store" });
        const j = (await r.json()) as Health;
        if (alive) {
          setHealth(j);
          setError(null);
        }
      } catch (e) {
        if (alive) setError((e as Error).message);
      }
    };
    void load();
    const t = setInterval(load, intervalMs);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [backendUrl, intervalMs, conn]);
  return { health, error };
}

interface Hop {
  name: string;
  detail: string;
  level: Level | "Unknown";
  status: string;
}

/** End-to-end signal chain with the health of every hop that can be observed. */
export function SignalChain() {
  const { conn, feed, latest } = useTelemetry();
  const s = latest?.snapshot;
  const mock = latest?.meta.source === "mock";
  const link = s?.link;
  const fresh = !!feed && feed.state === "live" && conn === "open";
  const linkHop = (gateway: boolean): Hop => {
    if (!link || !fresh) return { name: "", detail: "", level: "Unknown", status: "UNKNOWN" };
    if (gateway) {
      return link.state === "Gateway Lost" ? { name: "", detail: "", level: link.level, status: "LOST" } : { name: "", detail: "", level: "Normal", status: `OK (${ageText(link.gateway_age_ms)})` };
    }
    if (link.state === "Gateway Lost") return { name: "", detail: "", level: "Unknown", status: "UNKNOWN" };
    return { name: "", detail: "", level: link.level, status: `${link.state_text} (${ageText(link.data_age_ms)})` };
  };
  const hops: Hop[] = [
    { ...linkHop(false), name: "Motor node", detail: "Arduino Mega + ESP32 #1 → LoRa" },
    { ...linkHop(true), name: "Gateway", detail: "ESP32 #2 → USB serial" },
    {
      name: mock ? "Mock generator" : "LabVIEW",
      detail: mock ? "web backend simulation (no LabVIEW)" : `Main Dashboard.vi → ${latest?.meta.transport === "file" ? "snapshot file" : "HTTP POST"}`,
      level: !feed || conn !== "open" ? "Unknown" : feed.state === "live" ? "Normal" : feed.state === "stale" ? "Warning" : feed.state === "lost" ? "Alarm" : "Info",
      status: conn !== "open" ? "UNKNOWN" : (feed?.state ?? "unknown").toUpperCase() + (feed?.age_ms != null ? ` (${ageText(feed.age_ms)})` : ""),
    },
    { name: "Web server", detail: "Node.js → WebSocket /ws", level: conn === "open" ? "Normal" : conn === "connecting" ? "Warning" : "Alarm", status: conn === "open" ? "CONNECTED" : conn === "connecting" ? "CONNECTING" : "DISCONNECTED" },
    { name: "This browser", detail: "Next.js dashboard", level: "Normal", status: "RUNNING" },
  ];
  return (
    <Panel title="Signal chain">
      <ol className="grid gap-2 sm:grid-cols-5" data-testid="signal-chain">
        {hops.map((h, i) => {
          const st = h.level === "Unknown" ? null : LEVEL_STYLE[h.level];
          return (
            <li key={h.name} className={`relative rounded border p-2.5 ${st && h.level !== "Normal" ? `${st.border} ${st.bg}` : "border-plant-line bg-plant-raised/50"} ${mock && i < 2 ? "opacity-60" : ""}`}>
              <div className="text-sm font-semibold text-plant-text">{h.name}</div>
              <div className="text-[11px] text-plant-muted">{h.detail}</div>
              <div className={`mt-1.5 font-mono text-xs font-bold ${st ? (h.level === "Normal" ? "text-lvl-normal" : st.text) : "text-plant-muted"}`}>{h.status}</div>
              {i < hops.length - 1 && <span aria-hidden className="absolute -bottom-3 left-1/2 text-plant-muted sm:-right-2.5 sm:bottom-auto sm:left-auto sm:top-1/2 sm:-translate-y-1/2">→</span>}
            </li>
          );
        })}
      </ol>
      <Note>
        Three independent layers are monitored: the motor-node radio link (reported by LabVIEW in the snapshot), the LabVIEW → server feed (server
        watchdog on its own clock) and the server → browser WebSocket (heartbeat every second). {mock ? "Motor node and gateway values are simulated in mock mode." : ""}
      </Note>
    </Panel>
  );
}

export function WebLinkPanel() {
  const { conn, reconnects, attempts, lastMessageAt, now, backendUrl, feed } = useTelemetry();
  return (
    <Panel title="Browser ↔ server" level={conn === "open" ? "Normal" : "Alarm"}>
      <dl>
        <KeyValue k="WebSocket" v={conn.toUpperCase()} />
        <KeyValue k="Server" v={<span className="break-all">{backendUrl || "---"}</span>} />
        <KeyValue k="Last message" v={lastMessageAt ? `${ageText(now - lastMessageAt)} ago` : "---"} />
        <KeyValue k="Reconnections" v={reconnects} />
        <KeyValue k="Failed attempts (current outage)" v={attempts} />
        <KeyValue k="Feed watchdog" v={feed ? `stale > ${feed.stale_after_ms / 1000} s, lost > ${feed.lost_after_ms / 1000} s` : "---"} />
      </dl>
    </Panel>
  );
}

export function FeedHealthPanel() {
  const { health, error } = useHealth();
  const { latest } = useTelemetry();
  if (!health) {
    return (
      <Panel title="LabVIEW → server feed">
        <div className="text-sm text-plant-muted">{error ? `Health endpoint unreachable: ${error}` : "Loading…"}</div>
      </Panel>
    );
  }
  const f = health.feed;
  const level: Level = f.state === "live" ? "Normal" : f.state === "stale" ? "Warning" : f.state === "lost" ? "Alarm" : "Info";
  return (
    <Panel title="LabVIEW → server feed" level={level} right={<LevelBadge level={level} />}>
      <dl>
        <KeyValue k="Feed state" v={f.state.toUpperCase()} />
        <KeyValue k="Server mode" v={f.mode === "mock" ? (f.mock_active ? "MOCK (generator active)" : "MOCK → taken over by LabVIEW") : "LIVE (LabVIEW only)"} />
        {health.mock && <KeyValue k="Mock scenario" v={health.mock.scenario} />}
        <KeyValue k="Latest source / transport" v={`${f.source ?? "---"} / ${f.transport ?? "---"}`} />
        <KeyValue k="LabVIEW input (declared)" v={f.labview_input} />
        <KeyValue k="Last snapshot received" v={latest ? clockTime(latest.meta.received_at) : "---"} />
        <KeyValue k="LabVIEW snapshot time" v={latest ? clockTime(latest.snapshot.time) : "---"} />
        <KeyValue k="Accepted / rejected" v={`${health.counters.accepted} / ${health.counters.rejected}`} />
        <KeyValue k="Repeats ignored" v={health.duplicates_ignored ?? 0} />
        <KeyValue k="HTTP ingest" v={`POST /api/telemetry${health.ingest.http_token_required ? " (token)" : ""}`} />
        <KeyValue k="File ingest" v={health.ingest.file ? <span className="break-all">{health.ingest.file}</span> : "disabled"} />
        {health.file_watcher && <KeyValue k="File watcher" v={health.file_watcher.missing ? "file not found" : `${health.file_watcher.reads} reads, ${health.file_watcher.parse_errors} parse errors`} />}
        <KeyValue k="Server uptime" v={ageText(health.uptime_s * 1000)} />
        <KeyValue k="History buffer" v={`${health.history.points} / ${health.history.capacity} points, ${health.history.events} events`} />
      </dl>
      {health.last_rejection && (
        <div className="mt-3 rounded border border-lvl-warning/60 bg-lvl-warning/10 p-2 text-xs">
          <div className="font-semibold text-lvl-warning">
            Last rejected snapshot ({health.last_rejection.transport}, {clockTime(health.last_rejection.at)})
          </div>
          <ul className="mt-1 list-inside list-disc text-plant-text">
            {health.last_rejection.errors.slice(0, 6).map((e, i) => (
              <li key={i}>
                <span className="font-mono">{e.path}</span>: {e.message}
              </li>
            ))}
          </ul>
        </div>
      )}
      {health.last_warnings.length > 0 && (
        <div className="mt-3 rounded border border-lvl-info/60 bg-lvl-info/10 p-2 text-xs">
          <div className="font-semibold text-lvl-info">Contract warnings on the latest snapshot</div>
          <ul className="mt-1 list-inside list-disc text-plant-text">
            {health.last_warnings.map((e, i) => (
              <li key={i}>
                <span className="font-mono">{e.path}</span>: {e.message}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Panel>
  );
}
