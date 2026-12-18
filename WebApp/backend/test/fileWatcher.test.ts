import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, writeFileSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TelemetryStore } from "../src/store/telemetryStore.js";
import { SnapshotFileWatcher } from "../src/ingest/fileWatcher.js";
import { sample } from "./helpers.js";

let dir: string;
let file: string;
let store: TelemetryStore;
let watcher: SnapshotFileWatcher;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "mdt-"));
  file = join(dir, "snapshot.json");
  store = new TelemetryStore({ mode: "live", labviewInput: "simulation", feedStaleMs: 3000, feedLostMs: 10000, historyCapacity: 100, eventsCapacity: 100 });
  watcher = new SnapshotFileWatcher(file, store, 1000);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const touch = (sec: number) => utimesSync(file, sec, sec);

describe("SnapshotFileWatcher (Option A)", () => {
  it("reports a missing file without failing", async () => {
    await watcher.poll();
    expect(watcher.stats.missing).toBe(true);
    expect(store.latestEnvelope).toBeNull();
  });

  it("ingests the LabVIEW file (with BOM) and tags transport=file", async () => {
    writeFileSync(file, "\uFEFF" + JSON.stringify(sample("2026-12-18T10:00:00.000Z")));
    await watcher.poll();
    expect(store.latestEnvelope?.meta.transport).toBe("file");
    expect(store.counters.accepted).toBe(1);
  });

  it("does not re-read an unchanged file", async () => {
    writeFileSync(file, JSON.stringify(sample("2026-12-18T10:00:00.000Z")));
    touch(1000);
    await watcher.poll();
    await watcher.poll();
    expect(watcher.stats.reads).toBe(1);
  });

  it("treats a partial write as transient and recovers on the next write", async () => {
    writeFileSync(file, JSON.stringify(sample("2026-12-18T10:00:00.000Z")).slice(0, 50));
    touch(1000);
    await watcher.poll();
    expect(store.counters.rejected).toBe(0);
    writeFileSync(file, JSON.stringify(sample("2026-12-18T10:00:01.000Z")));
    touch(1001);
    await watcher.poll();
    expect(store.counters.accepted).toBe(1);
  });

  it("counts persistent garbage as a rejection", async () => {
    writeFileSync(file, "garbage");
    touch(1000);
    await watcher.poll();
    touch(1001);
    await watcher.poll();
    expect(store.counters.rejected).toBe(1);
  });
});
