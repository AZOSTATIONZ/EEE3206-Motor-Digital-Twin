# EEE3206 Motor Digital Twin: LabVIEW design

Status: Milestones 1 and 2 closed; Milestone 3 partly built (sections 13-16); Milestone 4 (main
dashboard, sections 17-23) in progress. LabVIEW 2026 Q3 (26.3), 64-bit.

## 1. Scope of version 1

Five monitored parameters: three-phase voltage, motor temperature, star/delta state, start/stop
status, overload status. Current, speed, vibration and power are optional later extensions and
are not used anywhere in version 1. The thermal prediction model is postponed until the motor
parameters are verified.

Signal chain: sensors and isolated auxiliary-contact inputs -> ESP32 #1 (motor site) -> LoRa ->
ESP32 #2 (office gateway) -> USB serial -> LabVIEW -> Node.js -> Next.js. Version 1 simulates the
readings inside LabVIEW and feeds them through the same processing the real data will use.

## 2. Placeholder values (NOT verified motor data)

Every rating, threshold and starter time lives in `MDT Config.ctl`, and `MDT Default Config.vi`
returns the placeholder set below. None of these values is a verified specification of the motor:
each must be replaced from the motor nameplate, the starter settings and the course brief.

| Field | Placeholder |
|---|---|
| Voltage Arrangement | Line to Line (no neutral assumed) |
| Rated Phase Voltage V / Rated Line Voltage V | 230 / 400 |
| Rated Frequency Hz | 50 |
| Voltage Warning Pct / Voltage Alarm Pct | 5 / 10 |
| Phase Loss Pct | 50 |
| Voltage Hysteresis Pct | 1 |
| Max Valid Phase Voltage V / Max Valid Line Voltage V | 300 / 520 |
| Unbalance Warning Pct / Unbalance Alarm Pct / Unbalance Hysteresis Pct | 2 / 5 / 0.5 |
| Temperature Warning C / Temperature Alarm C / Temperature Hysteresis C | 70 / 85 / 3 |
| Temperature Valid Min C / Temperature Valid Max C | -20 / 200 |
| Star Time Min s / Star Time Max s / Transition Max ms | 2 / 15 / 500 |
| Overload Dropout Timeout s | 3 |
| Frame Period s / Stale Factor / Lost Factor / Heartbeat Timeout s | 2 / 3 / 10 / 15 |
| Debounce Frames | 2 |

## 3. Engineering limitations (must appear in the report)

1. **Run state is inferred, not measured.** RUNNING - STAR and RUNNING - DELTA are inferred from
   the contactor auxiliary contacts. An auxiliary contact shows the position of the contactor's
   armature only. It does not confirm that the shaft is rotating, that current flows, or that the
   main contacts actually closed (welded, burnt or open main poles and an open winding are all
   invisible to it). Current or speed measurement, a later extension, would close this gap.
2. **The normally-open 97-98 overload contact is not fail-safe.** It closes when the relay trips.
   A broken wire, a loose terminal or a failed input reads exactly like "not tripped", so a real
   trip could go unreported. See section 7 for the fail-safe alternatives.
3. **Short transitions need event frames.** The star-to-delta changeover gap is typically
   50-100 ms. A periodic 2 s frame cannot capture it reliably, so ESP32 #1 must send an extra frame
   immediately on every debounced contactor or overload change (rate-limited to respect LoRa
   airtime), in addition to the periodic frame. Starter timing uses the node's own millisecond
   clock (`Node Time ms`), not the PC receive time, because LoRa delivery delay varies.
4. **Estimated voltages assume a balanced supply.** When only one voltage set is measured, the
   other set's AVERAGE is estimated with the factor sqrt(3) and flagged `Estimated`. Individual
   values of the unmeasured set cannot be derived from magnitudes and are not shown.

## 4. Data model (Milestone 1 typedefs, `LabVIEW\SubVIs\Typedefs`)

| Typedef | Kind | Contents |
|---|---|---|
| MDT Level.ctl | enum | Normal, Info, Warning, Alarm, Critical (ordered: a higher value is worse) |
| MDT Starter State.ctl | enum | Unknown, Off, Star, Transition, Delta, Invalid |
| MDT Run Status.ctl | enum | Unknown, Stopped, Running |
| MDT Voltage Arrangement.ctl | enum | Phase to Neutral, Line to Line, Both |
| MDT Sample.ctl | cluster | One decoded frame: Seq, Node Time ms, Received At, Va, Vb, Vc (phase-to-neutral RMS), Vab, Vbc, Vca (line-to-line RMS), Temperature C, Main Closed, Star Closed, Delta Closed, Overload Tripped |
| MDT Config.ctl | cluster | Every field of section 2 |
| MDT Voltage Channel.ctl | cluster | Per-channel result and memory: Volts, Measured, Sensor Fault, Phase Loss, Band Level, Debounce Count, Level |
| MDT Voltage Result.ctl | cluster | Voltage Arrangement; Va, Vb, Vc, Vab, Vbc, Vca (each a Voltage Channel); Phase Average V, Phase Average Estimated, Line Average V, Line Average Estimated, Unbalance Pct, Unbalance Basis, Unbalance Suppressed, Unbalance Level, Unbalance Debounce Count, Voltage Level, Messages |
| MDT Temperature Result.ctl | cluster | Temperature C, Sensor Fault, Level, Debounce Count, Message |

Processing VIs remember nothing internally. Anything needed from the previous frame is passed in
as `Previous ...` and returned as the new result; the caller keeps it in a shift register. The
default (all-zero) value of a result cluster is the correct initial state.

## 5. Starter-state decoding (`MDT Decode Starter.vi`)

M = Main Closed, S = Star Closed, D = Delta Closed (from the auxiliary contacts, 1 = closed).
Decoding is purely combinational; time limits on transitional combinations belong to Milestone 2.

| M | S | D | Starter State | Run Status | Status Text | Level | Message |
|---|---|---|---|---|---|---|---|
| 0 | 0 | 0 | Off | Stopped | `STOPPED - OFF` | Normal | (empty) |
| 1 | 1 | 0 | Star | Running | `RUNNING - STAR` | Normal | (empty) |
| 1 | 0 | 1 | Delta | Running | `RUNNING - DELTA` | Normal | (empty) |
| 1 | 0 | 0 | Transition | Running | `RUNNING - CHANGEOVER` | Normal | `Main closed without star or delta (changeover gap)` |
| 0 | 1 | 0 | Transition | Stopped | `STOPPED - TRANSITION` | Normal | `Star closed without main` |
| 0 | 0 | 1 | Transition | Stopped | `STOPPED - TRANSITION` | Normal | `Delta closed without main` |
| 0 | 1 | 1 | Invalid | Stopped | `STOPPED - INVALID` | Critical | `Star and delta both closed: interlock failure, short-circuit risk` |
| 1 | 1 | 1 | Invalid | Running | `RUNNING - INVALID` | Critical | `Star and delta both closed: interlock failure, short-circuit risk` |

Run Status follows the main contactor: Running when it is closed, Stopped when it is open. Both are
inferences from the auxiliary contacts (section 3, item 1). Unknown is assigned later by the link
monitor (Milestone 3) when data is stale or lost; the decoder never outputs it.

## 6. Voltage processing

### 6.1 Shared helpers

**`MDT Classify Band.vi`** (Value, Low Alarm, Low Warning, High Warning, High Alarm -> Level):

```
if Value <  Low Alarm    -> Alarm
elif Value <  Low Warning  -> Warning
elif Value >= High Alarm   -> Alarm
elif Value >= High Warning -> Warning
else                       -> Normal
```
Low limits default to -Inf and high limits to +Inf, so an unwired side never triggers. Low limits
are strict (<), high limits inclusive (>=).

**`MDT Hysteresis Debounce.vi`** (Raw Level, Clear Level, Previous Level, Previous Count,
Debounce Frames -> Level, Count). `Raw Level` is the classification at the raise thresholds;
`Clear Level` is the classification at the thresholds moved inward by the hysteresis margin.

```
Target = max(Raw Level, min(Previous Level, Clear Level))
if Target > Previous Level:          # a raise must persist
    Count = Previous Count + 1
    if Count >= max(Debounce Frames, 1): Level = Target; Count = 0
    else:                                Level = Previous Level
else:                                # a fall (or no change) is immediate
    Level = Target; Count = 0
```

### 6.2 Per channel (`MDT Process Voltage Channel.vi`)

Inputs: Volts, Is Line Channel, Config, Motor Running, Previous Channel.
R = Rated Line Voltage V if Is Line Channel, else Rated Phase Voltage V.
Vmax = Max Valid Line Voltage V or Max Valid Phase Voltage V correspondingly.
Measured = (Arrangement = Both) or (Is Line Channel and Arrangement = Line to Line) or
(not Is Line Channel and Arrangement = Phase to Neutral).

```
if not Measured:   Volts NaN, Measured F, Sensor Fault F, Phase Loss F, Band Normal, Count 0, Level Normal, Message ""
elif Volts is NaN or Volts < 0 or Volts > Vmax:
                   Sensor Fault T, Phase Loss F, Band Normal, Count 0, Level Alarm, Message "sensor fault (<value> V)"
else:
    h  = Voltage Hysteresis Pct/100 * R
    LA = (1 - Voltage Alarm Pct/100)*R ; LW = (1 - Voltage Warning Pct/100)*R
    HW = (1 + Voltage Warning Pct/100)*R ; HA = (1 + Voltage Alarm Pct/100)*R
    Raw   = Classify Band(Volts, LA,   LW,   HW,   HA)
    Clear = Classify Band(Volts, LA+h, LW+h, HW-h, HA-h)
    Band, Count = Hysteresis Debounce(Raw, Clear, Previous Band Level, Previous Count, Debounce Frames)
    PL = Phase Loss Pct/100 * R
    Phase Loss = Volts < PL  or (Previous Phase Loss and Volts < PL + h)      # no debounce
    Loss Level = Critical if (Phase Loss and Motor Running) else Alarm if Phase Loss else Normal
    Level = max(Band, Loss Level)
    Message = "" if Level = Normal, else a short text naming the condition, level and value
```
At the placeholder ratings: phase channels warn below 218.5 V or at/above 241.5 V, alarm below
207 V or at/above 253 V, phase loss below 115 V; line channels warn below 380 V or at/above 420 V,
alarm below 360 V or at/above 440 V, phase loss below 200 V.

### 6.3 Whole voltage set (`MDT Process Voltage.vi`)

Inputs: Sample, Config, Motor Running, Previous Result.

