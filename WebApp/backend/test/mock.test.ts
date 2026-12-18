import { describe, it, expect } from "vitest";
import { validateSnapshot, type MotorSnapshot } from "@mdt/shared";
import { MockGenerator, SCENARIOS } from "../src/mock/generator.js";
import { fakeClock } from "./helpers.js";

function run(scenario: string, seconds: number, arrangement?: "Line to Line" | "Phase to Neutral" | "Both") {
  const clock = fakeClock();
  const gen = new MockGenerator(scenario, arrangement, clock.now);
  const out: (MotorSnapshot | null)[] = [];
  for (let i = 0; i <= seconds; i++) {
    out.push(gen.tick());
    clock.advance(1000);
  }
  return out;
}

describe("mock generator", () => {
  for (const name of Object.keys(SCENARIOS)) {
    if (name === "feed-pause") continue;
    it(`scenario "${name}" produces only valid mdt.snapshot.v1 with no contract warnings`, () => {
      for (const s of run(name, 40)) {
        const r = validateSnapshot(s);
        expect(r.ok).toBe(true);
        if (r.ok) expect(r.warnings).toEqual([]);
      }
    });
  }

  it("never reports Va/Vb/Vc as measured in the default Line to Line arrangement", () => {
    for (const s of run("demo", 80)) {
      s!.voltage.channels.slice(0, 3).forEach((ch) => {
        expect(ch.measured).toBe(false);
        expect(ch.volts).toBeNull();
      });
      expect(s!.voltage.phase_average_estimated).toBe(true);
    }
  });

  it("supports the other documented arrangements", () => {
    const pn = run("running", 2, "Phase to Neutral").at(-1)!;
    expect(pn.voltage.channels.map((c) => c.measured)).toEqual([true, true, true, false, false, false]);
    expect(pn.voltage.unbalance_basis).toBe("Phase-voltage magnitude unbalance");
    const both = run("running", 2, "Both").at(-1)!;
    expect(both.voltage.channels.every((c) => c.measured)).toBe(true);
  });

  it("demo passes through STAR, CHANGEOVER and DELTA and records the star duration", () => {
    const texts = run("demo", 30).map((s) => s!.motor.status_text);
    expect(texts).toContain("STOPPED - OFF");
    expect(texts).toContain("RUNNING - STAR");
    expect(texts).toContain("RUNNING - CHANGEOVER");
    expect(texts).toContain("RUNNING - DELTA");
    expect(run("demo", 30).at(-1)!.motor.last_star_duration_s).toBeCloseTo(8, 0);
  });

  it("overload trip raises a latched OL.TRIP alarm and stops the motor", () => {
    const last = run("overload-trip", 8).at(-1)!;
    expect(last.overload.tripped).toBe(true);
    expect(last.overload.trip_starter_state).toBe("Delta");
    expect(last.motor.run_status).toBe("Stopped");
    const ol = last.alarms.find((a) => a.code === "OL.TRIP")!;
    expect(ol.latched).toBe(true);
    expect(last.overall_level).toBe("Alarm");
  });

  it("high temperature escalates TEMP.HIGH from Warning to Alarm", () => {
    const levels = run("high-temperature", 30).map((s) => s!.alarms.find((a) => a.code === "TEMP.HIGH")?.level);
    expect(levels).toContain("Warning");
    expect(levels.at(-1)).toBe("Alarm");
  });

  it("node loss: STALE then NODE LOST with no current values and UNKNOWN motor state", () => {
    const snaps = run("node-lost", 30);
    const states = snaps.map((s) => s!.link.state);
    expect(states).toContain("Stale");
    expect(states.at(-1)).toBe("Node Lost");
    const last = snaps.at(-1)!;
    expect(last.motor.data_fresh).toBe(false);
    expect(last.motor.status_text).toBe("UNKNOWN - NO CURRENT DATA");
    expect(last.voltage.channels.every((c) => c.volts === null)).toBe(true);
    expect(last.temperature.c).toBeNull();
    expect(last.alarms.map((a) => a.code)).toContain("COMM.NODE_LOST");
  });

  it("gateway loss reaches GATEWAY LOST", () => {
    expect(run("gateway-lost", 25).at(-1)!.link.state).toBe("Gateway Lost");
  });

  it("feed-pause emits nothing", () => {
    expect(run("feed-pause", 3).every((s) => s === null)).toBe(true);
  });

  it("rejects unknown scenarios", () => {
    expect(() => new MockGenerator("nope")).toThrow();
  });
});
