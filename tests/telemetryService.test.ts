import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { SensorSample } from '../src/domain/telemetry';
import { createIllustrativeRangeProvider, P101_ILLUSTRATIVE_RANGES } from '../src/providers/catalog/p101ReferenceRanges';
import { DEFAULT_SIMULATION_CONFIG, SIM_EPOCH_MS } from '../src/providers/simulation/simulationConfig';
import { DEFAULT_TELEMETRY_SERVICE_CONFIG } from '../src/services/telemetryConfig';
import {
  buildSeries,
  classifyReading,
  computeTrend,
  evaluateAvailability,
} from '../src/services/telemetryDerivation';
import { SIMULATED_TELEMETRY_NOTICE, createTelemetryService, withFreshnessTimeouts } from '../src/services/telemetryService';
import { SensorHistoryBuffer } from '../src/services/telemetryStore';
import { createFixtureProvider, createSimHarness, manualScheduler, reading } from './helpers/telemetryHarness';

const MIN = 60_000;
const T0 = SIM_EPOCH_MS + 60 * MIN;
const TT = 'TT-101A-BDE';
const VT = 'VT-101A-BDE';

const sample = (t: number, value: number | null, extra: Partial<SensorSample> = {}): SensorSample => ({
  timestampMs: t,
  value,
  quality: value === null ? 'bad' : 'good',
  connection: 'connected',
  sourceId: 'test',
  ...extra,
});

const trendOpts = (nowMs: number, stableDelta = 1, erraticResidual = 1.5) => ({
  sensorId: TT,
  unit: '°C',
  windowMs: 15 * MIN,
  nowMs,
  resolutionMs: 30_000,
  minValidSamples: 8,
  minCoverage: 0.5,
  policy: { stableDelta, erraticResidual },
});

const series = (n: number, f: (i: number) => number | null, end = T0) =>
  Array.from({ length: n }, (_, i) => sample(end - (n - 1 - i) * 30_000, f(i)));

describe('Phase 4 — reading classification and availability', () => {
  it('classifies valid, NaN, Infinity, null, wrong-unit, bad-quality, disconnected and bad-timestamp readings', () => {
    expect(classifyReading(reading(TT, 60, T0), '°C')).toEqual({ usable: true, disconnected: false, invalidReason: null });
    expect(classifyReading(reading(TT, Number.NaN, T0), '°C').invalidReason).toBe('non_finite_value');
    expect(classifyReading(reading(TT, Number.POSITIVE_INFINITY, T0), '°C').invalidReason).toBe('non_finite_value');
    expect(classifyReading(reading(TT, null, T0), '°C').invalidReason).toBe('bad_quality');
    expect(classifyReading(reading(TT, 140, T0, { unit: '°F' }), '°C').invalidReason).toBe('unit_mismatch');
    expect(classifyReading(reading(TT, 60, T0, { quality: 'bad' }), '°C').invalidReason).toBe('bad_quality');
    expect(classifyReading(reading(TT, 60, T0, { quality: 'uncertain' }), '°C').usable).toBe(true);
    expect(classifyReading(reading(TT, null, T0, { connection: 'disconnected' }), '°C')).toEqual({
      usable: false,
      disconnected: true,
      invalidReason: null,
    });
    expect(classifyReading(reading(TT, 60, Number.NaN), '°C').invalidReason).toBe('invalid_timestamp');
    expect(classifyReading(reading(TT, 60, -1), '°C').invalidReason).toBe('invalid_timestamp');
  });

  it('evaluates unknown, available, stale, disconnected and invalid availability on the provider clock', () => {
    const ok = reading(TT, 60, T0);
    const cls = classifyReading(ok, '°C');
    expect(evaluateAvailability(null, null, T0, 20_000)).toEqual({ availability: 'unknown', freshness: 'no_data', ageMs: null });
    expect(evaluateAvailability(ok, cls, T0 + 20_000, 20_000).availability).toBe('available');
    expect(evaluateAvailability(ok, cls, T0 + 20_001, 20_000)).toMatchObject({ availability: 'stale', freshness: 'stale' });
    const disc = reading(TT, null, T0, { connection: 'disconnected' });
    expect(evaluateAvailability(disc, classifyReading(disc, '°C'), T0, 20_000).availability).toBe('disconnected');
    const nan = reading(TT, Number.NaN, T0);
    expect(evaluateAvailability(nan, classifyReading(nan, '°C'), T0, 20_000).availability).toBe('invalid');
  });
});

