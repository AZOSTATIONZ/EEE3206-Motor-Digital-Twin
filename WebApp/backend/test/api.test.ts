import { describe, it, expect, beforeEach, afterEach } from "vitest";
import request from "supertest";
import { loadConfig } from "../src/config.js";
import { createMdtServer, type MdtServer } from "../src/app.js";
import { sample } from "./helpers.js";

let mdt: MdtServer;
async function boot(env: Record<string, string> = {}) {
  mdt = createMdtServer(loadConfig({ PORT: "0", HOST: "127.0.0.1", ...env }));
  await mdt.listen();
  return mdt;
}
afterEach(async () => {
  await mdt?.close();
});

describe("POST /api/telemetry", () => {
  beforeEach(() => boot());

  it("accepts the documented example (202) and exposes it as latest", async () => {
    const res = await request(mdt.server).post("/api/telemetry").send(sample(new Date().toISOString()));
    expect(res.status).toBe(202);
    expect(res.body.accepted).toBe(true);
    const latest = await request(mdt.server).get("/api/telemetry/latest");
    expect(latest.status).toBe(200);
    expect(latest.body.snapshot.schema).toBe("mdt.snapshot.v1");
    expect(latest.body.meta.source).toBe("labview");
    expect(latest.body.meta.transport).toBe("http");
    expect(latest.body.feed.state).toBe("live");
  });

  it("accepts JSON sent as text/plain (LabVIEW HTTP client)", async () => {
    const res = await request(mdt.server)
      .post("/api/telemetry")
      .set("content-type", "text/plain")
      .send(JSON.stringify(sample(new Date().toISOString())));
    expect(res.status).toBe(202);
  });

  it("returns 400 for malformed JSON and 422 for schema violations", async () => {
    const bad = await request(mdt.server).post("/api/telemetry").set("content-type", "application/json").send("{not json");
    expect(bad.status).toBe(400);
    const invalid = await request(mdt.server).post("/api/telemetry").send({ ...sample(), schema: "other" });
    expect(invalid.status).toBe(422);
    expect(invalid.body.errors[0].path).toBe("schema");
    const health = await request(mdt.server).get("/api/health");
    expect(health.body.counters.rejected).toBe(2);
    expect(health.body.last_rejection.transport).toBe("http");
  });

  it("returns 200 duplicate for a resent snapshot", async () => {
    const s = sample(new Date().toISOString());
    await request(mdt.server).post("/api/telemetry").send(s);
    const again = await request(mdt.server).post("/api/telemetry").send(s);
    expect(again.status).toBe(200);
    expect(again.body.duplicate).toBe(true);
  });
});

describe("ingest token", () => {
  beforeEach(() => boot({ INGEST_TOKEN: "secret" }));
  it("requires the bearer token when configured", async () => {
    const s = sample(new Date().toISOString());
    expect((await request(mdt.server).post("/api/telemetry").send(s)).status).toBe(401);
    expect((await request(mdt.server).post("/api/telemetry").set("authorization", "Bearer secret").send(s)).status).toBe(202);
  });
});

describe("read endpoints", () => {
  beforeEach(() => boot());

  it("404s before any telemetry, with feed state waiting", async () => {
    const res = await request(mdt.server).get("/api/telemetry/latest");
    expect(res.status).toBe(404);
    expect(res.body.feed.state).toBe("waiting");
  });

  it("serves health, history, events and the handover alias endpoints", async () => {
    const t = Date.now();
    await request(mdt.server).post("/api/telemetry").send(sample(new Date(t - 1000).toISOString()));
    await request(mdt.server)
      .post("/api/telemetry")
      .send(
        sample(new Date(t).toISOString(), (s) => {
          s.alarms = [{ code: "OL.TRIP", source: "Overload", level: "Alarm", message: "Overload relay tripped", active: true, latched: true, acknowledged: false }];
        }),
      );
    const health = await request(mdt.server).get("/api/health");
    expect(health.body.status).toBe("ok");
    expect(health.body.counters.accepted).toBe(2);
    expect(health.body.feed.mode).toBe("live");
    const hist = await request(mdt.server).get("/api/history?minutes=5");
    expect(hist.body.count).toBe(2);
    expect(hist.body.points[0].volts).toEqual([null, null, null, 395.7, 396.3, 399.5]);
    const ev = await request(mdt.server).get("/api/events");
    expect(ev.body.events[0]).toMatchObject({ event: "Raised", code: "OL.TRIP", origin: "labview" });
    for (const k of ["motor", "voltage", "temperature", "link", "alarms"]) {
      const r = await request(mdt.server).get(`/api/${k}`);
      expect(r.status).toBe(200);
      expect(r.body[k]).toBeDefined();
    }
    expect((await request(mdt.server).get("/api/snapshot")).body.schema).toBe("mdt.snapshot.v1");
  });

  it("validates query parameters", async () => {
    expect((await request(mdt.server).get("/api/history?minutes=-1")).status).toBe(400);
    expect((await request(mdt.server).get("/api/history?max_points=1")).status).toBe(400);
    expect((await request(mdt.server).get("/api/events?limit=0")).status).toBe(400);
  });

  it("has no mock endpoints in live mode and no control endpoints at all", async () => {
    expect((await request(mdt.server).get("/api/mock/scenarios")).status).toBe(404);
    for (const p of ["/api/motor/start", "/api/motor/stop", "/api/control", "/api/acknowledge"]) {
      expect((await request(mdt.server).post(p).send({})).status).toBe(404);
    }
  });
});

describe("mock mode", () => {
  beforeEach(() => boot({ MDT_MODE: "mock", MOCK_INTERVAL_MS: "50", MOCK_SCENARIO: "running" }));

  it("generates mock-tagged telemetry and lets LabVIEW take over permanently", async () => {
    await new Promise((r) => setTimeout(r, 200));
    let latest = await request(mdt.server).get("/api/telemetry/latest");
    expect(latest.body.meta.source).toBe("mock");
    expect(latest.body.meta.labview_input).toBeNull();
    const sc = await request(mdt.server).get("/api/mock/scenarios");
    expect(sc.body.scenarios.length).toBeGreaterThan(5);
    expect((await request(mdt.server).post("/api/mock/scenario").send({ scenario: "nope" })).status).toBe(400);
    expect((await request(mdt.server).post("/api/mock/scenario").send({ scenario: "overload-trip" })).status).toBe(200);

    const live = await request(mdt.server).post("/api/telemetry").send(sample(new Date().toISOString()));
    expect(live.status).toBe(202);
    await new Promise((r) => setTimeout(r, 200));
    latest = await request(mdt.server).get("/api/telemetry/latest");
    expect(latest.body.meta.source).toBe("labview");
    const hist = await request(mdt.server).get("/api/history");
    expect(hist.body.points.every((p: { source: string }) => p.source === "labview")).toBe(true);
    expect(mdt.mock?.running).toBe(false);
    expect((await request(mdt.server).post("/api/mock/scenario").send({ scenario: "running" })).status).toBe(409);
  });
});
