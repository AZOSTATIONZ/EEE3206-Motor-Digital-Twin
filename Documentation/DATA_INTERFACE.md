# Data Interface — mdt.snapshot.v1

**Date:** 2026-12-17
**Source VI:** `LabVIEW\SubVIs\Dashboard\MDT Snapshot JSON.vi`
**Schema identifier:** `mdt.snapshot.v1`

---

## 1. Overview

The snapshot is a single JSON object produced by MDT Snapshot JSON.vi on every dashboard tick. It contains the complete motor monitoring state at that instant. The dashboard can write this JSON to a file once per second when Snapshot Enable is TRUE.

**Conventions:**
- Enums are written as their item text (e.g. `"Normal"`, `"Star"`)
- Timestamps are ISO 8601 UTC with milliseconds (e.g. `"2026-12-17T21:45:15.360Z"`)
- Numbers are in SI units with a period decimal point
- NaN values are written as JSON `null`
- `volts` and `c` are `null` whenever the value is not current (data not fresh, channel not measured, or sensor fault)

## 2. Top-level fields

| Field | Type | Description |
|---|---|---|
| `schema` | string | Always `"mdt.snapshot.v1"` |
| `time` | string | ISO 8601 UTC timestamp of the snapshot |
| `overall_level` | string | Worst level across all subsystems |

**Possible `overall_level` values:** `"Normal"`, `"Info"`, `"Warning"`, `"Alarm"`, `"Critical"` (ordered from least to most severe)

## 3. `motor` object

| Field | Type | Unit | Description |
|---|---|---|---|
| `data_fresh` | boolean | — | TRUE when the last data frame is current (link OK) |
| `status_text` | string | — | Human-readable motor status |
| `starter_state` | string | — | Starter contactor state |
| `run_status` | string | — | Motor run state |
| `starter_level` | string | — | Starter subsystem alarm level |
| `starter_message` | string | — | Starter alarm or status message (empty when normal) |
| `last_star_duration_s` | number | seconds | Duration of the last star stage (0.0 if none measured) |

**Possible `status_text` values:**
- `"STOPPED - OFF"`, `"RUNNING - STAR"`, `"RUNNING - DELTA"`, `"RUNNING - CHANGEOVER"`
- `"STOPPED - TRANSITION"`, `"STOPPED - INVALID"`, `"RUNNING - INVALID"`
- `"UNKNOWN - NO CURRENT DATA"` (when data is stale or lost)

**Possible `starter_state` values:** `"Unknown"`, `"Off"`, `"Star"`, `"Transition"`, `"Delta"`, `"Invalid"`

**Possible `run_status` values:** `"Unknown"`, `"Stopped"`, `"Running"`

## 4. `overload` object

| Field | Type | Unit | Description |
|---|---|---|---|
| `tripped` | boolean | — | TRUE when the overload relay has tripped |
| `state_text` | string | — | Overload state description |
| `level` | string | — | Overload alarm level |
| `trip_starter_state` | string | — | Starter state at the moment of the trip |
| `trip_temperature_c` | number | °C | Temperature at the moment of the trip |

**Possible `state_text` values:**
- `"HEALTHY"` — overload not tripped
- `"TRIPPED"` — overload tripped, contactor dropped out normally
- `"TRIPPED - MOTOR STILL ENERGISED"` — tripped but main contactor still closed after dropout timeout
- `"TRIPPED - START WHILE TRIPPED"` — start attempted while tripped
- `"UNKNOWN"` — data not fresh

## 5. `voltage` object

| Field | Type | Unit | Description |
|---|---|---|---|
| `arrangement` | string | — | Measurement arrangement |
| `channels` | array | — | 6 channel objects (see below) |
| `phase_average_v` | number | V | Average of measured phase-to-neutral channels |
| `phase_average_estimated` | boolean | — | TRUE if derived from line voltages via ÷√3 |
| `line_average_v` | number | V | Average of measured line-to-line channels |
| `line_average_estimated` | boolean | — | TRUE if derived from phase voltages via ×√3 |
| `unbalance_pct` | number | % | Voltage unbalance percentage |
| `unbalance_basis` | string | — | Unbalance calculation method |
| `unbalance_level` | string | — | Unbalance alarm level |
| `level` | string | — | Worst voltage alarm level across all channels |

**Possible `arrangement` values:** `"Phase to Neutral"`, `"Line to Line"`, `"Both"`

