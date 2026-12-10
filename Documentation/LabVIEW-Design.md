# EEE3206 Motor Digital Twin: LabVIEW design (Milestone 1)

Status: approved architecture, Milestone 1 in progress. LabVIEW 2026 Q3 (26.3), 64-bit.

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
