import { readFileSync } from "node:fs";
import type { MotorSnapshot } from "@mdt/shared";

const example: MotorSnapshot = JSON.parse(
  readFileSync(new URL("../../shared/fixtures/data-interface-example.json", import.meta.url), "utf8"),
);

/** The verbatim DATA_INTERFACE.md example with an optional new time and overrides. */
export function sample(time?: string, mutate?: (s: MotorSnapshot) => void): MotorSnapshot {
  const s = structuredClone(example);
  if (time) s.time = time;
  mutate?.(s);
  return s;
}

export function fakeClock(start = Date.parse("2026-12-18T10:00:00.000Z")) {
  let t = start;
  return {
    now: () => t,
    advance: (ms: number) => {
      t += ms;
    },
    iso: () => new Date(t).toISOString(),
  };
}
