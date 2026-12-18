# Web Development Handover — EEE3206 Motor Digital Twin

**Date:** 2026-12-18
**Prepared for:** New Claude account responsible for web application development

---

## 1. Project overview and objective

**EEE3206 — Motor Digital Twin**

Design and implement a LabVIEW-based digital twin for monitoring a three-phase induction motor controlled using a star-delta starter, with a mobile-friendly web interface.

The system monitors five parameters:
- Three-phase voltage (3 or 6 channels depending on sensor wiring)
- Motor temperature (1 channel)
- Star/Delta/Main contactor states (3 digital)
- Overload relay trip state (1 digital)

The web application is the **operator-facing dashboard** — it consumes processed data from LabVIEW and presents it. It does not independently calculate, invent, or simulate motor measurements.

## 2. Complete system architecture

```
Physical Motor + Sensors
    → Arduino Mega (sensor hub)
    → ESP32 #1 (LoRa transmitter, motor node)
    → LoRa wireless link
    → ESP32 #2 (LoRa receiver, gateway)
    → USB serial
    → PC running LabVIEW (Main Dashboard.vi)
    → Node.js backend (Express, TypeScript)
    → WebSocket
    → Next.js web application (React, TypeScript)
    → Phone / Desktop browser dashboard
```

**LabVIEW is the authoritative monitoring and processing engine.**
The web application receives already-processed data. It must not replicate LabVIEW's processing logic.

## 3. Current implementation status

### Completed (LabVIEW)
- 51 subVIs covering all motor monitoring processing
- 29 type definitions (data model)
- Main Dashboard.vi — top-level operator application with 52 indicators
- Full simulation engine (motor, link, sample generation)
- Communication monitoring (link timing, packet sequence, stale/lost detection)
- Alarm system (classification, history, acknowledgement)
- JSON data interface: `mdt.snapshot.v1` schema
- 246 automated tests, all passing
- 6 engineering handover documents

### Not yet implemented
- Physical hardware integration (Arduino Mega, ESP32 nodes, LoRa)
- Node.js backend
- Next.js web application
- LabVIEW TCP server or HTTP endpoint for real-time data delivery to Node.js

### Currently using simulation
The LabVIEW application runs with a built-in motor and link simulator. When physical hardware is connected, only the data input stage changes — all processing logic remains identical.

## 4. Existing LabVIEW project structure

```
E:\NUST\EEE3206-Motor-Digital-Twin\
├── LabVIEW/
│   ├── MotorTwin.lvproj              ← LabVIEW project file
│   ├── Main/
│   │   └── Main Dashboard.vi         ← Top-level application
│   ├── SubVIs/
│   │   ├── Processing/               ← Core monitoring VIs (14 VIs)
│   │   ├── Link/                     ← Communication monitoring (4 VIs)
│   │   ├── Simulation/               ← Motor + link simulator (3 VIs)
│   │   ├── Dashboard/                ← Dashboard cycle, alarms, JSON (4 VIs)
│   │   └── Typedefs/                 ← Data type definitions (29 .ctl files)
│   ├── Tests/                        ← 246 automated tests (23 test VIs)
│   ├── Design/
│   │   └── build-contract.json       ← VI specifications and contracts
│   └── Scratch/
│       └── Temperature_Test.vi       ← Protected file, do not modify
├── Documentation/
│   ├── LabVIEW-Design.md             ← Full design specification (1066 lines)
│   ├── LABVIEW_HANDOVER.md           ← LabVIEW project walkthrough
│   ├── SYSTEM_ARCHITECTURE.md        ← End-to-end system architecture
│   ├── DATA_INTERFACE.md             ← JSON schema reference ★ READ THIS FIRST
│   ├── HARDWARE_INTEGRATION_PLAN.md  ← Physical hardware plan
│   ├── WEB_INTEGRATION_GUIDE.md      ← How to consume LabVIEW data
│   ├── FINAL_ACCEPTANCE_REPORT.md    ← Test results and verification
│   └── WEB_DEVELOPMENT_HANDOVER.md   ← This document
├── Hardware/                          ← Empty, for future Arduino/ESP32 code
├── WebApp/                            ← Empty, for the web application
└── TestData/                          ← Empty, for test fixtures
```

