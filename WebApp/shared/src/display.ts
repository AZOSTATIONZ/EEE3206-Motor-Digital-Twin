/**
 * Display gating rules from DATA_INTERFACE.md section 10. These decide only WHETHER a value
 * may be shown as current; they never compute or substitute a measurement.
 */
import type { MotorSnapshot, VoltageChannel } from "./schema.js";

/** A channel value is displayable only when measured, not faulted and not null. */
export function channelDisplayVolts(ch: VoltageChannel): number | null {
  if (!ch.measured || ch.sensor_fault) return null;
  return ch.volts;
}

/** Temperature is displayable only when there is no sensor fault and c is not null. */
export function displayTemperature(s: MotorSnapshot): number | null {
  if (s.temperature.sensor_fault) return null;
  return s.temperature.c;
}

/** Format a nullable number; null is shown as an em-dash placeholder, never as 0. */
export function fmt(value: number | null | undefined, digits = 1, placeholder = "---"): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return placeholder;
  return value.toFixed(digits);
}