describe('Phase 4 — descriptive trends', () => {
  it('reports rising, falling and stable with min / max / mean / rate', () => {
    const rising = computeTrend(series(30, (i) => 60 + i * 0.2), trendOpts(T0));
    expect(rising.direction).toBe('rising');
    expect(rising.ratePerMinute).toBeCloseTo(0.4, 6);
    expect(rising).toMatchObject({ min: 60, current: 60 + 29 * 0.2, validSampleCount: 30, expectedSampleCount: 30 });
    expect(rising.mean).toBeCloseTo(62.9, 6);
    expect(computeTrend(series(30, (i) => 80 - i * 0.2), trendOpts(T0)).direction).toBe('falling');
    expect(computeTrend(series(30, (i) => 60 + (i % 2) * 0.1), trendOpts(T0)).direction).toBe('stable');
  });

  it('reports erratic when scatter dominates the change', () => {
    const t = computeTrend(series(30, (i) => (i % 2 === 0 ? 55 : 65)), trendOpts(T0));
    expect(t.direction).toBe('erratic');
  });

  it('reports unknown with a reason for insufficient data and never invents statistics', () => {
    const empty = computeTrend([], trendOpts(T0));
    expect(empty).toMatchObject({ direction: 'unknown', current: null, min: null, mean: null, ratePerMinute: null });
    expect(empty.reason).toMatch(/No valid samples/);
    const sparse = computeTrend(series(30, (i) => (i < 25 ? null : 60 + i)), trendOpts(T0));
    expect(sparse.direction).toBe('unknown');
    expect(sparse.validSampleCount).toBe(5);
    expect(sparse.reason).toMatch(/Insufficient/);
    expect(sparse.current).toBe(89);
  });

  it('excludes disconnected and missing samples from trend statistics', () => {
    const s = series(30, (i) => 60 + i * 0.2);
    const withGap = s.map((x, i) => (i >= 10 && i < 14 ? sample(x.timestampMs, null, { connection: 'disconnected' }) : x));
    const t = computeTrend(withGap, trendOpts(T0));
    expect(t.validSampleCount).toBe(26);
    expect(t.direction).toBe('rising');
  });
});

describe('Phase 4 — history buffer and chart series', () => {
  it('keeps one sample per bucket, ordered, and bounded by retention', () => {
    const b = new SensorHistoryBuffer(30_000, 60 * MIN);
    expect(b.insert(sample(T0, 1))).toBe(true);
    expect(b.insert(sample(T0 + 2_000, 2))).toBe(false);
    expect(b.insert(sample(T0 - 30_000, 0))).toBe(true);
    expect(b.toArray().map((s) => s.value)).toEqual([0, 1]);
    for (let i = 1; i <= 500; i++) b.insert(sample(T0 + i * 30_000, i));
    b.prune(T0 + 500 * 30_000);
    expect(b.size).toBe(b.maxSamples);
    expect(b.size).toBe(121);
  });

  it('marks gaps explicitly and never bridges them', () => {
    const s = series(20, (i) => 50 + i).filter((_, i) => i < 8 || i > 11);
    const out = buildSeries(s, { sensorId: TT, unit: '°C', windowStartMs: T0 - 19 * 30_000, windowEndMs: T0, resolutionMs: 30_000, pendingGraceMs: 20_000 });
    expect(out.points).toHaveLength(20);
    expect(out.points.slice(8, 12).every((p) => p.status === 'missing' && p.value === null)).toBe(true);
    expect(out.points[7]!.value).toBe(57);
    expect(out.points[12]!.value).toBe(62);
    expect(out.lastValid).toEqual({ t: T0, value: 69 });
  });

  it('does not flag the newest bucket as missing before its sample is due, and keeps disconnected points', () => {
    const s = [sample(T0 - 60_000, 10), sample(T0 - 30_000, null, { connection: 'disconnected' })];
    const out = buildSeries(s, { sensorId: TT, unit: '°C', windowStartMs: T0 - 60_000, windowEndMs: T0 + 5_000, resolutionMs: 30_000, pendingGraceMs: 20_000 });
    expect(out.points.map((p) => p.status)).toEqual(['valid', 'disconnected']);
  });
});

