import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { P101_SENSORS, createStaticAssetCatalogProvider } from '../src/providers/catalog/p101';
import { createSimulationTelemetryProvider } from '../src/providers/simulation/simulationTelemetryProvider';
import { P101_ILLUSTRATIVE_RANGES } from '../src/providers/catalog/p101ReferenceRanges';
import { evaluateSensorAt, levelAt, signedHash, valueNoise } from '../src/providers/simulation/deterministicSignal';
import { SIMULATION_SCENARIOS, findScenario } from '../src/providers/simulation/scenarios';
import { createSimulationClock } from '../src/providers/simulation/simulationClock';
import {
  DEFAULT_SIMULATION_CONFIG,
  SIM_EPOCH_MS,
  validateSimulationConfig,
  type SimulationConfig,
} from '../src/providers/simulation/simulationConfig';
import type { RawTelemetryReading } from '../src/domain/telemetry';
import type { TelemetryStreamEvent } from '../src/providers/contracts';
import { createSimHarness, manualWallClock } from './helpers/telemetryHarness';

const MIN = 60_000;
const cfgOf = (id: string) => DEFAULT_SIMULATION_CONFIG.sensors.find((s) => s.sensorId === id)!;
const scenario = (code: string) => findScenario(code)!;
const valueAt = (code: string, sensorId: string, minute: number): number | null => {
  const out = evaluateSensorAt(scenario(code), cfgOf(sensorId), SIM_EPOCH_MS + Math.round(minute * MIN), SIM_EPOCH_MS);
  return out.kind === 'value' ? out.value : null;
};
const meanOver = (code: string, sensorId: string, fromMin: number, toMin: number): number => {
  let sum = 0;
  let n = 0;
  for (let m = fromMin; m <= toMin; m += 0.5) {
    const v = valueAt(code, sensorId, m);
    if (v !== null) {
      sum += v;
      n++;
    }
  }
  return sum / n;
};

describe('Phase 4 — simulation configuration', () => {
  it('validates the default configuration against the P-101 catalog', () => {
    expect(validateSimulationConfig(DEFAULT_SIMULATION_CONFIG, P101_SENSORS)).toEqual([]);
    expect(DEFAULT_SIMULATION_CONFIG.sensors.map((s) => s.sensorId).sort()).toEqual(P101_SENSORS.map((s) => s.id).sort());
  });

  it('rejects unit mismatches, missing sensors, bad intervals and non-multiple retention', () => {
    const bad: SimulationConfig = {
      ...DEFAULT_SIMULATION_CONFIG,
      historyRetentionMs: 61 * 1000 + 1,
      sensors: [
        { ...cfgOf('TT-101A-BDE'), unit: 'bar(g)' },
        { ...cfgOf('VT-101A-BDE'), samplingIntervalMs: 7000 },
        { ...cfgOf('PT-101A-SUC'), freshnessTimeoutMs: 1000 },
        { ...cfgOf('PT-101A-DIS'), plausibleMin: 10, plausibleMax: 5 },
      ],
    };
    const paths = validateSimulationConfig(bad, P101_SENSORS).map((i) => i.path);
    expect(paths).toContain('historyRetentionMs');
    expect(paths.some((p) => p.startsWith('sensors[0]'))).toBe(true);
    expect(paths.some((p) => p.includes('samplingIntervalMs'))).toBe(true);
    expect(paths.some((p) => p.includes('freshnessTimeoutMs'))).toBe(true);
    expect(paths.some((p) => p.includes('plausible'))).toBe(true);
    expect(paths).toContain('sensors(FT-101A-DIS)');
  });

  it('keeps every sensor configured with a positive interval, freshness timeout and unit matching the catalog', () => {
    for (const s of P101_SENSORS) {
      const c = cfgOf(s.id);
      expect(c.unit).toBe(s.unit);
      expect(c.samplingIntervalMs).toBeGreaterThan(0);
      expect(c.freshnessTimeoutMs).toBeGreaterThan(c.samplingIntervalMs);
    }
  });
});

