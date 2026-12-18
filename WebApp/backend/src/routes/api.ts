/**
 * REST API.
 *
 *   POST /api/telemetry          LabVIEW -> backend ingestion (mdt.snapshot.v1 JSON body)
 *   GET  /api/telemetry/latest   latest accepted snapshot + metadata
 *   GET  /api/health             backend + feed health
 *   GET  /api/history            trend points (?minutes=10&max_points=600)
 *   GET  /api/events             derived alarm event log (?limit=200), newest first
 *   GET  /api/mock/scenarios     mock scenarios (mock mode only)
 *   POST /api/mock/scenario      select mock scenario (mock mode only, while mock is active)
 *
 * Compatibility aliases from WEB_DEVELOPMENT_HANDOVER.md section 8:
 *   GET /api/snapshot, /api/motor, /api/voltage, /api/temperature, /api/link, /api/alarms
 *
 * There is deliberately NO endpoint that controls the motor or LabVIEW.
 */
import express, { type Request, type Response, type Router } from "express";
import type { HealthReport } from "@mdt/shared";
import type { TelemetryStore } from "../store/telemetryStore.js";
import type { Config } from "../config.js";
import { MockGenerator } from "../mock/generator.js";
import type { SnapshotFileWatcher } from "../ingest/fileWatcher.js";

export interface ApiDeps {
  config: Config;
  store: TelemetryStore;
  mock: MockGenerator | null;
  fileWatcher: SnapshotFileWatcher | null;
  wsClients: () => number;
  startedAt: number;
  version: string;
}

function authorised(req: Request, token: string | null): boolean {
  if (!token) return true;
  const auth = req.header("authorization");
  if (auth && auth === `Bearer ${token}`) return true;
  return req.header("x-mdt-token") === token;
}

export function apiRouter(deps: ApiDeps): Router {
  const { store, config } = deps;
  const r = express.Router();

  // Accept any content type: LabVIEW's HTTP client may not set application/json.
  r.post("/telemetry", express.text({ type: () => true, limit: "256kb" }), (req, res) => {
    if (!authorised(req, config.ingestToken)) {
      res.status(401).json({ accepted: false, error: "missing or invalid ingest token" });
      return;
    }
    let body: unknown;
    try {
      const text = typeof req.body === "string" ? req.body.replace(/^\uFEFF/, "") : "";
      if (!text.trim()) throw new Error("empty body");
      body = JSON.parse(text);
    } catch (err) {
      const errors = [{ path: "(body)", message: `invalid JSON: ${(err as Error).message}` }];
      store.recordRejection("http", errors);
      res.status(400).json({ accepted: false, errors });
      return;
    }
    const result = store.ingest(body, "labview", "http");
    switch (result.status) {
      case "accepted":
        res.status(202).json({ accepted: true, seq: result.seq, warnings: result.warnings });
        return;
      case "duplicate":
        res.status(200).json({ accepted: false, duplicate: true });
        return;
      case "rejected":
        res.status(422).json({ accepted: false, errors: result.errors });
        return;
      default:
        res.status(409).json({ accepted: false, error: result.reason });
    }
  });

  const latestOr404 = (res: Response) => {
    const env = store.latestEnvelope;
    if (!env) {
      res.status(404).json({ error: "no telemetry received yet", feed: store.feedStatus() });
      return null;
    }
    return env;
  };

  r.get("/telemetry/latest", (_req, res) => {
    const env = latestOr404(res);
    if (env) res.json({ ...env, feed: store.feedStatus() });
  });

  r.get("/snapshot", (_req, res) => {
    const env = latestOr404(res);
    if (env) res.json(env.snapshot);
  });
  for (const key of ["motor", "voltage", "temperature", "link", "alarms"] as const) {
    r.get(`/${key}`, (_req, res) => {
      const env = latestOr404(res);
      if (env) res.json({ time: env.snapshot.time, source: env.meta.source, [key]: env.snapshot[key] });
    });
  }

  r.get("/health", (_req, res) => {
    const report: HealthReport = {
      status: "ok",
      service: "mdt-backend",
      version: deps.version,
      uptime_s: Math.round((Date.now() - deps.startedAt) / 1000),
      schema: "mdt.snapshot.v1",
      feed: store.feedStatus(),
      counters: {
        accepted: store.counters.accepted,
        rejected: store.counters.rejected,
        rejected_mock_while_live: store.counters.rejected_mock_while_live,
        websocket_clients: deps.wsClients(),
      },
      last_rejection: store.lastRejection,
      last_warnings: store.latestEnvelope?.meta.warnings ?? [],
      history: { points: store.history.size, capacity: store.history.capacity, events: store.events.size },
      ingest: { http: true, http_token_required: !!config.ingestToken, file: config.snapshotFile },
    };
    res.json({
      ...report,
      duplicates_ignored: store.counters.duplicates,
      file_watcher: deps.fileWatcher?.stats ?? null,
      mock: deps.mock ? { active: store.isMockActive, scenario: deps.mock.scenarioName } : null,
    });
  });

  r.get("/history", (req, res) => {
    const minutes = req.query.minutes === undefined ? 10 : Number(req.query.minutes);
    const maxPoints = req.query.max_points === undefined ? undefined : Number(req.query.max_points);
    if (!Number.isFinite(minutes) || minutes <= 0 || minutes > 24 * 60) {
      res.status(400).json({ error: "minutes must be a number in (0, 1440]" });
      return;
    }
    if (maxPoints !== undefined && (!Number.isInteger(maxPoints) || maxPoints < 2 || maxPoints > 10000)) {
      res.status(400).json({ error: "max_points must be an integer in [2, 10000]" });
      return;
    }
    const points = store.historySince({ sinceMs: Date.now() - minutes * 60000, maxPoints });
    res.json({
      minutes,
      count: points.length,
      capacity: store.history.capacity,
      channels: ["Va", "Vb", "Vc", "Vab", "Vbc", "Vca"],
      points,
    });
  });

  r.get("/events", (req, res) => {
    const limit = req.query.limit === undefined ? 200 : Number(req.query.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 10000) {
      res.status(400).json({ error: "limit must be an integer in [1, 10000]" });
      return;
    }
    const events = store.events.toArray().reverse().slice(0, limit);
    res.json({ count: events.length, events });
  });

  r.get("/mock/scenarios", (_req, res) => {
    if (!deps.mock) {
      res.status(404).json({ error: "mock mode is not enabled" });
      return;
    }
    res.json({
      active: store.isMockActive,
      current: deps.mock.scenarioName,
      scenarios: MockGenerator.list(),
    });
  });

  r.post("/mock/scenario", express.json({ limit: "4kb" }), (req, res) => {
    if (!deps.mock) {
      res.status(404).json({ error: "mock mode is not enabled" });
      return;
    }
    if (!store.isMockActive) {
      res.status(409).json({ error: "mock generator stopped: live LabVIEW telemetry has been received" });
      return;
    }
    const name = (req.body as { scenario?: unknown } | undefined)?.scenario;
    try {
      if (typeof name !== "string") throw new Error("body must be {\"scenario\": \"<name>\"}");
      deps.mock.setScenario(name);
      res.json({ ok: true, scenario: name });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  return r;
}
