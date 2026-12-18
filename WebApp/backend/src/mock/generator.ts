/**
 * MOCK telemetry generator - for developing and testing the web application without LabVIEW.
 *
 * IMPORTANT
 *  - Everything produced here is SIMULATED by the web backend and tagged source = "mock".
 *  - It is a scripted scenario player, NOT a re-implementation of the LabVIEW processing chain.
 *    Levels and alarms are chosen per scenario so that every documented state of
 *    mdt.snapshot.v1 can be exercised in the UI. They use the documented PLACEHOLDER thresholds
 *    (LabVIEW-Design.md section 2) only to look plausible; they are not authoritative.
 *  - The store refuses mock snapshots as soon as live LabVIEW data has been received.
 *
 * Output always conforms to mdt.snapshot.v1 (verified by tests through the shared schema).
 */
import {
  LINK_STATE_TEXT,
  SCHEMA_ID,
  worstLevel,
  type Alarm,
  type Arrangement,
  type Level,
  type LinkState,
  type MotorSnapshot,
  type StarterState,
  type VoltageChannel,
} from "@mdt/shared";

type Contactors = "off" | "star" | "changeover" | "delta" | "invalid";
type Supply = "normal" | "under" | "unbalance" | "phase-loss";
type LinkMode = "ok" | "node-silent" | "gateway-silent";

interface Phase {
  contactors: Contactors;
  supply: Supply;
  tempTarget: number;
  tempRate: number; // degC per second
  tempFault?: boolean;
  overload?: boolean;
  link: LinkMode;
  pause?: boolean;
}

interface ScenarioDef {
  description: string;
  /** Phase at `t` seconds since the scenario started. */
  phase(t: number): Phase;
}

const RUN = (over: Partial<Phase> = {}): Phase => ({
  contactors: "delta",
  supply: "normal",
  tempTarget: 60,
  tempRate: 0.5,
  link: "ok",
  ...over,
});

export const SCENARIOS: Record<string, ScenarioDef> = {
  demo: {
    description: "Repeating cycle: stopped 8 s, STAR 8 s, changeover, DELTA ~43 s, stopped",
    phase(t) {
      const c = t % 70;
      if (c < 8) return RUN({ contactors: "off", tempTarget: 25 });
      if (c < 16) return RUN({ contactors: "star" });
      if (c < 17) return RUN({ contactors: "changeover" });
      if (c < 60) return RUN({ contactors: "delta" });
      return RUN({ contactors: "off", tempTarget: 25 });
    },
  },
  stopped: { description: "Motor stopped, supply healthy", phase: () => RUN({ contactors: "off", tempTarget: 25 }) },
  running: { description: "Motor running in DELTA, all healthy", phase: () => RUN() },
  "overload-trip": {
    description: "Running in DELTA, overload relay trips after 5 s; motor stops (OL.TRIP latched)",
    phase: (t) => (t < 5 ? RUN() : RUN({ contactors: "off", overload: true, tempTarget: 25 })),
  },
  "high-temperature": {
    description: "Running, temperature ramps to 95 C (TEMP.HIGH Warning at 70 C, Alarm at 85 C)",
    phase: () => RUN({ tempTarget: 95, tempRate: 2 }),
  },
  "temp-sensor-fault": {
    description: "Running, temperature sensor faulted (c = null, TEMP.SENSOR)",
    phase: () => RUN({ tempFault: true }),
  },
  "phase-loss": {
    description: "Running, phase C lost (line-to-line: Vbc and Vca Critical)",
    phase: () => RUN({ supply: "phase-loss" }),
  },
  undervoltage: { description: "Running on an undervoltage supply (~11% low)", phase: () => RUN({ supply: "under" }) },
  unbalance: { description: "Running with ~3.8% supply unbalance (VOLT.UNB Warning)", phase: () => RUN({ supply: "unbalance" }) },
  interlock: {
    description: "Star and delta both closed without main (STOPPED - INVALID, SEQ.INTERLOCK Critical)",
    phase: () => RUN({ contactors: "invalid", tempTarget: 25 }),
  },
  "node-lost": {
    description: "Running, then the motor node goes silent after 4 s (STALE, then NODE LOST)",
    phase: (t) => RUN({ link: t < 4 ? "ok" : "node-silent" }),
  },
  "gateway-lost": {
    description: "Running, then the gateway goes silent after 4 s (STALE, then GATEWAY LOST)",
    phase: (t) => RUN({ link: t < 4 ? "ok" : "gateway-silent" }),
  },
  "feed-pause": {
    description: "The mock FEED stops sending snapshots (tests backend stale/lost feed handling)",
    phase: () => RUN({ pause: true }),
  },
};

