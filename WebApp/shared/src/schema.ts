/**
 * Zod schema for the LabVIEW data interface `mdt.snapshot.v1`.
 *
 * Source of truth: Documentation/DATA_INTERFACE.md and Documentation/LabVIEW-Design.md
 * sections 20-21 (produced by LabVIEW/SubVIs/Dashboard/MDT Snapshot JSON.vi).
 *
 * Rules applied here:
 *  - Enumerations that the UI uses to make decisions (levels, starter state, run status,
 *    link state, arrangement, channel name/basis) are validated strictly.
 *  - Free-text fields (status_text, state_text, messages, alarm code/source) are accepted as
 *    strings; values that are not in the documented lists produce WARNINGS (see contract.ts)
 *    instead of rejecting a snapshot, so a new LabVIEW message never blanks the dashboard.
 *  - LabVIEW writes NaN as JSON null ("NaN values are written as JSON null"), so every
 *    floating-point (double) field is nullable. Counters (U32) are non-negative integers.
 *  - The channels array must contain exactly six entries in the order Va, Vb, Vc, Vab, Vbc, Vca
 *    with the documented basis for each.
 *
 * This schema does NOT change the contract; it only encodes it.
 */
import { z } from "zod";

export const SCHEMA_ID = "mdt.snapshot.v1" as const;

export const LEVELS = ["Normal", "Info", "Warning", "Alarm", "Critical"] as const;
export const STARTER_STATES = ["Unknown", "Off", "Star", "Transition", "Delta", "Invalid"] as const;
export const RUN_STATUSES = ["Unknown", "Stopped", "Running"] as const;
export const LINK_STATES = ["No Data", "OK", "Stale", "Node Lost", "Gateway Lost"] as const;
export const ARRANGEMENTS = ["Phase to Neutral", "Line to Line", "Both"] as const;
export const CHANNEL_NAMES = ["Va", "Vb", "Vc", "Vab", "Vbc", "Vca"] as const;
export const CHANNEL_BASES = ["phase-to-neutral", "line-to-line"] as const;

export const LevelSchema = z.enum(LEVELS);
export const StarterStateSchema = z.enum(STARTER_STATES);
export const RunStatusSchema = z.enum(RUN_STATUSES);
export const LinkStateSchema = z.enum(LINK_STATES);
export const ArrangementSchema = z.enum(ARRANGEMENTS);
export const ChannelNameSchema = z.enum(CHANNEL_NAMES);
export const ChannelBasisSchema = z.enum(CHANNEL_BASES);

/** A LabVIEW double: a finite number, or null when LabVIEW held NaN. */
const NumOrNull = z.number().finite().nullable();
/** A LabVIEW U32 counter / age in ms. */
const Counter = z.number().int().nonnegative();

export const VoltageChannelSchema = z.object({
  name: ChannelNameSchema,
  basis: ChannelBasisSchema,
  volts: NumOrNull,
  measured: z.boolean(),
  sensor_fault: z.boolean(),
  phase_loss: z.boolean(),
  level: LevelSchema,
});

export const MotorSchema = z.object({
  data_fresh: z.boolean(),
  status_text: z.string(),
  starter_state: StarterStateSchema,
  run_status: RunStatusSchema,
  starter_level: LevelSchema,
  starter_message: z.string(),
  last_star_duration_s: NumOrNull,
});

export const OverloadSchema = z.object({
  tripped: z.boolean(),
  state_text: z.string(),
  level: LevelSchema,
  trip_starter_state: StarterStateSchema,
  trip_temperature_c: NumOrNull,
});

export const VoltageSchema = z.object({
  arrangement: ArrangementSchema,
  channels: z
    .array(VoltageChannelSchema)
    .length(6, "channels must contain exactly 6 entries (Va, Vb, Vc, Vab, Vbc, Vca)")
    .superRefine((channels, ctx) => {
      channels.forEach((ch, i) => {
        const expectedName = CHANNEL_NAMES[i];
        if (ch.name !== expectedName) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [i, "name"],
            message: `channel ${i} must be ${expectedName}, got ${ch.name}`,
          });
        }
        const expectedBasis = i < 3 ? "phase-to-neutral" : "line-to-line";
        if (ch.basis !== expectedBasis) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [i, "basis"],
            message: `channel ${ch.name} must have basis ${expectedBasis}`,
          });
        }
      });
    }),
  phase_average_v: NumOrNull,
  phase_average_estimated: z.boolean(),
  line_average_v: NumOrNull,
  line_average_estimated: z.boolean(),
  unbalance_pct: NumOrNull,
  unbalance_basis: z.string(),
  unbalance_level: LevelSchema,
  level: LevelSchema,
});

export const TemperatureSchema = z.object({
  c: NumOrNull,
  sensor_fault: z.boolean(),
  level: LevelSchema,
  message: z.string(),
});

export const LinkSchema = z.object({
  state: LinkStateSchema,
  state_text: z.string(),
  level: LevelSchema,
  message: z.string(),
  data_age_ms: Counter,
  gateway_age_ms: Counter,
  frames_accepted: Counter,
  heartbeats: Counter,
  duplicates: Counter,
  invalid_packets: Counter,
  missed_frames: Counter,
  restarts: Counter,
});

export const AlarmSchema = z.object({
  code: z.string().min(1),
  source: z.string(),
  level: LevelSchema,
  message: z.string(),
  active: z.boolean(),
  latched: z.boolean(),
  acknowledged: z.boolean(),
});

export const SnapshotSchema = z.object({
  schema: z.literal(SCHEMA_ID),
  time: z.string().datetime({ offset: true }),
  overall_level: LevelSchema,
  motor: MotorSchema,
  overload: OverloadSchema,
  voltage: VoltageSchema,
  temperature: TemperatureSchema,
  link: LinkSchema,
  alarms: z.array(AlarmSchema),
});

export type Level = z.infer<typeof LevelSchema>;
export type StarterState = z.infer<typeof StarterStateSchema>;
export type RunStatus = z.infer<typeof RunStatusSchema>;
export type LinkState = z.infer<typeof LinkStateSchema>;
export type Arrangement = z.infer<typeof ArrangementSchema>;
export type ChannelName = z.infer<typeof ChannelNameSchema>;
export type VoltageChannel = z.infer<typeof VoltageChannelSchema>;
export type MotorState = z.infer<typeof MotorSchema>;
export type OverloadState = z.infer<typeof OverloadSchema>;
export type VoltageState = z.infer<typeof VoltageSchema>;
export type TemperatureState = z.infer<typeof TemperatureSchema>;
export type LinkStatus = z.infer<typeof LinkSchema>;
export type Alarm = z.infer<typeof AlarmSchema>;
export type MotorSnapshot = z.infer<typeof SnapshotSchema>;