describe('Phase 4 — deterministic signal model', () => {
  it('produces identical values for identical inputs and different values for different seeds', () => {
    const t = SIM_EPOCH_MS + 37 * MIN + 14_000;
    const a = evaluateSensorAt(scenario('A'), cfgOf('VT-101A-BDE'), t, SIM_EPOCH_MS);
    const b = evaluateSensorAt(scenario('A'), cfgOf('VT-101A-BDE'), t, SIM_EPOCH_MS);
    expect(a).toEqual(b);
    const reseeded = { ...scenario('A'), seed: 9999 };
    const series = (s: typeof reseeded) =>
      Array.from({ length: 40 }, (_, i) => evaluateSensorAt(s, cfgOf('VT-101A-BDE'), t + i * 2000, SIM_EPOCH_MS));
    expect(series(reseeded)).not.toEqual(series(scenario('A')));
  });

  it('keeps hash and noise outputs bounded, including indices beyond 2^32', () => {
    for (const idx of [0, 1, -5, 2 ** 32 + 7, 2 ** 40, 1.7e12]) {
      const h = signedHash(42, 7, idx);
      expect(h).toBeGreaterThanOrEqual(-1);
      expect(h).toBeLessThanOrEqual(1);
    }
    expect(signedHash(42, 7, 2 ** 32 + 7)).not.toBe(signedHash(42, 7, 7));
    for (let x = 0; x < 50; x += 0.37) {
      const n = valueNoise(3, 4, x);
      expect(Math.abs(n)).toBeLessThanOrEqual(1);
    }
  });

  it('eases between level knots and holds after the last knot', () => {
    const r = { level: [{ minute: 0, value: 1 }, { minute: 10, value: 1 }, { minute: 20, value: 3 }] };
    expect(levelAt(r, -5)).toBe(1);
    expect(levelAt(r, 10)).toBe(1);
    expect(levelAt(r, 15)).toBeCloseTo(2, 6);
    expect(levelAt(r, 20)).toBe(3);
    expect(levelAt(r, 500)).toBe(3);
  });

  it('returns no sample before the epoch or for non-finite timestamps', () => {
    expect(evaluateSensorAt(scenario('A'), cfgOf('TT-101A-BDE'), SIM_EPOCH_MS - 1, SIM_EPOCH_MS).kind).toBe('no_sample');
    expect(evaluateSensorAt(scenario('A'), cfgOf('TT-101A-BDE'), Number.NaN, SIM_EPOCH_MS).kind).toBe('no_sample');
  });
});