**Possible `unbalance_basis` values:**
- `"NEMA line-voltage unbalance"` — computed from measured line-to-line voltages
- `"Phase-voltage magnitude unbalance"` — computed from measured phase-to-neutral voltages
- `"Unbalance unavailable"` — insufficient valid channels

### 5.1 Channel objects

The `channels` array always contains exactly 6 entries in this order: Va, Vb, Vc, Vab, Vbc, Vca.

| Field | Type | Unit | Description |
|---|---|---|---|
| `name` | string | — | Channel name: `"Va"`, `"Vb"`, `"Vc"`, `"Vab"`, `"Vbc"`, `"Vca"` |
| `basis` | string | — | `"phase-to-neutral"` for Va/Vb/Vc, `"line-to-line"` for Vab/Vbc/Vca |
| `volts` | number or null | V | Voltage reading, or `null` if not measured or sensor fault |
| `measured` | boolean | — | TRUE if this channel is measured in the current arrangement |
| `sensor_fault` | boolean | — | TRUE if the reading is out of valid range |
| `phase_loss` | boolean | — | TRUE if the voltage is below the phase loss threshold |
| `level` | string | — | Channel alarm level |

**Handling unmeasured channels:** when the voltage arrangement is `"Line to Line"`, the phase-to-neutral channels (Va, Vb, Vc) will have `measured: false` and `volts: null`. When the arrangement is `"Phase to Neutral"`, the line-to-line channels (Vab, Vbc, Vca) will have `measured: false` and `volts: null`.

## 6. `temperature` object

| Field | Type | Unit | Description |
|---|---|---|---|
| `c` | number or null | °C | Temperature reading, or `null` if sensor fault or data not fresh |
| `sensor_fault` | boolean | — | TRUE if the reading is outside valid range (-20 to 200 °C) |
| `level` | string | — | Temperature alarm level |
| `message` | string | — | Temperature alarm message (empty when normal) |

## 7. `link` object

| Field | Type | Unit | Description |
|---|---|---|---|
| `state` | string | — | Link state |
| `state_text` | string | — | Human-readable link state |
| `level` | string | — | Communication alarm level |
| `message` | string | — | Communication status message |
| `data_age_ms` | integer | ms | Time since last valid data frame |
| `gateway_age_ms` | integer | ms | Time since any serial traffic |
| `frames_accepted` | integer | — | Total accepted data frames since start |
| `heartbeats` | integer | — | Total heartbeats received |
| `duplicates` | integer | — | Total duplicate frames rejected |
| `invalid_packets` | integer | — | Total invalid packets rejected |
| `missed_frames` | integer | — | Total frames missed (sequence gaps) |
| `restarts` | integer | — | Total node restarts detected |

**Possible `state` / `state_text` values:**

| state | state_text | level | Meaning |
|---|---|---|---|
| `"No Data"` | `"NO DATA"` | Info | No data frame received yet |
| `"OK"` | `"OK"` | Normal | Communication healthy |
| `"Stale"` | `"STALE"` | Warning | No data frame for > Stale Factor × Frame Period |
| `"Node Lost"` | `"NODE LOST"` | Alarm | No data frame for > Lost Factor × Frame Period |
| `"Gateway Lost"` | `"GATEWAY LOST"` | Alarm | No serial traffic for > Heartbeat Timeout |

## 8. `alarms` array

Each element is an alarm currently in the alarm list. The array may be empty.

| Field | Type | Description |
|---|---|---|
| `code` | string | Alarm code identifier |
| `source` | string | Subsystem that raised the alarm |
| `level` | string | Alarm severity level |
| `message` | string | Human-readable alarm description |
| `active` | boolean | TRUE if the condition is currently present |
| `latched` | boolean | TRUE if the alarm persists until acknowledged |
| `acknowledged` | boolean | TRUE if the operator has acknowledged this alarm |

### 8.1 All alarm codes

