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

### 8.4 Every Milestone 1 VI
Executable (no broken wires), no unexpected coercion dots (type mismatches), error in / error out
present, descriptions written, offline audit clean, and `LabVIEW\Scratch\Temperature_Test.vi`
unchanged (SHA-256 13915B2ADEAF282DC301DE754C3B1C9E88E3295BA3E0BC05DB3A33567992E32A).
