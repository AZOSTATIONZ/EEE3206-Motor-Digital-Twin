# Web Application Handover — EEE3206 Motor Digital Twin

**Date:** 2026-12-18
**Branch:** `feature/web-application`
**Location:** `WebApp/` (setup and operation: `WebApp/README.md`)

---

## 1. Status

| Item | Status |
|---|---|
| Backend (Express, TypeScript, Zod, WebSocket `/ws`) | Complete and tested |
| Frontend (Next.js, React, Tailwind; 6 sections; responsive) | Complete and tested |
| Mock telemetry (labelled, never mixed with live data) | Complete |
| Stale data, feed loss, backend loss, reconnection | Complete and tested end to end |
| Option A ingestion (LabVIEW snapshot file) | Implemented and tested with a file written like LabVIEW writes it. **Not yet run against a live `Main Dashboard.vi`** |
| Option B/C ingestion (`POST /api/telemetry`) | Implemented and tested. **LabVIEW does not POST yet** (needs a LabVIEW addition) |
| Physical LabVIEW → web integration | **Not done.** No real LabVIEW instance has sent telemetry to the backend |
| Physical hardware | Not started (outside web scope) |

Tests: 13 shared, 54 backend, 29 frontend and 12 end-to-end. All pass.

## 2. Architecture

```
Main Dashboard.vi ── snapshot.json (1/s) ──► SnapshotFileWatcher ─┐
                 ── HTTP POST (future) ───► POST /api/telemetry ──┤
MockGenerator (MDT_MODE=mock only) ──────────────────────────────┤
                                                                  ▼
                       TelemetryStore: validate (shared Zod schema) · source arbitration ·
                       repeat filter · latest · trend ring buffer · alarm event log · feed watchdog
                                                                  │
                                   REST /api/*  ◄─────────────────┼──► WsHub /ws (hello, snapshot, events, feed 1 Hz, reset)
                                                                  ▼
                       Next.js: TelemetryProvider (one socket, backoff, silence watchdog, REST bootstrap)
                                → trust model → 6 pages of panels, gauges and trends
```

### 2.1 Key decisions

1. **Both ingestion paths.** The brief asked for `POST /api/telemetry`. The LabVIEW documentation shows the only interface that works today is the snapshot file. The backend therefore accepts both, so the dashboard can work with the existing VIs unchanged.
2. **One shared contract package.** The Zod schema and the display rules live in `WebApp/shared`, used by the backend and the browser alike. The rules are:
   - unmeasured, faulted or `null` values are never shown;
   - `null` is shown as `---`;
   - trend points come from the same copy function on both sides.
3. **Strict on structure, lenient on text.** Fields that drive display logic are validated strictly; the snapshot is rejected if they are wrong. These are enums, the channel order and the types. Undocumented texts and alarm codes only produce warnings.
4. **Every LabVIEW double is nullable.** DATA_INTERFACE.md says NaN is written as `null`. Without this, a snapshot with "Unbalance unavailable", for example, would be rejected.
5. **Feed health uses the backend's own clock,** never the snapshot `time`. That avoids clock skew between PCs. A repeated `time` is ignored, so an unchanged file cannot keep a dead feed "live".
6. **Live data always wins.** The first valid LabVIEW snapshot permanently stops the mock generator and clears mock history and events (WebSocket `reset`). After that, mock data is refused, and the browser buffers never mix sources.
7. **Alarm event log.** The snapshot carries no history and no per-alarm timestamps. The backend therefore compares successive alarm lists using the rules of `MDT Alarm History.vi` (LabVIEW-Design.md §18), timestamped on arrival. The LabVIEW Alarm History remains authoritative.
8. **No control path.** No endpoint or UI element starts, stops, resets or acknowledges anything. WebSocket input is ignored.
9. **Dependency-free charts.** The charts are custom SVG, which gives full control over null gaps and industrial styling.
   - Series colours were checked for colour-vision deficiency on the dark surface: blue, aqua and violet.
   - Status colours (amber/red) are reserved for levels.
   - Every chart has a table view.

## 3. Findings: problems, gaps and inconsistencies in the existing material

None of these were changed. The LabVIEW files and the contract are untouched. They are listed for the project team to decide on.

