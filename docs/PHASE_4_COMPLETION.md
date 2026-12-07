# EcoOil — Phase 4 Completion Report: Sensor Simulation, Telemetry & Historical Data (`P-101`)

- **Software implementation status:** **COMPLETED & DESKTOP-VERIFIED** (`checkpoint/phase4-rc1`, tag `phase4-rc1`)
- **Automated validation:** **PASSED** — `eslint .`, `tsc --noEmit`, `vitest run` **72 / 72 tests** (5 files), `vite build`, `gltf-transform validate` (0 errors; pre-existing KTX2 `mimeType` warnings only)
- **Physical Meta Quest status (Phase 2, Phase 3 and Phase 4):** **PENDING OWNER HARDWARE VALIDATION**
- **Phase 5:** **not started** — awaiting the project owner's review and approval.

> **SIMULATED TELEMETRY — NOT LIVE INDUSTRIAL DATA.** Every value in Phase 4 comes from a deterministic
> demonstration simulation of a fictional pump. No live plant data, no industrial protocol, no equipment
> control. Reference bands are illustrative, not engineering limits. Phase 4 performs **no** condition
> classification, alerting, diagnosis or prediction.

| Status term | Meaning |
| --- | --- |
| Completed (software) | Implemented, linted, type-checked, unit-tested, production-built. |
| Verified (desktop) | Exercised in desktop Chromium (Cursor browser tab) against the dev server and the local production preview. |
| PENDING OWNER HARDWARE VALIDATION | Needs physical Meta Quest testing by the owner. Never marked passed from desktop or emulated testing. |

---

## 1. Executive Summary

Phase 4 gives the `P-101` Digital Twin a complete, replaceable telemetry pipeline:

1. A **deterministic, seeded simulation provider** for the five existing sensors (`TT-101A-BDE`, `VT-101A-BDE`, `PT-101A-SUC`, `PT-101A-DIS`, `FT-101A-DIS`) behind the existing read-only `ITelemetryStreamPort`, plus a separate demonstration-only `ISimulationControlPort` (play / pause / reset / scenario / 1× · 5×).
2. A **provider-independent telemetry service** that validates raw readings, keeps bounded 30 s history (60 min, available immediately), derives availability (`available / stale / disconnected / invalid / unknown`) and descriptive trends (`rising / falling / stable / erratic / unknown`) with min / max / mean / rate — kept separate from raw data.
3. **Five illustrative scenarios** (A Normal, B High Vibration, C High Bearing Temperature, D Reduced Pump Performance, E Sensor Data Unavailable). Scenario identity never reaches derived telemetry.
4. **Desktop UI**: a "Telemetry (Simulated)" tab in the Inspection Workspace with five sensor cards, a historical chart (5 / 15 / 30 / 60 min, explicit gaps, illustrative band, hover), statistics and the **"Simulation Controls — Demonstration Only"** panel; live values in the sensor list and sensor detail card; a Telemetry toolbar button (`T`).
5. **Spatial UI**: the five Phase 3 sensor markers now show value, unit, trend and availability (throttled, change-driven `CanvasTexture`s) on both the installed `P-101` and the Exploded View replica. The VR spatial panel gains a **Telemetry page** (readings, sensor selection, one chart, window buttons, scenario and clock controls).
6. A persistent **"SIMULATED TELEMETRY — NOT LIVE INDUSTRIAL DATA"** notice on every telemetry surface (dashboard, chart, sensor detail, markers, VR panel, diagnostics, exports).

Rendering cost is unchanged: identical draw calls, triangles, geometry and texture counts at all eight Phase 3 benchmark points, 60 FPS (vsync-capped) everywhere, and no resource growth in a 92 s / 100-cycle stress test.

---

## 2. Implementation Status

| Area | Status |
| --- | --- |
| Telemetry domain extension (raw vs derived) | Completed |
| `ITelemetryStreamPort` extension + `ISimulationControlPort` + `IOperatingRangeProvider` | Completed |
| `SimulationTelemetryProvider` (deterministic, seeded, own driver) | Completed |
| Simulation clock (play / pause / reset / 1× / 5×, frame-rate independent) | Completed |
| Centralised, validated simulation and service configuration | Completed |
| Bounded history ≥ 60 min @ 30 s with explicit gaps | Completed |
| Trend + statistics | Completed |
| Scenarios A–E | Completed |
| Illustrative reference ranges (separate provider, not used for classification) | Completed |
| Telemetry service / store, composition root, test-double provider | Completed |
| Desktop dashboard, chart, controls, sensor detail | Completed, desktop-verified |
| Spatial marker readings (installed + replica) | Completed, desktop-verified |
| VR panel Telemetry page | Completed; rendered and exported on desktop; **headset PENDING OWNER HARDWARE VALIDATION** |
| Availability handling + malformed input | Completed, unit-tested and desktop-verified (Scenario E) |
| Tests / validation / performance / stress test | Completed |
| Screenshots, documentation, checkpoints | Completed |
| Optional history scrubbing | **Not implemented** (optional; see §21) |

---

## 3. Verified Phase 3 Baseline

`checkpoint/phase4-start` = `phase3-rc1` = `0b3364b`. Before any change, the Phase 3 build was confirmed: `npm run check` passed (12 tests); `P-101` interaction, internal / cutaway / exploded modes, five sensor markers, the inspection workspace and the VR spatial panel all worked on desktop.