describe('Phase 4 — TelemetryService with the simulation provider', () => {
  const setup = async (scenarioId = 'A', playing = true) => {
    const h = createSimHarness({ scenarioId, playing });
    const timer = manualScheduler();
    const service = createTelemetryService({
      provider: h.runtime.provider,
      catalog: h.catalog,
      ranges: createIllustrativeRangeProvider(),
      config: withFreshnessTimeouts(DEFAULT_TELEMETRY_SERVICE_CONFIG, DEFAULT_SIMULATION_CONFIG.sensors),
      scheduler: timer,
    });
    await service.start();
    return { ...h, service, timer };
  };

  it('starts ready with five available sensors and 60 minutes of history', async () => {
    const { service, runtime } = await setup('A');
    expect(service.getState().status).toBe('ready');
    expect(service.getState().source?.isSimulated).toBe(true);
    const snaps = service.getSnapshots();
    expect(snaps).toHaveLength(5);
    for (const s of snaps) {
      expect(s.availability).toBe('available');
      expect(s.currentValue).not.toBeNull();
      expect(service.getHistory(s.sensorId).length).toBe(121);
      expect(s.trend.direction).not.toBe('unknown');
    }
    expect(service.getHistorySeries(TT, 60 * MIN)!.points.filter((p) => p.status === 'valid').length).toBe(121);
    service.dispose();
    runtime.provider.dispose();
  });

  it('Scenario E: vibration stale, temperature disconnected (null, not zero), others available', async () => {
    const { service, runtime } = await setup('E');
    const vt = service.getSnapshot(VT)!;
    expect(vt.availability).toBe('stale');
    expect(vt.currentValue).toBeNull();
    expect(vt.lastValid?.value).toBeGreaterThan(0);
    const tt = service.getSnapshot(TT)!;
    expect(tt.availability).toBe('disconnected');
    expect(tt.currentValue).toBeNull();
    expect(tt.latest?.value).toBeNull();
    expect(tt.lastValid?.value).toBeGreaterThan(50);
    for (const id of ['PT-101A-SUC', 'PT-101A-DIS', 'FT-101A-DIS']) expect(service.getSnapshot(id)!.availability).toBe('available');
    const ttSeries = service.getHistorySeries(TT, 60 * MIN)!;
    expect(ttSeries.points.some((p) => p.status === 'missing')).toBe(true);
    expect(ttSeries.points.some((p) => p.status === 'disconnected')).toBe(true);
    expect(ttSeries.points.every((p) => p.status === 'valid' || p.value === null)).toBe(true);
    const vtSeries = service.getHistorySeries(VT, 30 * MIN)!;
    expect(vtSeries.points.filter((p) => p.status === 'missing').length).toBeGreaterThan(30);
    expect(service.getSnapshot(VT)!.trend.direction).toBe('unknown');
    service.dispose();
    runtime.provider.dispose();
  });

  it('pausing the simulation never makes data stale, even after long wall-clock time', async () => {
    const { service, runtime, advance, timer } = await setup('A');
    runtime.control.pause();
    advance(10 * MIN);
    timer.runAll();
    service.evaluateFreshness();
    for (const s of service.getSnapshots()) expect(s.availability).toBe('available');
    service.dispose();
    runtime.provider.dispose();
  });

  it('stale data never appears fresh: a silent provider becomes stale on the periodic re-evaluation', async () => {
    const fx = createFixtureProvider({ nowMs: T0, latest: [reading(TT, 60, T0)] });
    const timer = manualScheduler();
    const service = createTelemetryService({ provider: fx.provider, catalog: fx.catalog, scheduler: timer });
    await service.start();
    expect(service.getSnapshot(TT)!.availability).toBe('available');
    fx.setNow(T0 + 31_000);
    timer.runAll();
    expect(service.getSnapshot(TT)!.availability).toBe('stale');
    expect(service.getSnapshot(TT)!.currentValue).toBeNull();
    expect(service.getSnapshot(TT)!.lastValid?.value).toBe(60);
    expect(service.getSnapshot(VT)!.availability).toBe('unknown');
    service.dispose();
  });

  it('updates live, invalidates history on reset and reproduces identical snapshots', async () => {
    const { service, runtime, advance } = await setup('B');
    advance(60_000);
    const before = service.getSnapshot(VT)!;
    const firstValues = service.getHistory(VT).map((s) => s.value);
    expect(before.latest!.sourceTimestampMs).toBe(T0 + 60_000);
    runtime.control.reset();
    expect(service.getSnapshot(VT)!.latest!.sourceTimestampMs).toBe(T0);
    advance(60_000);
    expect(service.getSnapshot(VT)!.latest!.value).toBe(before.latest!.value);
    expect(service.getHistory(VT).map((s) => s.value)).toEqual(firstValues);
    service.dispose();
    runtime.provider.dispose();
  });

  it('bounds history and holds subscriptions constant across a long 5× run (leak check)', async () => {
    const { service, runtime, advance, timer, scheduler } = await setup('C');
    runtime.control.setSpeed(5);
    const unsub = service.subscribe(() => {});
    for (let i = 0; i < 6 * 12; i++) {
      advance(60_000, 1_000);
      timer.runAll();
    }
    const d = service.getDiagnostics();
    for (const n of Object.values(d.historySamples)) expect(n).toBeLessThanOrEqual(d.historyCapacityPerSensor);
    expect(d.stateListeners).toBe(1);
    expect(runtime.getDiagnostics().subscriberCount).toBe(1);
    expect(timer.activeCount).toBe(1);
    expect(scheduler.activeCount).toBe(1);
    expect(d.seriesCacheEntries).toBeLessThanOrEqual(8);
    unsub();
    service.dispose();
    expect(timer.activeCount).toBe(0);
    expect(runtime.getDiagnostics().subscriberCount).toBe(0);
    expect(service.getDiagnostics()).toMatchObject({ stateListeners: 0, providerSubscriptionActive: false, freshnessTimerActive: false });
    runtime.provider.dispose();
    expect(scheduler.activeCount).toBe(0);
  });

  it('shares one chart window across consumers and rejects unsupported windows', async () => {
    const { service, runtime } = await setup('A');
    expect(service.setChartWindowMs(15 * MIN)).toBe(true);
    expect(service.getState().chartWindowMs).toBe(15 * MIN);
    expect(service.setChartWindowMs(7 * MIN)).toBe(false);
    const a = service.getHistorySeries(TT);
    expect(service.getHistorySeries(TT)).toBe(a);
    expect(a!.windowEndMs - a!.windowStartMs).toBe(15 * MIN);
    service.dispose();
    runtime.provider.dispose();
  });

  it('exports diagnostics carrying the simulated-telemetry notice', async () => {
    const { service, runtime } = await setup('A');
    const out = service.exportSnapshot();
    expect(out.notice).toBe(SIMULATED_TELEMETRY_NOTICE);
    expect(SIMULATED_TELEMETRY_NOTICE).toBe('SIMULATED TELEMETRY — NOT LIVE INDUSTRIAL DATA');
    service.dispose();
    runtime.provider.dispose();
  });
});

