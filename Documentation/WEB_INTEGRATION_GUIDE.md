# Web Integration Guide — EEE3206 Motor Digital Twin

**Date:** 2026-12-17

---

## 1. Overview

This guide explains how to build an independent web application that consumes the LabVIEW JSON data interface. LabVIEW is the data source; the web application is a separate system.

## 2. How LabVIEW exposes the JSON data

**The JSON string indicator on the front panel is NOT accessible over HTTP.** LabVIEW front panel indicators are only visible inside the LabVIEW IDE — they are not network-accessible by default.

There are three options for making the JSON data available to Node.js:

### Option A: Shared file (simplest, recommended for prototyping)

LabVIEW writes the JSON snapshot to a file once per second (Snapshot Enable = TRUE, Snapshot Path set). Node.js reads the file.

**How it works:**
1. In Main Dashboard.vi, set Snapshot Enable = TRUE
2. Set Snapshot Path to a known location (e.g. `C:\MotorTwin\snapshot.json`)
3. Node.js reads the file on a timer (e.g. every 500 ms)
4. Node.js broadcasts the JSON to WebSocket clients

**Pros:** no LabVIEW modification needed; already implemented.
**Cons:** 1 s update latency; file I/O overhead; requires LabVIEW and Node.js on the same machine (or a shared network drive).

### Option B: TCP server in LabVIEW (recommended for production)

Add a TCP Listener VI to Main Dashboard.vi that sends the JSON snapshot to connected TCP clients.

**How it works:**
1. Add a parallel While Loop in Main Dashboard.vi (or a separate VI)
2. The loop opens a TCP Listener on a port (e.g. 5000)
3. On each dashboard tick, send the latest JSON string to all connected clients (line-delimited: one JSON object per line, terminated by `\n`)
4. Node.js connects as a TCP client and reads lines

**LabVIEW implementation (new VI or new loop in Main Dashboard):**
- TCP Listen on port 5000
- Accept connections, maintain a list of client connection IDs
- On each tick (or when the JSON changes), TCP Write the JSON + `\n` to each client
- Handle disconnections (remove from list)

**Pros:** real-time (100 ms latency); standard TCP; no file I/O.
**Cons:** requires a small LabVIEW addition (a parallel loop with TCP primitives).

### Option C: HTTP REST endpoint via LabVIEW Web Service

LabVIEW can host a RESTful web service that returns the latest JSON on GET requests.

**How it works:**
1. Create a LabVIEW Web Service in the project
2. Add a GET endpoint (e.g. `/api/snapshot`) that returns the latest JSON string
3. Node.js polls the endpoint (or the browser fetches it directly)

**Pros:** standard HTTP; accessible from any machine on the network.
**Cons:** requires LabVIEW Web Server configuration; polling adds latency; more complex setup.

## 3. Recommended architecture

```
┌─────────────────────────────────────────────────────┐
│                    LabVIEW PC                        │
│                                                     │
│  Main Dashboard.vi ──► snapshot.json (file, 1/s)    │
│       │                      │                      │
│       └── TCP :5000 ─────────┼──────────────────────┤
│          (JSON\n per tick)   │                      │
└──────────────────────────────┼──────────────────────┘
                               │
                     ┌─────────▼─────────┐
                     │   Node.js Backend  │
                     │   (Express/Fastify)│
                     │                   │
                     │  TCP client ──────┤  reads from LabVIEW TCP or file
                     │  WebSocket server ┤  broadcasts to browsers
                     │  REST API ────────┤  /api/snapshot, /api/alarms, /api/history
                     └─────────┬─────────┘
                               │ WebSocket (ws://)
                     ┌─────────▼─────────┐
                     │   Next.js Frontend │
                     │                   │
                     │  Dashboard page   │
                     │  Voltage charts   │
                     │  Alarm list       │
                     │  History table    │
                     │  Settings         │
                     └───────────────────┘
```

## 4. Node.js backend architecture

### 4.1 Data ingestion

```javascript
// Option A: File-based ingestion
const fs = require('fs');
const SNAPSHOT_PATH = 'C:/MotorTwin/snapshot.json';

function readSnapshot() {
  try {
    const data = fs.readFileSync(SNAPSHOT_PATH, 'utf8');
    return JSON.parse(data);
  } catch (err) {
    return null; // file not ready or parse error
  }
}

setInterval(() => {
  const snapshot = readSnapshot();
  if (snapshot) broadcastToClients(snapshot);
}, 500);
```

```javascript
// Option B: TCP-based ingestion (recommended)
const net = require('net');

const client = new net.Socket();
let buffer = '';

client.connect(5000, 'localhost', () => {
  console.log('Connected to LabVIEW');
});

client.on('data', (data) => {
  buffer += data.toString();
  const lines = buffer.split('\n');
  buffer = lines.pop(); // keep incomplete line
  for (const line of lines) {
    if (line.trim()) {
      const snapshot = JSON.parse(line);
      broadcastToClients(snapshot);
    }
  }
});

client.on('close', () => {
  console.log('Disconnected from LabVIEW');
  setTimeout(() => client.connect(5000, 'localhost'), 5000); // reconnect
});
```

