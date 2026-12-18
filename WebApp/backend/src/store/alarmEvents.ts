/**
 * Alarm event derivation by comparing two consecutive alarm lists.
 *
 * Mirrors the rules of MDT Alarm History.vi (Documentation/LabVIEW-Design.md section 18) so the
 * web event log reads the same way as the LabVIEW Alarm History tab. LabVIEW does not export
 * its history in mdt.snapshot.v1, so the backend observes changes between the snapshots it
 * receives. Changes that start and end between two received snapshots cannot be observed.
 */
import { levelRank, type Alarm, type AlarmEventKind } from "@mdt/shared";

export interface DerivedEvent {
  event: AlarmEventKind;
  alarm: Alarm;
}

export function diffAlarms(previous: Alarm[], current: Alarm[]): DerivedEvent[] {
  const out: DerivedEvent[] = [];
  const prevByCode = new Map(previous.map((a) => [a.code, a]));
  for (const a of current) {
    const p = prevByCode.get(a.code);
    if (!p) out.push({ event: "Raised", alarm: a });
    else if (levelRank(a.level) > levelRank(p.level)) out.push({ event: "Escalated", alarm: a });
    else if (p.active && !a.active) out.push({ event: "Cleared", alarm: a });
    else if (!p.active && a.active) out.push({ event: "Raised", alarm: a });
    else if (a.acknowledged && !p.acknowledged) out.push({ event: "Acknowledged", alarm: a });
  }
  const currentCodes = new Set(current.map((a) => a.code));
  for (const p of previous) if (!currentCodes.has(p.code)) out.push({ event: "Removed", alarm: p });
  return out;
}
