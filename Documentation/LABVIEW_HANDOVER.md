# LabVIEW Handover — EEE3206 Motor Digital Twin

**Date:** 2026-12-17
**LabVIEW version:** 2026 Q3 (26.3), 64-bit
**Repository:** `E:\NUST\EEE3206-Motor-Digital-Twin`
**Latest commit:** `65b27cc` (M4: rebuild Main Dashboard with full monitoring indicators)

---

## 1. Project structure

```
E:\NUST\EEE3206-Motor-Digital-Twin\
├── Documentation\
│   ├── LabVIEW-Design.md           # Full specification (sections 1-23)
│   └── (this handover package)
├── LabVIEW\
│   ├── MotorTwin.lvproj            # LabVIEW project file
│   ├── Main\
│   │   └── Main Dashboard.vi       # Operator application (top-level)
│   ├── SubVIs\
│   │   ├── Processing\             # M1+M2 signal processing VIs
│   │   ├── Link\                   # M3 communication monitoring VIs
│   │   ├── Simulation\             # M4 simulator VIs
│   │   ├── Dashboard\              # M4 dashboard logic VIs
│   │   └── Typedefs\               # 29 typedef controls (.ctl)
│   ├── Tests\
│   │   ├── Core\                   # Config and starter decoder tests
│   │   ├── Voltage\                # Voltage processing tests
│   │   ├── Temperature\            # Temperature processing tests
│   │   ├── Starter\                # Starter sequence and overload tests
│   │   ├── Alarms\                 # Alarm update and measurement condition tests
│   │   ├── Integration\            # Multi-frame integration tests
│   │   ├── Link\                   # Communication monitoring tests
│   │   ├── Simulation\             # Simulator tests
│   │   ├── Dashboard\              # Dashboard cycle and snapshot tests
│   │   ├── Support\                # Test framework (MDT Test Result.ctl, MDT Test Summary.vi)
│   │   └── Run All MDT Tests.vi    # Master regression runner
│   ├── Scratch\
│   │   └── Temperature_Test.vi     # Protected file (do not modify)
│   └── Design\
│       └── build-contract.json     # Build contract for all 51 subVIs
```

## 2. Main Dashboard.vi architecture

Main Dashboard.vi is the top-level operator application. It is NOT a subVI — it is listed at the target level in MotorTwin.lvproj and uses connector pane 4833.

**Loop structure:** a 100 ms timed While Loop with a Dashboard State shift register. Each tick:

1. Reads panel controls (Motor Start, Motor Stop, Sim Controls cluster, Acknowledge, Snapshot Enable/Path, Config, EXIT)
2. Motor Start/Stop are top-level latched booleans that override the Sim Controls.Start/Stop fields via Bundle By Name
3. Calls MDT Dashboard Cycle.vi with Tick Count (ms) and current timestamp
4. Unbundles all results to 52 front-panel indicators
5. Writes snapshot JSON to file when Snapshot Enable is TRUE (once per second, via a timer shift register and Case Structure)
6. EXIT button or any error ends the loop

**Controls (inputs):** Config, Sim Controls, Acknowledge, Motor Start, Motor Stop, EXIT, Snapshot Enable, Snapshot Path, error in

**Indicators (outputs):** 52 total — Motor Status, Overall Level, all voltage channels (6× Volts/Measured/Level), averages, unbalance, overload state/tripped/level, starter state/level/message/duration, temperature level/fault/message, communication stats (8 counters/ages), link level, alarms array, history array, voltage trend, temperature trend, JSON string, Config (read-only display), error out

## 3. All VIs and their responsibilities

### M1 — Core processing (SubVIs\Processing)

| VI | Purpose |
|---|---|
| MDT Default Config.vi | Returns placeholder configuration values |
| MDT Decode Starter.vi | Combinational decode of contactor auxiliary contacts to starter state |
| MDT Classify Band.vi | Classifies a value against 4 alarm limits |
| MDT Hysteresis Debounce.vi | Debounces level changes with hysteresis |
| MDT Process Voltage Channel.vi | Processes one voltage channel (measured, sensor fault, phase loss, level) |
| MDT Voltage Statistics.vi | Averages, sqrt(3) estimates, unbalance calculation |
| MDT Process Voltage.vi | Processes all 6 voltage channels into a Voltage Result |
| MDT Process Temperature.vi | Temperature classification with sensor fault detection |

### M2 — Motor state and alarms (SubVIs\Processing)

