/** Snapshot -> trend point. Copies fields only, applying the display gating rules. Used by
 *  the backend history buffer and by the browser for live points, so both agree exactly. */
import { channelDisplayVolts, displayTemperature } from "./display.js";
import type { HistoryPoint, TelemetryEnvelope } from "./protocol.js";

export function toHistoryPoint(env: TelemetryEnvelope): HistoryPoint {
  const s = env.snapshot;
  const fresh = s.motor.data_fresh;
  const v = s.voltage.channels.map((ch) => (fresh ? channelDisplayVolts(ch) : null));
  return {
    seq: env.meta.seq,
    received_at: env.meta.received_at,
    time: s.time,
    source: env.meta.source,
    overall_level: s.overall_level,
    data_fresh: fresh,
    link_state: s.link.state,
    run_status: s.motor.run_status,
    starter_state: s.motor.starter_state,
    volts: [v[0] ?? null, v[1] ?? null, v[2] ?? null, v[3] ?? null, v[4] ?? null, v[5] ?? null],
    temperature_c: fresh ? displayTemperature(s) : null,
    line_average_v: fresh ? s.voltage.line_average_v : null,
    phase_average_v: fresh ? s.voltage.phase_average_v : null,
    unbalance_pct: fresh ? s.voltage.unbalance_pct : null,
  };
}
