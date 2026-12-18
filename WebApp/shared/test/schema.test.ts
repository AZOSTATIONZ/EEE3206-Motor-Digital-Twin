import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { validateSnapshot, channelDisplayVolts, displayTemperature, fmt, worstLevel } from "../src/index.js";

const example = JSON.parse(
  readFileSync(new URL("../fixtures/data-interface-example.json", import.meta.url), "utf8"),
);
const clone = () => structuredClone(example);

describe("mdt.snapshot.v1 schema", () => {
  it("accepts the verbatim example from DATA_INTERFACE.md section 9 with no warnings", () => {
    const r = validateSnapshot(example);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.warnings).toEqual([]);
  });

  it("rejects a wrong schema identifier", () => {
    const s = clone();
    s.schema = "mdt.snapshot.v2";
    expect(validateSnapshot(s).ok).toBe(false);
  });

  it("rejects missing top-level objects", () => {
    for (const key of ["motor", "overload", "voltage", "temperature", "link", "alarms", "time"]) {
      const s = clone();
      delete s[key];
      expect(validateSnapshot(s).ok, key).toBe(false);
    }
  });

  it("rejects unknown enum values for levels and states", () => {
    const a = clone();
    a.overall_level = "Severe";
    expect(validateSnapshot(a).ok).toBe(false);
    const b = clone();
    b.motor.starter_state = "Running";
    expect(validateSnapshot(b).ok).toBe(false);
    const c = clone();
    c.link.state = "Down";
    expect(validateSnapshot(c).ok).toBe(false);
  });

  it("requires exactly six channels in documented order and basis", () => {
    const short = clone();
    short.voltage.channels.pop();
    expect(validateSnapshot(short).ok).toBe(false);
    const swapped = clone();
    [swapped.voltage.channels[0], swapped.voltage.channels[3]] = [
      swapped.voltage.channels[3],
      swapped.voltage.channels[0],
    ];
    expect(validateSnapshot(swapped).ok).toBe(false);
  });

  it("accepts null (LabVIEW NaN) for every double field", () => {
    const s = clone();
    s.voltage.phase_average_v = null;
    s.voltage.line_average_v = null;
    s.voltage.unbalance_pct = null;
    s.voltage.unbalance_basis = "Unbalance unavailable";
    s.temperature.c = null;
    s.overload.trip_temperature_c = null;
    s.motor.last_star_duration_s = null;
    expect(validateSnapshot(s).ok).toBe(true);
  });

  it("rejects strings where numbers are expected and negative counters", () => {
    const a = clone();
    a.voltage.channels[3].volts = "395.7";
    expect(validateSnapshot(a).ok).toBe(false);
    const b = clone();
    b.link.frames_accepted = -1;
    expect(validateSnapshot(b).ok).toBe(false);
    const c = clone();
    c.link.data_age_ms = 1.5;
    expect(validateSnapshot(c).ok).toBe(false);
  });

  it("rejects a non-ISO time", () => {
    const s = clone();
    s.time = "17/12/2026 21:45";
    expect(validateSnapshot(s).ok).toBe(false);
  });

  it("warns (does not reject) on undocumented text and invariant violations", () => {
    const s = clone();
    s.motor.status_text = "SOMETHING NEW";
    s.voltage.channels[0].volts = 230; // Va unmeasured but has a value
    s.alarms.push({ code: "X.NEW", source: "X", level: "Info", message: "", active: true, latched: false, acknowledged: false });
    const r = validateSnapshot(s);
    expect(r.ok).toBe(true);
    if (r.ok) {
      const paths = r.warnings.map((w) => w.path);
      expect(paths).toContain("motor.status_text");
      expect(paths).toContain("voltage.channels.0.volts");
      expect(paths).toContain("alarms.0.code");
    }
  });
});

describe("display gating", () => {
  it("never displays an unmeasured channel, even if a value is present", () => {
    const s = clone();
    s.voltage.channels[0].volts = 230;
    expect(channelDisplayVolts(s.voltage.channels[0])).toBeNull();
    expect(channelDisplayVolts(s.voltage.channels[3])).toBe(395.7);
  });
  it("hides a faulted channel and faulted temperature", () => {
    const s = clone();
    s.voltage.channels[3].sensor_fault = true;
    expect(channelDisplayVolts(s.voltage.channels[3])).toBeNull();
    s.temperature.sensor_fault = true;
    expect(displayTemperature(s)).toBeNull();
  });
  it("formats null as a placeholder, never 0", () => {
    expect(fmt(null)).toBe("---");
    expect(fmt(0)).toBe("0.0");
    expect(fmt(395.71, 1)).toBe("395.7");
  });
  it("orders levels", () => {
    expect(worstLevel(["Normal", "Warning", "Info"])).toBe("Warning");
    expect(worstLevel([])).toBe("Normal");
  });
});
