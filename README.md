# EEE3206 Motor Digital Twin

A LabVIEW-based digital twin for monitoring a three-phase induction motor with star-delta starter, with a planned mobile-friendly web interface.

## Project status

| Component | Status |
|---|---|
| LabVIEW monitoring engine | Complete (51 subVIs, 246 tests passing) |
| Main Dashboard application | Complete (simulation mode) |
| JSON data interface (mdt.snapshot.v1) | Complete |
| Physical hardware integration | Not started |
| Node.js backend | Complete (mock + LabVIEW file/HTTP ingestion; branch `feature/web-application`) |
| Next.js web application | Complete (6 monitoring sections, responsive) |
| LabVIEW → web live integration | Not yet verified against a running Main Dashboard.vi |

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
WebApp/            Web application (Node.js backend + Next.js dashboard)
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
| [WEB_APPLICATION_HANDOVER.md](Documentation/WEB_APPLICATION_HANDOVER.md) | Web application status, decisions, findings, limitations |

## For web developers

Start with [WEB_DEVELOPMENT_HANDOVER.md](Documentation/WEB_DEVELOPMENT_HANDOVER.md), then read [DATA_INTERFACE.md](Documentation/DATA_INTERFACE.md) for the JSON schema your application will consume.

## Web application quick start

```bash
cd WebApp
npm install
npm run dev:mock        # terminal 1: backend with labelled mock data
npm run dev:frontend    # terminal 2: dashboard on http://localhost:3000
```

To use LabVIEW instead of mock data, enable **Snapshot Enable** in Main Dashboard.vi and start the backend with
`SNAPSHOT_FILE=<Snapshot Path> npm run dev:backend`. Full instructions: [WebApp/README.md](WebApp/README.md);
design decisions, findings and limitations: [WEB_APPLICATION_HANDOVER.md](Documentation/WEB_APPLICATION_HANDOVER.md).

## Requirements

- **LabVIEW:** 2026 Q3 (26.3) 64-bit
- **Web app:** Node.js 20+ (Express, TypeScript, Zod, ws), Next.js 15, React 19, Tailwind CSS
