import { describe, it, expect } from "vitest";
import { TelemetryStore } from "../src/store/telemetryStore.js";
import { fakeClock, sample } from "./helpers.js";

function makeStore(mode: "live" | "mock" = "live") {
  const clock = fakeClock();
  const store = new TelemetryStore({
    mode,
    labviewInput: "simulation",
    feedStaleMs: 3000,
    feedLostMs: 10000,
    historyCapacity: 5,
    eventsCapacity: 50,
    now: clock.now,
  });
  return { store, clock };
}

describe("TelemetryStore ingestion", () => {
  it("accepts a valid LabVIEW snapshot and tags its source", () => {
    const { store } = makeStore();
    const r = store.ingest(sample(), "labview", "http");
    expect(r.status).toBe("accepted");
    expect(store.latestEnvelope?.meta.source).toBe("labview");
    expect(store.latestEnvelope?.meta.labview_input).toBe("simulation");
  });

  it("rejects an invalid snapshot and keeps the previous latest value", () => {
    const { store } = makeStore();
    store.ingest(sample(), "labview", "http");
    const r = store.ingest({ schema: "mdt.snapshot.v1" }, "labview", "http");
    expect(r.status).toBe("rejected");
    expect(store.counters.rejected).toBe(1);
    expect(store.latestEnvelope?.snapshot.time).toBe(sample().time);
    expect(store.lastRejection?.errors.length).toBeGreaterThan(0);
  });

  it("ignores a repeated snapshot (same time) so a dead feed cannot look alive", () => {
    const { store, clock } = makeStore();
    store.ingest(sample(clock.iso()), "labview", "file");
    const t0 = store.latestEnvelope!.meta.received_at;
    clock.advance(5000);
    expect(store.ingest(sample(new Date(Date.parse(t0)).toISOString()), "labview", "file").status).toBe("duplicate");
    expect(store.feedStatus().state).toBe("stale");
  });

  it("refuses mock data in live mode", () => {
    const { store } = makeStore("live");
    expect(store.ingest(sample(), "mock", "mock").status).toBe("refused");
    expect(store.latestEnvelope).toBeNull();
  });

  it("live LabVIEW data takes over from mock, clears mock history and refuses further mock data", () => {
    const { store, clock } = makeStore("mock");
    const resets: string[] = [];
    let takeover = false;
    store.on("reset", (r: string) => resets.push(r));
    store.on("live-takeover", () => (takeover = true));
    store.ingest(sample(clock.iso()), "mock", "mock");
    clock.advance(1000);
    store.ingest(sample(clock.iso()), "mock", "mock");
    expect(store.history.size).toBe(2);
    clock.advance(1000);
    expect(store.ingest(sample(clock.iso()), "labview", "http").status).toBe("accepted");
    expect(takeover).toBe(true);
    expect(resets).toHaveLength(1);
    expect(store.history.toArray().every((p) => p.source === "labview")).toBe(true);
    expect(store.history.size).toBe(1);
    clock.advance(1000);
    expect(store.ingest(sample(clock.iso()), "mock", "mock").status).toBe("refused");
    expect(store.isMockActive).toBe(false);
    expect(store.latestEnvelope?.meta.source).toBe("labview");
  });
});

describe("feed watchdog", () => {
  it("goes waiting -> live -> stale -> lost -> live on the backend clock", () => {
    const { store, clock } = makeStore();
    const states: string[] = [];
    store.on("feed", (f) => states.push(f.state));
    expect(store.checkFeed().state).toBe("waiting");
    store.ingest(sample(clock.iso()), "labview", "http");
    expect(store.feedStatus().state).toBe("live");
    clock.advance(3001);
    expect(store.checkFeed().state).toBe("stale");
    clock.advance(7000);
    expect(store.checkFeed().state).toBe("lost");
    store.ingest(sample(clock.iso()), "labview", "http");
    expect(store.feedStatus().state).toBe("live");
    expect(states).toEqual(["live", "stale", "lost", "live"]);
  });

  it("does not use the LabVIEW `time` field for staleness (clock skew safe)", () => {
    const { store } = makeStore();
    store.ingest(sample("2020-01-01T00:00:00.000Z"), "labview", "http");
    expect(store.feedStatus().state).toBe("live");
  });
});

describe("history", () => {
  it("never records unmeasured or non-fresh values", () => {
    const { store, clock } = makeStore();
    store.ingest(sample(clock.iso()), "labview", "http");
    const p = store.history.toArray()[0]!;
    expect(p.volts.slice(0, 3)).toEqual([null, null, null]);
    expect(p.volts.slice(3)).toEqual([395.7, 396.3, 399.5]);
    expect(p.temperature_c).toBe(25);
    clock.advance(1000);
    store.ingest(
      sample(clock.iso(), (s) => {
        s.motor.data_fresh = false;
        s.voltage.channels[3]!.volts = 395; // contract violation: must not leak into trends
      }),
      "labview",
      "http",
    );
    const q = store.history.toArray()[1]!;
    expect(q.volts.every((v) => v === null)).toBe(true);
    expect(q.temperature_c).toBeNull();
  });

  it("is bounded by capacity", () => {
    const { store, clock } = makeStore();
    for (let i = 0; i < 8; i++) {
      clock.advance(1000);
      store.ingest(sample(clock.iso()), "labview", "http");
    }
    expect(store.history.size).toBe(5);
  });

  it("downsamples while keeping the newest point", () => {
    const { store, clock } = makeStore();
    for (let i = 0; i < 5; i++) {
      clock.advance(1000);
      store.ingest(sample(clock.iso()), "labview", "http");
    }
    const pts = store.historySince({ maxPoints: 2 });
    expect(pts).toHaveLength(2);
    expect(pts[1]!.seq).toBe(store.latestEnvelope!.meta.seq);
  });
});

describe("alarm events", () => {
  it("derives Raised, Escalated, Cleared, Acknowledged and Removed across snapshots", () => {
    const { store, clock } = makeStore();
    const alarm = { code: "TEMP.HIGH", source: "Temperature", level: "Warning" as const, message: "hot", active: true, latched: false, acknowledged: false };
    const step = (alarms: (typeof alarm)[]) => {
      clock.advance(1000);
      store.ingest(sample(clock.iso(), (s) => (s.alarms = alarms)), "labview", "http");
    };
    step([alarm]);
    step([{ ...alarm, level: "Alarm" as never, latched: true }]);
    step([{ ...alarm, level: "Alarm" as never, latched: true, active: false }]);
    step([{ ...alarm, level: "Alarm" as never, latched: true, active: false, acknowledged: true }]);
    step([]);
    expect(store.events.toArray().map((e) => e.event)).toEqual(["Raised", "Escalated", "Cleared", "Acknowledged", "Removed"]);
    expect(store.events.toArray().every((e) => e.origin === "labview")).toBe(true);
  });
});
