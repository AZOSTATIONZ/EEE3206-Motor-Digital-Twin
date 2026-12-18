/**
 * TelemetryStore: the single place where snapshots are accepted.
 *
 * Responsibilities
 *  - validate every candidate snapshot against mdt.snapshot.v1 (shared Zod schema)
 *  - source arbitration: live LabVIEW data always wins over mock data, and the two are never
 *    mixed in the latest value, the history or the event log
 *  - ignore repeats (same LabVIEW `time`), so an unchanged snapshot file cannot keep a dead
 *    feed looking alive
 *  - keep the latest snapshot, a trend ring buffer and an alarm event log
 *  - judge feed health (waiting / live / stale / lost) on the backend's own clock
 *
 * It emits: "snapshot" (TelemetryEnvelope), "events" (AlarmEvent[]), "feed" (FeedStatus, on
 * state change), "reset" (reason) and "live-takeover" (mock stopped because LabVIEW arrived).
 */
import { EventEmitter } from "node:events";
import {
  channelDisplayVolts,
  displayTemperature,
  validateSnapshot,
  type AlarmEvent,
  type DataSource,
  type FeedState,
  type FeedStatus,
  type HistoryPoint,
  type LabviewInput,
  type MotorSnapshot,
  type TelemetryEnvelope,
  type Transport,
  type ValidationIssue,
} from "@mdt/shared";
import { RingBuffer } from "./ringBuffer.js";
import { diffAlarms } from "./alarmEvents.js";

export interface StoreOptions {
  mode: "live" | "mock";
  labviewInput: LabviewInput;
  feedStaleMs: number;
  feedLostMs: number;
  historyCapacity: number;
  eventsCapacity: number;
  now?: () => number;
}

export type IngestResult =
  | { status: "accepted"; seq: number; warnings: ValidationIssue[] }
  | { status: "duplicate" }
  | { status: "rejected"; errors: ValidationIssue[] }
  | { status: "refused"; reason: string };

export class TelemetryStore extends EventEmitter {
  private readonly now: () => number;
  private latest: TelemetryEnvelope | null = null;
  private lastReceivedMs: number | null = null;
  private seq = 0;
  private eventId = 0;
  private liveSeen = false;
  private mockActive: boolean;
  private lastFeedState: FeedState = "waiting";
  readonly history: RingBuffer<HistoryPoint>;
  readonly events: RingBuffer<AlarmEvent>;
  readonly counters = { accepted: 0, rejected: 0, rejected_mock_while_live: 0, duplicates: 0 };
  lastRejection: { at: string; transport: Transport; errors: ValidationIssue[] } | null = null;

  constructor(readonly opts: StoreOptions) {
    super();
    this.now = opts.now ?? Date.now;
    this.history = new RingBuffer(opts.historyCapacity);
    this.events = new RingBuffer(opts.eventsCapacity);
    this.mockActive = opts.mode === "mock";
  }

  get latestEnvelope(): TelemetryEnvelope | null {
    return this.latest;
  }

  get isMockActive(): boolean {
    return this.mockActive;
  }

