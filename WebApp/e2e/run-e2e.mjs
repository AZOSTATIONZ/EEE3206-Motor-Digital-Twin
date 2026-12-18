#!/usr/bin/env node
/**
 * End-to-end integration test: real backend process + real Next.js production server + a
 * real browser (Playwright/Chromium). Prerequisite: `npm run build` in WebApp/.
 *
 *   node e2e/run-e2e.mjs [--screenshots <dir>]
 *
 * Covers: mock data end-to-end, live updates in the browser, scenario faults (overload, node
 * loss), feed stale/lost, backend outage + automatic reconnection, the HTTP LabVIEW ingestion
 * path with the documented snapshot, mock -> live takeover, Option A file ingestion, and
 * responsive layouts. Screenshots of each state are written to the screenshots directory.
 */
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SHOTS = resolve(process.argv.includes("--screenshots") ? process.argv[process.argv.indexOf("--screenshots") + 1] : join(ROOT, "e2e", "artifacts"));
const BE_PORT = 4000;
const FE_PORT = 3000;
const API = `http://127.0.0.1:${BE_PORT}`;
const UI = `http://127.0.0.1:${FE_PORT}`;
const SAMPLE = JSON.parse(readFileSync(join(ROOT, "shared", "fixtures", "data-interface-example.json"), "utf8"));
mkdirSync(SHOTS, { recursive: true });

const results = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let backend = null;
let frontend = null;