| VI | Purpose |
|---|---|
| MDT Track Starter Sequence.vi | Star-to-delta sequence tracking with timing rules |
| MDT Starter Sequence Rules.vi | Helper: applies transition and time rules |
| MDT Process Overload.vi | Overload relay state processing |
| MDT Update Alarms.vi | Alarm list management (raise, escalate, clear, acknowledge, remove) |
| MDT Measurement Conditions.vi | Converts voltage/temperature results to alarm conditions |
| MDT Process Sample.vi | Processes one complete measurement sample into motor status |

### M3 — Communication monitoring (SubVIs\Link)

| VI | Purpose |
|---|---|
| MDT Link Timing.vi | Computes link state from data/gateway ages |
| MDT Packet Sequence.vi | Sequence number validation (duplicates, gaps, restarts) |
| MDT Check Link.vi | Combines timing and sequence into link status and conditions |
| MDT Monitor Cycle.vi | Full monitoring cycle: link check + motor processing + alarms |

### M4 — Simulation and dashboard (SubVIs\Simulation, SubVIs\Dashboard)

| VI | Purpose |
|---|---|
| MDT Sim Motor.vi | Simulates motor contactor states, voltages, and temperature |
| MDT Simulate Sample.vi | Wraps Sim Motor for the dashboard cycle |
| MDT Sim Link.vi | Simulates LoRa link (frame timing, heartbeats, faults) |
| MDT Classify Alarm Event.vi | Classifies alarm list changes into history events |
| MDT Alarm History.vi | Maintains alarm event history list |
| MDT Dashboard Cycle.vi | One dashboard tick: simulate → monitor → history → trend |
| MDT Snapshot JSON.vi | Builds mdt.snapshot.v1 JSON string from monitor state |

## 4. Processing pipeline

```
Sim Controls + Config
        │
        ▼
  MDT Sim Motor ──► Sample + Contactor Changed
        │
        ▼
  MDT Sim Link ──► Packet (MDT Packet)
        │
        ▼
  MDT Check Link ──► Link Result + Accept Sample + Data Fresh + Conditions
        │
        ├─── Accept Sample ───► MDT Process Sample
        │                           ├── MDT Track Starter Sequence
        │                           │      └── MDT Decode Starter
        │                           ├── MDT Process Overload
        │                           ├── MDT Process Voltage
        │                           │      ├── MDT Process Voltage Channel (×6)
        │                           │      │      ├── MDT Classify Band
        │                           │      │      └── MDT Hysteresis Debounce
        │                           │      └── MDT Voltage Statistics
        │                           ├── MDT Process Temperature
        │                           ├── MDT Measurement Conditions
        │                           └── MDT Update Alarms (Motor)
        │
        └── MDT Update Alarms (Link) ──► Alarms + Overall Level
                                              │
                                              ▼
                                   MDT Alarm History
                                              │
                                              ▼
                                   MDT Snapshot JSON ──► JSON string
```

When hardware replaces the simulator, only the top two boxes change (MDT Sim Motor and MDT Sim Link are replaced by VISA serial read + frame parser). Everything below MDT Check Link remains identical.

## 5. Simulation architecture

The simulator produces MDT Packet values that are indistinguishable from what the gateway link will provide. It is deterministic: the same controls and timestamps produce the same packets.

**Motor model (MDT Sim Motor.vi):** simulates contactor switching (star → transition → delta with configurable timing), temperature ramp toward a target, six voltage channels with configurable supply conditions (Normal, Undervoltage, Unbalance, Phase Loss, Custom), and overload relay state.

**Link model (MDT Sim Link.vi):** simulates frame timing (periodic + event frames), heartbeats, sequence numbers, and fault injection (duplicate, invalid, skip frames, node silent, gateway silent).

**Key simulation parameters:**
- Star Time: configurable (default 8 s)
- Changeover Gap: configurable (default 80 ms)
- Frame Period: from Config (default 2 s, range 1-5 s)
- Heartbeat Period: configurable (default 5 s)
- Temperature Rate: configurable (default 0.5 °C/s)

## 6. How to open and run the application

1. Open `LabVIEW\MotorTwin.lvproj` in LabVIEW 2026 Q3 64-bit
2. In the Project Explorer, double-click `Main Dashboard.vi` (at the top level, under My Computer)
3. Click the Run arrow (or Ctrl+R) on Main Dashboard.vi's front panel
4. The dashboard starts in STOPPED - OFF state with simulated voltage readings
5. Click EXIT to stop the dashboard loop

## 7. How to operate the simulation controls