describe('Phase 4 — scenarios A–E', () => {
  it('defines five illustrative scenarios with unique codes and seeds and no severity vocabulary', () => {
    expect(SIMULATION_SCENARIOS.map((s) => s.code)).toEqual(['A', 'B', 'C', 'D', 'E']);
    expect(new Set(SIMULATION_SCENARIOS.map((s) => s.seed)).size).toBe(5);
    for (const s of SIMULATION_SCENARIOS) {
      expect(s.isIllustrative).toBe(true);
      const keys = JSON.stringify(s).toLowerCase();
      for (const word of ['severity', 'alarm', 'alert', 'critical', 'health', 'fault', 'failure']) {
        expect(keys).not.toContain(word);
      }
    }
  });

  it('Scenario A stays within the illustrative reference ranges across the whole timeline', () => {
    for (const range of P101_ILLUSTRATIVE_RANGES) {
      for (let m = 0; m <= 180; m += 0.5) {
        const v = valueAt('A', range.sensorId, m);
        expect(v).not.toBeNull();
        expect(v!).toBeGreaterThanOrEqual(range.low);
        expect(v!).toBeLessThanOrEqual(range.high);
      }
    }
  });

  it('Scenario B raises vibration from ~2.2 to ~6.4 mm/s RMS with only a small temperature increase', () => {
    expect(meanOver('B', 'VT-101A-BDE', 2, 12)).toBeCloseTo(2.2, 0);
    expect(meanOver('B', 'VT-101A-BDE', 80, 100)).toBeCloseTo(6.4, 0);
    const dT = meanOver('B', 'TT-101A-BDE', 80, 100) - meanOver('B', 'TT-101A-BDE', 2, 12);
    expect(dT).toBeGreaterThan(1);
    expect(dT).toBeLessThan(6);
    expect(Math.abs(meanOver('B', 'PT-101A-DIS', 80, 100) - 9.8)).toBeLessThan(0.2);
  });

  it('Scenario C raises bearing temperature from ~61 to ~84 °C', () => {
    expect(meanOver('C', 'TT-101A-BDE', 0, 10)).toBeCloseTo(61, 0);
    expect(meanOver('C', 'TT-101A-BDE', 82, 100)).toBeCloseTo(84, 0);
    expect(meanOver('C', 'VT-101A-BDE', 82, 100)).toBeLessThan(2.6);
  });

  it('Scenario D lowers discharge pressure and flow together while suction stays near 2.3 bar(g)', () => {
    expect(meanOver('D', 'PT-101A-DIS', 0, 8)).toBeCloseTo(9.8, 0);
    expect(meanOver('D', 'PT-101A-DIS', 78, 100)).toBeCloseTo(7.2, 0);
    expect(meanOver('D', 'FT-101A-DIS', 0, 8)).toBeGreaterThan(125);
    expect(meanOver('D', 'FT-101A-DIS', 78, 100)).toBeLessThan(84);
    expect(Math.abs(meanOver('D', 'PT-101A-SUC', 78, 100) - 2.3)).toBeLessThan(0.1);
  });

  it('Scenario E stops vibration samples, gaps then disconnects temperature, and keeps other sensors valid', () => {
    const at = (id: string, m: number) =>
      evaluateSensorAt(scenario('E'), cfgOf(id), SIM_EPOCH_MS + Math.round(m * MIN), SIM_EPOCH_MS).kind;
    expect(at('VT-101A-BDE', 41.9)).toBe('value');
    expect(at('VT-101A-BDE', 42)).toBe('no_sample');
    expect(at('VT-101A-BDE', 90)).toBe('no_sample');
    expect(at('TT-101A-BDE', 29.9)).toBe('value');
    expect(at('TT-101A-BDE', 31)).toBe('no_sample');
    expect(at('TT-101A-BDE', 33.5)).toBe('value');
    expect(at('TT-101A-BDE', 48)).toBe('disconnected');
    for (const id of ['PT-101A-SUC', 'PT-101A-DIS', 'FT-101A-DIS']) {
      for (let m = 0; m <= 120; m += 1) expect(at(id, m)).toBe('value');
    }
  });

  it('looks up scenarios by id or code', () => {
    expect(findScenario('c')?.id).toBe('C-high-bearing-temperature');
    expect(findScenario('D-reduced-performance')?.code).toBe('D');
    expect(findScenario('Z')).toBeNull();
  });
});

describe('Phase 4 — simulation clock', () => {
  const make = (playing = true) => {
    const wall = manualWallClock(500);
    const clock = createSimulationClock({ wallNow: wall.now, epochMs: SIM_EPOCH_MS, startMs: SIM_EPOCH_MS + 60 * MIN, scenarioId: 'A-normal', playing });
    return { wall, clock };
  };

  it('advances with wall-clock deltas × speed, independent of how often it is read', () => {
    const { wall, clock } = make();
    const t0 = clock.now();
    for (let i = 0; i < 1000; i++) clock.now();
    expect(clock.now()).toBe(t0);
    wall.advance(10_000);
    expect(clock.now() - t0).toBe(10_000);
    clock.setSpeed(5);
    wall.advance(10_000);
    expect(clock.now() - t0).toBe(60_000);
  });

  it('freezes simulated time while paused and resumes without a jump', () => {
    const { wall, clock } = make();
    wall.advance(3_000);
    clock.pause();
    const frozen = clock.now();
    wall.advance(10 * MIN);
    expect(clock.now()).toBe(frozen);
    expect(clock.getState().playing).toBe(false);
    clock.play();
    wall.advance(1_000);
    expect(clock.now()).toBe(frozen + 1_000);
  });

  it('rejects unsupported speeds and notifies listeners on changes', () => {
    const { clock } = make();
    const seen: string[] = [];
    const unsub = clock.subscribe((s) => seen.push(`${s.playing}:${s.speed}:${s.runId}`));
    clock.setSpeed(3 as never);
    clock.setSpeed(5);
    clock.pause();
    clock.restart('B-high-vibration', SIM_EPOCH_MS + 60 * MIN);
    unsub();
    clock.play();
    expect(seen).toEqual(['true:5:1', 'false:5:1', 'false:5:2']);
    expect(clock.getState().scenarioId).toBe('B-high-vibration');
  });

  it('restart returns to the start time with a new run id', () => {
    const { wall, clock } = make();
    wall.advance(5 * MIN);
    clock.restart('A-normal', SIM_EPOCH_MS + 60 * MIN);
    expect(clock.now()).toBe(SIM_EPOCH_MS + 60 * MIN);
    expect(clock.getState().runId).toBe(2);
  });
});