## 5. Main Dashboard VI location

**File:** `LabVIEW/Main/Main Dashboard.vi`

This is the top-level LabVIEW application. It runs a timed While Loop at 100 ms that:
1. Generates simulated sensor data (or reads serial in production)
2. Processes all monitoring data through the subVI pipeline
3. Produces the `mdt.snapshot.v1` JSON string
4. Optionally writes the JSON to a file (Snapshot Enable + Snapshot Path controls)

The JSON string indicator on the front panel and the snapshot file are the data interfaces the web application can consume.

## 6. Actual telemetry data contract

**Schema:** `mdt.snapshot.v1`
**Full reference:** `Documentation/DATA_INTERFACE.md`

The JSON snapshot contains the complete motor state at one instant:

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
      {"name": "Va", "basis": "phase-to-neutral", "volts": null, "measured": false, "sensor_fault": false, "phase_loss": false, "level": "Normal"},
      {"name": "Vb", "basis": "phase-to-neutral", "volts": null, "measured": false, "sensor_fault": false, "phase_loss": false, "level": "Normal"},
      {"name": "Vc", "basis": "phase-to-neutral", "volts": null, "measured": false, "sensor_fault": false, "phase_loss": false, "level": "Normal"},
      {"name": "Vab", "basis": "line-to-line", "volts": 395.7, "measured": true, "sensor_fault": false, "phase_loss": false, "level": "Normal"},
      {"name": "Vbc", "basis": "line-to-line", "volts": 396.3, "measured": true, "sensor_fault": false, "phase_loss": false, "level": "Normal"},
      {"name": "Vca", "basis": "line-to-line", "volts": 399.5, "measured": true, "sensor_fault": false, "phase_loss": false, "level": "Normal"}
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

**Key rules for consuming this data:**
- `volts` and `c` can be `null` — display "---" or "N/A", never "0"
- Check `measured === true` before displaying a voltage channel
- Check `motor.data_fresh` — when `false`, motor state is unknown
- `phase_average_estimated` and `line_average_estimated` indicate derived values
- All alarm levels: `"Normal"`, `"Info"`, `"Warning"`, `"Alarm"`, `"Critical"`
- Always validate `schema === "mdt.snapshot.v1"` before processing

## 7. Expected LabVIEW-to-Node.js communication

**The LabVIEW front panel JSON indicator is NOT accessible over HTTP.** LabVIEW indicators are only visible inside the LabVIEW IDE.

Three options exist (see `Documentation/WEB_INTEGRATION_GUIDE.md` for details):

| Option | Method | Status | Recommended for |
|---|---|---|---|
| **A** | Shared file (LabVIEW writes JSON to disk, Node.js reads it) | Implemented | Prototyping |
| **B** | TCP server in LabVIEW (line-delimited JSON over TCP) | Not yet built | Production |
| **C** | LabVIEW Web Service (REST endpoint) | Not yet built | Alternative |

**For initial web development, use Option A:**
1. LabVIEW writes `snapshot.json` to a known path once per second
2. Node.js reads the file on a timer (every 500 ms)
3. Node.js broadcasts via WebSocket to browser clients

**For the web app to work without LabVIEW running**, create a mock/sample data server that serves the same JSON schema. Use the example JSON in section 6 above.

## 8. Expected Node.js-to-frontend communication

```
Node.js Backend (Express + TypeScript)
  ├── Data ingestion (file read or TCP client)
  ├── REST API endpoints:
  │   ├── GET /api/snapshot      ← latest complete snapshot
  │   ├── GET /api/motor         ← motor status only
  │   ├── GET /api/voltage       ← voltage readings
  │   ├── GET /api/temperature   ← temperature reading
  │   ├── GET /api/link          ← communication status
  │   ├── GET /api/alarms        ← current alarm list
  │   └── GET /api/history       ← alarm history (server-side storage)
  └── WebSocket server (port 8080)
      └── Broadcasts full snapshot on each update
```

The browser connects via WebSocket for real-time updates and uses REST for initial load and history.