Implementation: one left-to-right flow - the six channels (6.2) -> `MDT Voltage Statistics.vi`
(steps 2-3 and the suppression flag of step 4: averages, sqrt(3) estimates, Unbalance Pct, basis,
suppression; no classification) -> unbalance level (Classify Band + Hysteresis Debounce) ->
Voltage Level and Messages. The helper was extracted on 2026-12-10 to make the diagram readable;
behaviour is unchanged and is covered by tests V1-V19.

1. Process the six channels with 6.2 (Va, Vb, Vc as phase channels; Vab, Vbc, Vca as line).
2. Phase Average V = mean of the phase channels that are measured and not sensor-faulted.
   Line Average V likewise. If the arrangement measures only one set, the other average is
   estimated and its `Estimated` flag set: Line = sqrt(3) x Phase (Phase to Neutral only), or
   Phase = Line / sqrt(3) (Line to Line only). With no usable channel the average is NaN.
3. Unbalance uses the LINE set when it is measured (Line to Line or Both), otherwise the PHASE set.
   All three channels of that set must be measured and valid, otherwise Unbalance Pct = NaN,
   Unbalance Basis = `Unbalance unavailable`, level Normal.
   `Unbalance Pct = 100 x max|Vi - mean| / mean` over the three values.
   Unbalance Basis = `NEMA line-voltage unbalance` when computed from MEASURED line-to-line
   voltages, `Phase-voltage magnitude unbalance` when computed from phase-to-neutral magnitudes.
4. If any measured channel has Phase Loss, the unbalance is still computed and reported, but
   Unbalance Suppressed = T, Unbalance Level = Normal and its count resets (phase loss already
   raises the more specific alarm).
   Otherwise: Raw = Classify Band(U, high limits Unbalance Warning/Alarm Pct), Clear = the same
   with both limits lowered by Unbalance Hysteresis Pct, then Hysteresis Debounce with the previous
   Unbalance Level and Unbalance Debounce Count.
5. Voltage Level = max of the six channel levels and the unbalance level.
6. Messages = one string per non-Normal channel (prefixed with the channel name, e.g. `Vab: ...`)
   plus one for a non-Normal unbalance.

## 7. Overload input: limitation and fail-safe alternatives (correction 4)

Version 1 assumes the normally-open 97-98 contact (closed = tripped) because it is the standard
signalling contact. Its failure mode is unsafe: an open circuit reads as healthy. Alternatives,
in order of preference:

| Option | How | Fail-safe? | Cost |
|---|---|---|---|
| A. Sense the control circuit after 95-96 | An isolated input (rated for the control voltage) across the coil-side of the NC 95-96 contact: voltage present = overload healthy. A trip, a broken wire, or loss of control supply all read as "not healthy". | Yes | One isolated AC/DC input; must be rated for the control voltage. Cannot tell a trip from a lost control supply on its own. |
| B. A + keep 97-98 | Read both. Healthy = (A present, 97-98 open). Tripped = (A absent, 97-98 closed). Any other combination = "overload signal fault". | Yes, and detects wiring faults | Two inputs. Recommended. |
| C. Supervised 97-98 loop | Dry 97-98 contact with a series and a parallel resistor, read by an ADC: three distinct voltages for healthy, tripped and open/short circuit. | Yes for wire breaks | Analog input and calibration; isolation of the sensing supply needed. |
| D. Relay with independent NC signalling contact | Some (electronic) overload relays provide a separate NC signalling contact. | Yes | Depends on the relay fitted. |

Recommendation: option B when the hardware is built. LabVIEW then needs one extra Sample field
(`Overload Signal OK`) and one extra rule in Milestone 2; nothing in Milestone 1 changes.

## 8. Milestone 1 acceptance tests

Config for each test = `MDT Default Config.vi` output with the fields named in the test changed.
Debounce Frames = 1 unless stated. Previous result = default (initial state) unless stated.

### 8.1 Decode Starter
All 8 rows of the table in section 5: Starter State, Run Status, Status Text and Level exactly
as listed (8 of 8).

### 8.2 Voltage
| # | Arrangement | Inputs | Expected |
|---|---|---|---|
| V1 | Phase to Neutral | Va=Vb=Vc=230 | Phase Avg 230.0 (measured); Line Avg 398.37 +-0.01, Estimated T; Unbalance 0.00, Basis `Phase-voltage magnitude unbalance`; all Normal; line channels not measured |
| V2 | Both | Va=Vb=Vc=230, Vab=Vbc=Vca=398.4 | Line Avg 398.4, Estimated F; Basis `NEMA line-voltage unbalance`; Normal |
| V3 | Line to Line | Vab=Vbc=Vca=400 | Line Avg 400; Phase Avg 230.94 +-0.01, Estimated T; phase channels not measured; Basis NEMA; Normal |
| V4 | Phase to Neutral | 218.5 / 230 / 230 | Va Normal (boundary is strict) |
| V5 | Phase to Neutral | 215 x3 | each phase Warning; Voltage Level Warning |
| V6 | Phase to Neutral | 200 x3 | each phase Alarm |
| V7 | Phase to Neutral | 245 x3, then 255 x3 | Warning, then Alarm |
| V8 | Phase to Neutral | 230 / 230 / 220 | Unbalance 2.94 +-0.01 %, Warning, Basis phase-magnitude |
| V9 | Phase to Neutral | 240 / 230 / 220 | Unbalance 4.35 +-0.01 %, Warning |
| V10 | Line to Line | 400 / 400 / 388 | Unbalance 2.02 +-0.01 %, Warning, Basis NEMA |
| V11 | Phase to Neutral | 230 / 230 / 0, Running T | Vc Phase Loss, Vc Level Critical, Unbalance Suppressed, Voltage Level Critical |
| V12 | Phase to Neutral | 230 / 230 / 0, Running F | Vc Level Alarm |
| V13 | Phase to Neutral | Va = 320 | Va Sensor Fault, Level Alarm; Phase Average = mean(Vb, Vc) |
| V14 | Phase to Neutral, Debounce 2 | 200 x3 twice (2nd call gets the 1st result as Previous) | 1st: Normal (count 1); 2nd: Alarm |
| V15 | Phase to Neutral | Previous Va Band Level Alarm; Va = 208, then 209.4 | 208 -> Alarm (held by hysteresis); 209.4 -> Warning |

### 8.3 Temperature
| # | Inputs | Expected |
|---|---|---|
| T1 | 25 | Normal |
| T2 | 70.0 | Warning (inclusive) |
| T3 | 85.0 | Alarm |
| T4 | Previous Alarm, then 83 | Alarm (clears only below 82) |
| T5 | Previous Alarm, then 81.9 | Warning |
| T6 | -127 | Sensor Fault T, Level Alarm (not an over-temperature) |
| T7 | 250 | Sensor Fault T, Level Alarm |

### 8.4 Framework-free test suite (`LabVIEW\Tests`)

Caraya is not installed and the LabVIEW installation is not modified, so the tests are plain VIs.

- Each test VI calls the real component VI with constant, deterministic inputs (no random
  numbers, no clock; timestamps are 0) and returns `Results`, an array of
  `{Test, Case, Passed, Detail}` (`Tests\Support\MDT Test Result.ctl`): one element per case.
  `Test` = the subject VI name without `.vi`; `Case` = the case ID and a short description;
  `Detail` = empty when passed, otherwise every mismatching field as `field: expected X, got Y`.
- Numbers compare within +-0.01 unless stated; enums, booleans and strings compare exactly;
  NaN equals NaN.
- `Tests\Support\MDT Test Summary.vi` turns any Results array into Total, Passed, Failed and a
  Summary Text (`<total> tests: <passed> passed, <failed> failed`).
- `Tests\Run All MDT Tests.vi` calls every test VI, joins their Results and summarises them.
- Config in a case = `MDT Default Config.vi` output with the fields named in the case changed;
  Debounce Frames = 1 unless stated. Previous result = default (initial state) unless stated.
- Every subject also gets an `error in` pass-through case: error in = (TRUE, 5000, "test")
  must come out unchanged in error out.

**Core (`Tests\Core`)**
- `Test MDT Default Config.vi`: C1 Voltage Arrangement = Line to Line; C2 ratings 230/400/50;
  C3 voltage thresholds 5/10/50/1/300/520; C4 unbalance 2/5/0.5; C5 temperature 70/85/3/-20/200;
  C6 starter timing 2/15/500/3; C7 link 2/3/10/15; C8 Debounce Frames 2; C9 error pass-through.
- `Test MDT Decode Starter.vi`: S1-S8 = the eight rows of section 5 (all five outputs each);
  S9 error pass-through.

**Voltage (`Tests\Voltage`)**
- `Test MDT Classify Band.vi`, limits 207 / 218.5 / 241.5 / 253 unless stated:
  B1 230 Normal; B2 218.5 Normal; B3 218.49 Warning; B4 207 Warning; B5 206.99 Alarm;
  B6 241.49 Normal; B7 241.5 Warning; B8 253 Alarm; B9 high limits only 70/85, value -1e6
  Normal; B10 high limits only, 1e6 Alarm; B11 NaN Normal (documented: callers screen NaN first);
  B12 error pass-through.
- `Test MDT Hysteresis Debounce.vi` (Raw, Clear, Previous Level, Previous Count, N -> Level, Count):
  H1 Warning, Warning, Normal, 0, 1 -> Warning, 0; H2 Alarm, Alarm, Normal, 0, 2 -> Normal, 1;
  H3 Alarm, Alarm, Normal, 1, 2 -> Alarm, 0; H4 Normal, Normal, Alarm, 0, 2 -> Normal, 0;
  H5 Warning, Alarm, Alarm, 0, 1 -> Alarm, 0; H6 Warning, Warning, Alarm, 0, 1 -> Warning, 0;
  H7 Alarm, Alarm, Normal, 0, 0 -> Alarm, 0; H8 Normal, Normal, Normal, 1, 2 -> Normal, 0;
  H9 error pass-through.
- `Test MDT Process Voltage Channel.vi` (Arrangement Phase to Neutral unless stated):
  P1 phase 230, Running F -> Measured T, Level Normal, Message empty;
  P2 phase channel, arrangement Line to Line -> Measured F, Volts NaN, Level Normal;
  P3 phase NaN -> Sensor Fault T, Level Alarm; P4 phase -5 -> Sensor Fault T;
  P5 phase 300.01 -> Sensor Fault T; P6 phase 0, Running T -> Phase Loss T, Level Critical;
  P7 phase 0, Running F -> Level Alarm; P8 previous Phase Loss T, phase 116 -> Phase Loss T
  (clears only at or above 117.3); P9 previous Phase Loss T, phase 117.4 -> Phase Loss F;
  P10 line channel (Line to Line) 379.9 -> Warning; P11 line 359.9 -> Alarm; P12 line 420 ->
  Warning; P13 line 440 -> Alarm; P14 line 199 Running T -> Critical; P15 error pass-through;
  P16 phase exactly 253 -> Alarm (regression for defect D2).