describe('Phase 4 — provider replaceability and malformed input', () => {
  it('runs the same service against a fixture test-double provider without simulation control', async () => {
    const hist = { [TT]: series(121, (i) => 60 + i * 0.05) };
    const fx = createFixtureProvider({ nowMs: T0, latest: [reading(TT, 66, T0)], history: hist });
    const service = createTelemetryService({ provider: fx.provider, catalog: fx.catalog, scheduler: null });
    await service.start();
    expect(service.getState().source?.providerId).toBe('fixture-test-double');
    expect(service.getSnapshot(TT)).toMatchObject({ availability: 'available', currentValue: 66 });
    expect(service.getSnapshot(TT)!.trend.direction).toBe('rising');
    expect(fx.subscriberCount).toBe(1);
    service.dispose();
    expect(fx.subscriberCount).toBe(0);
  });

  it('rejects unknown sensors, bad timestamps, future, duplicate and out-of-order readings', async () => {
    const fx = createFixtureProvider({ nowMs: T0 });
    const service = createTelemetryService({ provider: fx.provider, catalog: fx.catalog, scheduler: null });
    await service.start();
    service.ingest([
      reading('XX-999', 1, T0),
      reading(TT, 60, Number.NaN),
      reading(TT, 60, T0 + 60_000),
      reading(TT, 61, T0 - 10_000),
      reading(TT, 62, T0 - 10_000),
      reading(TT, 59, T0 - 40_000),
    ]);
    const c = service.getDiagnostics().counters;
    expect(c).toMatchObject({ unknownSensor: 1, invalidTimestamp: 1, futureTimestamp: 1, duplicate: 1, outOfOrder: 1, accepted: 1 });
    expect(service.getSnapshot(TT)!.latest!.value).toBe(61);
    expect(service.getHistory(TT).map((s) => s.value)).toEqual([59, 61]);
    service.dispose();
  });

  it('marks NaN and wrong-unit readings invalid without substituting a value', async () => {
    const fx = createFixtureProvider({ nowMs: T0 });
    const service = createTelemetryService({ provider: fx.provider, catalog: fx.catalog, scheduler: null });
    await service.start();
    service.ingest([reading(TT, 60, T0 - 4_000), reading(TT, Number.NaN, T0 - 2_000), reading(VT, 2, T0, { unit: 'in/s' })]);
    const tt = service.getSnapshot(TT)!;
    expect(tt).toMatchObject({ availability: 'invalid', invalidReason: 'non_finite_value', currentValue: null });
    expect(tt.lastValid?.value).toBe(60);
    expect(service.getSnapshot(VT)).toMatchObject({ availability: 'invalid', invalidReason: 'unit_mismatch', currentValue: null });
    expect(service.getDiagnostics().counters.invalidValue).toBe(2);
    service.dispose();
  });

  it('surfaces provider initialisation errors as an error state', async () => {
    const fx = createFixtureProvider({ nowMs: T0, failInitialize: 'gateway unreachable' });
    const service = createTelemetryService({ provider: fx.provider, catalog: fx.catalog, scheduler: null });
    await service.start();
    expect(service.getState()).toMatchObject({ status: 'error', error: 'gateway unreachable' });
    expect(service.getState().connection.status).toBe('error');
    expect(service.getSnapshots()).toEqual([]);
  });

  it('derives identical telemetry regardless of scenario identity (Phase 5 must not read scenario names)', async () => {
    const make = async (scenarioId: string) => {
      const fx = createFixtureProvider({
        nowMs: T0,
        latest: [reading(VT, 4.2, T0, { simulation: { scenarioId, seed: 1, runId: 1 } })],
        history: { [VT]: series(121, (i) => 2 + i * 0.02) },
      });
      const service = createTelemetryService({ provider: fx.provider, catalog: fx.catalog, scheduler: null });
      await service.start();
      const s = service.getSnapshot(VT)!;
      service.dispose();
      return { availability: s.availability, trend: s.trend, currentValue: s.currentValue };
    };
    expect(await make('A-normal')).toEqual(await make('B-high-vibration'));
  });

  it('keeps derived telemetry free of severity / alarm fields and services free of concrete providers', async () => {
    const { runtime, catalog } = createSimHarness({ scenarioId: 'B' });
    const service = createTelemetryService({ provider: runtime.provider, catalog, scheduler: null });
    await service.start();
    const json = JSON.stringify(service.getSnapshots()).toLowerCase();
    for (const word of ['severity', 'alarm', 'alert', 'critical', 'warning', 'fault']) expect(json).not.toContain(word);
    service.dispose();
    runtime.provider.dispose();
    for (const rel of ['src/services/telemetryService.ts', 'src/services/telemetryStore.ts', 'src/services/telemetryDerivation.ts']) {
      const src = readFileSync(resolve(process.cwd(), rel), 'utf8');
      expect(src).not.toMatch(/providers\/simulation/);
      expect(src).not.toMatch(/from\s+['"]three/);
    }
  });

  it('stores illustrative ranges separately from telemetry, matching catalog units', () => {
    const p = createIllustrativeRangeProvider();
    expect(P101_ILLUSTRATIVE_RANGES).toHaveLength(5);
    expect(p.getRange(TT)).toMatchObject({ low: 45, high: 72, unit: '°C', kind: 'illustrative_reference' });
    expect(p.getRange(VT)).toMatchObject({ low: 0.8, high: 3.5 });
    expect(p.getRange('PT-101A-SUC')).toMatchObject({ low: 1.8, high: 3.2 });
    expect(p.getRange('PT-101A-DIS')).toMatchObject({ low: 8.5, high: 11.2 });
    expect(p.getRange('FT-101A-DIS')).toMatchObject({ low: 110, high: 145 });
    expect(p.getRange('nope')).toBeNull();
  });
});
