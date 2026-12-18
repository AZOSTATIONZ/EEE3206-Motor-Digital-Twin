import { loadConfig } from "./config.js";
import { createMdtServer, VERSION } from "./app.js";

const log = (msg: string) => console.log(`[mdt-backend ${new Date().toISOString()}] ${msg}`);

const config = loadConfig();
const mdt = createMdtServer(config, log);
const { port } = await mdt.listen();

log(`v${VERSION} listening on http://${config.host}:${port}  (WebSocket ws://${config.host}:${port}/ws)`);
log(`mode=${config.mode}${config.mode === "mock" ? ` scenario=${config.mockScenario} (SIMULATED DATA, stops when LabVIEW data arrives)` : ""}`);
log(`ingest: POST /api/telemetry${config.ingestToken ? " (token required)" : ""}${config.snapshotFile ? ` | file ${config.snapshotFile} every ${config.filePollMs} ms` : " | file ingestion disabled (set SNAPSHOT_FILE)"}`);
log(`LabVIEW input declared as: ${config.labviewInput}`);

const shutdown = async (sig: string) => {
  log(`${sig} received, shutting down`);
  await mdt.close();
  process.exit(0);
};
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
