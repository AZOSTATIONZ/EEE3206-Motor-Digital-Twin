/** Application factory: wires config, store, ingestion, mock, REST and WebSocket. */
import { createServer, type Server } from "node:http";
import express from "express";
import cors from "cors";
import type { Config } from "./config.js";
import { TelemetryStore } from "./store/telemetryStore.js";
import { SnapshotFileWatcher } from "./ingest/fileWatcher.js";
import { MockGenerator } from "./mock/generator.js";
import { WsHub } from "./ws/hub.js";
import { apiRouter } from "./routes/api.js";

export const VERSION = "1.0.0";

export interface MdtServer {
  server: Server;
  store: TelemetryStore;
  hub: WsHub;
  mock: MockGenerator | null;
  fileWatcher: SnapshotFileWatcher | null;
  listen(): Promise<{ port: number }>;
  close(): Promise<void>;
}

export function createMdtServer(config: Config, log: (msg: string) => void = () => {}): MdtServer {
  const store = new TelemetryStore({
    mode: config.mode,
    labviewInput: config.labviewInput,
    feedStaleMs: config.feedStaleMs,
    feedLostMs: config.feedLostMs,
    historyCapacity: config.historyCapacity,
    eventsCapacity: config.eventsCapacity,
  });

  const app = express();
  app.disable("x-powered-by");
  app.use(cors({ origin: config.corsOrigins === "*" ? true : config.corsOrigins }));

  const server = createServer(app);
  const hub = new WsHub(server, store);
  const mock = config.mode === "mock" ? new MockGenerator(config.mockScenario, config.mockArrangement) : null;
  const fileWatcher = config.snapshotFile ? new SnapshotFileWatcher(config.snapshotFile, store, config.filePollMs) : null;

  app.use(
    "/api",
    apiRouter({
      config,
      store,
      mock,
      fileWatcher,
      wsClients: () => hub.clientCount,
      startedAt: Date.now(),
      version: VERSION,
    }),
  );
  app.get("/", (_req, res) => {
    res.json({ service: "mdt-backend", version: VERSION, websocket: "/ws", api: "/api/health" });
  });
  app.use((_req, res) => res.status(404).json({ error: "not found" }));

  store.on("live-takeover", () => {
    mock?.stop();
    log("live LabVIEW telemetry received: mock generator stopped permanently, mock history cleared");
  });
  store.on("feed", (f) => log(`feed state -> ${f.state}${f.source ? ` (source ${f.source})` : ""}`));

  // Feed heartbeat: re-evaluate the watchdog and broadcast the status every tick.
  const feedTimer = setInterval(() => {
    const status = store.checkFeed();
    hub.broadcast({ type: "feed", feed: status });
  }, config.feedTickMs);

  return {
    server,
    store,
    hub,
    mock,
    fileWatcher,
    listen() {
      return new Promise((resolve) => {
        server.listen(config.port, config.host, () => {
          const addr = server.address();
          const port = typeof addr === "object" && addr ? addr.port : config.port;
          fileWatcher?.start();
          if (mock && store.isMockActive) {
            mock.start(config.mockIntervalMs, (s) => store.ingest(s, "mock", "mock"));
          }
          resolve({ port });
        });
      });
    },
    async close() {
      clearInterval(feedTimer);
      mock?.stop();
      fileWatcher?.stop();
      await hub.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