- `Test MDT Process Voltage.vi`: V1-V15 of section 8.2 (V7, V14, V15 as two calls each), plus
  V16 Both, 230 x3 and 400/400/388 -> Basis NEMA, Unbalance 2.02 (line set used);
  V17 Line to Line, Vab NaN -> Vab Sensor Fault, Basis `Unbalance unavailable`;
  V18 Phase to Neutral 215 x3 -> 3 Messages, the first beginning `Va: `; V19 error pass-through.

**Temperature (`Tests\Temperature`)**
- `Test MDT Process Temperature.vi`: T1-T7 of section 8.3; T8 Debounce 2, 72, default previous
  -> Normal, Debounce Count 1; T9 previous Sensor Fault T (Level Alarm), 25 -> Normal, Sensor
  Fault F; T10 previous Sensor Fault T, 83 -> Warning (previous band restarts at Normal);
  T11 69.99 Normal; T12 84.99 Warning; T13 -20 Normal (valid boundary); T14 -20.01 Sensor Fault;
  T15 200 Alarm (valid boundary); T16 200.01 Sensor Fault; T17 NaN Sensor Fault;
  T18 error pass-through.

### 8.5 Defects found by testing

| ID | Found by | Component | Defect | Fix |
|---|---|---|---|---|
| D1 | Build check (component 3) | MDT Process Voltage Channel.vi | `Max & Min` on the Level enum returned a plain number, so the channel Message text came out empty. | Replaced by a Select on the enum before the first commit. |
| D2 | Framework-free test P13 | MDT Process Voltage Channel.vi | High limits were computed as `(1 + pct/100) x R`. In double precision `(1 + 0.10) x 400 = 440.00000000000006` and `(1 + 0.10) x 230 = 253.00000000000003`, so a reading exactly AT the inclusive alarm limit (440 V line, 253 V phase) was classified Warning instead of Alarm. | All limits computed as `R + R x pct / 100` and `R - R x pct / 100`, which are exact for the placeholder ratings (440, 360, 420, 380, 253, 207, 241.5, 218.5, 115, 200). Regression cases P13 and P16 (phase exactly 253 V -> Alarm) added. |

Residual note on D2: with other ratings or percentages a computed limit can still differ from
the decimal value by about 1e-13 V. That is far below the 0.1 V measurement resolution, so it
only matters for readings constructed to sit exactly on a limit, as the tests do.

### 8.6 Every Milestone 1 VI
Executable (no broken wires), no unexpected coercion dots (type mismatches), error in / error out
present, descriptions written, offline audit clean, and `LabVIEW\Scratch\Temperature_Test.vi`
unchanged (SHA-256 13915B2ADEAF282DC301DE754C3B1C9E88E3295BA3E0BC05DB3A33567992E32A).

---

# Milestone 2: motor state, starter sequence and alarm processing

Scope: starter-sequence tracking with timing, overload processing, the alarm list, and one VI
that processes a whole sample into the motor Status. Link monitoring (stale/lost detection from
frame timing and heartbeats), frame parsing, the simulator, the dashboard and hardware
communication remain Milestone 3 or later. Milestone 2 accepts a `Data Fresh` input from its caller
(the future link monitor) and shows UNKNOWN states when it is FALSE.

All timing uses `Sample.Node Time ms` (U32). Elapsed time is `now - since` in U32 arithmetic, which
stays correct across the 49.7-day counter wrap. All time comparisons are strict (`>`).

## 9. Voltage arrangement review (before integrating voltage results)

Findings from the Milestone 1 code and this design:

1. **No interchange inside voltage processing.** `MDT Process Voltage Channel.vi` decides per
   channel whether it is measured from the Config arrangement; an unmeasured channel is NaN,
   Level Normal and raises nothing. Phase-to-neutral channels (Va, Vb, Vc) are judged against Rated
   Phase Voltage V, line-to-line channels (Vab, Vbc, Vca) against Rated Line Voltage V.
2. **Milestone 2 must keep the two sets distinct.** `MDT Process Sample.vi` passes the Sample to
   `MDT Process Voltage.vi` unchanged and never copies or converts one set into the other.
   `MDT Measurement Conditions.vi` gives each channel its own alarm code (`VOLT.Va` ... `VOLT.Vca`)
   and names the measurement in the Source: `Voltage (phase-to-neutral)` for Va-Vc,
   `Voltage (line-to-line)` for Vab-Vca, and `Voltage (<Unbalance Basis>)` for the unbalance.
3. **Estimates never raise alarms.** The sqrt(3) estimated average of the unmeasured set is for
   display only; only measured channels have levels.
4. **A lost supply phase looks different in the two arrangements.** Phase-to-neutral: one channel
   (e.g. Vc) drops. Line-to-line: two channels drop (Vbc and Vca), so two alarms are raised for one
   fault. That is expected, not a duplicate.
5. **Phase-loss criticality** uses `Motor Running = (Run Status = Running)`, i.e. the run state
   inferred from the main contactor (section 3, item 1).
6. **Not checked (limitations):** with arrangement Both there is no plausibility check that the line
   set is about sqrt(3) x the phase set (which would reveal sensor wiring errors), and Config does
   not check that Rated Line Voltage V is about sqrt(3) x Rated Phase Voltage V. A wrong rating
   would misclassify every channel of that set. Recommended for the configuration loader
   (Milestone 5).

## 10. Milestone 2 data model (new typedefs, `LabVIEW\SubVIs\Typedefs`)

| Typedef | Contents |
|---|---|
| MDT Alarm Condition.ctl | One condition raised this frame: Code, Source, Level (MDT Level), Message, Latch |
| MDT Alarm.ctl | One alarm-list entry: Code, Source, Level, Message, Raised At ms, Active, Latch, Acknowledged |
| MDT Starter Result.ctl | Starter State, Run Status, Status Text, Level, Message, Combination (U8, 4M+2S+D), Combination Since ms, Last Stable State, Star Since ms, Last Star Duration s (0 = none measured yet), Last Seq, Initialized |
| MDT Overload Result.ctl | Tripped, State Text, Level, Trip Since ms, Trip Starter State, Trip Temperature C, Previous Main Closed, Initialized |
| MDT Status.ctl | Updated At ms, Data Fresh, Starter (MDT Starter Result), Overload (MDT Overload Result), Voltage (MDT Voltage Result), Temperature (MDT Temperature Result), Overall Level |

Alarm lists are arrays of MDT Alarm and condition lists arrays of MDT Alarm Condition. They are
kept outside MDT Status, because a typedef element inside an array cannot be bound inside another
typedef. The default (all-zero) MDT Status is the correct initial state: Starter State and Run
Status Unknown, Data Fresh FALSE.

Alarm codes: `SEQ.INTERLOCK`, `SEQ.GAP`, `SEQ.STAR_OVERDUE`, `SEQ.EARLY`, `SEQ.ABORT`,
`SEQ.NO_STAR`, `SEQ.REVERSE`, `OL.TRIP`, `OL.ENERGISED`, `OL.START`, `VOLT.Va`, `VOLT.Vb`,
`VOLT.Vc`, `VOLT.Vab`, `VOLT.Vbc`, `VOLT.Vca`, `VOLT.UNB`, `TEMP.HIGH`, `TEMP.SENSOR`.

## 11. Milestone 2 processing

### 11.1 `MDT Track Starter Sequence.vi` (Sample, Config, Previous Starter -> Starter, Conditions)

Reuses `MDT Decode Starter.vi` for State, Run Status, Status Text and the interlock message.
`now` = Node Time ms, `code` = 4M + 2S + D.

1. **Restart / first frame.** If not Previous.Initialized, or `Seq < Previous.Last Seq` (node
   restarted): treat as a first frame - Combination Since = now; Last Stable State = current state
   if it is Off, Star or Delta, else Unknown; Star Since = now if Star; no transition rules
   (step 4); time rules (step 3) still apply with elapsed 0.
2. Otherwise Combination Since = now if `code != Previous.Combination`, else kept.
   If Previous.Combination = 6 (star) and code != 6: Last Star Duration s =
   (now - Previous.Star Since) / 1000. If code = 6 and Previous.Combination != 6: Star Since = now.
3. **Time rules** (elapsed = now - Combination Since):

| Condition | Code | Level | Latch | Message |
|---|---|---|---|---|
| Invalid (code 3 or 7) | SEQ.INTERLOCK | Critical | T | decoder message |
| code 4, 2 or 1 and elapsed > Transition Max ms | SEQ.GAP | Alarm | T | decoder message + ` for more than <Transition Max ms> ms` |
| code 6 and (now - Star Since) > Star Time Max s x 1000 | SEQ.STAR_OVERDUE | Warning | F | `Star-to-delta changeover overdue (<s> s in star)` |

4. **Transition rules**, only when the current state is a stable one (Off, Star, Delta), it differs
   from Previous.Last Stable State, and Previous.Last Stable State is not Unknown:

| From -> To | Code | Level | Latch | Message |
|---|---|---|---|---|
| Off -> Star | - | | | normal start |
| Star -> Delta, Last Star Duration s < Star Time Min s | SEQ.EARLY | Warning | T | `Changeover too early (<d> s in star)` |
| Star -> Delta, otherwise | - | | | normal changeover |
| Star -> Off | SEQ.ABORT | Info | T | `Start abandoned during star` |
| Delta -> Off | - | | | normal stop |
| Off -> Delta, `Seq - Previous.Last Seq > 1` | SEQ.NO_STAR | Info | T | `Star stage not observed (frames missed)` |
| Off -> Delta, otherwise | SEQ.NO_STAR | Warning | T | `Started without star stage` |
| Delta -> Star | SEQ.REVERSE | Alarm | T | `Back to star without stopping` |

   Then Last Stable State = the current state (whenever the current state is stable).
5. Level = the worst level among this frame's conditions (Normal if none); Message = the message of
   the first condition with that level ("" if none). Last Seq = Seq; Initialized = TRUE.
   Source of every condition = `Starter`.

### 11.2 `MDT Process Overload.vi` (Sample, Config, Previous Starter State, Previous Overload -> Overload, Conditions)

OL = Sample.Overload Tripped, M = Sample.Main Closed, now = Node Time ms.

- A trip starts (rising edge) when OL and (not Previous.Tripped or not Previous.Initialized):
  Trip Since = now, Trip Starter State = the `Previous Starter State` input (the state in the
  frame before the trip), Trip Temperature C = Sample.Temperature C. Otherwise these are kept.