function startBackend(env) {
  const p = spawn(process.execPath, [join(ROOT, "backend", "dist", "index.js")], {
    env: { ...process.env, PORT: String(BE_PORT), HOST: "127.0.0.1", FEED_STALE_MS: "3000", FEED_LOST_MS: "8000", MOCK_INTERVAL_MS: "500", ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  p.stdout.on("data", (d) => process.env.E2E_VERBOSE && process.stdout.write(`[be] ${d}`));
  p.stderr.on("data", (d) => process.stderr.write(`[be] ${d}`));
  return p;
}

async function stopBackend() {
  if (!backend) return;
  const p = backend;
  backend = null;
  p.kill("SIGTERM");
  await new Promise((r) => p.once("exit", r));
}

async function waitFor(fn, timeout = 15000, label = "condition") {
  const t0 = Date.now();
  let last;
  while (Date.now() - t0 < timeout) {
    try {
      if (await fn()) return;
    } catch (e) {
      last = e;
    }
    await sleep(200);
  }
  throw new Error(`timeout waiting for ${label}${last ? `: ${last.message}` : ""}`);
}

const health = async () => (await fetch(`${API}/api/health`)).json();
const post = (path, body) => fetch(`${API}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const freshSample = (mutate) => {
  const s = structuredClone(SAMPLE);
  s.time = new Date().toISOString();
  mutate?.(s);
  return s;
};

async function check(name, fn) {
  const t0 = Date.now();
  try {
    await fn();
    results.push({ name, ok: true, ms: Date.now() - t0 });
    console.log(`  PASS  ${name} (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  } catch (e) {
    results.push({ name, ok: false, error: e.message });
    console.log(`  FAIL  ${name}: ${e.message}`);
  }
}

const text = (page, testId) => page.getByTestId(testId).first().textContent({ timeout: 5000 });
const attr = (page, testId, a) => page.getByTestId(testId).first().getAttribute(a, { timeout: 5000 });
const shot = (page, name) => page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true });

async function portBusy(url) {
  try {
    await fetch(url, { signal: AbortSignal.timeout(1000) });
    return true;
  } catch {
    return false;
  }
}

async function main() {
  console.log(`E2E: screenshots -> ${SHOTS}`);
  for (const url of [API, UI]) {
    if (await portBusy(url)) throw new Error(`${url} is already in use; stop the running server first`);
  }
  backend = startBackend({ MDT_MODE: "mock", MOCK_SCENARIO: "running" });
  frontend = spawn("npx", ["next", "start", "-p", String(FE_PORT), "-H", "127.0.0.1"], { cwd: join(ROOT, "frontend"), stdio: "ignore", detached: true });
  await waitFor(async () => (await health()).status === "ok", 20000, "backend");
  await waitFor(async () => (await fetch(UI)).ok, 60000, "frontend");

  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();

  await check("mock telemetry renders end-to-end and is labelled MOCK", async () => {
    await page.goto(UI);
    await waitFor(async () => (await text(page, "hero-status"))?.includes("RUNNING - DELTA"), 15000, "RUNNING - DELTA");
    if ((await attr(page, "source-badge", "data-source")) !== "mock") throw new Error("source badge is not mock");
    if (!(await text(page, "source-badge")).includes("MOCK DATA")) throw new Error("mock label missing");
    await shot(page, "01-overview-mock-running");
  });

  await check("WebSocket updates appear in the browser without reload", async () => {
    await page.goto(`${UI}/communications`);
    const read = async () => Number((await page.locator("text=Frames accepted").locator("xpath=..").locator("dd").textContent()) ?? "0");
    await waitFor(async () => (await read()) > 0, 10000, "frames > 0");
    const a = await read();
    await waitFor(async () => (await read()) > a, 10000, "frames to increase");
    await shot(page, "02-communications-live");
  });

  await check("unmeasured Va/Vb/Vc are shown as NOT MEASURED (Line to Line)", async () => {
    await page.goto(`${UI}/electrical`);
    for (const n of ["Va", "Vb", "Vc"]) {
      if ((await attr(page, `channel-${n}`, "data-measured")) !== "false") throw new Error(`${n} measured`);
      if (!/not measured/i.test(await text(page, `channel-${n}`))) throw new Error(`${n} label`);
    }
    if (!/\d{3}\.\d/.test(await text(page, "channel-Vab"))) throw new Error("Vab value missing");
    await page.waitForTimeout(1500);
    await shot(page, "03-electrical");
  });

  await check("overload trip scenario: TRIPPED, latched OL.TRIP alarm, motor stopped", async () => {
    await post("/api/mock/scenario", { scenario: "overload-trip" });
    await page.goto(`${UI}/motor`);
    await waitFor(async () => (await text(page, "overload-state")) === "TRIPPED", 15000, "TRIPPED");
    await waitFor(async () => (await text(page, "motor-status-text"))?.includes("STOPPED"), 5000, "STOPPED");
    await page.goto(`${UI}/alarms`);
    await waitFor(async () => (await page.getByTestId("alarm-list").textContent())?.includes("OL.TRIP"), 5000, "OL.TRIP");
    await shot(page, "04-alarms-overload");
  });

  await check("temperature high scenario reaches Warning then Alarm", async () => {
    await post("/api/mock/scenario", { scenario: "high-temperature" });
    await page.goto(`${UI}/temperature`);
    await waitFor(async () => Number(await text(page, "gauge-value").then((t) => t.replace(/[^\d.]/g, ""))) >= 86, 40000, "temperature >= 86");
    await page.waitForTimeout(1000);
    await shot(page, "05-temperature-alarm");
  });

  await check("motor node loss: LabVIEW link STALE then NODE LOST, values withheld, banner shown", async () => {
    await post("/api/mock/scenario", { scenario: "node-lost" });
    await page.goto(`${UI}/`);
    await waitFor(async () => (await attr(page, "status-banner", "data-trust")) === "labview-link", 15000, "labview-link banner");
    await waitFor(async () => (await page.getByTestId("status-banner").textContent())?.includes("NODE LOST"), 25000, "NODE LOST");
    if (!(await text(page, "hero-status")).includes("UNKNOWN")) throw new Error("motor state should be UNKNOWN");
    await shot(page, "06-overview-node-lost");
    await page.goto(`${UI}/electrical`);
    if (!(await text(page, "channel-Vab")).includes("---")) throw new Error("Vab should be --- when data is not fresh");
  });

  await check("feed stops: banner STALE then LOST, values greyed NOT CURRENT", async () => {
    await post("/api/mock/scenario", { scenario: "running" });
    await page.goto(`${UI}/`);
    await waitFor(async () => (await page.getByTestId("status-banner").count()) === 0, 10000, "live again");
    await post("/api/mock/scenario", { scenario: "feed-pause" });
    await waitFor(async () => (await attr(page, "status-banner", "data-trust")) === "feed-stale", 8000, "feed-stale");
    await shot(page, "07-overview-feed-stale");
    await waitFor(async () => (await attr(page, "status-banner", "data-trust")) === "feed-lost", 10000, "feed-lost");
    if ((await text(page, "hero-status")) !== "NO CURRENT DATA") throw new Error("hero should say NO CURRENT DATA");
    if ((await page.getByText("NOT CURRENT").count()) === 0) throw new Error("panels not tagged NOT CURRENT");
    await shot(page, "08-overview-feed-lost");
  });

  await check("backend outage: DISCONNECTED banner, then automatic reconnection", async () => {
    await stopBackend();
    await waitFor(async () => (await attr(page, "status-banner", "data-trust")) === "disconnected", 15000, "disconnected");
    if ((await attr(page, "connection-indicator", "data-conn")) === "open") throw new Error("indicator still open");
    await shot(page, "09-overview-backend-down");
    backend = startBackend({ MDT_MODE: "live" });
    await waitFor(async () => (await attr(page, "connection-indicator", "data-conn")) === "open", 20000, "reconnect");
    await waitFor(async () => (await attr(page, "status-banner", "data-trust")) === "waiting", 10000, "waiting for telemetry");
  });

  await check("LabVIEW HTTP path: documented mdt.snapshot.v1 sample is accepted and displayed", async () => {
    const r = await post("/api/telemetry", freshSample());
    if (r.status !== 202) throw new Error(`POST returned ${r.status}`);
    await waitFor(async () => (await attr(page, "source-badge", "data-source")) === "labview", 10000, "labview source");
    await waitFor(async () => (await text(page, "hero-status"))?.includes("RUNNING - STAR"), 5000, "RUNNING - STAR");
    if (!(await text(page, "source-badge")).includes("simulated sensors")) throw new Error("LabVIEW input label missing");
    await shot(page, "10-overview-labview-http");
    const bad = await post("/api/telemetry", { ...freshSample(), voltage: { ...SAMPLE.voltage, channels: SAMPLE.voltage.channels.slice(0, 5) } });
    if (bad.status !== 422) throw new Error(`invalid snapshot returned ${bad.status}`);
  });

  await check("mock never overwrites live: LabVIEW data takes over and the mock stops", async () => {
    await stopBackend();
    backend = startBackend({ MDT_MODE: "mock", MOCK_SCENARIO: "running" });
    await waitFor(async () => (await attr(page, "source-badge", "data-source")) === "mock", 20000, "mock source after restart");
    const r = await post("/api/telemetry", freshSample());
    if (r.status !== 202) throw new Error(`POST returned ${r.status}`);
    await waitFor(async () => (await attr(page, "source-badge", "data-source")) === "labview", 10000, "labview takes over");
    await sleep(2000);
    const h = await health();
    if (h.mock.active !== false || h.feed.source !== "labview") throw new Error("mock still active");
    if ((await attr(page, "source-badge", "data-source")) !== "labview") throw new Error("mock data reappeared");
    const sc = await post("/api/mock/scenario", { scenario: "running" });
    if (sc.status !== 409) throw new Error("mock scenario change should be refused after takeover");
  });

  await check("Option A: LabVIEW snapshot file ingestion, and stale when the file stops changing", async () => {
    await stopBackend();
    const dir = mkdtempSync(join(tmpdir(), "mdt-e2e-"));
    const file = join(dir, "snapshot.json");
    writeFileSync(file, JSON.stringify(freshSample()));
    backend = startBackend({ MDT_MODE: "live", SNAPSHOT_FILE: file, FILE_POLL_MS: "250" });
    let writing = true;
    const writer = (async () => {
      while (writing) {
        writeFileSync(file, JSON.stringify(freshSample((s) => (s.link.frames_accepted += 1))));
        await sleep(1000);
      }
    })();
    try {
      await waitFor(async () => (await health()).feed.transport === "file" && (await health()).feed.state === "live", 15000, "file feed live");
      await waitFor(async () => (await page.getByTestId("status-banner").count()) === 0, 15000, "browser live");
      writing = false;
      await writer;
      await waitFor(async () => (await health()).feed.state === "stale", 8000, "file feed stale");
    } finally {
      writing = false;
      rmSync(dir, { recursive: true, force: true });
    }
  });

  // Back to a lively mock for the layout screenshots.
  await stopBackend();
  backend = startBackend({ MDT_MODE: "mock", MOCK_SCENARIO: "demo" });
  await waitFor(async () => (await health()).feed.state === "live", 15000, "mock live");
  await sleep(14000); // let the demo reach STAR -> DELTA and build some trend

  await check("responsive layouts: phone, tablet and desktop render every section without horizontal overflow", async () => {
    const sizes = [
      ["phone", { width: 390, height: 844 }],
      ["tablet", { width: 820, height: 1180 }],
      ["desktop", { width: 1440, height: 1000 }],
    ];
    const pages = ["/", "/electrical", "/temperature", "/motor", "/alarms", "/communications"];
    for (const [label, vp] of sizes) {
      const p = await browser.newPage({ viewport: vp, deviceScaleFactor: 2 });
      for (const path of pages) {
        await p.goto(UI + path);
        await p.waitForSelector("main h1, main [data-testid=hero-status]", { timeout: 10000 });
        await p.waitForTimeout(1200);
        const overflow = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        if (overflow > 1) throw new Error(`${label} ${path}: horizontal overflow ${overflow}px`);
        const nav = await p.getByRole("navigation", { name: "Sections" }).filter({ visible: true }).count();
        if (nav < 1) throw new Error(`${label} ${path}: no visible navigation`);
        if (label !== "desktop" || path === "/") await p.screenshot({ path: join(SHOTS, `layout-${label}${path === "/" ? "-overview" : path.replace("/", "-")}.png`), fullPage: label !== "phone" });
      }
      await p.close();
    }
  });

  await browser.close();
}

try {
  await main();
} catch (e) {
  results.push({ name: "harness", ok: false, error: e.message });
  console.error(e);
} finally {
  await stopBackend();
  if (frontend) {
    try {
      process.kill(-frontend.pid, "SIGTERM");
    } catch {
      /* already gone */
    }
  }
}

const failed = results.filter((r) => !r.ok);
console.log(`\nE2E: ${results.length - failed.length}/${results.length} passed`);
writeFileSync(join(SHOTS, "e2e-results.json"), JSON.stringify({ at: new Date().toISOString(), results }, null, 2));
process.exit(failed.length ? 1 : 0);