For the before/after comparison the baseline code was extracted with `git archive checkpoint/phase4-start` into a temporary directory and served by a second Vite dev server (`:5175`) in the **same browser session** as the Phase 4 build (`:5174`). That comparison server has since been stopped.

Baseline discrepancies noted against the Phase 4 brief and the Phase 3 report (documented, not changed out of scope):

- There is no `src/vr/setupVR.js`; WebXR setup lives in `src/main.js`. Diagnostics live in `src/diagnostics.js`.
- `tsconfig.json` is `strict: true` but does **not** enable `noUncheckedIndexedAccess` / `exactOptionalPropertyTypes` (the Phase 3 report states otherwise). Phase 4 code was written defensively, but the flags were not switched on (that is a project-wide change).
- The ESLint config lints `.js` only; TypeScript is checked by `tsc`. All Phase 4 `.ts` passes `tsc --noEmit`.
- An earlier baseline file (`docs/perf/phase4-baseline-phase3.json`) recorded a cold dev-server load of 11.7 s and slightly different draw-call numbers because its camera sequence differed. The authoritative comparison is the same-session run in `docs/perf/phase4-after.json`.

---

## 4. New and Modified Files

**New**

| File | Purpose |
| --- | --- |
| `src/providers/catalog/p101ReferenceRanges.ts` | Illustrative display ranges + `createIllustrativeRangeProvider()` |
| `src/providers/simulation/simulationConfig.ts` | Central simulation config + `validateSimulationConfig()` |
| `src/providers/simulation/scenarios.ts` | Scenario catalog A–E, `findScenario()` |
| `src/providers/simulation/deterministicSignal.ts` | Stateless hash / value-noise signal model |
| `src/providers/simulation/simulationClock.ts` | Simulated clock (wall-clock × speed, pause, restart) |
| `src/providers/simulation/simulationTelemetryProvider.ts` | `ITelemetryStreamPort` + `ISimulationControlPort` implementation |
| `src/services/telemetryConfig.ts` | Service config, per-sensor freshness / trend policies, UI refresh budgets |
| `src/services/telemetryDerivation.ts` | Pure classification, availability, trend and series building |
| `src/services/telemetryStore.ts` | Bounded per-sensor history buffers + observable telemetry state |
| `src/services/telemetryService.ts` | Application service (ingest, derive, history, diagnostics, export) |
| `src/ui/telemetryFormat.ts` | Shared labels, neutral availability styles, formatters, `describeReading()` |
| `src/ui/telemetryChartRenderer.ts` | Shared 2D-canvas chart (desktop and VR) |
| `src/ui/telemetryDashboard.ts` | Desktop telemetry dashboard + simulation controls |
| `tests/helpers/telemetryHarness.ts` | Manual clocks / schedulers, sim harness, fixture test-double provider |
| `tests/telemetrySimulation.test.ts` | 29 tests |
| `tests/telemetryService.test.ts` | 24 tests |
| `tests/telemetryPresentation.test.ts` | 7 tests |
| `docs/perf/phase4-perf-harness.js`, `phase4-leak-harness.js`, `decode-cdp-screenshot.mjs` | Measurement and capture tooling |
| `docs/perf/phase4-after.json` | Before/after, load-time and stress-test results |
| `docs/screenshots/phase4/*` | 17 screenshots (§23) |
| `docs/PHASE_4_COMPLETION.md` | This report |

**Modified**

| File | Change |
| --- | --- |
| `src/domain/telemetry.ts` | Extended in place (no parallel model): raw readings with provenance, samples, availability, freshness, invalid reasons, trend summary, snapshot, operating range, scenarios, clock state, provider capabilities |
| `src/providers/contracts.ts` | `ITelemetryStreamPort` extended (`now()`, history, events); new `ISimulationControlPort`, `IOperatingRangeProvider` |
| `src/providers/catalog/p101.ts` | `shortLabel`, `displayDecimals` added; Phase 3 placeholder `phaseStatusNote` ("Telemetry available in Phase 4") removed. IDs and `SNS_*` anchors unchanged |
| `src/interaction/spatialMarkers.ts` | Badge shows value / unit / trend / availability / "SIMULATED"; dirty flag + 500 ms throttle |
| `src/interaction/vrSpatialPanel.ts` | Inspection / Telemetry pages, chart, controls, notice footer, throttled redraws |
| `src/ui/inspectionWorkspace.ts` | Equipment / Telemetry (Simulated) tabs, live values in sensor list and detail |
| `src/ui/overlay.js` | Telemetry toolbar button, `T` key, help text |
| `src/main.js` | Composition root, deep links, diagnostics line, `window.ecoOil.telemetry`, `twin.workspace` |
| `tests/twinFoundation.test.ts` | See below |

**Test change disclosure.** `tests/twinFoundation.test.ts` (line ~50) asserted the Phase 3 placeholder `phaseStatusNote`. The placeholder is intentionally gone now that telemetry exists, so the assertion was replaced with stronger checks (`isIllustrativePlacement`, `shortLabel`, `displayDecimals`, and `not.toHaveProperty('phaseStatusNote')`). No test was removed or weakened.