- Not OL: Tripped F, State Text `HEALTHY`, Level Normal, no conditions.
- OL: Tripped T and condition `OL.TRIP` (Alarm, latch, `Overload relay tripped (starter state at
  trip: <Trip Starter State>)`), plus:
  - **start while tripped** = Previous.Initialized and Previous.Tripped and not Previous.Previous
    Main Closed and M: State Text `TRIPPED - START WHILE TRIPPED`, Level Critical, condition
    `OL.START` (Critical, latch, `Start attempted while overload tripped`);
  - else **still energised** = M and (now - Trip Since) > Overload Dropout Timeout s x 1000:
    State Text `TRIPPED - MOTOR STILL ENERGISED`, Level Critical, condition `OL.ENERGISED`
    (Critical, latch, `Overload tripped but main contactor still closed after <t> s`);
  - else State Text `TRIPPED`, Level Alarm.
- Previous Main Closed = M; Initialized = TRUE. Source = `Overload`.
- The overload is evaluated independently of the starter state's validity. Limitation: the
  normally-open 97-98 contact is not fail-safe (section 7).

### 11.3 `MDT Update Alarms.vi` (Previous Alarms, Conditions, Node Time ms, Acknowledge, Hold Active -> Alarms, Worst Level)

1. If Hold Active is FALSE: every previous entry gets Active = (its Code is among the Conditions).
   If TRUE (no current data): Active flags are left as they are.
2. For each condition (the first occurrence of a code wins), unless Hold Active is TRUE:
   - Code already listed: if the condition's Level is higher than the entry's, the entry takes that
     Level and Message and Acknowledged becomes FALSE (an escalation needs a new acknowledgement).
     If the level is equal, the Message is updated; if lower, the entry keeps its Level and Message.
     Latch = entry Latch OR condition Latch. Raised At ms is kept.
   - Code new: append {Code, Source, Level, Message, Raised At ms = now, Active T, Latch,
     Acknowledged F}.
3. If Acknowledge: every entry gets Acknowledged = TRUE.
4. Remove every entry that is not Active and (not Latch or Acknowledged).
5. Worst Level = the highest Level among the remaining entries (Normal if none). Never use
   Max & Min or arithmetic on the Level enum (defect D1).
Existing entries keep their order; new ones are appended in condition order.

### 11.4 `MDT Measurement Conditions.vi` (Voltage Result, Temperature Result -> Conditions)

Helper of Process Sample; it keeps the voltage arrangement distinction (section 9, item 2).
In this order: for each of Va, Vb, Vc, Vab, Vbc, Vca whose Level is not Normal, a condition
Code `VOLT.<name>`, Source `Voltage (phase-to-neutral)` (Va-Vc) or `Voltage (line-to-line)`
(Vab-Vca), Level = the channel Level, Latch = (Level >= Alarm), Message = the entry of
Voltage.Messages that begins with `<name>: ` (fallback `<name>: <Level>`). Then, if Unbalance Level
is not Normal: `VOLT.UNB`, Source `Voltage (<Unbalance Basis>)`, Message = the Messages entry
beginning `Unbalance: ` (fallback `Unbalance: <Level>`), Latch = (Level >= Alarm). Then, if the
temperature Level is not Normal: Code `TEMP.SENSOR` if Sensor Fault else `TEMP.HIGH`, Source
`Temperature`, Message = Temperature.Message, Latch = (Level >= Alarm).

### 11.5 `MDT Process Sample.vi` (Sample, Config, Data Fresh, Acknowledge, Previous Status, Previous Alarms -> Status, Alarms)

Data Fresh TRUE:
1. Track Starter Sequence (Sample, Config, Previous Status.Starter).
2. Process Overload (Sample, Config, Previous Status.Starter.Starter State, Previous Status.Overload).
3. Motor Running = (new Starter.Run Status = Running).
4. Process Voltage (Sample, Config, Motor Running, Previous Status.Voltage).
5. Process Temperature (Sample, Config, Previous Status.Temperature).
6. Measurement Conditions (Voltage, Temperature).
7. Update Alarms (Previous Alarms, starter + overload + measurement conditions in that order,
   Node Time ms, Acknowledge, Hold Active F).
8. Status = {Updated At ms = Node Time ms, Data Fresh T, Starter, Overload, Voltage, Temperature,
   Overall Level = Worst Level}.

Data Fresh FALSE (the caller has no current data - Milestone 3 decides when): the Sample is not
used. Status = Previous Status with Data Fresh F, Starter.Starter State = Unknown, Starter.Run
Status = Unknown, Starter.Status Text = `UNKNOWN - NO CURRENT DATA`, Overload.State Text =
`UNKNOWN`. The other Starter fields (timing context), the Overload trip record, and the Voltage and
Temperature results are kept as last known. Alarms = Update Alarms (Previous Alarms, no conditions,
Previous Status.Updated At ms, Acknowledge, Hold Active T), so no alarm is cleared because data is
missing, but acknowledgement still works. Overall Level = Worst Level. The communication-loss alarm
itself is raised by the Milestone 3 link monitor.

Pane: pattern 4835 (Sample 0, Config 1, Data Fresh 2, Acknowledge 3, Previous Status 4, Previous
Alarms 5, error in 7; Status 20, Alarms 21, error out 27). Every other Milestone 2 VI uses 4834.

## 12. Milestone 2 tests (framework-free, `LabVIEW\Tests`, rules of 8.4)

Config = Default Config with the named fields changed; Debounce Frames 1 unless stated. A case
"A -> B" is two or more calls; each call gets the previous call's result as Previous. Times in ms.
Frames are written M/S/D, with Seq increasing by 1 unless stated.

**`Tests\Starter\Test MDT Track Starter Sequence.vi`**
TS1 first frame 0/0/0 -> Off, Stopped, Last Stable Off, Initialized T, no conditions.
TS2 first frame 1/1/0 at 1000 -> Star, Running, Star Since 1000, Last Stable Star, no conditions.
TS3 0/0/0 @0 -> 1/1/0 @1000 -> 1/0/1 @9000 -> Last Star Duration 8.0, Last Stable Delta, no conditions.
TS4 1/1/0 @0 -> 1/1/0 @15000 -> no condition; -> 1/1/0 @15001 -> SEQ.STAR_OVERDUE Warning, Latch F.
TS5 0/0/0 @0 -> 1/1/0 @100 -> 1/0/1 @1600 -> Last Star Duration 1.5, SEQ.EARLY Warning, Latch T.
TS6 0/0/0 @0 -> 1/1/0 @100 -> 1/0/0 @8100 -> Transition, Running, no condition, Last Star Duration 8.0
    -> 1/0/1 @8200 -> Delta, no condition.
TS7 1/0/0 @0 -> 1/0/0 @500 -> no condition; -> 1/0/0 @501 -> SEQ.GAP Alarm, Latch T.
TS8 0/1/0 held 501 ms -> SEQ.GAP, Message contains `Star closed without main`;
    0/0/1 held 501 ms -> SEQ.GAP, Message contains `Delta closed without main`.
TS9 1/1/1 -> Invalid, Running, SEQ.INTERLOCK Critical, Latch T; 0/1/1 -> Invalid, Stopped, Critical.
TS10 0/0/0 -> 1/1/0 @100 -> 1/0/1 @8100 -> 1/1/0 @9000 -> SEQ.REVERSE Alarm.
TS11 0/0/0 -> 1/1/0 @100 -> 0/0/0 @3000 -> SEQ.ABORT Info, Latch T.
TS12 0/0/0 Seq 1 -> 1/0/1 Seq 2 -> SEQ.NO_STAR Warning; 0/0/0 Seq 1 -> 1/0/1 Seq 5 -> SEQ.NO_STAR Info.
TS13 0/0/0 -> 1/1/0 @100 -> 1/0/1 @8100 -> 0/0/0 @20000 -> no condition (normal stop), Last Stable Off.
TS14 1/0/1 Seq 100 -> 0/0/0 Seq 1 (node restart) -> no condition, Last Stable Off, Last Seq 1.
TS15 error pass-through.

**`Tests\Starter\Test MDT Process Overload.vi`** (Previous Starter State Delta unless stated)
OV1 OL F, M T -> HEALTHY, Normal, no conditions, Tripped F.
OV2 first frame OL T, M F, Temperature 55 @2000 -> TRIPPED, Alarm, conditions [OL.TRIP], Trip Since 2000,
    Trip Starter State Delta, Trip Temperature C 55.
OV3 OL F M T @0 -> OL T M T @1000 -> TRIPPED, Alarm, Trip Since 1000.
OV4 ... -> OL T M T @4000 -> TRIPPED (not yet); -> OL T M T @4001 -> TRIPPED - MOTOR STILL ENERGISED,
    Critical, conditions [OL.TRIP, OL.ENERGISED].
OV5 OL T M F -> OL T M T -> TRIPPED - START WHILE TRIPPED, Critical, conditions [OL.TRIP, OL.START].
OV6 OL T M F @1000 (Previous Starter State Star) -> OL F M F @5000 -> HEALTHY, Normal, no conditions,
    Trip Starter State still Star, Trip Since still 1000.
OV7 first frame OL T, M T -> TRIPPED, Alarm (not START: no previous frame).
OV8 error pass-through.

**`Tests\Alarms\Test MDT Update Alarms.vi`** (W = Warning, A = Alarm)
UA1 [] + [X W latch F] @100 -> [X W Active T Ack F Raised At 100], Worst Warning.
UA2 [X W active, latch F] + [] -> [], Worst Normal.
UA3 [] + [Y A latch T] -> then + [] -> [Y Active F], Worst Alarm.
UA4 [Y A inactive latched] + [] + Acknowledge -> [], Worst Normal.
UA5 [Y A active latched] + [Y A] + Acknowledge -> [Y Active T Ack T].
UA6 [X W Ack T latch F active] + [X A latch T msg "m2"] -> [X A Latch T Ack F Message "m2"].
UA7 [Y A latched active msg "m1"] + [Y W msg "m3"] -> Level A, Message "m1".
UA8 [X W active latch F] + [] + Hold Active -> [X W Active T].
UA9 [Y A inactive latched] + [] + Hold Active + Acknowledge -> [].
UA10 [] + [P W, Q A latch T] -> [P, Q] in that order, Worst Alarm.
UA11 [X W Raised At 100 active] + [X W] @900 -> Raised At still 100.
UA12 [] + [X W, X A] -> one entry X (first occurrence: W).
UA13 error pass-through.

**`Tests\Alarms\Test MDT Measurement Conditions.vi`** (inputs from Process Voltage / Process
Temperature called with the stated Sample and Config, or constructed results)
MC1 all Normal -> no conditions.
MC2 Phase to Neutral, 215 x3 -> VOLT.Va, VOLT.Vb, VOLT.Vc, each Source `Voltage (phase-to-neutral)`,
    Warning, Latch F, Message beginning with its own channel name (`Va: ` ...); no VOLT.UNB.
