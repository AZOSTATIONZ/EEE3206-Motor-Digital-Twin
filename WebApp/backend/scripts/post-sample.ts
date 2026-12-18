/**
 * Integration helper: replays the documented LabVIEW capture (DATA_INTERFACE.md section 9)
 * to POST /api/telemetry with a fresh `time`, once per second, to exercise the real ingestion
 * path exactly as a LabVIEW HTTP client would.
 *
 * Usage: npm run post-sample -w @mdt/backend -- [url] [count]
 *   url   default http://localhost:4000/api/telemetry
 *   count default 10 (0 = forever)
 * NOTE: the replayed data is a recorded LabVIEW SIMULATION capture, not live plant data.
 */
import { readFileSync } from "node:fs";

const url = process.argv[2] ?? "http://localhost:4000/api/telemetry";
const count = Number(process.argv[3] ?? 10);
const sample = JSON.parse(
  readFileSync(new URL("../../shared/fixtures/data-interface-example.json", import.meta.url), "utf8"),
);
const headers: Record<string, string> = { "content-type": "application/json" };
if (process.env.INGEST_TOKEN) headers.authorization = `Bearer ${process.env.INGEST_TOKEN}`;

for (let i = 0; count === 0 || i < count; i++) {
  sample.time = new Date().toISOString();
  sample.link.frames_accepted = 3 + i;
  const res = await fetch(url, { method: "POST", headers, body: JSON.stringify(sample) });
  console.log(`${sample.time} -> ${res.status} ${await res.text()}`);
  await new Promise((r) => setTimeout(r, 1000));
}