| Control | Action |
|---|---|
| **Motor Start** | Latched boolean — press to start the motor (enters STAR, then transitions to DELTA) |
| **Motor Stop** | Latched boolean — press to stop the motor |
| **Sim Controls.Supply** | Enum selector: Normal, Undervoltage, Unbalance, Phase Loss, Custom |
| **Sim Controls.Custom Va/Vb/Vc V** | Individual phase voltages when Supply = Custom |
| **Sim Controls.Temperature Target C** | Temperature the motor ramps toward while running |
| **Sim Controls.Overload Trip** | Boolean — simulates overload relay trip |
| **Sim Controls.Temperature Sensor Fault** | Boolean — simulates broken temperature sensor |
| **Sim Controls.Node Silent** | Boolean — simulates motor node communication loss |
| **Sim Controls.Gateway Silent** | Boolean — simulates complete gateway loss |
| **Sim Controls.Inject Duplicate** | Momentary — injects one duplicate packet |
| **Sim Controls.Inject Invalid** | Momentary — injects one invalid packet |
| **Sim Controls.Skip Frames** | Momentary — skips 3 sequence numbers |
| **Acknowledge** | Clears acknowledged latched alarms |

**Demo sequence example — normal start/run/stop:**
1. Press Motor Start → status shows RUNNING - STAR
2. After ~8 s → automatically transitions to RUNNING - DELTA
3. Temperature ramps from 25°C toward 60°C (default target)
4. Press Motor Stop → status shows STOPPED - OFF
5. Temperature ramps back toward 25°C (ambient)

## 8. How to configure voltage and temperature thresholds

The Config cluster on Main Dashboard.vi's front panel contains all thresholds. Currently it is a read-only indicator populated from MDT Default Config.vi at startup.

**To change thresholds at design time:** modify the constants in MDT Default Config.vi.

**To change thresholds at runtime:** this requires a manual LabVIEW edit — convert Config from an indicator to a control inside a Settings tab (see section 11).

**Placeholder thresholds (must be replaced with verified motor data):**

| Parameter | Value | Unit |
|---|---|---|
| Rated Phase / Line Voltage | 230 / 400 | V |
| Voltage Warning / Alarm | ±5% / ±10% | of rated |
| Phase Loss | 50% | of rated |
| Voltage Hysteresis | 1% | of rated |
| Unbalance Warning / Alarm | 2% / 5% | NEMA |
| Temperature Warning / Alarm | 70 / 85 | °C |
| Temperature Hysteresis | 3 | °C |
| Temperature Valid Range | -20 to 200 | °C |
| Star Time Min / Max | 2 / 15 | s |
| Transition Max | 500 | ms |
| Overload Dropout Timeout | 3 | s |
| Frame Period | 2 | s |
| Stale / Lost Factor | 3× / 10× | frame periods |
| Heartbeat Timeout | 15 | s |
| Debounce Frames | 2 | frames |

## 9. How alarms and communication monitoring work

### Alarm system

The alarm system uses a list-based model with these behaviours:
- **Raise:** a new condition creates an alarm entry with Raised At timestamp
- **Escalate:** if a condition's level increases, the alarm level updates and Acknowledged resets to FALSE
- **Clear:** when a condition stops, the alarm becomes inactive (Active = FALSE)
- **Acknowledge:** pressing Acknowledge sets all alarms' Acknowledged flag to TRUE
- **Remove:** an alarm is removed when it is inactive AND either not latched OR acknowledged
- **Latching:** alarms at Alarm level or above are latched — they persist until acknowledged even after the condition clears

Alarm codes: SEQ.* (starter sequence), OL.* (overload), VOLT.* (voltage channels and unbalance), TEMP.* (temperature), COMM.* (communication).

### Communication monitoring

Link states: No Data → OK → Stale → Node Lost → Gateway Lost

- **OK:** last valid data frame within Stale Factor × Frame Period (default 6 s)
- **Stale:** no valid data frame for > 6 s but gateway still alive
- **Node Lost:** no valid data frame for > Lost Factor × Frame Period (default 20 s)
- **Gateway Lost:** no serial traffic for > Heartbeat Timeout (default 15 s)

When the link is not OK, motor starter and overload states show UNKNOWN and Data Fresh becomes FALSE. The last voltage and temperature readings are preserved but marked stale. Recovery is automatic: the first accepted frame restores live monitoring.

## 10. How to run the 246-test regression suite

1. Open `LabVIEW\MotorTwin.lvproj`
2. Open `Tests\Run All MDT Tests.vi`
3. Click Run (Ctrl+R)
4. Check the Results array — Total should be 246, Passed 246, Failed 0
5. The Summary Text indicator shows `246 tests: 246 passed, 0 failed`

The suite calls 23 test VIs across all milestones:

| Folder | Test VIs | Tests |
|---|---|---|
| Core | Test MDT Default Config, Test MDT Decode Starter | 9 + 9 = 18 |
| Voltage | Test MDT Classify Band, Test MDT Hysteresis Debounce, Test MDT Process Voltage Channel, Test MDT Process Voltage | 12 + 9 + 16 + 19 = 56 |
| Temperature | Test MDT Process Temperature | 18 |
| Starter | Test MDT Track Starter Sequence, Test MDT Process Overload | 15 + 8 = 23 |
| Alarms | Test MDT Update Alarms, Test MDT Measurement Conditions | 13 + 9 = 22 |
| Integration | Test MDT Process Sample, Test MDT Integration Operation, Test MDT Integration Faults | 6 + 4 + 6 = 16 |
| Link | Test MDT Link Timing, Test MDT Packet Sequence, Test MDT Check Link, Test MDT Monitor Cycle | 9 + 11 + 12 + 8 = 40 |
| Simulation | Test MDT Sim Motor, Test MDT Sim Link | 9 + 12 = 21 |
| Dashboard | Test MDT Alarm History, Test MDT Dashboard Scenarios, Test MDT Snapshot JSON | 11 + 13 + 8 = 32 |
| **Total** | **23 VIs** | **246** |

## 11. Remaining manual front panel refinements

These are cosmetic and layout tasks that cannot be performed via the LabVIEW MCP. The processing logic is complete.

| Task | How to do it in LabVIEW | Priority |
|---|---|---|
| **Front panel layout** | Arrange the 52 indicators into labelled sections using Flat Frame decorations with section titles (Motor, Voltage, Temperature, Overload, Communication, Alarms). Set background to light grey (RGB 210,210,210). | High |
| **Waveform Charts** | Delete the Voltage Trend array indicator, place a Waveform Chart, wire the 6-element array subset to its input. Same for Temperature Trend. This gives real-time scrolling traces. | High |
| **Tab Control** | Create a Tab Control with pages: Active Alarms, Alarm History, Trends, Settings, Data Interface. Move the relevant indicators into each page. | High |
| **Level-to-colour lamps** | Add Round LED indicators next to each Level enum. Add a Case Structure on the Level value that sets the LED's Colors.On property via a Property Node (Normal=green, Warning=amber, Alarm=red, Critical=flashing red). | Medium |
| **NaN display suppression** | For voltage channels where Measured = FALSE, either hide the Volts indicator or format NaN as "---" using a Format Into String with a conditional. | Medium |
| **Runtime Config editing** | On the Settings tab, place Config fields as controls (not indicators). Read them on each loop tick. | Medium |
| **ISA-101 styling** | Grey background, monochrome decorations, colour reserved for status. Title bar with "SIMULATION" badge. | Low |

## 12. Project paths and Git commit references

### Git history (M3 + M4)

| Commit | Description |
|---|---|
| `65b27cc` | M4: rebuild Main Dashboard with full monitoring indicators |
| `a17f80d` | M4 final: update Run All MDT Tests (246/246 pass) |
| `9e2f239` | M4 component 8: Main Dashboard operator application |
| `42f3989` | M4 component 7: snapshot JSON (mdt.snapshot.v1) |
| `8057e3a` | M4 component 6: dashboard cycle and scenario tests |
| `07cb90e` | M4 component 5: alarm history |
| `79d04cf` | M4 component 4: simulated link (Sim Link, Simulate Sample) |
| `83bdb4a` | M4 component 3: simulated motor (Sim Motor) |
| `d4f4d01` | M4: typedefs and build contract |
| `b20e691` | M4 component 2: Monitor Cycle |
| `5c673c6` | M4 component 1: Check Link; M4 specification |
| `b273b1d` | M3 component 2: packet sequence |
| `71ee297` | M3 component 1: link timing |
| `3ebebc3` | M3 foundation |

### Key file paths

| File | Path |
|---|---|
| LabVIEW project | `LabVIEW\MotorTwin.lvproj` |
| Main Dashboard | `LabVIEW\Main\Main Dashboard.vi` |
| Build contract | `LabVIEW\Design\build-contract.json` |
| Design specification | `Documentation\LabVIEW-Design.md` |
| Typedefs | `LabVIEW\SubVIs\Typedefs\` (29 .ctl files) |
| Temperature_Test | `LabVIEW\Scratch\Temperature_Test.vi` (SHA-256: `13915B2A...92E32A`) |
| Test framework | `LabVIEW\Tests\Support\` |
| Regression runner | `LabVIEW\Tests\Run All MDT Tests.vi` |