### 4.2 WebSocket server

```javascript
const WebSocket = require('ws');
const wss = new WebSocket.Server({ port: 8080 });

function broadcastToClients(snapshot) {
  const message = JSON.stringify(snapshot);
  wss.clients.forEach(client => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(message);
    }
  });
}
```

### 4.3 REST API endpoints

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/snapshot` | Latest complete snapshot |
| GET | `/api/motor` | Motor status only |
| GET | `/api/voltage` | Voltage readings only |
| GET | `/api/temperature` | Temperature reading |
| GET | `/api/link` | Communication status |
| GET | `/api/alarms` | Current alarm list |
| GET | `/api/history` | Alarm history (if stored server-side) |

## 5. Next.js frontend structure

```
app/
├── page.tsx                    # Dashboard overview
├── components/
│   ├── MotorStatus.tsx         # RUNNING/STOPPED indicator with level colour
│   ├── VoltagePanel.tsx        # 6-channel voltage display with charts
│   ├── TemperatureGauge.tsx    # Temperature with warning/alarm zones
│   ├── OverloadStatus.tsx      # Overload state and trip record
│   ├── CommunicationPanel.tsx  # Link state, ages, counters
│   ├── AlarmList.tsx           # Active alarms table
│   ├── AlarmHistory.tsx        # Historical alarm events
│   ├── VoltageChart.tsx        # Real-time voltage trend (Recharts/Chart.js)
│   └── TemperatureChart.tsx    # Real-time temperature trend
├── hooks/
│   └── useMotorData.ts         # WebSocket connection and state management
└── lib/
    └── types.ts                # TypeScript types matching mdt.snapshot.v1
```

### 5.1 TypeScript types

```typescript
// types.ts — matches mdt.snapshot.v1 exactly

type Level = 'Normal' | 'Info' | 'Warning' | 'Alarm' | 'Critical';
type StarterState = 'Unknown' | 'Off' | 'Star' | 'Transition' | 'Delta' | 'Invalid';
type RunStatus = 'Unknown' | 'Stopped' | 'Running';
type LinkState = 'No Data' | 'OK' | 'Stale' | 'Node Lost' | 'Gateway Lost';

interface VoltageChannel {
  name: string;
  basis: 'phase-to-neutral' | 'line-to-line';
  volts: number | null;
  measured: boolean;
  sensor_fault: boolean;
  phase_loss: boolean;
  level: Level;
}

interface MotorSnapshot {
  schema: 'mdt.snapshot.v1';
  time: string;
  overall_level: Level;
  motor: {
    data_fresh: boolean;
    status_text: string;
    starter_state: StarterState;
    run_status: RunStatus;
    starter_level: Level;
    starter_message: string;
    last_star_duration_s: number;
  };
  overload: {
    tripped: boolean;
    state_text: string;
    level: Level;
    trip_starter_state: StarterState;
    trip_temperature_c: number;
  };
  voltage: {
    arrangement: string;
    channels: VoltageChannel[];
    phase_average_v: number;
    phase_average_estimated: boolean;
    line_average_v: number;
    line_average_estimated: boolean;
    unbalance_pct: number;
    unbalance_basis: string;
    unbalance_level: Level;
    level: Level;
  };
  temperature: {
    c: number | null;
    sensor_fault: boolean;
    level: Level;
    message: string;
  };
  link: {
    state: LinkState;
    state_text: string;
    level: Level;
    message: string;
    data_age_ms: number;
    gateway_age_ms: number;
    frames_accepted: number;
    heartbeats: number;
    duplicates: number;
    invalid_packets: number;
    missed_frames: number;
    restarts: number;
  };
  alarms: Array<{
    code: string;
    source: string;
    level: Level;
    message: string;
    active: boolean;
    latched: boolean;
    acknowledged: boolean;
  }>;
}
```

## 6. Key implementation notes

1. **Handle `null` values.** `volts` and `c` are `null` when the measurement is unavailable. Display "---" or "N/A", never "0".

2. **Colour by level.** Use the ISA-101 colour scheme:
   - Normal: green or grey
   - Info: blue
   - Warning: amber/yellow
   - Alarm: red
   - Critical: flashing red

3. **Data freshness.** Check `motor.data_fresh` — when FALSE, the motor state is unknown and readings are stale.

4. **Unmeasured channels.** When `channel.measured === false`, the channel should be dimmed or hidden, not shown as 0 V.

5. **Alarm acknowledgement.** The web application can display alarms but cannot acknowledge them (acknowledgement happens on the LabVIEW front panel). To add remote acknowledgement, the Node.js backend would need to send a command back to LabVIEW (via TCP or a separate control channel).

6. **Trend data.** The JSON snapshot contains only the current state, not historical data. For trend charts, the Node.js backend should store snapshots in memory (or a database) and serve time-series data via the REST API.

7. **Reconnection.** The WebSocket client should automatically reconnect when the connection drops, with exponential backoff.

8. **Schema validation.** Always check `snapshot.schema === 'mdt.snapshot.v1'` before processing.