// Placeholder values (LabVIEW-Design.md section 2) - used only to make mock data plausible.
const RATED_LINE = 400;
const RATED_PHASE = 230;
const FRAME_PERIOD_MS = 2000;
const STALE_MS = 3 * FRAME_PERIOD_MS;
const LOST_MS = 10 * FRAME_PERIOD_MS;
const HEARTBEAT_TIMEOUT_MS = 15000;
const AMBIENT = 25;
const AUTO_ACK_AFTER_MS = 10000;

interface Condition {
  code: string;
  source: string;
  level: Level;
  message: string;
}

interface MockAlarm extends Alarm {
  inactiveSince: number | null;
}

export class MockGenerator {
  private scenario: string;
  private scenarioStart = 0;
  private lastTick: number | null = null;
  private temperature = AMBIENT;
  private seed = 12345;
  private frames = 0;
  private heartbeats = 0;
  private lastFrameAt = 0;
  private lastGatewayAt = 0;
  private lastContactors: Contactors = "off";
  private starSince: number | null = null;
  private lastStarDuration = 0;
  private tripStarter: StarterState = "Unknown";
  private tripTemperature = 0;
  private alarms: MockAlarm[] = [];
  private timer: NodeJS.Timeout | null = null;

  constructor(
    scenario = "demo",
    private readonly arrangement: Arrangement = "Line to Line",
    private readonly now: () => number = Date.now,
  ) {
    if (!(scenario in SCENARIOS)) throw new Error(`unknown mock scenario "${scenario}"`);
    this.scenario = scenario;
    this.reset(this.now());
  }

  get scenarioName(): string {
    return this.scenario;
  }

  static list(): { name: string; description: string }[] {
    return Object.entries(SCENARIOS).map(([name, s]) => ({ name, description: s.description }));
  }

  setScenario(name: string): void {
    if (!(name in SCENARIOS)) throw new Error(`unknown mock scenario "${name}"`);
    this.scenario = name;
    this.scenarioStart = this.now();
    // Link counters/timers restart so link scenarios begin from a healthy state.
    this.lastFrameAt = this.scenarioStart;
    this.lastGatewayAt = this.scenarioStart;
  }

  private reset(t: number): void {
    this.scenarioStart = t;
    this.lastFrameAt = t;
    this.lastGatewayAt = t;
  }

