import { describe, it, expect } from "vitest";
import { diffAlarms } from "../src/store/alarmEvents.js";
import type { Alarm } from "@mdt/shared";

const a = (code: string, over: Partial<Alarm> = {}): Alarm => ({
  code, source: "X", level: "Warning", message: code, active: true, latched: false, acknowledged: false, ...over,
});

describe("diffAlarms (LabVIEW-Design.md section 18 rules)", () => {
  it("reports nothing for identical lists", () => {
    expect(diffAlarms([a("A")], [a("A")])).toEqual([]);
  });
  it("escalation takes priority over clear", () => {
    expect(diffAlarms([a("A")], [a("A", { level: "Alarm", active: false })]).map((e) => e.event)).toEqual(["Escalated"]);
  });
  it("re-activation is a Raised event", () => {
    expect(diffAlarms([a("A", { active: false })], [a("A")]).map((e) => e.event)).toEqual(["Raised"]);
  });
  it("orders current-list events before Removed events", () => {
    expect(diffAlarms([a("A")], [a("B")]).map((e) => `${e.event}:${e.alarm.code}`)).toEqual(["Raised:B", "Removed:A"]);
  });
});
