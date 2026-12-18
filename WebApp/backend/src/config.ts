import type { Arrangement, LabviewInput } from "@mdt/shared";
import { ARRANGEMENTS } from "@mdt/shared";

export interface Config {
  port: number;
  host: string;
  mode: "live" | "mock";
  snapshotFile: string | null;
  filePollMs: number;
  ingestToken: string | null;
  labviewInput: LabviewInput;
  feedStaleMs: number;
  feedLostMs: number;
  historyCapacity: number;
  eventsCapacity: number;
  mockIntervalMs: number;
  mockScenario: string;
  mockArrangement: Arrangement;
  corsOrigins: string[] | "*";
  feedTickMs: number;
}

function int(v: string | undefined, def: number, min: number): number {
  const n = v === undefined || v === "" ? def : Number(v);
  if (!Number.isInteger(n) || n < min) throw new Error(`invalid integer config value: ${v}`);
  return n;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const mode = (env.MDT_MODE ?? "live").toLowerCase();
  if (mode !== "live" && mode !== "mock") throw new Error(`MDT_MODE must be live or mock, got ${mode}`);
  const input = (env.LABVIEW_INPUT ?? "simulation").toLowerCase();
  if (!["simulation", "hardware", "unknown"].includes(input)) {
    throw new Error(`LABVIEW_INPUT must be simulation, hardware or unknown, got ${input}`);
  }
  const arrangement = (env.MOCK_ARRANGEMENT ?? "Line to Line") as Arrangement;
  if (!ARRANGEMENTS.includes(arrangement)) throw new Error(`invalid MOCK_ARRANGEMENT ${arrangement}`);
  const stale = int(env.FEED_STALE_MS, 3000, 100);
  const lost = int(env.FEED_LOST_MS, 10000, 100);
  if (lost <= stale) throw new Error("FEED_LOST_MS must be greater than FEED_STALE_MS");
  const origins = (env.CORS_ORIGINS ?? "*").trim();
  return {
    port: int(env.PORT, 4000, 0),
    host: env.HOST || "0.0.0.0",
    mode,
    snapshotFile: env.SNAPSHOT_FILE ? env.SNAPSHOT_FILE : null,
    filePollMs: int(env.FILE_POLL_MS, 500, 50),
    ingestToken: env.INGEST_TOKEN ? env.INGEST_TOKEN : null,
    labviewInput: input as LabviewInput,
    feedStaleMs: stale,
    feedLostMs: lost,
    historyCapacity: int(env.HISTORY_CAPACITY, 3600, 10),
    eventsCapacity: int(env.EVENTS_CAPACITY, 500, 10),
    mockIntervalMs: int(env.MOCK_INTERVAL_MS, 1000, 50),
    mockScenario: env.MOCK_SCENARIO || "demo",
    mockArrangement: arrangement,
    corsOrigins: origins === "*" ? "*" : origins.split(",").map((s) => s.trim()).filter(Boolean),
    feedTickMs: int(env.FEED_TICK_MS, 1000, 20),
  };
}