MC3 Line to Line, Vab 359.9, Vbc Vca 400 -> VOLT.Vab, Source `Voltage (line-to-line)`, Alarm, Latch T
    (plus VOLT.UNB, Source `Voltage (NEMA line-voltage unbalance)`).
MC4 Line to Line 400/180/180 Running -> VOLT.Vbc and VOLT.Vca Critical, line-to-line (one lost phase,
    two channels); no VOLT.Va/Vb/Vc.
MC5 Phase to Neutral 230/230/0 Running -> VOLT.Vc Critical, phase-to-neutral; no VOLT.Vab/Vbc/Vca.
MC6 temperature -127 -> TEMP.SENSOR Alarm Latch T; temperature 72 -> TEMP.HIGH Warning Latch F.
MC7 constructed Voltage Result with Va Warning and empty Messages -> Message `Va: Warning`.
MC8 order: Phase to Neutral 215/230/230 (Va Warning, unbalance 4.44 % Warning) with 72 C -> codes
    VOLT.Va, VOLT.UNB, TEMP.HIGH in that order; VOLT.UNB Source `Voltage (Phase-voltage magnitude unbalance)`.
MC9 error pass-through.

**`Tests\Integration\Test MDT Process Sample.vi`** (unit level)
PS1 default Previous, fresh, 0/0/0, Line to Line 400 x3, 40 C, @1000 -> Data Fresh T, Updated At 1000,
    Off, Stopped, HEALTHY, arrangement Line to Line, Overall Normal, no alarms.
PS2 fresh 1/1/1 -> alarms contain SEQ.INTERLOCK Critical, Overall Critical.
PS3 Previous = a fresh 1/0/1 status, Data Fresh F -> Starter State Unknown, Run Status Unknown,
    Status Text `UNKNOWN - NO CURRENT DATA`, Overload State Text `UNKNOWN`, Data Fresh F,
    Voltage and Temperature equal to Previous, Alarms equal to Previous Alarms.
PS4 Phase to Neutral 230/230/0, 1/0/1 -> VOLT.Vc Critical; 0/0/0 -> Voltage.Vc Level and the VOLT.Vc
    condition drop to Alarm, but the alarm-list entry keeps Critical and its message (11.3: a lower
    level does not overwrite), so Overall Level stays Critical until the entry is cleared.
PS5 Previous Alarms [OL.TRIP inactive latched] + healthy sample + Acknowledge -> no alarms.
PS6 error pass-through.

**`Tests\Integration\Test MDT Integration Operation.vi`** and **`...Faults.vi`** - multi-frame
scenarios through Process Sample, one Results element per scenario (Detail names the failing frame
and field). Line to Line 400 x3 and 40 C unless stated.
I1 normal start/run/stop: 0/0/0 @0, 1/1/0 @2000, 1/1/0 @10000, 1/0/0 @10100, 1/0/1 @10200,
   1/0/1 @20000, 0/0/0 @22000 -> states Off, Star, Star, Transition, Delta, Delta, Off;
   Last Star Duration 8.1; no alarms at the end; Overall Normal.
I2 overload trip, contactors drop out: 1/0/1 @0, OL+1/0/1 @5000, OL+0/0/0 @6000, 0/0/0 @8000
   (relay reset), 0/0/0 @9000 + Acknowledge -> OL.TRIP present (Active F) after the reset,
   Trip Starter State Delta, no alarms after the acknowledgement.
I3 overload trip, contactor stays closed: 1/0/1 @0, OL+1/0/1 @1000, OL+1/0/1 @4001 ->
   TRIPPED - MOTOR STILL ENERGISED, OL.ENERGISED Critical.
I4 interlock failure: 0/0/0 @0, 1/1/1 @1000 -> RUNNING - INVALID, SEQ.INTERLOCK Critical latched,
   Overall Critical.
I5 phase loss while running, Line to Line: 1/0/1 with 400/180/180 -> VOLT.Vbc and VOLT.Vca Critical,
   Source line-to-line.
I6 the same fault measured Phase to Neutral: 1/0/1 with 230/230/0 -> VOLT.Vc Critical,
   phase-to-neutral, no line-to-line codes.
I7 temperature sensor fault while running: 1/0/1 -127 C @0, 1/0/1 40 C @2000 -> TEMP.SENSOR present
   (Active F, latched); 1/0/1 40 C @4000 + Acknowledge -> no alarms.
I8 stale data: 1/0/1 215 x3 Phase to Neutral @0 fresh (three VOLT warnings active), then one call
   with Data Fresh F, then 1/0/1 @6000 fresh -> the stale call shows Starter State and Run Status
   Unknown, Overload `UNKNOWN`, Data Fresh F and the same three warnings still Active; the last call
   shows Delta, Running, Data Fresh T.
I9 changeover overdue: 0/0/0 @0, 1/1/0 @1000, 1/1/0 @16001 -> SEQ.STAR_OVERDUE Warning active;
   1/0/1 @17000 -> warning gone (non-latching).
I10 start without star: 0/0/0 Seq 1, 1/0/1 Seq 2 -> SEQ.NO_STAR Warning latched.
Integration Operation = I1, I8, I9, I10; Integration Faults = I2-I7.

# Milestone 3: communication monitoring and data integrity

Scope: link states from frame timing and gateway heartbeats, sequence-number checks (gaps, duplicates,
node restarts), rejection of invalid packets, communication alarms in the alarm list, and one VI that
runs a whole monitoring cycle (link check, motor processing, alarms). Frame text parsing, the
checksum, the simulator, the dashboard and the serial (VISA) port are not part of Milestone 3: the
simulator and dashboard are Milestone 4, which also brings the frame format and parser that set
`Packet.Valid`.

## 13. Link model and assumptions

1. **Who sends what.** ESP32 #1 sends a Data frame every Frame Period s plus an event frame on every
   contactor or overload change (section 3, item 3). Every Data frame, periodic or event, carries the
   next `Seq` (U32, +1 per frame) and the node's own `Node Time ms`. ESP32 #2 (gateway) forwards each
   LoRa frame over USB and sends its own Heartbeat at an interval shorter than Heartbeat Timeout s.
   Any packet from the gateway (Data, Heartbeat, or one that fails validation) proves the gateway and
   the USB link are alive; only an accepted Data frame proves the motor node is alive.
2. **Packets reach LabVIEW already decoded** as `MDT Packet.ctl` (Kind, Valid, Sample). `Valid` is
   FALSE when the parser rejected the frame (format or checksum). Milestone 4 supplies the parser.
3. **Clock.** Link timing uses `PC Time ms`, the caller's millisecond tick (LabVIEW Tick Count),
   U32 with wrap-safe subtraction. Motor timing keeps using `Node Time ms` (section 3, item 3). The
   PC clock never enters the motor processing.
4. **Limits come from Config** (no timing constant anywhere else), all compared strictly (`>`):
   Stale ms = Stale Factor x Frame Period s x 1000 (6000), Lost ms = Lost Factor x Frame Period s x
   1000 (20000), Heartbeat ms = Heartbeat Timeout s x 1000 (15000).
5. **Order.** A single LoRa hop and a serial line deliver frames in order, so a repeated frame has the
   same Seq as the last one. A frame whose Seq goes backwards is a node restart only if its node clock
   also went backwards; otherwise it is rejected as invalid. A delayed old frame that also carries an
   older node time cannot be told from a restart (limitation, section 16).

## 14. Milestone 3 data model (new typedefs, `LabVIEW\SubVIs\Typedefs`)

| Typedef | Kind | Contents |
|---|---|---|
| MDT Link State.ctl | enum | No Data, OK, Stale, Node Lost, Gateway Lost |
| MDT Packet Kind.ctl | enum | None, Data, Heartbeat |
| MDT Packet Verdict.ctl | enum | None, Accepted, Heartbeat, Duplicate, Invalid |
| MDT Packet.ctl | cluster | Kind (Packet Kind), Valid, Sample (MDT Sample) |
| MDT Link Result.ctl | cluster | State (Link State), State Text, Level, Message, Initialized, Started At ms, Gateway Seen, Last Gateway Rx ms, Gateway Age ms, Data Seen, Last Data Rx ms, Data Age ms, Last Seq, Last Node Time ms, Last Verdict (Packet Verdict), Gap Frames, Restart Detected, Frames Accepted, Heartbeats, Duplicates, Invalid Packets, Missed Frames, Restarts |
| MDT Monitor.ctl | cluster | Link (Link Result), Status (MDT Status), Motor Alarms, Link Alarms (each an array of MDT Alarm) |

All times and counters are U32. The all-zero value of each cluster is the correct initial state.
`Last Verdict`, `Gap Frames` and `Restart Detected` describe the current call only.

Alarm codes (Source `Link`): `COMM.NO_DATA`, `COMM.STALE`, `COMM.NODE_LOST`, `COMM.GATEWAY_LOST`,
`COMM.SEQ_GAP`, `COMM.INVALID`, `COMM.RESTART`. Duplicates are counted but raise no alarm (a
repeated LoRa frame is harmless once rejected).

## 15. Milestone 3 behaviour

### 15.1 `MDT Packet Sequence.vi` (Packet, PC Time ms, Previous Link -> Link, Accept Sample)

Link starts as Previous Link with Last Verdict None, Gap Frames 0, Restart Detected F; Accept Sample F.
1. Kind None: nothing else changes.
2. Any other Kind, valid or not: Gateway Seen T, Last Gateway Rx ms = PC Time ms.
3. Valid F (Data or Heartbeat): Invalid Packets + 1, Last Verdict Invalid. Nothing else. (Kind None
   is "no packet this tick" whatever Valid says, so idle ticks never count as invalid packets.)
4. Heartbeat, Valid T: Heartbeats + 1, Last Verdict Heartbeat.
5. Data, Valid T, with S = Sample.Seq and N = Sample.Node Time ms:
   - not Data Seen: accept.
   - S = Last Seq: Duplicates + 1, Last Verdict Duplicate (rejected whatever its content).
   - S < Last Seq and N < Last Node Time ms: node restart. Restarts + 1, Restart Detected T, accept.
   - S < Last Seq and N >= Last Node Time ms: Invalid Packets + 1, Last Verdict Invalid.
   - S > Last Seq: Gap Frames = S - Last Seq - 1, Missed Frames + Gap Frames, accept.

   Accept: Accept Sample T, Last Verdict Accepted, Frames Accepted + 1, Data Seen T,
   Last Data Rx ms = PC Time ms, Last Seq = S, Last Node Time ms = N.