**Not modified:** Blender sources and all GLB assets. No sensor-anchor defect was found; `assets:validate` and the catalog/GLB anchor test pass.

---

## 5. Telemetry Domain Architecture

```text
Domain (src/domain/telemetry.ts)  — pure types, no three / DOM imports
  SensorDefinition
  RawTelemetryReading { sensorId, value|null, unit, sourceTimestampMs, receivedTimestampMs,
                        quality, connection, source, simulation? (provenance) }       ← RAW
  SensorSample      { timestampMs, value|null, quality, status }                       ← RAW (history)
  TelemetrySnapshot { availability, freshness, invalidReason, latest, lastValid,
                      currentValue (only when available), ageMs, evaluatedAtMs, trend } ← DERIVED
  TrendSummary      { direction, reason, min, max, mean, ratePerMinute, sampleCount, … } ← DERIVED
  OperatingRange    { low, high, kind: 'illustrative_reference', sourceNote }            ← DISPLAY ONLY
```

- Raw readings are never mutated; derived snapshots are recomputed from raw data and the provider clock.
- Derived telemetry contains **no severity, alarm, health or condition fields** (enforced by test).
- Telemetry is keyed by `sensorId` only and holds no reference to Three.js objects. Selection stays in `TwinStore`.

---

## 6. Provider Architecture

```text
ITelemetryStreamPort (read-only)        ISimulationControlPort (demo only)
        ▲                                         ▲
SimulationTelemetryProvider ──────────────────────┘      FixtureProvider (tests)
        │ readings / history_invalidated events
        ▼
TelemetryService (src/services) ── IOperatingRangeProvider (illustrative ranges)
        │ observable TelemetryState (revision-based)
        ▼
Dashboard · Workspace · Spatial markers · VR panel · Diagnostics
```

- The **composition root** (`src/main.js`) is the only place that names the concrete provider. UI and interaction modules import the service type, never the simulation (tested).
- `now()` is the freshness reference: real providers return wall-clock time, the simulation returns simulated time.
- `subscribe()` delivers `readings` batches and `history_invalidated` (reset / scenario change / reconnect with backfill).
- A future MQTT / OPC UA / historian adapter implements `ITelemetryStreamPort` only; nothing downstream changes. Without a control port the dashboard simply hides the simulation controls (verified with the fixture provider).

---

## 7. Simulation Engine Design

- **Stateless signal model:** `value = f(scenario, seed, sensorConfig, simTime)` — piecewise eased level knots + slow value-noise wander + small per-second jitter, clamped to plausible bounds and rounded to the transmitter resolution. FNV-style integer hashing with a 64-bit-safe index split makes it deterministic across runs and machines.
- Because it is stateless, **history equals the current reading at the same timestamp** (tested), reset reproduces identical data, and pre-warming 60 minutes costs one pass.
- **Driver:** a 250 ms wall-clock `setInterval` through an injectable scheduler — **never** the render loop. Each step emits every sampling tick due since the last step (2 s for VT / PT / FT, 5 s for TT), capped at 64 ticks per sensor after a stall (throttled tab), after which only history-grid ticks are emitted.
- Availability events (Scenario E) suppress samples or emit `connection: 'disconnected', value: null` — never zero.
- Measured cost: service recompute ≈ 0.0–0.2 ms per batch; provider step cost is reported in diagnostics.

## 8. Simulation Clock Semantics

- Fictional epoch `2026-01-15 05:00:00` simulated time; every run starts at minute 60 (`06:00:00 SIM`), so minutes 0–60 are history.
- `simTime = start + Σ(wall-clock delta × speed)` while playing; frame-rate independent (tested with irregular reads).
- **Pause** freezes simulated time. Because freshness is evaluated against `provider.now()` (simulated time), pausing never makes data stale, however long the pause (tested). Resuming continues without a jump.
- **Reset** restarts the current scenario at minute 60 with the same seed and a new `runId`; history is invalidated and refilled identically (tested and verified in the browser).
- **Speed** is 1× or 5× only; other values are rejected.
- The service also re-evaluates freshness once per wall-clock second (skipped when `now()` has not moved), so a silent provider becomes stale without needing new data.

## 9. Sensor Catalog (IDs and anchors unchanged)

| Sensor | Short | Type | Unit | Anchor | Sampling | Freshness timeout |
| --- | --- | --- | --- | --- | --- | --- |
| `TT-101A-BDE` | TEMP | Bearing Temperature | °C | `SNS_temp_bearing_de` | 5 s | 20 s |
| `VT-101A-BDE` | VIB | Radial Vibration | mm/s RMS | `SNS_vib_bearing_de` | 2 s | 8 s |
| `PT-101A-SUC` | P-SUC | Suction Pressure | bar(g) | `SNS_pressure_suction` | 2 s | 8 s |
| `PT-101A-DIS` | P-DIS | Discharge Pressure | bar(g) | `SNS_pressure_discharge` | 2 s | 8 s |
| `FT-101A-DIS` | FLOW | Volumetric Flow Rate | m³/h | `SNS_flow_discharge` | 2 s | 8 s |

