import raw from "../../shared/fixtures/data-interface-example.json";
import type { FeedStatus, MotorSnapshot, TelemetryEnvelope } from "@mdt/shared";

export const example = raw as unknown as MotorSnapshot;

export function envelope(mutate?: (s: MotorSnapshot) => void, source: "labview" | "mock" = "labview"): TelemetryEnvelope {
  const s = structuredClone(example);
  mutate?.(s);
  return {
    snapshot: s,
    meta: { seq: 1, source, transport: source === "mock" ? "mock" : "file", labview_input: source === "labview" ? "simulation" : null, received_at: new Date().toISOString(), warnings: [] },
  };
}

export function feed(state: FeedStatus["state"] = "live", over: Partial<FeedStatus> = {}): FeedStatus {
  return {
    state,
    mode: "live",
    mock_active: false,
    source: "labview",
    transport: "file",
    labview_input: "simulation",
    last_received_at: new Date().toISOString(),
    age_ms: 500,
    stale_after_ms: 3000,
    lost_after_ms: 10000,
    server_time: new Date().toISOString(),
    ...over,
  };
}
