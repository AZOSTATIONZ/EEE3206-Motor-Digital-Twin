# EEE3206 Motor Digital Twin

A LabVIEW-based digital twin for monitoring a three-phase induction motor with star-delta starter, with a planned mobile-friendly web interface.

## Project status

| Component | Status |
|---|---|
| LabVIEW monitoring engine | Complete (51 subVIs, 246 tests passing) |
| Main Dashboard application | Complete (simulation mode) |
| JSON data interface (mdt.snapshot.v1) | Complete |
| Physical hardware integration | Not started |
| Node.js backend | Not started |
| Next.js web application | Not started |

## System architecture

```
Motor Sensors → Arduino Mega → ESP32 (LoRa TX) → ESP32 (LoRa RX) → USB → LabVIEW → Node.js → Next.js
```

LabVIEW is the authoritative monitoring and processing engine. The web application consumes processed data — it does not independently calculate motor measurements.

## Repository structure

```
LabVIEW/           LabVIEW project (MotorTwin.lvproj)
  Main/            Main Dashboard.vi (top-level application)
  SubVIs/          Processing, Link, Simulation, Dashboard, Typedefs
  Tests/           246 automated tests
  Design/          Build contract and specifications
Documentation/     Engineering handover documents
WebApp/            Web application (not yet started)
Hardware/          Arduino/ESP32 code (not yet started)
```

## Documentation

| Document | Description |
|---|---|
| [DATA_INTERFACE.md](Documentation/DATA_INTERFACE.md) | JSON schema reference (mdt.snapshot.v1) |
| [WEB_INTEGRATION_GUIDE.md](Documentation/WEB_INTEGRATION_GUIDE.md) | How to build the web app |
| [WEB_DEVELOPMENT_HANDOVER.md](Documentation/WEB_DEVELOPMENT_HANDOVER.md) | Web developer handover |
| [SYSTEM_ARCHITECTURE.md](Documentation/SYSTEM_ARCHITECTURE.md) | End-to-end system architecture |
| [LABVIEW_HANDOVER.md](Documentation/LABVIEW_HANDOVER.md) | LabVIEW project walkthrough |
| [HARDWARE_INTEGRATION_PLAN.md](Documentation/HARDWARE_INTEGRATION_PLAN.md) | Physical hardware plan |
| [FINAL_ACCEPTANCE_REPORT.md](Documentation/FINAL_ACCEPTANCE_REPORT.md) | Acceptance test results |

## For web developers

Start with [WEB_DEVELOPMENT_HANDOVER.md](Documentation/WEB_DEVELOPMENT_HANDOVER.md), then read [DATA_INTERFACE.md](Documentation/DATA_INTERFACE.md) for the JSON schema your application will consume.

## Requirements

- **LabVIEW:** 2026 Q3 (26.3) 64-bit
- **Web app (planned):** Node.js, Express, TypeScript, Next.js, React