  start(intervalMs: number, emit: (s: MotorSnapshot) => void): void {
    if (this.timer) return;
    const run = () => {
      const s = this.tick();
      if (s) emit(s);
    };
    run();
    this.timer = setInterval(run, intervalMs);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  get running(): boolean {
    return this.timer !== null;
  }

  private rand(): number {
    this.seed = (this.seed * 1103515245 + 12345) % 2147483648;
    return this.seed / 2147483648;
  }

  /** Advance to `now()` and return the next snapshot, or null when the scenario pauses the feed. */
  tick(): MotorSnapshot | null {
    const t = this.now();
    const dt = this.lastTick === null ? 0 : Math.max(0, (t - this.lastTick) / 1000);
    this.lastTick = t;
    const phase = SCENARIOS[this.scenario]!.phase((t - this.scenarioStart) / 1000);

    // --- plant model (mock only) -------------------------------------------------------
    const running = phase.contactors !== "off" && phase.contactors !== "invalid";
    const target = running ? phase.tempTarget : AMBIENT;
    const step = phase.tempRate * dt;
    this.temperature += Math.max(-step, Math.min(step, target - this.temperature));

    if (phase.contactors === "star" && this.lastContactors !== "star") this.starSince = t;
    if (phase.contactors !== "star" && this.lastContactors === "star" && this.starSince !== null) {
      this.lastStarDuration = Math.round((t - this.starSince) / 100) / 10;
      this.starSince = null;
    }
    if (phase.overload && this.tripStarter === "Unknown") {
      this.tripStarter = starterOf(this.lastContactors);
      this.tripTemperature = round1(this.temperature);
    }
    if (!phase.overload) {
      this.tripStarter = "Unknown";
      this.tripTemperature = 0;
    }
    this.lastContactors = phase.contactors;

    // --- link model (mock only) --------------------------------------------------------
    if (phase.link !== "gateway-silent") this.lastGatewayAt = t;
    if (phase.link === "ok") {
      while (t - this.lastFrameAt >= FRAME_PERIOD_MS) {
        this.lastFrameAt += FRAME_PERIOD_MS;
        this.frames++;
      }
    } else if (phase.link === "node-silent") {
      if (Math.floor(t / 5000) !== Math.floor((t - dt * 1000) / 5000)) this.heartbeats++;
    }
    const dataAge = Math.max(0, t - this.lastFrameAt);
    const gatewayAge = phase.link === "ok" ? dataAge : Math.max(0, t - this.lastGatewayAt);
    let linkState: LinkState = "OK";
    if (gatewayAge > HEARTBEAT_TIMEOUT_MS) linkState = "Gateway Lost";
    else if (dataAge > LOST_MS) linkState = "Node Lost";
    else if (dataAge > STALE_MS) linkState = "Stale";
    const fresh = linkState === "OK";

    if (phase.pause) return null;
    return this.build(t, phase, fresh, linkState, dataAge, gatewayAge);
  }

  private build(
    t: number,
    phase: Phase,
    fresh: boolean,
    linkState: LinkState,
    dataAge: number,
    gatewayAge: number,
  ): MotorSnapshot {
    const conds: Condition[] = [];

    // Link
    const linkLevel: Level =
      linkState === "OK" ? "Normal" : linkState === "Stale" ? "Warning" : "Alarm";
    const linkMessage =
      linkState === "Stale"
        ? "No data frame within the stale limit"
        : linkState === "Node Lost"
          ? "Motor node lost: no data frame within the lost limit"
          : linkState === "Gateway Lost"
            ? "Gateway lost: no serial traffic within the heartbeat timeout"
            : "";
    if (linkState === "Stale") conds.push({ code: "COMM.STALE", source: "Link", level: "Warning", message: linkMessage });
    if (linkState === "Node Lost") conds.push({ code: "COMM.NODE_LOST", source: "Link", level: "Alarm", message: linkMessage });
    if (linkState === "Gateway Lost") conds.push({ code: "COMM.GATEWAY_LOST", source: "Link", level: "Alarm", message: linkMessage });

    // Starter
    let starter = decode(phase.contactors);
    if (!fresh) {
      starter = { state: "Unknown", run: "Unknown", text: "UNKNOWN - NO CURRENT DATA", level: "Normal", message: "" };
    }
    if (fresh && phase.contactors === "invalid") {
      conds.push({ code: "SEQ.INTERLOCK", source: "Starter", level: "Critical", message: starter.message });
    }

    // Overload
    const tripped = fresh && !!phase.overload;
    const overload = {
      tripped,
      state_text: !fresh ? "UNKNOWN" : tripped ? "TRIPPED" : "HEALTHY",
      level: (tripped ? "Alarm" : "Normal") as Level,
      trip_starter_state: this.tripStarter,
      trip_temperature_c: this.tripTemperature,
    };
    if (tripped) conds.push({ code: "OL.TRIP", source: "Overload", level: "Alarm", message: "Overload relay tripped" });

    // Voltage
    const lineV = this.supplyLineVolts(phase.supply);
    const measuresPhase = this.arrangement !== "Line to Line";
    const measuresLine = this.arrangement !== "Phase to Neutral";
    const phaseV = lineV.map((v) => round1(v / Math.sqrt(3) + (this.rand() - 0.5)));
    const channels: VoltageChannel[] = [];
    const names = ["Va", "Vb", "Vc", "Vab", "Vbc", "Vca"] as const;
    names.forEach((name, i) => {
      const isPhase = i < 3;
      const measured = isPhase ? measuresPhase : measuresLine;
      const raw = isPhase ? phaseV[i]! : lineV[i - 3]!;
      const rated = isPhase ? RATED_PHASE : RATED_LINE;
      const dev = Math.abs(raw - rated) / rated;
      const phaseLoss = measured && raw < 0.5 * rated;
      const level: Level = !measured ? "Normal" : phaseLoss ? "Critical" : dev > 0.1 ? "Alarm" : dev > 0.05 ? "Warning" : "Normal";
      channels.push({
        name,
        basis: isPhase ? "phase-to-neutral" : "line-to-line",
        volts: measured && fresh ? raw : null,
        measured,
        sensor_fault: false,
        phase_loss: phaseLoss,
        level,
      });
      if (measured && level !== "Normal") {
        conds.push({
          code: `VOLT.${name}`,
          source: "Voltage",
          level,
          message: phaseLoss ? `${name} phase loss` : `${name} ${raw < rated ? "under" : "over"}voltage`,
        });
      }
    });
    const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    const measuredLine = measuresLine ? lineV : null;
    const measuredPhase = measuresPhase ? phaseV : null;
    const lineAvg = measuredLine ? avg(measuredLine) : avg(measuredPhase!) * Math.sqrt(3);
    const phaseAvg = measuredPhase ? avg(measuredPhase) : avg(measuredLine!) / Math.sqrt(3);
    const unbalanceSet = measuredLine ?? measuredPhase!;
    const phaseLossAny = channels.some((c) => c.phase_loss);
    const unbAvg = avg(unbalanceSet);
    const unbalance = phaseLossAny ? null : round1((Math.max(...unbalanceSet.map((v) => Math.abs(v - unbAvg))) / unbAvg) * 100);
    const unbLevel: Level = unbalance === null ? "Normal" : unbalance >= 5 ? "Alarm" : unbalance >= 2 ? "Warning" : "Normal";
    if (unbLevel !== "Normal") conds.push({ code: "VOLT.UNB", source: "Voltage", level: unbLevel, message: `Voltage unbalance ${unbalance}%` });
    const voltageLevel = worstLevel([...channels.map((c) => c.level), unbLevel]);

    // Temperature
    const tempFault = !!phase.tempFault;
    const temp = round1(this.temperature + (this.rand() - 0.5) * 0.2);
    const tempLevel: Level = tempFault ? "Alarm" : temp >= 85 ? "Alarm" : temp >= 70 ? "Warning" : "Normal";
    const tempMessage = tempFault
      ? "Temperature sensor fault (reading outside -20 to 200 C)"
      : tempLevel !== "Normal"
        ? `Motor temperature high (${temp} C)`
        : "";
    if (tempFault) conds.push({ code: "TEMP.SENSOR", source: "Temperature", level: "Alarm", message: tempMessage });
    else if (tempLevel !== "Normal") conds.push({ code: "TEMP.HIGH", source: "Temperature", level: tempLevel, message: tempMessage });

    // Alarms are held (not re-evaluated) while data is not fresh, like the LabVIEW monitor.
    const alarmConds = fresh ? conds : conds.filter((c) => c.source === "Link");
    const alarms = this.updateAlarms(alarmConds, t, !fresh);

    const overall = worstLevel([
      starter.level,
      overload.level,
      fresh ? voltageLevel : "Normal",
      fresh ? tempLevel : "Normal",
      linkLevel,
      ...alarms.map((a) => a.level),
    ]);

    return {
      schema: SCHEMA_ID,
      time: new Date(t).toISOString(),
      overall_level: overall,
      motor: {
        data_fresh: fresh,
        status_text: starter.text,
        starter_state: starter.state,
        run_status: starter.run,
        starter_level: starter.level,
        starter_message: starter.message,
        last_star_duration_s: this.lastStarDuration,
      },
      overload,
      voltage: {
        arrangement: this.arrangement,
        channels,
        phase_average_v: fresh ? round1(phaseAvg) : null,
        phase_average_estimated: !measuresPhase,
        line_average_v: fresh ? round1(lineAvg) : null,
        line_average_estimated: !measuresLine,
        unbalance_pct: fresh ? unbalance : null,
        unbalance_basis:
          unbalance === null || !fresh
            ? "Unbalance unavailable"
            : measuresLine
              ? "NEMA line-voltage unbalance"
              : "Phase-voltage magnitude unbalance",
        unbalance_level: fresh ? unbLevel : "Normal",
        level: fresh ? voltageLevel : "Normal",
      },
      temperature: {
        c: fresh && !tempFault ? temp : null,
        sensor_fault: tempFault,
        level: fresh ? tempLevel : "Normal",
        message: fresh ? tempMessage : "",
      },
      link: {
        state: linkState,
        state_text: LINK_STATE_TEXT[linkState]!,
        level: linkLevel,
        message: linkMessage,
        data_age_ms: Math.round(dataAge),
        gateway_age_ms: Math.round(gatewayAge),
        frames_accepted: this.frames,
        heartbeats: this.heartbeats,
        duplicates: 0,
        invalid_packets: 0,
        missed_frames: 0,
        restarts: 0,
      },
      alarms: alarms.map(({ inactiveSince: _ignored, ...a }) => a),
    };
  }

  private supplyLineVolts(supply: Supply): [number, number, number] {
    const n = () => (this.rand() - 0.5) * 3;
    switch (supply) {
      case "under":
        return [round1(355 + n()), round1(356 + n()), round1(354 + n())];
      case "unbalance":
        return [round1(400 + n()), round1(385 + n()), round1(415 + n())];
      case "phase-loss":
        return [round1(398 + n()), round1(118 + n()), round1(121 + n())];
      default:
        return [round1(396 + n()), round1(397 + n()), round1(399 + n())];
    }
  }

  /** Simplified alarm list: raise / escalate / clear / latch, plus a simulated operator
   *  acknowledgement (at the LabVIEW panel) 10 s after a latched alarm clears. */
  private updateAlarms(conds: Condition[], t: number, holdMotor: boolean): MockAlarm[] {
    const byCode = new Map(conds.map((c) => [c.code, c]));
    for (const a of this.alarms) {
      const c = byCode.get(a.code);
      if (c) {
        if (rank(c.level) > rank(a.level)) {
          a.level = c.level;
          a.acknowledged = false;
        }
        a.message = c.message;
        a.active = true;
        a.latched = a.latched || rank(c.level) >= rank("Alarm");
        a.inactiveSince = null;
        byCode.delete(a.code);
      } else if (!(holdMotor && a.source !== "Link")) {
        if (a.active) a.inactiveSince = t;
        a.active = false;
        if (a.latched && !a.acknowledged && a.inactiveSince !== null && t - a.inactiveSince >= AUTO_ACK_AFTER_MS) {
          a.acknowledged = true;
        }
      }
    }
    this.alarms = this.alarms.filter((a) => a.active || (a.latched && !a.acknowledged) || a.inactiveSince === t);
    for (const c of byCode.values()) {
      this.alarms.push({
        ...c,
        active: true,
        latched: rank(c.level) >= rank("Alarm"),
        acknowledged: false,
        inactiveSince: null,
      });
    }
    // LabVIEW order: link alarms first, then motor alarms.
    return [...this.alarms.filter((a) => a.source === "Link"), ...this.alarms.filter((a) => a.source !== "Link")];
  }
}

const LEVEL_ORDER: Level[] = ["Normal", "Info", "Warning", "Alarm", "Critical"];
const rank = (l: Level) => LEVEL_ORDER.indexOf(l);
const round1 = (v: number) => Math.round(v * 10) / 10;

function starterOf(c: Contactors): StarterState {
  return c === "off" ? "Off" : c === "star" ? "Star" : c === "delta" ? "Delta" : c === "changeover" ? "Transition" : "Invalid";
}

/** Display text per LabVIEW-Design.md section 5 (decoder table). */
function decode(c: Contactors): { state: StarterState; run: "Stopped" | "Running" | "Unknown"; text: string; level: Level; message: string } {
  switch (c) {
    case "star":
      return { state: "Star", run: "Running", text: "RUNNING - STAR", level: "Normal", message: "" };
    case "delta":
      return { state: "Delta", run: "Running", text: "RUNNING - DELTA", level: "Normal", message: "" };
    case "changeover":
      return {
        state: "Transition",
        run: "Running",
        text: "RUNNING - CHANGEOVER",
        level: "Normal",
        message: "Main closed without star or delta (changeover gap)",
      };
    case "invalid":
      return {
        state: "Invalid",
        run: "Stopped",
        text: "STOPPED - INVALID",
        level: "Critical",
        message: "Star and delta both closed: interlock failure, short-circuit risk",
      };
    default:
      return { state: "Off", run: "Stopped", text: "STOPPED - OFF", level: "Normal", message: "" };
  }
}