| # | Finding | Effect on the web app / recommendation |
|---|---|---|
| 1 | LabVIEW has no HTTP or TCP output; only the 1 s snapshot file exists | Option A is used. For lower latency or a separate PC, add an HTTP Client POST (or Option B TCP) in LabVIEW. The backend endpoint is ready |
| 2 | `mdt.snapshot.v1` has no field saying whether LabVIEW is running its simulator or real hardware | The web app cannot detect it. The backend setting `LABVIEW_INPUT` (default `simulation`) labels the data. **Recommend adding a field in a future `v2`** |
| 3 | The configuration and thresholds are not in the snapshot | The gauge scales and guide lines use the documented placeholders (`frontend/src/lib/displayConfig.ts`). Recommend exporting the config, or a config message |
| 4 | Alarms have no raise timestamp, and the history is not exported | The event log is observed by the server, not authoritative. Recommend adding `raised_at` and/or exporting the history |
| 5 | DATA_INTERFACE.md §7 says Node Lost / Gateway Lost are level **Alarm**; LabVIEW-Design.md §23 (DS9, DS10) says **Critical** | The web app displays whatever level arrives. The documentation should be reconciled |
| 6 | FINAL_ACCEPTANCE_REPORT §2.3 says a temperature sensor fault "shows −127 °C"; the contract says `c` is `null` on a fault | The web app follows the contract (`---` plus SENSOR FAULT). It hides any non-null `c` on a fault and warns about it |
| 7 | `WebApp/`, `Hardware/` and `TestData/` appear in the documented tree but were not in git (empty folders are not stored) | `WebApp/` now exists |
| 8 | The root `.gitignore` pattern `.env.*` also ignored `.env.example` | Added `!.env.example` (a web-related entry) |
| 9 | Snapshots arrive once per second, but the star → delta changeover gap is 50–100 ms | The CHANGEOVER state is rarely seen on the web. This is noted in the UI |

## 4. Outstanding limitations

1. **Not yet run against a live `Main Dashboard.vi`.**
   - Option A is verified with a file written in the documented format, at the documented rate.
   - The final check is to run the VI with Snapshot Enable on, start the backend with `SNAPSHOT_FILE`, and confirm the dashboard shows "LabVIEW · simulated sensors" with live values.
   - LabVIEW's file writing should be checked on Windows: an atomic write, or a write-then-rename. A partial read is retried, so that case is handled either way.
2. **HTTP POST from LabVIEW is not implemented.** That is a LabVIEW change and is out of the web scope.
3. **History and events live in memory only** and are lost when the server restarts. Defaults: 3600 points (about 1 hour at 1 Hz) and 500 events. A database such as SQLite would be the next step if long-term records are needed.
4. **No authentication on the dashboard.** It is intended for a trusted LAN. `INGEST_TOKEN` protects ingestion only. Put it behind a reverse proxy with TLS and authentication before exposing it beyond the lab network.
5. **Display guide values are placeholders** and must be updated together with LabVIEW's configuration.
6. **Run state is inferred** from the auxiliary contacts, and the 97-98 overload contact is not fail-safe. These are LabVIEW-Design.md §3 limitations, repeated on the Motor page.
7. The mock generator is a scripted scenario player and is not a validated motor model.

## 5. Suggested next steps

1. Run the Option A integration check above and record it in the acceptance report.
2. Decide on items 2 to 5 of the findings table (possibly a `mdt.snapshot.v2`). Any contract change needs approval and updates to `shared/src/schema.ts` and its tests.
3. Add the LabVIEW HTTP POST, then switch `LABVIEW_INPUT=hardware` once the serial input replaces the simulator.
4. Optional: persistent history (SQLite), authentication, and a PWA manifest for phone home screens.

## 6. Screenshots

`WebApp/docs/screenshots/` was generated by the end-to-end harness (`npm run screenshots`):

| File | State |
|---|---|
| `01-overview-mock-running.png` | Normal operation (mock) |
| `03-electrical.png` | Line-to-line arrangement, Va/Vb/Vc NOT MEASURED |
| `04-alarms-overload.png` | Overload trip, OL.TRIP latched |
| `05-temperature-alarm.png` | Over-temperature Alarm |
| `06-overview-node-lost.png` | Motor node lost (values withheld, UNKNOWN) |
| `07-…feed-stale.png`, `08-…feed-lost.png` | LabVIEW feed stale / lost |
| `09-overview-backend-down.png` | Backend connection lost |
| `10-overview-labview-http.png` | Documented LabVIEW snapshot through `POST /api/telemetry` |
| `layout-phone-*.png`, `layout-tablet-*.png`, `layout-desktop-overview.png` | Responsive layouts |