Illustrative display ranges (separate provider, not used for any classification): TT 45–72 °C, VT 0.8–3.5 mm/s RMS, SUC 1.8–3.2 bar(g), DIS 8.5–11.2 bar(g), FT 110–145 m³/h.

## 10. Scenario Catalog

Minutes are relative to the epoch. The run starts at minute 60, so each change is already visible in history.

| Code | Name | Behaviour | Verified in browser |
| --- | --- | --- | --- |
| A | Normal Operation | TT ≈ 58 °C, VT ≈ 1.9, SUC ≈ 2.4, DIS ≈ 9.8, FT ≈ 128; small fluctuations | all stable |
| B | High Vibration | VT 2.2 → 6.4 mm/s RMS (min 12–78), TT 58.5 → 62.5 | VT ≈ 5.68 rising |
| C | High Bearing Temperature | TT 61 → 84 °C (min 10–80), VT 1.9 → 2.15 | TT ≈ 79.5 rising |
| D | Reduced Pump Performance | DIS 9.8 → 7.2 bar(g), FT 128 → 81 m³/h (min 8–76), SUC ≈ 2.3 | DIS ≈ 7.57 falling, FT ≈ 88 falling, SUC stable |
| E | Sensor Data Unavailable | VT stops at min 42 (→ stale); TT misses min 30–33.5 (gap) and is disconnected from min 48; others valid | TT disconnected (null, last valid 57.6 °C), VT stale (last valid 05:41:58), others available |

Scenarios carry no severity. A test proves that two scenarios with identical signal data produce identical derived telemetry, so later phases cannot key off scenario names.

## 11. Configuration Structure

- `DEFAULT_SIMULATION_CONFIG` (`simulationConfig.ts`): epoch, driver interval, history resolution / retention, catch-up cap and, per sensor, unit, sampling interval, wander amplitude / period, jitter, plausible bounds, freshness timeout and source resolution. It is validated at provider construction by `validateSimulationConfig`: unit vs catalog, missing / duplicate sensors, positive intervals, retention a multiple of resolution, resolution a multiple of sampling, timeout > sampling.
- `DEFAULT_TELEMETRY_SERVICE_CONFIG` (`telemetryConfig.ts`): resolution 30 s, retention 60 min, trend window 15 min, ≥ 8 valid samples and ≥ 50 % coverage, future tolerance 5 s, freshness evaluation 1 s, chart windows 5 / 15 / 30 / 60 min, per-sensor freshness and trend policies. `withFreshnessTimeouts()` lets the composition root align the service's timeouts with the provider's declared ones.
- `TELEMETRY_UI_REFRESH`: markers ≥ 500 ms, VR panel ≥ 500 ms, desktop dashboard ≥ 250 ms.

## 12. Historical Data Strategy

- Each sensor has a `SensorHistoryBuffer`: one sample per 30 s bucket, ordered insert (binary search), duplicate buckets rejected, pruned to retention; capacity 121 (60 min + the current bucket). The bound was verified in the stress test (max 120 / 121).
- On start the service backfills from `getHistory()`, so 60 minutes are available immediately; `history_invalidated` triggers a fresh backfill.
- `getHistorySeries(sensorId, window)` returns explicit points: `valid`, `missing` (an expected bucket with no sample, flagged only after the bucket + freshness grace so the newest bucket is not falsely flagged), `disconnected` and `invalid`. The chart **never interpolates across gaps**. Series are cached per state revision.
- Late (out-of-order) samples may fill empty buckets but never replace the current reading.

## 13. Trend Calculation Strategy

- Window: the last 15 minutes of valid history samples (missing / disconnected / invalid excluded).
- Requires ≥ 8 valid samples and ≥ 50 % of expected samples; otherwise `unknown` with a reason (e.g. "Insufficient valid data (5 of 30 expected samples)") and no fabricated statistics.
- Least-squares slope → change over the window. `stable` if |change| < `stableDelta`; `erratic` if the residual standard deviation exceeds `erraticResidual` **and** 0.5 × |change|; otherwise `rising` / `falling`.
- Statistics: min, max, mean, rate per minute, sample count, last valid sample time.
- Trends are descriptive only — no thresholds, no condition judgement.

## 14. Data Quality Handling

| Input | Result |
| --- | --- |
| No reading yet | `unknown` ("NO DATA") |
| `connection: 'disconnected'` | `disconnected`; value shown as "—", never 0; last valid value and time shown separately |
| `NaN` / `Infinity` / `null` value while connected, unit mismatch, `quality: 'bad'` | `invalid` with a reason; no substitute value |
| Age > freshness timeout (provider clock) | `stale`; value hidden, "No update for …", last valid shown |
| Unknown sensor, invalid timestamp, > 5 s in the future, duplicate, out-of-order | Rejected or history-only; counted in diagnostics (`ingest` counters) |
| Otherwise | `available`; `currentValue` set |

Availability styling is deliberately **neutral** (cyan / grey dashed / slate hatched / violet / grey, each with a glyph and a text label). There are no traffic-light greens or reds that could imply equipment condition (tested).

## 15. Desktop Telemetry UI