## 9. Required web application functionality

### Backend (Node.js + Express + TypeScript)
- Read LabVIEW snapshot JSON (file-based initially, TCP later)
- Validate incoming data against `mdt.snapshot.v1` schema
- Broadcast snapshots via WebSocket
- Serve REST API endpoints
- Store alarm history in memory (or simple database)
- Handle disconnection and reconnection gracefully

### Frontend (Next.js + React + TypeScript)
- **Motor status panel:** RUNNING/STOPPED indicator with colour by alarm level
- **Voltage display:** show only measured channels, hide unmeasured, label estimated averages
- **Temperature gauge:** current reading with warning/alarm zones
- **Overload status:** trip state, trip record
- **Communication panel:** link state, data age, frame counters
- **Alarm list:** active alarms, colour-coded by level
- **Alarm history:** table of past alarm events
- **Voltage trend chart:** real-time line chart of measured voltages
- **Temperature trend chart:** real-time temperature trace
- **Responsive layout:** mobile-first, works on phone screens
- **Auto-reconnect:** WebSocket reconnection with exponential backoff

### Colour scheme (ISA-101 industrial style)
| Level | Colour |
|---|---|
| Normal | Green or grey |
| Info | Blue |
| Warning | Amber/yellow |
| Alarm | Red |
| Critical | Flashing red |

## 10. What to build first

**Recommended build order:**

1. **TypeScript types** — define the `MotorSnapshot` interface matching the JSON schema (see `Documentation/WEB_INTEGRATION_GUIDE.md` section 5.1 for complete types)
2. **Mock data server** — serves sample `mdt.snapshot.v1` JSON so frontend development can proceed without LabVIEW running
3. **WebSocket server** — broadcasts snapshot data to connected clients
4. **Dashboard layout** — responsive page with panels for motor, voltage, temperature, link, alarms
5. **Motor status component** — the simplest visual indicator
6. **Voltage panel** — channels with measured/unmeasured handling
7. **Communication panel** — link state and counters
8. **Alarm list** — active alarms with level colours
9. **Trend charts** — voltage and temperature over time (store recent snapshots client-side)
10. **File-based ingestion** — read LabVIEW snapshot file, replace mock data

## 11. What is still outstanding

| Item | Owner | Status |
|---|---|---|
| LabVIEW TCP server (Option B) | LabVIEW developer | Not started |
| LabVIEW front panel visual refinements | LabVIEW developer | Documented, not started |
| Physical hardware integration | Hardware team | Not started |
| Node.js backend | Web developer (you) | Not started |
| Next.js frontend | Web developer (you) | Not started |
| End-to-end integration testing | Both | After backend + TCP server |

## 12. What you must NOT modify

| Item | Reason |
|---|---|
| Any file in `LabVIEW/` | These are the working LabVIEW source files |
| `Documentation/LabVIEW-Design.md` | Full design specification |
| `Documentation/LABVIEW_HANDOVER.md` | LabVIEW project walkthrough |
| `Documentation/DATA_INTERFACE.md` | Authoritative JSON schema reference |
| `Documentation/SYSTEM_ARCHITECTURE.md` | System architecture |
| `Documentation/HARDWARE_INTEGRATION_PLAN.md` | Hardware integration plan |
| `Documentation/FINAL_ACCEPTANCE_REPORT.md` | Acceptance test results |
| `LabVIEW/Scratch/Temperature_Test.vi` | Protected file (SHA-256 verified) |
| The `mdt.snapshot.v1` JSON schema | The web app must conform to it, not change it |

**You may:**
- Add files to `WebApp/`
- Add web-related documentation to `Documentation/`
- Modify `README.md` to add web application setup instructions
- Add web-related entries to `.gitignore`

## 13. Documents to read first

In this order:
1. `Documentation/DATA_INTERFACE.md` — the JSON schema you will consume
2. `Documentation/WEB_INTEGRATION_GUIDE.md` — how to build the web app
3. `Documentation/SYSTEM_ARCHITECTURE.md` — the full signal chain
4. `Documentation/LABVIEW_HANDOVER.md` — what LabVIEW does and how
5. This document — web development scope and constraints