| Code | Source | Trigger |
|---|---|---|
| `SEQ.INTERLOCK` | Starter | Star and delta both closed |
| `SEQ.GAP` | Starter | Transitional contactor state held too long |
| `SEQ.STAR_OVERDUE` | Starter | Star-to-delta changeover overdue |
| `SEQ.EARLY` | Starter | Changeover too early |
| `SEQ.ABORT` | Starter | Start abandoned during star |
| `SEQ.NO_STAR` | Starter | Started without star stage |
| `SEQ.REVERSE` | Starter | Back to star without stopping |
| `OL.TRIP` | Overload | Overload relay tripped |
| `OL.ENERGISED` | Overload | Motor still energised after trip |
| `OL.START` | Overload | Start attempted while tripped |
| `VOLT.Va` ... `VOLT.Vca` | Voltage | Individual channel alarm |
| `VOLT.UNB` | Voltage | Voltage unbalance alarm |
| `TEMP.HIGH` | Temperature | Over-temperature |
| `TEMP.SENSOR` | Temperature | Temperature sensor fault |
| `COMM.NO_DATA` | Link | No data received yet |
| `COMM.STALE` | Link | Data frame stale |
| `COMM.NODE_LOST` | Link | Motor node lost |
| `COMM.GATEWAY_LOST` | Link | Gateway lost |
| `COMM.SEQ_GAP` | Link | Sequence gap (missed frames) |
| `COMM.INVALID` | Link | Invalid packet rejected |
| `COMM.RESTART` | Link | Node restart detected |

## 9. Example valid JSON

This is an actual snapshot captured from Main Dashboard.vi running with Motor Start pressed (motor in STAR state, Line to Line arrangement):

```json
{
  "schema": "mdt.snapshot.v1",
  "time": "2026-12-17T21:45:15.360Z",
  "overall_level": "Normal",
  "motor": {
    "data_fresh": true,
    "status_text": "RUNNING - STAR",
    "starter_state": "Star",
    "run_status": "Running",
    "starter_level": "Normal",
    "starter_message": "",
    "last_star_duration_s": 0.0
  },
  "overload": {
    "tripped": false,
    "state_text": "HEALTHY",
    "level": "Normal",
    "trip_starter_state": "Unknown",
    "trip_temperature_c": 0.0
  },
  "voltage": {
    "arrangement": "Line to Line",
    "channels": [
      {
        "name": "Va",
        "basis": "phase-to-neutral",
        "volts": null,
        "measured": false,
        "sensor_fault": false,
        "phase_loss": false,
        "level": "Normal"
      },
      {
        "name": "Vb",
        "basis": "phase-to-neutral",
        "volts": null,
        "measured": false,
        "sensor_fault": false,
        "phase_loss": false,
        "level": "Normal"
      },
      {
        "name": "Vc",
        "basis": "phase-to-neutral",
        "volts": null,
        "measured": false,
        "sensor_fault": false,
        "phase_loss": false,
        "level": "Normal"
      },
      {
        "name": "Vab",
        "basis": "line-to-line",
        "volts": 395.7,
        "measured": true,
        "sensor_fault": false,
        "phase_loss": false,
        "level": "Normal"
      },
      {
        "name": "Vbc",
        "basis": "line-to-line",
        "volts": 396.3,
        "measured": true,
        "sensor_fault": false,
        "phase_loss": false,
        "level": "Normal"
      },
      {
        "name": "Vca",
        "basis": "line-to-line",
        "volts": 399.5,
        "measured": true,
        "sensor_fault": false,
        "phase_loss": false,
        "level": "Normal"
      }
    ],
    "phase_average_v": 229.3,
    "phase_average_estimated": true,
    "line_average_v": 397.2,
    "line_average_estimated": false,
    "unbalance_pct": 0.6,
    "unbalance_basis": "NEMA line-voltage unbalance",
    "unbalance_level": "Normal",
    "level": "Normal"
  },
  "temperature": {
    "c": 25.0,
    "sensor_fault": false,
    "level": "Normal",
    "message": ""
  },
  "link": {
    "state": "OK",
    "state_text": "OK",
    "level": "Normal",
    "message": "",
    "data_age_ms": 1300,
    "gateway_age_ms": 1300,
    "frames_accepted": 3,
    "heartbeats": 0,
    "duplicates": 0,
    "invalid_packets": 0,
    "missed_frames": 0,
    "restarts": 0
  },
  "alarms": []
}
```

## 10. Notes for client implementations

1. **Always check `data_fresh`** before displaying motor state. When FALSE, show "NO DATA" or "UNKNOWN" rather than the last known state.
2. **Always check `measured`** on each voltage channel. Unmeasured channels have `volts: null` — do not display them as 0 V.
3. **Handle `null` voltages and temperatures** — these represent NaN in LabVIEW and indicate the value is not current.
4. **Phase average may be estimated** — check `phase_average_estimated` and `line_average_estimated` to show an "(est.)" label.
5. **The alarm list may contain inactive latched alarms** — show these differently from active alarms.
6. **All thresholds are placeholders** until replaced with verified motor nameplate data.
7. **The `time` field** is the LabVIEW PC clock at snapshot time, not the motor node's clock.
