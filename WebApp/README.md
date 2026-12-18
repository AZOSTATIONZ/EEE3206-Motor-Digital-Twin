# EEE3206 Motor Digital Twin — Web Application

A read-only monitoring dashboard for phones, tablets and desktops. It shows the **processed** telemetry that LabVIEW (`Main Dashboard.vi`) produces in the `mdt.snapshot.v1` format.

```
LabVIEW Main Dashboard.vi ──(A) snapshot.json file ──┐
                          ──(B) HTTP POST /api/telemetry ┼─► Node.js backend ──WebSocket /ws──► Next.js dashboard
Mock generator (MOCK mode only, labelled) ───────────┘    (validate, store,       (phone / tablet / desktop)
                                                           watchdog, history)
```

LabVIEW is the authoritative processing engine. The web application never calculates motor measurements, levels or alarms. It also has **no control path**: there are no start/stop, reset or acknowledge functions.

| Part | Path | Stack |
|---|---|---|
| Shared contract | `shared/` | TypeScript, Zod. Holds the `mdt.snapshot.v1` schema, types, display rules and protocol |
| Backend | `backend/` | Node.js, Express, `ws`, Zod |
| Frontend | `frontend/` | Next.js 15 (App Router), React 19, Tailwind CSS 3 |
| End-to-end tests | `e2e/` | Playwright (Chromium) |

---

## 1. Requirements

- Node.js **20 or newer** (developed and tested on 22) and npm 10 or newer
- For the end-to-end tests only: Playwright with Chromium (`npx playwright install chromium`)

## 2. Install

```bash
cd WebApp
npm install
```

`npm install` installs all three workspaces and builds the shared contract package (`postinstall`).

## 3. Run

### 3.1 Development, with mock data (no LabVIEW needed)

Use two terminals:

```bash
npm run dev:mock
```

```bash
npm run dev:frontend
```

Open <http://localhost:3000>. The header shows **MOCK DATA · not real telemetry** at all times.

### 3.2 Development, with LabVIEW

```bash
SNAPSHOT_FILE="C:/MotorTwin/snapshot.json" npm run dev:backend
```

```bash
npm run dev:frontend
```

In `Main Dashboard.vi`, set **Snapshot Enable = TRUE** and set **Snapshot Path** to the same file. See section 5.

On Windows PowerShell, set the variable first: `$env:SNAPSHOT_FILE="C:\MotorTwin\snapshot.json"; npm run dev:backend`.

### 3.3 Production

```bash
npm run build
```

```bash
npm run start:backend
```

```bash
npm run start:frontend
```

Both servers listen on all interfaces. A phone on the same network can open `http://<pc-ip>:3000`; the dashboard then reaches the backend at `http://<pc-ip>:4000` automatically. Allow ports 3000 and 4000 through the PC firewall.

## 4. Configuration

### 4.1 Backend

Set backend options as environment variables. `backend/.env.example` lists them all.

| Variable | Default | Meaning |
|---|---|---|
| `PORT` / `HOST` | `4000` / `0.0.0.0` | HTTP and WebSocket listener |
| `MDT_MODE` | `live` | `live`: LabVIEW data only. `mock`: the mock generator runs until the first LabVIEW snapshot arrives |
| `SNAPSHOT_FILE` | (off) | Path of the LabVIEW snapshot file (Option A) |
| `FILE_POLL_MS` | `500` | How often the file is checked |
| `INGEST_TOKEN` | (off) | If set, `POST /api/telemetry` requires `Authorization: Bearer <token>` (or `X-MDT-Token`) |
| `LABVIEW_INPUT` | `simulation` | What LabVIEW is reading from: `simulation`, `hardware` or `unknown`. Shown in the UI, because the snapshot has no such field. **Change it to `hardware` only once the serial input is connected** |
| `FEED_STALE_MS` / `FEED_LOST_MS` | `3000` / `10000` | Feed watchdog limits, measured on the backend clock |
| `HISTORY_CAPACITY` / `EVENTS_CAPACITY` | `3600` / `500` | In-memory trend points and alarm events |
| `MOCK_SCENARIO` | `demo` | First mock scenario (see section 6) |
| `MOCK_ARRANGEMENT` | `Line to Line` | Mock voltage arrangement: `Line to Line`, `Phase to Neutral` or `Both` |
| `MOCK_INTERVAL_MS` | `1000` | Mock snapshot period |
| `CORS_ORIGINS` | `*` | Allowed browser origins for REST |