  /** Accept a candidate snapshot (already JSON-decoded) from a transport. */
  ingest(raw: unknown, source: DataSource, transport: Transport): IngestResult {
    if (source === "mock" && !this.mockActive) {
      this.counters.rejected_mock_while_live++;
      return { status: "refused", reason: "mock data is disabled (live mode or live LabVIEW data has been received)" };
    }

    const result = validateSnapshot(raw);
    if (!result.ok) {
      this.counters.rejected++;
      this.lastRejection = { at: new Date(this.now()).toISOString(), transport, errors: result.errors };
      return { status: "rejected", errors: result.errors };
    }
    const snapshot = result.snapshot;

    if (source === "labview" && !this.liveSeen) {
      this.liveSeen = true;
      if (this.mockActive || this.latest?.meta.source === "mock") {
        this.mockActive = false;
        this.clearAll("live LabVIEW telemetry received: mock generator stopped and mock history cleared");
        this.emit("live-takeover");
      }
    }

    // Repeat of the snapshot we already hold (e.g. unchanged file, or a resend).
    if (
      this.latest &&
      this.latest.meta.source === source &&
      this.latest.snapshot.time === snapshot.time
    ) {
      this.counters.duplicates++;
      return { status: "duplicate" };
    }

    const nowMs = this.now();
    const previous = this.latest?.meta.source === source ? this.latest.snapshot : null;
    const envelope: TelemetryEnvelope = {
      snapshot,
      meta: {
        seq: ++this.seq,
        source,
        transport,
        labview_input: source === "labview" ? this.opts.labviewInput : null,
        received_at: new Date(nowMs).toISOString(),
        warnings: result.warnings,
      },
    };
    this.latest = envelope;
    this.lastReceivedMs = nowMs;
    this.counters.accepted++;
    this.history.push(toHistoryPoint(envelope));

    const derived = diffAlarms(previous?.alarms ?? [], snapshot.alarms).map<AlarmEvent>((d) => ({
      id: ++this.eventId,
      received_at: envelope.meta.received_at,
      labview_time: snapshot.time,
      event: d.event,
      code: d.alarm.code,
      source: d.alarm.source,
      level: d.alarm.level,
      message: d.alarm.message,
      origin: source,
    }));
    for (const e of derived) this.events.push(e);

    this.emit("snapshot", envelope);
    if (derived.length) this.emit("events", derived);
    this.checkFeed();
    return { status: "accepted", seq: envelope.meta.seq, warnings: result.warnings };
  }

  /** Record a rejection that happened before validation (e.g. unparseable JSON). */
  recordRejection(transport: Transport, errors: ValidationIssue[]): void {
    this.counters.rejected++;
    this.lastRejection = { at: new Date(this.now()).toISOString(), transport, errors };
  }

  private clearAll(reason: string): void {
    this.latest = null;
    this.lastReceivedMs = null;
    this.history.clear();
    this.events.clear();
    this.emit("reset", reason);
  }

  feedStatus(): FeedStatus {
    const nowMs = this.now();
    const age = this.lastReceivedMs === null ? null : Math.max(0, nowMs - this.lastReceivedMs);
    let state: FeedState;
    if (age === null) state = "waiting";
    else if (age > this.opts.feedLostMs) state = "lost";
    else if (age > this.opts.feedStaleMs) state = "stale";
    else state = "live";
    return {
      state,
      mode: this.opts.mode,
      mock_active: this.mockActive,
      source: this.latest?.meta.source ?? null,
      transport: this.latest?.meta.transport ?? null,
      labview_input: this.opts.labviewInput,
      last_received_at: this.latest?.meta.received_at ?? null,
      age_ms: age,
      stale_after_ms: this.opts.feedStaleMs,
      lost_after_ms: this.opts.feedLostMs,
      server_time: new Date(nowMs).toISOString(),
    };
  }

  /** Re-evaluate feed health; emits "feed" when the state changes. Returns the status. */
  checkFeed(): FeedStatus {
    const status = this.feedStatus();
    if (status.state !== this.lastFeedState) {
      this.lastFeedState = status.state;
      this.emit("feed", status);
    }
    return status;
  }

  historySince(opts: { sinceMs?: number; maxPoints?: number }): HistoryPoint[] {
    let pts = this.history.toArray();
    if (opts.sinceMs !== undefined) {
      const since = opts.sinceMs;
      pts = pts.filter((p) => Date.parse(p.received_at) >= since);
    }
    if (opts.maxPoints && pts.length > opts.maxPoints) {
      const stride = pts.length / opts.maxPoints;
      const sampled: HistoryPoint[] = [];
      for (let i = 0; i < opts.maxPoints; i++) sampled.push(pts[Math.floor(i * stride)]!);
      sampled[sampled.length - 1] = pts[pts.length - 1]!; // always include the newest point
      pts = sampled;
    }
    return pts;
  }
}

/** Copy (never compute) the trend fields of a snapshot, applying the display gating rules. */
export function toHistoryPoint(env: TelemetryEnvelope): HistoryPoint {
  const s: MotorSnapshot = env.snapshot;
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