- **Inspection Workspace → "Telemetry (Simulated)" tab** (452 px wide), containing:
  - notice banner;
  - clock strip (simulated time, play state, speed, scenario, run, source);
  - five sensor cards (value, unit, availability badge, trend, update time / age or last valid);
  - chart card for the selected sensor: 5 / 15 / 30 / 60 min windows, illustrative band, gap shading (NO DATA / DISCONNECTED hatched / INVALID), "LAST VALID" marker, hover crosshair and tooltip;
  - statistics (current, 15 min min / max / mean, rate, last valid, unknown-trend reason) and legend;
  - **Simulation Controls — Demonstration Only** (scenario select, Play, Pause, 1×, 5×, Reset, description, "Changes simulated data only … no connection to any physical equipment").
- **Equipment tab:** sensor list tags show live values; the sensor detail card shows value, availability, trend, the notice and "Open telemetry history".
- Toolbar **Telemetry** button and **`T`** key; header pill "Illustrative Prototype · Simulated Telemetry — Not Live Data"; help text updated.
- Card selection and the chart sensor follow `TwinStore` selection, the single source of truth shared with markers and the VR panel.
- Fixed during screenshot review (in `checkpoint/phase4-rc1`):
  - Long Scenario E detail text could widen the card grid past the panel; the grid now uses `minmax(0, 1fr)` columns.
  - "Last valid" in the statistics now uses the latest valid reading, so it matches the card. The legend states that statistics use 30 s history samples.

## 16. VR Telemetry UI

- The VR spatial panel canvas is 1024 × 896 on a 1.26 m-wide plane, with page buttons **Inspection** / **Telemetry (Simulated)**.
- Telemetry page:
  - header with the SIM clock and play state;
  - five selectable sensor rows (short label, ID, large value, unit, availability glyph + label, trend);
  - chart of the selected sensor with 5 / 15 / 30 / 60 min buttons;
  - controls row: ◀ scenario ▶ (label box titled "Simulation Controls — Demonstration Only"), Play / Pause, Speed toggle, Reset;
  - persistent notice footer on both pages.
- Textures are redrawn only when content changes, at most every 500 ms, and only while the panel is visible (0 redraws when not presenting). Markers redraw at most every 500 ms and only while visible (15 redraws in 10 s at 60 fps on desktop).
- Interaction uses the existing controller raycast / trigger path. **Legibility, reach, comfort and controller interaction in a headset: PENDING OWNER HARDWARE VALIDATION.**

---

## 17. Performance Measurements

Desktop Chromium, 1280 × 720 @1×, `?adaptive=0&stats`, same browser session, Vite dev servers. FPS is vsync-capped at 60 Hz, so headroom shows only indirectly through frame-time p95 / worst. Full data: `docs/perf/phase4-after.json`.

| Point | Phase 3 FPS | Phase 4 FPS | Main draw calls (P3 → P4) | Main triangles k (P3 → P4) | Geometries | Textures | P4 frame p95 / worst (ms) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1. Main entrance | 60 | 60 | 143 → 143 | 494.4 → 494.4 | 154 → 154 | 55 → 55 | 17.6 / 17.7 |
| 2. Oilfield overview | 60 | 60 | 166 → 166 | 596.8 → 596.8 | 183 → 183 | 55 → 55 | 17.5 / 17.7 |
| 3. P-101 assembled | 60 | 60 | 112 → 112 | 470.0 → 470.0 | 183 → 183 | 55 → 55 | 17.6 / 17.6 |
| 4. P-101 close | 60 | 60 | 94 → 94 | 460.3 → 460.3 | 183 → 183 | 55 → 55 | 17.6 / 17.6 |
| 5. P-101 internal | 60 | 60 | 118 → 118 | 472.9 → 472.9 | 201 → 201 | 55 → 55 | 17.6 / 17.6 |
| 6. P-101 exploded | 60 | 60 | 137 → 137 | 469.7 → 469.7 | 204 → 204 | 56 → 56 | 17.5 / 17.7 |
| 7. Sensor markers on | 60 | 60 | 114 → 114 | 461.2 → 461.2 | 215 → 215 | 61 → 61 | 17.6 / 17.7 |
| 8. Telemetry dashboard open | 60 | 60 | 114 → 114 | 461.2 → 461.2 | 215 → 215 | 61 → 61 | 17.6 / 17.7 |
| 9. Historical chart active (5×) | n/a | 60 | — → 114 | — → 461.2 | — → 215 | — → 61 | 17.6 / 17.6 |
| 10. Scenario E unavailable data | n/a | 60 | — → 114 | — → 461.2 | — → 215 | — → 61 | 17.6 / 17.7 |

For point 8, the Phase 3 column is "inspection workspace open", the closest equivalent.

- **Telemetry update frequency:** provider driver 4 Hz wall-clock; readings every 2 s (5 s for TT) simulated time; 5× multiplies the simulated rate. Service recompute per batch 0.0–0.2 ms. Freshness re-evaluation 1 Hz.
- **Chart update frequency:** desktop dashboard ≤ 4 Hz (≥ 250 ms) and only on state change; VR chart ≤ 2 Hz while visible.
- **Initial load (dev server, warm cache, rig ready + frames rendered):** Phase 3 2.57 s / 2.65 s; Phase 4 2.45 s (3.96 s for the first sample after a reload, which included Vite re-transforming modules). Production preview: 4.7 s in a fresh tab. Telemetry is ready before first interaction (60 min pre-warmed).
- **Bundle:** `index-*.js` 986.9 kB → 1,047.5 kB minified (+60.5 kB), 278.4 → 297.4 kB gzip (+19.0 kB). The > 500 kB chunk warning pre-dates Phase 4.
- **Memory:** JS heap without forced GC fluctuates (104–204 MB) in both builds because of GC timing; see the stress test for forced-GC figures.