describe('Phase 4 — SimulationTelemetryProvider', () => {
  it('pre-warms 60 minutes of 30 s history immediately after initialisation', async () => {
    const h = createSimHarness();
    await h.runtime.provider.initialize();
    const now = h.runtime.provider.now();
    for (const s of P101_SENSORS) {
      const hist = h.runtime.provider.getHistory(s.id, now - 60 * MIN, now);
      expect(hist.length).toBe(121);
      for (let i = 1; i < hist.length; i++) expect(hist[i]!.timestampMs - hist[i - 1]!.timestampMs).toBe(30_000);
    }
    h.runtime.provider.dispose();
  });

  it('declares simulated, read-only capabilities and attaches provenance to readings', async () => {
    const h = createSimHarness();
    const { provider } = h.runtime;
    expect(provider.metadata.isReadOnly).toBe(true);
    expect(provider.capabilities.isSimulated).toBe(true);
    expect(provider.capabilities.maxHistoryMs).toBeGreaterThanOrEqual(60 * MIN);
    await provider.initialize();
    const latest = provider.getLatestReadings('P-101');
    expect(latest).toHaveLength(5);
    for (const r of latest) {
      expect(r.source.isSimulated).toBe(true);
      expect(r.simulation?.scenarioId).toBe('A-normal');
      expect(Object.keys(r)).not.toContain('severity');
    }
    expect(provider.getLatestReadings('P-999')).toEqual([]);
    provider.dispose();
  });

  it('current readings equal history samples at the same timestamp', async () => {
    const h = createSimHarness({ scenarioId: 'C' });
    await h.runtime.provider.initialize();
    h.advance(31_000);
    const p = h.runtime.provider;
    for (const r of p.getLatestReadings('P-101')) {
      const grid = Math.floor(r.sourceTimestampMs / 30_000) * 30_000;
      const hist = p.getHistory(r.sensorId, grid, grid);
      const v = evaluateSensorAt(scenario('C'), cfgOf(r.sensorId), grid, SIM_EPOCH_MS);
      expect(hist[0]?.value).toBe(v.kind === 'value' ? v.value : null);
      const direct = evaluateSensorAt(scenario('C'), cfgOf(r.sensorId), r.sourceTimestampMs, SIM_EPOCH_MS);
      expect(r.value).toBe(direct.kind === 'value' ? direct.value : null);
    }
    p.dispose();
  });

  it('emits sampling ticks from its own driver, not per call, at 1× and 5×', async () => {
    const h = createSimHarness();
    const { provider, control } = h.runtime;
    const batches: RawTelemetryReading[][] = [];
    provider.subscribe('P-101', (e) => e.kind === 'readings' && batches.push([...e.readings]));
    await provider.initialize();
    h.advance(10_000);
    const vt = batches.flat().filter((r) => r.sensorId === 'VT-101A-BDE');
    expect(vt.length).toBe(5);
    expect(new Set(vt.map((r) => r.sourceTimestampMs)).size).toBe(5);
    batches.length = 0;
    control.setSpeed(5);
    h.advance(10_000);
    expect(batches.flat().filter((r) => r.sensorId === 'VT-101A-BDE').length).toBe(25);
    provider.dispose();
  });

  it('emits nothing while paused and resumes from the paused time', async () => {
    const h = createSimHarness();
    const { provider, control } = h.runtime;
    let count = 0;
    provider.subscribe('P-101', (e) => {
      if (e.kind === 'readings') count += e.readings.length;
    });
    await provider.initialize();
    control.pause();
    const frozen = provider.now();
    h.advance(5 * MIN);
    expect(count).toBe(0);
    expect(provider.now()).toBe(frozen);
    control.play();
    h.advance(2_000);
    expect(count).toBeGreaterThan(0);
    provider.dispose();
  });

  it('bounds catch-up work after a long stall (throttled tab)', async () => {
    const h = createSimHarness();
    const { provider } = h.runtime;
    const batches: number[] = [];
    provider.subscribe('P-101', (e) => e.kind === 'readings' && batches.push(e.readings.length));
    await provider.initialize();
    h.wall.advance(30 * MIN);
    h.scheduler.runAll();
    expect(batches).toHaveLength(1);
    // 60 history-grid ticks + latest per sensor, not 900 ticks per 2 s sensor.
    expect(batches[0]!).toBeLessThanOrEqual(5 * 62);
    provider.dispose();
  });

  it('reset and scenario selection invalidate history and reproduce identical readings', async () => {
    const h = createSimHarness({ scenarioId: 'B' });
    const { provider, control } = h.runtime;
    const events: TelemetryStreamEvent[] = [];
    provider.subscribe('P-101', (e) => events.push(e));
    await provider.initialize();
    const firstRun: RawTelemetryReading[] = [];
    const collect = (into: RawTelemetryReading[]) => {
      for (const e of events) if (e.kind === 'readings') into.push(...e.readings);
      events.length = 0;
    };
    h.advance(20_000);
    collect(firstRun);
    control.reset();
    expect(events[0]).toEqual({ kind: 'history_invalidated', reason: 'scenario B-high-vibration reset' });
    events.length = 0;
    h.advance(20_000);
    const secondRun: RawTelemetryReading[] = [];
    collect(secondRun);
    const strip = (rs: RawTelemetryReading[]) => rs.map((r) => [r.sensorId, r.sourceTimestampMs, r.value]);
    expect(strip(secondRun)).toEqual(strip(firstRun));
    expect(secondRun[0]!.simulation?.runId).toBe(2);

    expect(control.selectScenario('Q')).toBe(false);
    expect(control.selectScenario('D')).toBe(true);
    expect(control.getScenario().id).toBe('D-reduced-performance');
    expect(events.at(-1)?.kind).toBe('history_invalidated');
    provider.dispose();
  });

  it('reports disconnected readings with a null value, never zero', async () => {
    const h = createSimHarness({ scenarioId: 'E' });
    await h.runtime.provider.initialize();
    const tt = h.runtime.provider.getLatestReadings('P-101').find((r) => r.sensorId === 'TT-101A-BDE')!;
    expect(tt.connection).toBe('disconnected');
    expect(tt.value).toBeNull();
    const vt = h.runtime.provider.getLatestReadings('P-101').find((r) => r.sensorId === 'VT-101A-BDE')!;
    expect(vt.value).not.toBeNull();
    expect(h.runtime.provider.now() - vt.sourceTimestampMs).toBeGreaterThan(17 * MIN);
    h.runtime.provider.dispose();
  });

  it('dispose stops the driver and releases all subscriptions', async () => {
    const h = createSimHarness();
    const { provider, control } = h.runtime;
    provider.subscribe('P-101', () => {});
    control.subscribeClock(() => {});
    await provider.initialize();
    expect(h.scheduler.activeCount).toBe(1);
    expect(h.runtime.getDiagnostics().subscriberCount).toBe(1);
    provider.dispose();
    expect(h.scheduler.activeCount).toBe(0);
    expect(h.runtime.getDiagnostics()).toMatchObject({ driverActive: false, subscriberCount: 0, clockListenerCount: 0 });
    expect(provider.getConnectionState().status).toBe('disposed');
    await expect(provider.initialize()).rejects.toThrow(/disposed/);
  });

  it('rejects an invalid configuration at construction', () => {
    const catalog = createStaticAssetCatalogProvider();
    const config: SimulationConfig = { ...DEFAULT_SIMULATION_CONFIG, sensors: DEFAULT_SIMULATION_CONFIG.sensors.slice(1) };
    expect(() => createSimulationTelemetryProvider({ catalog, config })).toThrow(/TT-101A-BDE/);
  });

  it('keeps simulation modules free of Three.js, DOM and render-loop dependencies', () => {
    for (const rel of [
      'src/providers/simulation/deterministicSignal.ts',
      'src/providers/simulation/simulationClock.ts',
      'src/providers/simulation/simulationConfig.ts',
      'src/providers/simulation/scenarios.ts',
      'src/providers/simulation/simulationTelemetryProvider.ts',
    ]) {
      const src = readFileSync(resolve(process.cwd(), rel), 'utf8');
      expect(src).not.toMatch(/from\s+['"]three/);
      expect(src).not.toMatch(/requestAnimationFrame|document\.|window\./);
      expect(src).not.toMatch(/Math\.random/);
    }
  });
});