### 15.2 `MDT Link Timing.vi` (Link In, Config, PC Time ms -> Link)

Link starts as Link In (the Packet Sequence result).
1. Not Initialized: Started At ms = PC Time ms, Initialized T.
2. Gateway Age ms = PC Time ms - (Last Gateway Rx ms if Gateway Seen, else Started At ms).
   Data Age ms = PC Time ms - (Last Data Rx ms if Data Seen, else Started At ms). Wrap-safe U32.
3. State, first rule that holds: Gateway Age > Heartbeat ms -> Gateway Lost; Data Age > Lost ms ->
   Node Lost; not Data Seen -> No Data; Data Age > Stale ms -> Stale; otherwise OK.
4. State Text, Level and Message (`<a>` = Data Age ms / 1000, `<g>` = Gateway Age ms / 1000, each with
   one decimal and a period decimal point):

| State | State Text | Level | Message |
|---|---|---|---|
| No Data | `NO DATA` | Info | `No data received from the motor node yet` |
| OK | `OK` | Normal | (empty) |
| Stale | `STALE` | Warning | `Data stale: last valid frame <a> s ago` |
| Node Lost | `NODE LOST` | Alarm | `Motor node lost: no valid frame for <a> s` |
| Gateway Lost | `GATEWAY LOST` | Alarm | `Gateway lost: no serial traffic for <g> s` |

### 15.3 `MDT Check Link.vi` (Packet, Config, PC Time ms, Last Known Running, Previous Link -> Link, Accept Sample, Data Fresh, Conditions)

1. Packet Sequence, then Link Timing on its result.
2. Data Fresh = (State = OK). Stale readings are never fresh.
3. Conditions, Source `Link`, in this order:
   - State No Data: `COMM.NO_DATA`, Info, Latch F, Message = Link Message.
   - State Stale: `COMM.STALE`, Warning, Latch F, Message = Link Message.
   - State Node Lost / Gateway Lost: `COMM.NODE_LOST` / `COMM.GATEWAY_LOST`, Alarm, Latch T,
     Message = Link Message. If Last Known Running: Critical, and the Message gets
     ` while the motor was running (state unknown)` appended.
   - Gap Frames > 0: `COMM.SEQ_GAP`, Info, Latch T, `<n> frame(s) missed before Seq <S>`.
   - Last Verdict Invalid: `COMM.INVALID`, Warning, Latch T,
     `Invalid packet rejected (<Invalid Packets> since start)`.
   - Restart Detected: `COMM.RESTART`, Info, Latch T, `Motor node restarted (Seq <S> after <P>)`,
     P = Previous Link.Last Seq.

### 15.4 `MDT Monitor Cycle.vi` (Packet, Config, PC Time ms, Acknowledge, Previous Monitor -> Monitor, Alarms, Overall Level)

Called on every loop tick, whether or not a packet arrived (Kind None).
1. Last Known Running = Previous Monitor.Status.Overload.Previous Main Closed (main contactor in the
   last processed frame; FALSE before any frame).
2. Check Link (Packet, Config, PC Time ms, Last Known Running, Previous Monitor.Link).
3. Motor processing, exactly one of:
   - Accept Sample: Process Sample (Packet.Sample, Config, Data Fresh T, Acknowledge,
     Previous Status, Previous Motor Alarms).
   - not Data Fresh: Process Sample (Packet.Sample, Config, Data Fresh F, Acknowledge, Previous
     Status, Previous Motor Alarms). The Sample is ignored; starter, run and overload states show
     UNKNOWN, the last readings are kept with Data Fresh F, and the motor alarms are held (11.5).
   - otherwise (link OK, no new frame): Status = Previous Status; Motor Alarms = Update Alarms
     (Previous Motor Alarms, no conditions, Previous Status.Updated At ms, Acknowledge, Hold Active T);
     Status.Overall Level = its Worst Level. So Acknowledge works between frames.

   Duplicate and invalid packets never reach Process Sample, so they cannot change the motor state.
4. Link Alarms = Update Alarms (Previous Link Alarms, the Check Link conditions, PC Time ms,
   Acknowledge, Hold Active F). Their Raised At ms is PC time; motor alarms keep node time.
5. Alarms = Link Alarms followed by Motor Alarms. Overall Level = the higher of Status.Overall Level
   and the link Worst Level, chosen by comparison (no Max & Min on the Level enum).
6. Monitor = {Link, Status, Motor Alarms, Link Alarms}.

Recovery: the first accepted frame after a loss goes through Process Sample with Data Fresh T, so
live monitoring resumes from that frame. Latched link alarms stay (Active F) until acknowledged.

Pane 4834: Packet 0, Config 1, PC Time ms 2, Acknowledge 3, Previous Monitor 4, error in 5;
Monitor 14, Alarms 15, Overall Level 16, error out 19. Packet Sequence: Packet 0, PC Time ms 1,
Previous Link 2, error in 5; Link 14, Accept Sample 15, error out 19. Link Timing: Link In 0, Config 1,
PC Time ms 2, error in 5; Link 14, error out 19. Check Link: Packet 0, Config 1, PC Time ms 2,
Last Known Running 3, Previous Link 4, error in 5; Link 14, Accept Sample 15, Data Fresh 16,
Conditions 17, error out 19. error in passes to error out unchanged in all four.

## 16. Milestone 3 tests (framework-free, `LabVIEW\Tests\Link`, rules of 8.4)

Default Config unless stated. Times are PC Time ms (`@t`). `D<s> M/S/D` = valid Data packet with
Seq s and those contactor states, Node Time ms = t unless stated, Line to Line 400 x3, 40 C;
`H` = valid Heartbeat; `X` = packet with Valid F; `-` = no packet (Kind None). "Link fields" means a
constructed Previous Link.

**`Test MDT Link Timing.vi`**
LT1 first call @1000, nothing seen -> Initialized, Started At 1000, No Data, `NO DATA`, Info, ages 0.
LT2 Started 0, nothing seen: @15000 -> No Data; @15001 -> Gateway Lost, Gateway Age 15001,
    Message `Gateway lost: no serial traffic for 15.0 s`.
LT3 Started 0, gateway seen @10000, no data: @20000 -> No Data; @20001 -> Node Lost.
LT4 data and gateway @0: @6000 -> OK, empty Message; @6001 -> Stale, Warning,
    `Data stale: last valid frame 6.0 s ago`.
LT5 data @0, gateway = now: @20000 -> Stale; @20001 -> Node Lost, Alarm,
    `Motor node lost: no valid frame for 20.0 s`.
LT6 data and gateway @0: @15001 -> Gateway Lost (before Node Lost and over Stale); @25000 -> Gateway Lost.
LT7 wrap: data and gateway at 4294967000, @1000 -> Data Age 1296, OK.
LT8 Frame Period 1 s, Stale Factor 2, Lost Factor 5, Heartbeat Timeout 4 s: data @0, gateway = now:
    @2000 OK, @2001 Stale, @5001 Node Lost; data and gateway @0: @4001 Gateway Lost.
LT9 error pass-through.

**`Test MDT Packet Sequence.vi`**
PQ1 Kind None with Previous Gap Frames 3, Restart Detected T -> Gap Frames 0, Restart Detected F,
    Verdict None, Accept F, everything else unchanged.
PQ2 H @500, nothing seen -> Gateway Seen, Last Gateway Rx 500, Heartbeats 1, Verdict Heartbeat,
    Accept F, Data Seen F.
PQ3 first D7 Node 1000 @2000 -> Accept, Accepted, Frames Accepted 1, Data Seen, Last Data Rx 2000,
    Last Seq 7, Last Node Time 1000, Gap 0, Last Gateway Rx 2000.
PQ4 Last Seq 7 -> D8 -> Accept, Gap 0.
PQ5 Last Seq 7, Last Data Rx 2000 -> D7 (different contactor states) @2100 -> Duplicate, Accept F,
    Duplicates 1, Last Data Rx 2000, Last Gateway Rx 2100.
PQ6 Last Seq 7 -> D10 -> Accept, Gap Frames 2, Missed Frames 2.
PQ7 Last Seq 100, Last Node Time 500000 -> D1 Node 300 -> Accept, Restart Detected, Restarts 1,
    Gap 0, Last Seq 1, Last Node Time 300.
PQ8 Last Seq 100, Last Node Time 500000 -> D50 Node 600000 -> Invalid, Accept F, Invalid Packets 1,
    Last Seq 100.
PQ9 X (Kind Data, Seq 8) after Last Seq 7 @3000 -> Invalid, Accept F, Invalid Packets 1, Last Seq 7,
    Last Gateway Rx 3000.
PQ10 X (Kind Heartbeat) -> Invalid, Heartbeats unchanged.
PQ11 error pass-through.

**`Test MDT Check Link.vi`** (Last Known Running F unless stated; each case chains its calls)
CL1 first call `-` @0 -> No Data, Data Fresh F, Accept F, [COMM.NO_DATA Info Latch F].
CL2 D1 @0 -> OK, Accept T, Data Fresh T, no conditions.
CL3 D1 @0, H @6001 -> Stale, Data Fresh F, [COMM.STALE Warning Latch F].
CL4 D1 @0, H @10000, H @20001 -> Node Lost, [COMM.NODE_LOST Alarm Latch T], Message begins
    `Motor node lost`.
CL5 as CL4 with Last Known Running T -> Critical, Message ends
    ` while the motor was running (state unknown)`.
CL6 D1 @0, `-` @15001 -> [COMM.GATEWAY_LOST Alarm Latch T]; with Last Known Running T -> Critical.
CL7 D1 @0, D4 @2000 -> OK, Accept, [COMM.SEQ_GAP Info Latch T `2 frame(s) missed before Seq 4`].
CL8 D1 @0, X @1000 -> OK, Accept F, Data Fresh T,
    [COMM.INVALID Warning Latch T `Invalid packet rejected (1 since start)`].
CL9 D100 Node 500000 @0, D1 Node 300 @2000 -> [COMM.RESTART Info Latch T
    `Motor node restarted (Seq 1 after 100)`].
CL10 D1 @0, D1 @500 -> Accept F, Duplicates 1, Data Fresh T, no conditions.
CL11 D1 @0, X @7000 -> [COMM.STALE, COMM.INVALID] in that order.
CL12 error pass-through.

**`Test MDT Monitor Cycle.vi`**
MO1 first call D1 0/0/0 @1000 -> Link OK, Status Data Fresh T, Off, Stopped, no alarms,
    Overall Normal.
MO2 then `-` @1500 -> Status equal to the previous Status, no alarms.
MO3 Previous Motor Alarms [OL.TRIP Active F, Latch T], link OK, `-` + Acknowledge -> no alarms.
MO4 D1 1/0/1 @0, `-` @6001 -> Starter Unknown, Run Status Unknown, `UNKNOWN - NO CURRENT DATA`,
    Overload `UNKNOWN`, Data Fresh F, Voltage and Temperature equal to the previous ones,
    Alarms [COMM.STALE], Overall Warning.