### Long-running stress test (`docs/perf/phase4-leak-harness.js`)

92.4 s of wall-clock time and 100 cycles. Each cycle switches scenario A–E, sets 5× speed, opens / closes the workspace, toggles the Equipment ↔ Telemetry tab, cycles the chart window and the selected sensor, and toggles the VR page with a forced redraw. Every 10th cycle also pauses and plays. After the cycles, Scenario C runs continuously for 60 s at 5× with the chart open. A follow-up run of 90 more cycles added `reset()`.

| Metric | Before | After |
| --- | --- | --- |
| JS heap after forced GC | 82.2 MB | 79.0 MB |
| GPU geometries / textures | 215 / 61 | 216 / 62, then stable at 216 / 62 through 90 further cycles (one-time first-use allocation, not growth) |
| Service state listeners | 4 | 4 |
| Provider subscribers / clock listeners | 1 / 2 | 1 / 2 |
| Driver timer / freshness timer | active / active | active / active |
| History per sensor (max / capacity) | 120 / 121 | 120 / 121 |
| Series cache entries | 1 | 1 |
| Application console errors | 0 | 0 |

Also verified:

- Dashboard card values equal the service snapshot values at the same instant.
- Regression pass, all working with no errors: component selection, internal / cutaway / exploded modes, explode slider, reset, flaring-month change, walk mode, Locate P-101 and Return to entrance.
- The only console messages in the dev tab were Vite HMR WebSocket connection errors from the dev-server environment. The production preview logged none.

---

## 18. Automated Test Results

`npm run check` → lint ✔, typecheck ✔, **72 / 72 tests** ✔, build ✔. `npm run assets:validate` → 0 errors.

| File | Tests | Covers |
| --- | --- | --- |
| `twinFoundation.test.ts` | 10 | Phase 3 domain / catalog / store (one assertion updated, §4) |
| `interactionRig.test.ts` | 2 | Phase 3 rig |
| `telemetrySimulation.test.ts` | 29 | Config validation, determinism, bounded noise, knots, scenario A–E values, clock (frame-rate independence, pause, speed, restart), pre-warm, provenance, current = history, driver ticks at 1× / 5×, paused emission, catch-up cap, reset reproducibility, disconnected → null, dispose, no Three.js / DOM imports |
| `telemetryService.test.ts` | 24 | Classification of NaN / Infinity / null / wrong unit / bad quality / bad timestamps, availability on the provider clock, trends incl. erratic / unknown, gap exclusion, bucket buffer bounds, explicit gaps, Scenario E, pause ≠ stale, silent provider → stale, reset invalidation, 5× leak check, chart-window sharing, export notice, fixture test-double provider, ingest rejection counters, init error state, scenario-identity independence, no severity fields, ranges kept separate |
| `telemetryPresentation.test.ts` | 7 | Formatting, value shown only when available, disconnected never zero, neutral styling, chart nearest point incl. gaps, UI independent of the simulation provider, notice on every surface |

---

## 19. Desktop Acceptance Results

| Criterion | Result |
| --- | --- |
| All five sensors provide simulated telemetry | Pass |
| All five scenarios selectable (dashboard, VR panel, `?scenario=`) | Pass |
| Historical data available immediately (60 min) | Pass |
| Simulation values deterministic (reset reproduces identical history) | Pass |
| Simulation controls work (play, pause, 1×, 5×, reset, scenario) | Pass |
| Current readings update correctly | Pass |
| Historical charts update correctly (5 / 15 / 30 / 60 min → 10 / 30 / 60 / 120 points) | Pass |
| Trend information calculated | Pass |
| Sensor markers display telemetry | Pass |
| Installed P-101 and inspection replica share the same telemetry | Pass (one service; markers re-anchor to the replica in Exploded View — screenshot 11) |
| Missing data represented explicitly | Pass |
| Stale readings not presented as fresh | Pass |
| Disconnected readings not replaced with fake values | Pass |
| Component inspection, Exploded and Cutaway views | Pass |
| Navigation and audio controls | Pass (audio toggle unchanged; audible output not assessed by automation) |
| Environmental simulation accessible | Pass (Site Env / month change) |
| Automated tests / production build | Pass |

---

## 20. Physical Headset Testing Status

Desktop browser testing and WebXR emulation are **not** physical Meta Quest acceptance. Every item below is **PENDING OWNER HARDWARE VALIDATION**.