### 4.2 Frontend

| Variable | Default | Meaning |
|---|---|---|
| `NEXT_PUBLIC_MDT_BACKEND_URL` | `http(s)://<page host>:4000` | Backend URL as seen from the browser. It is fixed in at build time |

## 5. Connecting LabVIEW

### 5.1 Option A: snapshot file (works today, no LabVIEW changes)

1. Open `LabVIEW/MotorTwin.lvproj` and run `Main/Main Dashboard.vi`.
2. Set **Snapshot Path**, for example `C:\MotorTwin\snapshot.json`, then set **Snapshot Enable = TRUE**. LabVIEW writes the file once per second.
3. Start the backend with `SNAPSHOT_FILE` pointing at the same file, on the same PC or a shared drive.
4. Check <http://localhost:4000/api/health>. `feed.state` should be `live` and `feed.transport` should be `file`.

How the file is handled:
- The backend reads the file only when it changes.
- A repeated `time` value is ignored, so a file left behind when LabVIEW stops lets the feed go **stale**. It never makes a dead feed look live.
- A half-written file is retried on the next poll.

### 5.2 Option B/C: HTTP POST (needs a LabVIEW addition)

The backend accepts each snapshot as the body of `POST http://<server>:4000/api/telemetry`:
- Any content type is accepted, including `application/json` and `text/plain`.
- Responses: `202` accepted, `200` duplicate, `400` bad JSON, `422` schema violation (with the error list), `401` bad token.
- LabVIEW does not send HTTP today. It would need an HTTP Client *POST* of the existing JSON string in the dashboard loop. That is a LabVIEW change and was **not** made.

To test this path without LabVIEW, replay the documented LabVIEW capture:

```bash
npm run post-sample -w @mdt/backend -- http://localhost:4000/api/telemetry 30
```

### 5.3 Validation

Every snapshot is validated against `shared/src/schema.ts`, which encodes `Documentation/DATA_INTERFACE.md` exactly. A snapshot is rejected if:
- the schema identifier is wrong;
- a field is missing;
- an enum value is unknown;
- the channel array does not have exactly six channels in the order Va, Vb, Vc, Vab, Vbc, Vca;
- a value has the wrong type.

Undocumented status texts or alarm codes, and violations of the null rules, are only **warnings**: the snapshot is still accepted, and the warnings appear in `/api/health` and on the Communications page.

## 6. Mock mode

`MDT_MODE=mock` runs a scripted scenario player inside the backend.

What protects real telemetry from mock data:
- Mock data is tagged `source: "mock"` in every message.
- The UI shows a **MOCK DATA** badge permanently, and mock events are marked `(mock)`.
- The first valid LabVIEW snapshot **permanently** stops the generator and clears all mock history and events. Clients are told to reset, and any later mock data is refused. Mock and live data are never mixed.
- In `live` mode the generator does not exist.

Scenarios: `demo`, `stopped`, `running`, `overload-trip`, `high-temperature`, `temp-sensor-fault`, `phase-loss`, `undervoltage`, `unbalance`, `interlock`, `node-lost`, `gateway-lost` and `feed-pause`. `feed-pause` stops the mock feed to exercise the stale/lost handling.

Switch the scenario while the backend runs (mock mode only; there is deliberately no UI button):

```bash
curl -X POST localhost:4000/api/mock/scenario -H 'content-type: application/json' -d '{"scenario":"node-lost"}'
```

Mock levels use the documented *placeholder* thresholds only so they look plausible. They are not a model of the motor.

## 7. API