MO5 D1 1/0/1 @0, D1 1/1/1 @500 (duplicate) -> Starter Delta, no SEQ.INTERLOCK, Duplicates 1.
MO6 D1 1/0/1 @0, X 1/1/1 @500 -> Starter Delta, Alarms [COMM.INVALID], Overall Warning.
MO7 D1 1/0/1 Phase to Neutral 215 x3 @0 (three VOLT warnings), H @20001 -> Alarms start with
    COMM.NODE_LOST Critical (motor was running) followed by the three VOLT entries; Overall Critical.
MO8 error pass-through.

**`Test MDT Integration Link States.vi`** (multi-tick, through Monitor Cycle)
L1 start-up without a gateway: `-` @0 and @15000 -> No Data, COMM.NO_DATA; `-` @15001 -> Gateway Lost,
   COMM.GATEWAY_LOST Alarm (not running), COMM.NO_DATA gone, Starter Unknown.
L2 normal: D1 0/0/0 @0, H @1000, D2 1/1/0 @2000, D3 1/1/0 @4000 -> OK at every tick, Data Fresh T,
   Starter Off, Off, Star, Star; no alarms.
L3 node loss while running and recovery: D1 1/0/1 @0, H @5000 (OK), H @6001 (Stale, Unknown,
   Data Fresh F), H @20001 (Node Lost, COMM.NODE_LOST Critical, COMM.STALE gone), D2 1/0/1 @22000
   (OK, Delta, Running, Data Fresh T, COMM.NODE_LOST Active F latched), `-` @23000 + Acknowledge
   (no alarms).
L4 heartbeat loss after node loss: D1 0/0/0 @0, H @10000, H @20000, `-` @20001 (Node Lost, Alarm),
   `-` @35000 (still Node Lost), `-` @35001 (Gateway Lost, COMM.GATEWAY_LOST Alarm active,
   COMM.NODE_LOST still listed, latched).
L5 gateway loss while running and recovery: D1 1/0/1 @0, `-` @6001 (Stale), `-` @15001 (Gateway Lost,
   COMM.GATEWAY_LOST Critical), D2 1/0/1 @16000 (OK, Delta, Running).
L6 stale and back without loss: D1 1/0/1 @0, H @6001 (Stale), D2 1/0/1 @7000 (OK, Delta, no alarms).

**`Test MDT Integration Link Integrity.vi`**
L7 duplicate: D1 0/0/0 @0, D2 1/1/0 @2000, D2 1/1/1 @2100, D3 1/1/0 @4000 -> after the duplicate
   Starter Star, no SEQ.INTERLOCK, Duplicates 1, no link alarm; after D3 Star, Star Since 2000.
L8 missing Seq: D1 0/0/0 @0, D2 1/1/0 @2000, D5 1/0/1 @8000 -> Missed Frames 2,
   COMM.SEQ_GAP `2 frame(s) missed before Seq 5`, Starter Delta, Last Star Duration 6.0.
L9 invalid packet: D1 1/0/1 @0, X 0/1/1 @1000, D2 1/0/1 @2000 -> after X: Starter Delta, COMM.INVALID
   Warning, Invalid Packets 1; after D2: OK, Delta, COMM.INVALID still listed (latched).
L10 communication loss with an overload alarm active: D1 1/0/1 @0, D2 OL+1/0/1 @2000 (OL.TRIP),
   D3 OL+0/0/0 @3000, H @9001 (Stale: Overload `UNKNOWN`, OL.TRIP still Active, COMM.STALE),
   H @23001 (Node Lost: COMM.NODE_LOST Alarm, main was open, OL.TRIP still Active, Overall Alarm),
   D4 0/0/0 @24000 (OK, HEALTHY, OL.TRIP and COMM.NODE_LOST both Active F, latched),
   `-` @25000 + Acknowledge (no alarms, Overall Normal).
L11 node restart: D100 1/0/1 Node 500000 @0, D1 0/0/0 Node 300 @2000 -> Restarts 1, COMM.RESTART Info,
   Starter Off, no SEQ.* condition.

Limitations: a delayed old frame carrying an older node time is taken as a restart (13, item 5); the
Raised At ms of link alarms is PC time while motor alarms use node time; duplicates are counted but
never alarmed; `Packet.Valid` is only as good as the future frame parser.

Milestone 3 status: Link Timing and Packet Sequence completed; Check Link and Monitor Cycle are built
as the first two components of Milestone 4; the multi-tick scenarios L1-L11 are deferred.

# Milestone 4: LabVIEW main dashboard

Scope: `MDT Check Link.vi` and `MDT Monitor Cycle.vi` (sections 15.3, 15.4), a packet simulator,
alarm history, trends, a JSON data interface, and `Main\Main Dashboard.vi`, the operator-facing
application. Not in scope: the web application and its backend, the mobile app, the serial (VISA)
port, the frame text format and parser, physical hardware.

## 17. Simulation model

The simulator replaces only the data source: it produces `MDT Packet` values exactly as the gateway
link will, and everything after the Packet is the real processing chain (Check Link, Process Sample,
Update Alarms). It is deterministic: the same controls and times give the same packets.

### 17.1 Typedefs (`LabVIEW\SubVIs\Typedefs`)

| Typedef | Kind | Contents |
|---|---|---|
| MDT Sim Supply.ctl | enum | Normal, Undervoltage, Unbalance, Phase Loss, Custom |
| MDT Sim Controls.ctl | cluster | Start, Stop (one-tick requests); Supply (Sim Supply); Custom Va V, Custom Vb V, Custom Vc V; Temperature Target C; Overload Trip; Temperature Sensor Fault; Node Silent; Gateway Silent; Inject Duplicate, Inject Invalid, Skip Frames (one-tick requests); Star Time s; Changeover Gap ms; Ambient C; Temperature Rate C per s; Ripple V; Heartbeat Period s |
| MDT Sim Motor State.ctl | cluster | Initialized, Run Latch, Main Closed, Star Closed, Delta Closed, Overload Tripped, Star Since ms, Gap Since ms, Last Tick ms, Temperature C, Noise Seed (U32) |
| MDT Sim Link State.ctl | cluster | Initialized, Seq, Last Frame ms, Last Heartbeat ms, Invalid Pending, Skip Pending, Last Data Packet (MDT Packet), Frames Sent, Frames Dropped |
| MDT Sim State.ctl | cluster | Motor (Sim Motor State), Link (Sim Link State) |

Dashboard defaults for the settings: Star Time s 8, Changeover Gap ms 80, Ambient C 25, Temperature
Rate C per s 0.5, Ripple V 0.5, Heartbeat Period s 5, Temperature Target C 60. The measurement frame
period is `Config.Frame Period s` (the same value the link monitor uses; 1-5 s for the LoRa target),
so the stale and lost limits always scale with the simulated frame period.

### 17.2 `MDT Sim Motor.vi` (Sim Controls, Config, PC Time ms, Previous Motor -> Sample, Contactor Changed, Motor)

t = PC Time ms; the simulated node clock equals t. First call (not Initialized): Temperature C =
Ambient C, Last Tick ms = t, contactors open, Initialized T. dt = (t - Last Tick ms) / 1000 s
(wrap-safe); Last Tick ms = t.

Starter, in this order:
1. Overload Trip T: Overload Tripped T, Run Latch F, all contactors open (the relay's 95-96 contact
   opens the coil circuit). Overload Trip F: Overload Tripped F (relay reset; the motor stays stopped).
2. Stop T: Run Latch F, all contactors open.
3. Start T, Run Latch F and not Overload Tripped: Run Latch T, Main T, Star T, Delta F, Star Since ms = t.
4. Run Latch, Star closed and t - Star Since ms >= Star Time s x 1000: Star F (main only), Gap Since ms = t.
5. Run Latch, Main closed, Star and Delta open and t - Gap Since ms >= Changeover Gap ms: Delta T.

Contactor Changed = Main, Star, Delta or Overload Tripped differs from Previous Motor.
Start and Stop in the same call would run steps 2 and 3 literally (the motor starts), so the
dashboard gives Stop priority: it never sends Start in a tick in which Stop is pressed.

Phase voltages (V = Config.Rated Phase Voltage V): Normal (V, V, V); Undervoltage (0.87V, 0.87V,
0.87V); Unbalance (V, V, 0.92V); Phase Loss (V, V, 0); Custom (Custom Va V, Custom Vb V, Custom Vc V).
Ripple: each non-zero phase value gets Ripple V x (2u - 1), with u = seed / 2^32 from the generator
seed = seed x 1664525 + 1013904223 (U32 wrap), three draws per call in the order Va, Vb, Vc.
Line voltages from phasors 120 degrees apart: Vab = sqrt(Va^2 + Va Vb + Vb^2), Vbc and Vca likewise.
Phase Loss (phase C conductor open): Vbc = Vca = Vab / 2, because the open terminal floats to the
midpoint of the other two. This is a simplified fault signature for demonstration.

Temperature: target = Temperature Target C while Main is closed, else Ambient C; Temperature C moves
towards the target by at most Temperature Rate C per s x dt. This is a demonstration ramp, not the
postponed thermal model. Sample Temperature C = -127 when Temperature Sensor Fault, else Temperature C.

Sample: Seq 0 (set by Sim Link), Node Time ms = t, Received At default, the six voltages, Temperature
C, Main/Star/Delta Closed, Overload Tripped.

### 17.3 `MDT Sim Link.vi` (Sample, Contactor Changed, Sim Controls, Config, PC Time ms, Previous Link Sim -> Packet, Link Sim)