| # | Check | Status |
| --- | --- | --- |
| 1 | Phase 2 baseline (entrance, locomotion, flaring, audio, comfort) | PENDING OWNER HARDWARE VALIDATION |
| 2 | Phase 3 baseline (P-101 select, workspace, internal / cutaway / exploded, sensor markers) | PENDING OWNER HARDWARE VALIDATION |
| 3 | Phase 4 loads over the HTTPS tunnel and enters VR | PENDING OWNER HARDWARE VALIDATION |
| 4 | Existing locomotion (stick walk, smooth / snap turn) | PENDING OWNER HARDWARE VALIDATION |
| 5 | Controller interaction with panel pages and buttons | PENDING OWNER HARDWARE VALIDATION |
| 6 | Sensor marker selection by trigger | PENDING OWNER HARDWARE VALIDATION |
| 7 | Current reading legibility (markers and panel) | PENDING OWNER HARDWARE VALIDATION |
| 8 | Historical chart legibility | PENDING OWNER HARDWARE VALIDATION |
| 9 | Simulation control interaction (◀ ▶, Play / Pause, Speed, Reset) | PENDING OWNER HARDWARE VALIDATION |
| 10 | Availability visualisation (Scenario E: stale / disconnected) | PENDING OWNER HARDWARE VALIDATION |
| 11 | Exploded View with telemetry | PENDING OWNER HARDWARE VALIDATION |
| 12 | Internal inspection with telemetry | PENDING OWNER HARDWARE VALIDATION |
| 13 | Frame stability (no hitch on panel / marker redraw) | PENDING OWNER HARDWARE VALIDATION |
| 14 | VR comfort | PENDING OWNER HARDWARE VALIDATION |

Suggested headset URLs: the tunnel URL + `?asset=P-101&sensors=1` (then Right **A** → Telemetry page), and `?scenario=E` for availability states.

---

## 21. Known Limitations

- Optional history scrubbing / time travel is not implemented (not required).
- Statistics use 30 s history samples. The live reading (every 2–5 s) can be newer, so it may briefly sit outside the displayed 15 min min / max. The legend states this.
- Sensor IDs are truncated with an ellipsis in the narrow two-column cards (the full ID appears in the chart title and the VR rows).
- At some close camera angles marker badges can overlap each other (Phase 3 placement; screenshot 09b). Wider framing shows all five clearly (screenshot 09).
- The simulation is illustrative, not a validated hydraulic, thermal or vibration model.
- History lives in memory only; a page reload restarts the run (by design — no backend in scope).
- The stricter `tsconfig` flags and ESLint for TypeScript are not enabled project-wide (§3).
- Headset behaviour is unverified (§20).
- The public tunnel was not loaded end-to-end from this environment (§24). Quick-tunnel URLs are temporary.

## 22. Technical Decisions and Justifications

| Decision | Justification |
| --- | --- |
| Stateless signal function instead of a stepped integrator | Determinism, identical history / current values, cheap pre-warm and reset, testable without time |
| Provider-owned wall-clock driver (250 ms) | Keeps simulation out of the render loop and independent of frame rate / XR frame pacing |
| Freshness against `provider.now()` | Pause and 5× behave correctly; a real provider plugs in wall-clock time unchanged |
| Bucketed 30 s history with explicit missing points | Bounded memory; gaps are data, not drawing artefacts; never interpolated |
| Separate `ISimulationControlPort` | The read-only telemetry contract stays clean for industrial providers; controls disappear with them |
| Separate `IOperatingRangeProvider`, illustrative only | Approved limits can replace them later without touching telemetry or UI; no classification in Phase 4 |
| One shared 2D chart renderer for desktop and VR | Consistent semantics; no extra dependency (no charting library added) |
| Change-driven, throttled `CanvasTexture` redraws | No per-frame texture uploads; measured zero GPU resource growth |
| Neutral availability colours + text labels | Avoids implying equipment condition before Phase 5 rules exist |
| No new runtime or dev dependencies | Requirement; everything is native TS / Canvas 2D |

## 23. Screenshots

All images are **desktop captures** from Chromium (Cursor browser tab) via CDP `Page.captureScreenshot`; panel close-ups are clipped at 2×. Images 14 / 14b are a **desktop export of the VR panel's canvas** (`forceRedraw().toDataURL()`), **not** headset captures and not WebXR-emulator captures.

17 files: the 14 required images plus 3 supplementary ones (09b, 10b, 14b). Image 06 is one side-by-side composite of two captures (discharge pressure and flow).

| # | File (`docs/screenshots/phase4/`) | Shows |
| --- | --- | --- |
| 1 | `01_p101_telemetry_dashboard.png` | P-101 with the Telemetry tab open, markers on |
| 2 | `02_all_five_sensor_readings.png` | Five sensor cards (Scenario A) |
| 3 | `03_scenario_a_normal.png` | Scenario A vibration chart with hover tooltip |
| 4 | `04_scenario_b_vibration_history.png` | Scenario B vibration rising |
| 5 | `05_scenario_c_temperature_history.png` | Scenario C temperature rising |
| 6 | `06_scenario_d_pressure_and_flow_history.png` | Scenario D discharge pressure and flow, side by side |
| 7 | `07_scenario_e_unavailable_data.png` | Scenario E: TT disconnected, VT stale, others available |
| 8 | `08_chart_missing_data_gaps.png` | TT chart: NO DATA gap, LAST VALID, hatched DISCONNECTED, unknown-trend reason |
| 9 | `09_spatial_sensor_readings_installed_p101.png` | All five marker readings on the installed P-101 |
| 9b | `09b_spatial_sensor_readings_closeup.png` | Close-up of marker legibility (shows badge overlap at this angle) |
| 10 | `10_selected_sensor_details.png` | Selected sensor with live reading in the workspace |
| 10b | `10b_selected_sensor_details_panel.png` | Sensor detail card close-up |
| 11 | `11_exploded_view_with_sensor_telemetry.png` | Replica in Exploded View with all five readings |
| 12 | `12_simulation_controls.png` | Simulation Controls — Demonstration Only (Scenario B, 5×) |
| 13 | `13_performance_diagnostics.png` | Diagnostics overlay including the telemetry line |
| 14 | `14_vr_panel_telemetry_page_canvas_preview.png` | VR panel Telemetry page, Scenario B (desktop canvas export) |
| 14b | `14b_vr_panel_scenario_e_canvas_preview.png` | VR panel Telemetry page, Scenario E (desktop canvas export) |