| Method | Path | Description |
|---|---|---|
| POST | `/api/telemetry` | Ingest one `mdt.snapshot.v1` snapshot |
| GET | `/api/telemetry/latest` | `{snapshot, meta, feed}`. `404` until the first snapshot |
| GET | `/api/health` | Server, feed, counters, last rejection, contract warnings, file watcher, mock |
| GET | `/api/history?minutes=10&max_points=600` | Trend points. Values are `null` when unmeasured, faulted or not fresh |
| GET | `/api/events?limit=200` | Alarm event log, newest first |
| GET | `/api/snapshot`, `/api/motor`, `/api/voltage`, `/api/temperature`, `/api/link`, `/api/alarms` | Aliases proposed in `WEB_DEVELOPMENT_HANDOVER.md` |
| GET / POST | `/api/mock/scenarios`, `/api/mock/scenario` | Mock mode only |
| WS | `/ws` | Server → client only: `hello`, `snapshot`, `events`, `feed` (heartbeat every second) and `reset` |

`meta` on each snapshot holds:
- `seq`;
- `source`: `labview` or `mock`;
- `transport`: `http`, `file` or `mock`;
- `labview_input`;
- `received_at`: backend clock;
- `warnings`.

## 8. Dashboard sections

| Route | Content |
|---|---|
| `/` Overview | Motor status headline and overall level, KPIs, motor, temperature, voltage summary, overload, link, top alarms, voltage trend |
| `/electrical` | Six channel cards (unmeasured channels shown as **NOT MEASURED**), averages with the *estimated* label, unbalance meter and basis, trends of measured channels only |
| `/temperature` | Gauge with placeholder guide zones, sensor-fault state, trend with guide lines |
| `/motor` | Status text, OFF → STAR → CHANGEOVER → DELTA sequence, run status, last star duration, overload and trip record, engineering limitations, starter-state timeline |
| `/alarms` | LabVIEW alarm list (active, cleared, latched, unacknowledged) and the filterable event log |
| `/communications` | Signal chain hop by hop, LoRa link counters, LabVIEW → server feed health, browser ↔ server WebSocket |

How the dashboard shows data that is not current. It tracks three independent layers:

| Layer | What happens on screen |
|---|---|
| Motor-node link (from LabVIEW) | LabVIEW already nulls stale values and reports `UNKNOWN`. The banner names the link state |
| LabVIEW → server feed (server watchdog) | **STALE** and **FEED LOST** banners |
| Server → browser WebSocket | **BACKEND CONNECTION LOST** banner. The browser reconnects automatically with exponential backoff (0.5 s to 10 s) and a 5 s silence watchdog |

Whenever data is not current:
- the headline becomes **NO CURRENT DATA** (with the last known state shown beside it);
- panels are greyed, hatched and tagged **NOT CURRENT**;
- level colours are suppressed.

A value of `null` is always shown as `---`, never `0`.

Colours follow the ISA-101 style:
- neutral greys for normal operation;
- blue for Info, amber for Warning, red for Alarm;
- flashing red for Critical (a steady outline instead when the user has *reduced motion* enabled);
- every state is also written as text.

## 9. Tests

```bash
npm test
```

```bash
npm run build && npm run test:e2e
```

| Suite | Tests |
|---|---|
| `shared` (schema against the verbatim DATA_INTERFACE.md example, display rules) | 13 |
| `backend` (store, source arbitration, watchdog, history, alarm events, file watcher, REST, WebSocket, every mock scenario) | 54 |
| `frontend` (backoff, trust model, trend buffer, reducer, panels, banners, source badge) | 29 |
| `e2e` (real servers and Chromium: 12 integration scenarios, including outage and reconnection) | 12 |

The e2e run needs ports 3000 and 4000 free.
- `npm run test:e2e` writes screenshots to `e2e/artifacts/`.
- `npm run screenshots` refreshes `docs/screenshots/`. The screenshots there were produced by this harness.

## 10. Placeholder display values

The snapshot does not contain LabVIEW's configuration. `frontend/src/lib/displayConfig.ts` therefore mirrors the **placeholder** values of `MDT Default Config.vi`:
- 400 V / 230 V rated;
- 70 / 85 °C temperature limits;
- 2 / 5 % unbalance limits.

They are used only for gauge scales and dashed guide lines, which are labelled as placeholders. They never decide a state. Update that file if LabVIEW's configuration changes.

See `../Documentation/WEB_APPLICATION_HANDOVER.md` for design decisions, findings and outstanding limitations.
