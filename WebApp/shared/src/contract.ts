/**
 * Documented value lists and validation entry point for mdt.snapshot.v1.
 *
 * `validateSnapshot` = structural validation (Zod, rejects) + contract checks (warnings only).
 */
import type { ZodIssue } from "zod";
import { SnapshotSchema, type MotorSnapshot } from "./schema.js";

/** DATA_INTERFACE.md section 3 + LabVIEW-Design.md section 5. */
export const DOCUMENTED_STATUS_TEXTS = [
  "STOPPED - OFF",
  "RUNNING - STAR",
  "RUNNING - DELTA",
  "RUNNING - CHANGEOVER",
  "STOPPED - TRANSITION",
  "STOPPED - INVALID",
  "RUNNING - INVALID",
  "UNKNOWN - NO CURRENT DATA",
] as const;

/** DATA_INTERFACE.md section 4. */
export const DOCUMENTED_OVERLOAD_TEXTS = [
  "HEALTHY",
  "TRIPPED",
  "TRIPPED - MOTOR STILL ENERGISED",
  "TRIPPED - START WHILE TRIPPED",
  "UNKNOWN",
] as const;

/** DATA_INTERFACE.md section 5. */
export const DOCUMENTED_UNBALANCE_BASES = [
  "NEMA line-voltage unbalance",
  "Phase-voltage magnitude unbalance",
  "Unbalance unavailable",
] as const;

/** DATA_INTERFACE.md section 7: state -> state_text. */
export const LINK_STATE_TEXT: Record<string, string> = {
  "No Data": "NO DATA",
  OK: "OK",
  Stale: "STALE",
  "Node Lost": "NODE LOST",
  "Gateway Lost": "GATEWAY LOST",
};

/** DATA_INTERFACE.md section 8.1 / LabVIEW-Design.md sections 10 and 14. */
export const DOCUMENTED_ALARM_CODES: Record<string, { source: string; description: string }> = {
  "SEQ.INTERLOCK": { source: "Starter", description: "Star and delta both closed" },
  "SEQ.GAP": { source: "Starter", description: "Transitional contactor state held too long" },
  "SEQ.STAR_OVERDUE": { source: "Starter", description: "Star-to-delta changeover overdue" },
  "SEQ.EARLY": { source: "Starter", description: "Changeover too early" },
  "SEQ.ABORT": { source: "Starter", description: "Start abandoned during star" },
  "SEQ.NO_STAR": { source: "Starter", description: "Started without star stage" },
  "SEQ.REVERSE": { source: "Starter", description: "Back to star without stopping" },
  "OL.TRIP": { source: "Overload", description: "Overload relay tripped" },
  "OL.ENERGISED": { source: "Overload", description: "Motor still energised after trip" },
  "OL.START": { source: "Overload", description: "Start attempted while tripped" },
  "VOLT.Va": { source: "Voltage", description: "Channel Va alarm" },
  "VOLT.Vb": { source: "Voltage", description: "Channel Vb alarm" },
  "VOLT.Vc": { source: "Voltage", description: "Channel Vc alarm" },
  "VOLT.Vab": { source: "Voltage", description: "Channel Vab alarm" },
  "VOLT.Vbc": { source: "Voltage", description: "Channel Vbc alarm" },
  "VOLT.Vca": { source: "Voltage", description: "Channel Vca alarm" },
  "VOLT.UNB": { source: "Voltage", description: "Voltage unbalance alarm" },
  "TEMP.HIGH": { source: "Temperature", description: "Over-temperature" },
  "TEMP.SENSOR": { source: "Temperature", description: "Temperature sensor fault" },
  "COMM.NO_DATA": { source: "Link", description: "No data received yet" },
  "COMM.STALE": { source: "Link", description: "Data frame stale" },
  "COMM.NODE_LOST": { source: "Link", description: "Motor node lost" },
  "COMM.GATEWAY_LOST": { source: "Link", description: "Gateway lost" },
  "COMM.SEQ_GAP": { source: "Link", description: "Sequence gap (missed frames)" },
  "COMM.INVALID": { source: "Link", description: "Invalid packet rejected" },
  "COMM.RESTART": { source: "Link", description: "Node restart detected" },
};

export interface ValidationIssue {
  path: string;
  message: string;
}

export type ValidationResult =
  | { ok: true; snapshot: MotorSnapshot; warnings: ValidationIssue[] }
  | { ok: false; errors: ValidationIssue[] };

function zodIssues(issues: ZodIssue[]): ValidationIssue[] {
  return issues.map((i) => ({ path: i.path.join(".") || "(root)", message: i.message }));
}

/**
 * Non-fatal checks of documented values and documented invariants.
 * These never alter the snapshot; they are surfaced in /api/health and the UI diagnostics.
 */
export function contractWarnings(s: MotorSnapshot): ValidationIssue[] {
  const w: ValidationIssue[] = [];
  const doc = (list: readonly string[], v: string, path: string) => {
    if (!list.includes(v)) w.push({ path, message: `undocumented value "${v}"` });
  };
  doc(DOCUMENTED_STATUS_TEXTS, s.motor.status_text, "motor.status_text");
  doc(DOCUMENTED_OVERLOAD_TEXTS, s.overload.state_text, "overload.state_text");
  doc(DOCUMENTED_UNBALANCE_BASES, s.voltage.unbalance_basis, "voltage.unbalance_basis");
  if (LINK_STATE_TEXT[s.link.state] !== s.link.state_text) {
    w.push({
      path: "link.state_text",
      message: `state_text "${s.link.state_text}" does not match state "${s.link.state}"`,
    });
  }
  s.voltage.channels.forEach((ch, i) => {
    if (!ch.measured && ch.volts !== null) {
      w.push({
        path: `voltage.channels.${i}.volts`,
        message: `${ch.name} is not measured but volts is ${ch.volts} (contract says null); value ignored`,
      });
    }
    if (ch.sensor_fault && ch.volts !== null) {
      w.push({
        path: `voltage.channels.${i}.volts`,
        message: `${ch.name} has sensor_fault but volts is not null; value ignored`,
      });
    }
  });
  if (s.temperature.sensor_fault && s.temperature.c !== null) {
    w.push({ path: "temperature.c", message: "sensor_fault is true but c is not null; value ignored" });
  }
  s.alarms.forEach((a, i) => {
    if (!(a.code in DOCUMENTED_ALARM_CODES)) {
      w.push({ path: `alarms.${i}.code`, message: `undocumented alarm code "${a.code}"` });
    }
  });
  return w;
}

/** Parse an unknown value (already JSON-decoded) as an mdt.snapshot.v1 snapshot. */
export function validateSnapshot(input: unknown): ValidationResult {
  const parsed = SnapshotSchema.safeParse(input);
  if (!parsed.success) return { ok: false, errors: zodIssues(parsed.error.issues) };
  return { ok: true, snapshot: parsed.data, warnings: contractWarnings(parsed.data) };
}