## 24. Local Preview and URLs

| Purpose | URL |
| --- | --- |
| Development (Vite) | http://127.0.0.1:5174/ |
| Production preview (`dist/`, built from the RC) | http://127.0.0.1:5173/ |
| Direct P-101 inspection | http://127.0.0.1:5173/?asset=P-101 |
| P-101 telemetry dashboard | http://127.0.0.1:5173/?asset=P-101&sensors=1&panel=telemetry |
| Scenario deep link example | http://127.0.0.1:5173/?asset=P-101&panel=telemetry&scenario=E |
| Other deep-link parameters | `?scenario=A`…`E`, `?speed=5`, `?paused=1`, `?sensor=VT-101A-BDE`, `?mode=exploded`, `?sensors=1` |
| Temporary HTTPS tunnel (Cloudflare quick tunnel → :5173) | https://piano-points-seeds-reforms.trycloudflare.com/?asset=P-101 |

**Verification scope:**

- **Local production preview — verified.** `http://127.0.0.1:5173` was loaded in the browser tab after the final build. It served the RC bundle, `?asset=P-101&scenario=E&panel=telemetry` opened the Telemetry tab with the expected Scenario E states, and no console errors or warnings were logged.
- **Public tunnel — connector verified only.** The `cloudflared` process reports a registered tunnel connection to Cloudflare, forwarding to `127.0.0.1:5173`. Loading the public URL end-to-end from this environment was blocked by the automated safety review. **The owner should open the tunnel URL once to confirm it works.**

The tunnel is a **temporary** Cloudflare quick tunnel. It lasts only while the local `cloudflared` process runs, and its URL changes on every restart. Earlier tunnel URLs have expired and their processes have been stopped. To restart: `npm run preview` (port 5173), then `npm run tunnel`. The app contains only fictional, illustrative data. Nothing was deployed.

## 25. Git Checkpoints (local only, nothing pushed)

| Checkpoint | Content |
| --- | --- |
| `checkpoint/phase4-start` (branch) / `phase4-start` (tag) | Phase 3 RC1 baseline (`0b3364b`) |
| `checkpoint/phase4-telemetry-foundation` | Domain, contracts, ranges, telemetry service |
| `checkpoint/phase4-simulation-engine` | Deterministic simulation, clock, scenarios, tests |
| `checkpoint/phase4-telemetry-ui` | Dashboard, markers, VR page, composition root |
| `checkpoint/phase4-rc1` (branch) / `phase4-rc1` (tag) | Performance evidence, UI fixes, screenshots, this report |

Phase 2 (`checkpoint/phase2-rc2`, tag `phase2-rc2`) and Phase 3 (`checkpoint/phase3-rc1`, tag `phase3-rc1`) remain independently recoverable for deferred headset testing.

## 26. Out of Scope (not implemented)

Condition severity classification, rule-based alerts, alert lifecycle, fault diagnosis, failure hypotheses, predictive maintenance, AI, maintenance history / forms / annotations / tools / checklists / reports, the full Maintenance Web Portal, backend / database / authentication / cross-device sync, MQTT / OPC UA / SCADA / historian / CMMS integration, physical equipment control and production deployment.

## 27. Phase 5 Readiness

Phase 5 (condition monitoring) can be built **on top of** Phase 4 without modifying the simulation engine or any 3D geometry:

- **Consume derived telemetry** through `TelemetryService.subscribe()` / `getSnapshots()` (availability, `currentValue`, `lastValid`, trend direction, min / max / mean / rate), and **raw history** through `getHistory()` / `getHistorySeries()`.
- **Evaluate values, not scenario names.** Scenario identity is never present in derived telemetry (tested), so rules behave identically against a future live provider.
- **Supply approved limits** through a new `IOperatingRangeProvider` or a separate rules configuration. The illustrative ranges are display-only and can be replaced without code changes elsewhere.
- **Respect availability.** Rules should treat `stale`, `disconnected`, `invalid` and `unknown` as "cannot evaluate", never as normal values.
- **Present results** as new derived types and new UI sections. Markers and the VR panel already redraw on service revisions and can show an additional, separately labelled condition layer.
- **Swap providers** by implementing `ITelemetryStreamPort` in the composition root only.

**Readiness assessment:** Phase 4 is software-complete and desktop-verified. Before Phase 5 starts, the open items are the owner's review, the physical headset checklist (§20) and the approval of real or approved operating limits for Phase 5 rules.

Phase 5 has **not** been started. Awaiting the project owner's review and approval.
