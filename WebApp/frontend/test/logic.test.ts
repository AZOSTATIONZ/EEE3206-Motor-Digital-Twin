import { describe, it, expect } from "vitest";
import type { HistoryPoint } from "@mdt/shared";
import { backoffDelay, BACKOFF_MAX_MS } from "@/lib/reconnect";
import { deriveDisplayState } from "@/lib/trust";
import { appendPoint, mergeHistory } from "@/lib/trend";
import { reducer, initialState } from "@/lib/TelemetryProvider";
import { ageText } from "@/lib/format";
import { envelope, feed } from "./fixtures";

const pt = (seq: number, source: "labview" | "mock" = "labview"): HistoryPoint => ({
  seq,
  source,
  received_at: new Date(1_000_000 + seq * 1000).toISOString(),
  time: "",
  overall_level: "Normal",
  data_fresh: true,
  link_state: "OK",
  run_status: "Running",
  starter_state: "Delta",
  volts: [null, null, null, 400, 400, 400],
  temperature_c: 30,
  line_average_v: 400,
  phase_average_v: 231,
  unbalance_pct: 0,
});

describe("reconnect backoff", () => {
  it("grows exponentially and is capped", () => {
    const d = [0, 1, 2, 3, 4, 10].map((a) => backoffDelay(a, () => 0));
    expect(d).toEqual([500, 1000, 2000, 4000, 8000, BACKOFF_MAX_MS]);
    expect(backoffDelay(3, () => 1)).toBe(4800);
  });
});

describe("display trust", () => {
  it("connecting before the first connection", () => {
    expect(deriveDisplayState("connecting", false, null, null).trust).toBe("connecting");
  });
  it("disconnected after a connection was lost, values not current", () => {
    const d = deriveDisplayState("closed", true, feed(), envelope());
    expect(d.trust).toBe("disconnected");
    expect(d.current).toBe(false);
    expect(d.level).toBe("Alarm");
  });
  it("waiting when the server has no snapshot", () => {
    expect(deriveDisplayState("open", true, feed("waiting"), null).trust).toBe("waiting");
  });
  it("feed stale / lost", () => {
    expect(deriveDisplayState("open", true, feed("stale"), envelope()).trust).toBe("feed-stale");
    expect(deriveDisplayState("open", true, feed("lost"), envelope()).current).toBe(false);
  });
  it("LabVIEW link not fresh is current but flagged", () => {
    const d = deriveDisplayState("open", true, feed(), envelope((s) => {
      s.motor.data_fresh = false;
      s.link.state = "Node Lost";
      s.link.state_text = "NODE LOST";
      s.link.level = "Alarm";
    }));
    expect(d.trust).toBe("labview-link");
    expect(d.current).toBe(true);
    expect(d.title).toContain("NODE LOST");
  });
  it("live", () => {
    expect(deriveDisplayState("open", true, feed(), envelope()).trust).toBe("live");
  });
});

describe("trend buffer", () => {
  it("ignores duplicate/out-of-order points and caps length", () => {
    let b: HistoryPoint[] = [];
    for (const s of [1, 2, 2, 1, 3, 4, 5]) b = appendPoint(b, pt(s), 3);
    expect(b.map((p) => p.seq)).toEqual([3, 4, 5]);
  });
  it("never mixes sources", () => {
    let b = [pt(1, "mock"), pt(2, "mock")];
    b = appendPoint(b, pt(3, "labview"));
    expect(b.map((p) => p.source)).toEqual(["labview"]);
  });
  it("merges fetched history with live points", () => {
    expect(mergeHistory([pt(1), pt(2)], [pt(2), pt(3)]).map((p) => p.seq)).toEqual([1, 2, 3]);
  });
});

describe("telemetry reducer", () => {
  it("applies hello, snapshots, events and reset", () => {
    let s = reducer(initialState, { type: "open" });
    s = reducer(s, { type: "message", at: 1, msg: { type: "hello", feed: feed(), latest: null } });
    s = reducer(s, { type: "message", at: 2, msg: { type: "snapshot", data: envelope() } });
    expect(s.latest?.snapshot.schema).toBe("mdt.snapshot.v1");
    expect(s.history).toHaveLength(1);
    expect(s.history[0]!.volts).toEqual([null, null, null, 395.7, 396.3, 399.5]);
    s = reducer(s, {
      type: "message",
      at: 3,
      msg: { type: "events", events: [{ id: 1, received_at: "", labview_time: "", event: "Raised", code: "OL.TRIP", source: "Overload", level: "Alarm", message: "", origin: "labview" }] },
    });
    expect(s.events).toHaveLength(1);
    s = reducer(s, { type: "message", at: 4, msg: { type: "reset", reason: "takeover" } });
    expect(s.latest).toBeNull();
    expect(s.history).toEqual([]);
    expect(s.events).toEqual([]);
  });
  it("counts reconnections and attempts", () => {
    let s = reducer(initialState, { type: "open" });
    s = reducer(s, { type: "closed", nextRetryAt: 0 });
    s = reducer(s, { type: "closed", nextRetryAt: 0 });
    expect(s.attempts).toBe(2);
    s = reducer(s, { type: "open" });
    expect(s.reconnects).toBe(1);
    expect(s.attempts).toBe(0);
  });
});

describe("format", () => {
  it("formats ages and never shows negatives", () => {
    expect(ageText(null)).toBe("---");
    expect(ageText(-50)).toBe("0 ms");
    expect(ageText(1500)).toBe("1.5 s");
  });
});