First call: Last Frame ms = t - Frame Period ms (a frame goes out at once), Last Heartbeat ms = t,
Initialized T. Inject Invalid sets Invalid Pending; Skip Frames sets Skip Pending.
Frame Due = Contactor Changed, or t - Last Frame ms >= Config.Frame Period s x 1000 (an event frame on
every contactor or overload change, as ESP32 #1 will send; section 3, item 3).
Packet, first rule that applies:
1. Gateway Silent: Kind None. A due frame is still counted as sent by the node and lost (Seq + 1,
   Last Frame ms = t, Frames Dropped + 1). No heartbeats.
2. Inject Duplicate and Last Data Packet.Sample.Seq > 0: Packet = Last Data Packet (same Seq, same
   content).
3. Frame Due: Seq = Seq + 1 (+ 3 more if Skip Pending; Skip Pending F); Last Frame ms = t; Packet =
   {Data, Valid = not Invalid Pending, Sample with that Seq}; Invalid Pending F. If Node Silent: Kind
   None instead and Frames Dropped + 1; else Frames Sent + 1 and, when valid, Last Data Packet = Packet.
4. t - Last Heartbeat ms >= Heartbeat Period s x 1000: Packet = {Heartbeat, Valid T}; Last Heartbeat
   ms = t.
5. Otherwise Kind None.

Pane 4835 (Sample 0, Contactor Changed 1, Sim Controls 2, Config 3, PC Time ms 4, Previous Link Sim 5,
error in 7; Packet 20, Link Sim 21, error out 27).

### 17.4 `MDT Simulate Sample.vi` (Sim Controls, Config, PC Time ms, Previous Sim -> Packet, Sim)

Sim Motor, then Sim Link with its Sample and Contactor Changed. Pane 4834 (Sim Controls 0, Config 1,
PC Time ms 2, Previous Sim 3, error in 5; Packet 14, Sim 15, error out 19).

## 18. Alarm history (`MDT Alarm History.vi`)

Typedefs: `MDT Alarm Event Kind.ctl` (enum Raised, Escalated, Cleared, Acknowledged, Removed) and
`MDT Alarm Event.ctl` (Time (timestamp), Event, Code, Source, Level, Message).

Inputs Previous Alarms 0, Alarms 1, Time 2, History Limit 3 (I32), Previous History 4, error in 5;
outputs History 14, error out 19. For each entry of Alarms, in order, with P = the entry of Previous
Alarms with the same Code: no P -> Raised; otherwise, in this order, Level > P.Level -> Escalated,
P.Active and not Active -> Cleared, not P.Active and Active -> Raised, Acknowledged and not
P.Acknowledged -> Acknowledged. Then each entry of Previous Alarms whose Code is not in Alarms ->
Removed. Each event takes Time and the entry's Code, Source, Level and Message (Removed: the
previous entry's). New events go to the FRONT of History (newest first) in the order found; History
is then cut to History Limit entries (History Limit <= 0 means 200).

## 19. Dashboard cycle (`MDT Dashboard Cycle.vi`)

One call per dashboard loop tick. Typedef `MDT Dashboard State.ctl` = {Sim (Sim State), Monitor
(MDT Monitor), History (array of MDT Alarm Event)}. Pane 4835: Sim Controls 0, Config 1, PC Time ms 2,
Time 3 (timestamp), Acknowledge 4, Previous Dashboard 5, error in 7; Dashboard 20, Packet 21,
Alarms 22, Overall Level 23, Trend 24, error out 27.
1. Simulate Sample (Sim Controls, Config, PC Time ms, Previous Dashboard.Sim) -> Packet.
2. Monitor Cycle (Packet, Config, PC Time ms, Acknowledge, Previous Dashboard.Monitor) -> Monitor,
   Alarms, Overall Level.
3. Alarm History (previous Link Alarms followed by previous Motor Alarms, Alarms, Time, 200,
   Previous Dashboard.History).
4. Trend = [Va, Vb, Vc, Vab, Vbc, Vca, Temperature C] from Monitor.Status: each channel's Volts when
   Data Fresh and the channel is Measured, else NaN; Temperature C when Data Fresh and no Sensor
   Fault, else NaN. Stale data therefore leaves a gap in the trend instead of a flat line.

## 20. Data interface for the web application (`MDT Snapshot JSON.vi`)

Inputs Monitor 0, Alarms 1, Overall Level 2, Time 3, error in 5; outputs JSON 14, error out 19. The
snapshot, schema `mdt.snapshot.v1`, is one JSON object; enums are written as their item text, times
as ISO 8601 UTC, numbers in SI units with a period decimal point, NaN as `null`:

```
{ "schema": "mdt.snapshot.v1", "time": "2026-12-16T10:15:30.123Z",
  "overall_level": "Normal",
  "motor":    { "data_fresh": true, "status_text": "RUNNING - DELTA", "starter_state": "Delta",
                "run_status": "Running", "starter_level": "Normal", "starter_message": "",
                "last_star_duration_s": 8.1 },
  "overload": { "tripped": false, "state_text": "HEALTHY", "level": "Normal",
                "trip_starter_state": "Unknown", "trip_temperature_c": 0.0 },
  "voltage":  { "arrangement": "Line to Line",
                "channels": [ { "name": "Va", "basis": "phase-to-neutral", "volts": null,
                                "measured": false, "sensor_fault": false, "phase_loss": false,
                                "level": "Normal" }, ... six entries Va, Vb, Vc, Vab, Vbc, Vca ... ],
                "phase_average_v": 230.9, "phase_average_estimated": true,
                "line_average_v": 400.0, "line_average_estimated": false,
                "unbalance_pct": 0.2, "unbalance_basis": "NEMA line-voltage unbalance",
                "unbalance_level": "Normal", "level": "Normal" },
  "temperature": { "c": 64.2, "sensor_fault": false, "level": "Normal", "message": "" },
  "link":     { "state": "OK", "state_text": "OK", "level": "Normal", "message": "",
                "data_age_ms": 1200, "gateway_age_ms": 1200, "frames_accepted": 412,
                "heartbeats": 80, "duplicates": 0, "invalid_packets": 0, "missed_frames": 0,
                "restarts": 0 },
  "alarms":   [ { "code": "OL.TRIP", "source": "Overload", "level": "Alarm",
                  "message": "...", "active": true, "latched": true, "acknowledged": false } ] }
```

`volts` and `c` are `null` whenever the value is not current (data not fresh, channel not measured,
or sensor fault), so a client can never show a stale reading as live. The dashboard can write the
latest snapshot to a file once per second (`Write snapshot file` with its path, off by default);
the transport to the web backend (file, TCP or HTTP) is to be agreed when the web application is
designed. Section 21 lists every state, level and alarm code a client must handle.

## 21. Data model reference for clients

- Levels (ordered): Normal, Info, Warning, Alarm, Critical.
- Starter State: Unknown, Off, Star, Transition, Delta, Invalid. Run Status: Unknown, Stopped, Running.
- Link State: No Data, OK, Stale, Node Lost, Gateway Lost.
- Status texts: section 5 table, plus `UNKNOWN - NO CURRENT DATA`; overload texts HEALTHY, TRIPPED,
  TRIPPED - MOTOR STILL ENERGISED, TRIPPED - START WHILE TRIPPED, UNKNOWN.
- Alarm codes: SEQ.* and OL.* (section 10), VOLT.Va ... VOLT.Vca, VOLT.UNB, TEMP.SENSOR, TEMP.HIGH
  (11.4), COMM.* (section 14). An alarm entry is removed when it is inactive and either unlatched or
  acknowledged (11.3).
- Every rating and threshold is a placeholder (section 2) until replaced with verified motor data.

## 22. `Main\Main Dashboard.vi`

The operator application: a 1600 x 900 front panel in the grey ISA-101 style (grey background, colour
only for Warning amber, Alarm red, Critical flashing red, and every state also in text), listed at the
top level of `MotorTwin.lvproj`.

Panel: a header (title, SIMULATION badge with "placeholder ratings", large motor status text coloured
by the overall level, active / unacknowledged alarm counts); MOTOR (RUNNING / STOPPED, OFF - STAR -
DELTA lamps, last star duration); OVERLOAD (state text and lamp, trip record); SUPPLY VOLTAGE (Va, Vb,
Vc labelled phase-to-neutral and Vab, Vbc, Vca labelled line-to-line, each with a level lamp and
"not measured" when the arrangement does not measure it, averages, unbalance % and basis);
TEMPERATURE (thermometer, value, level lamp, warning / alarm limits); COMMUNICATION (link state lamp
and text, data age, frames accepted, missed, duplicates, invalid, restarts); a tab control with
Active Alarms (table and ACKNOWLEDGE), Alarm History, Trends (voltage chart with the six channels,
temperature chart, about 5 minutes of history), Settings (Config fields, frame period 1-5 s,
simulator settings) and Data Interface (latest JSON snapshot and the snapshot-file option); and a
SIMULATION CONTROL column (START, STOP, supply condition selector with custom sliders, temperature
target, overload trip, temperature sensor fault, node silent, gateway silent, inject duplicate,
inject invalid, skip frames).

Loop: a 100 ms timed while loop holding the Dashboard State in a shift register; each tick builds Sim
Controls from the panel (button presses become one-tick requests), calls Dashboard Cycle with the
Tick Count and the current time, updates every indicator, colours lamps by level, appends the trend
point to the charts and, when enabled, writes the snapshot file once per second. Config starts from
MDT Default Config.vi and is edited on the Settings tab. The EXIT button and any error end the loop;
an error is shown on the panel.

## 23. Milestone 4 tests (framework-free, rules of 8.4)

- `Test MDT Check Link.vi` (CL1-CL12) and `Test MDT Monitor Cycle.vi` (MO1-MO8): section 16.
- `Test MDT Sim Motor.vi`, `Test MDT Sim Link.vi`, `Test MDT Alarm History.vi`, `Test MDT Snapshot
  JSON.vi`: cases derived from 17-20 (starter timing, supply conditions, phasor line voltages, the
  phase-loss signature, temperature ramp, packet rules 1-5, history events and limit, JSON fields and
  nulls).
- `Test MDT Dashboard Scenarios.vi`: every demonstration condition run through Dashboard Cycle with a
  synthetic clock in 100 ms ticks, Default Config unless stated: DS1 start and star-to-delta
  (RUNNING - STAR, then RUNNING - DELTA after the star time, no alarms); DS2 stop (STOPPED - OFF);
  DS3 normal operation for 60 s (link OK, no alarms, Overall Normal); DS4 overload trip (TRIPPED,
  OL.TRIP, motor stops; reset and acknowledge clear it); DS5 high temperature (TEMP.HIGH Warning
  then Alarm); DS6 phase loss (Line to Line: VOLT.Vbc and VOLT.Vca Critical; Phase to Neutral:
  VOLT.Vc Critical); DS7 undervoltage (line channels Alarm); DS8 unbalance (VOLT.UNB); DS9 node loss
  while running (STALE with UNKNOWN states, then NODE LOST Critical, heartbeats keep the gateway
  alive); DS10 gateway loss (GATEWAY LOST Critical); DS11 recovery (OK and live states within one
  frame period, latched COMM alarm until acknowledged, COMM.SEQ_GAP for the frames lost); DS12
  duplicate and invalid injection (motor state unchanged, COMM.INVALID); DS13 frame period 1 s and
  5 s (link limits scale).
- Live tests of `Main Dashboard.vi`: run for a set time while pressing panel buttons and reading
  indicators (start -> star -> delta, overload, node silent, acknowledge), plus screenshots and a
  manual test checklist.
