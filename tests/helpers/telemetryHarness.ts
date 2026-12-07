import type { RawTelemetryReading, SensorSample } from '../../src/domain/telemetry';
import type { ITelemetryStreamPort, ProviderConnectionState, TelemetryStreamEvent } from '../../src/providers/contracts';
import { createStaticAssetCatalogProvider } from '../../src/providers/catalog/p101';
import { createSimulationTelemetryProvider } from '../../src/providers/simulation/simulationTelemetryProvider';
import type { SimulationSpeed } from '../../src/domain/telemetry';

/** Manually advanced wall clock (ms). */
export function manualWallClock(start = 1_000) {
  let t = start;
  return {
    now: () => t,
    advance(ms: number) {
      t += ms;
    },
  };
}

/** Interval scheduler whose callbacks only run when the test asks. */
export function manualScheduler() {
  const tasks = new Map<number, { cb: () => void; ms: number }>();
  let next = 0;
  return {
    setInterval(cb: () => void, ms: number): unknown {
      tasks.set(++next, { cb, ms });
      return next;
    },
    clearInterval(handle: unknown) {
      tasks.delete(handle as number);
    },
    runAll() {
      for (const t of [...tasks.values()]) t.cb();
    },
    get activeCount() {
      return tasks.size;
    },
  };
}

export type ManualWall = ReturnType<typeof manualWallClock>;
export type ManualScheduler = ReturnType<typeof manualScheduler>;

export function createSimHarness(opts: { scenarioId?: string; speed?: SimulationSpeed; playing?: boolean } = {}) {
  const wall = manualWallClock();
  const scheduler = manualScheduler();
  const catalog = createStaticAssetCatalogProvider();
  const runtime = createSimulationTelemetryProvider({
    catalog,
    wallNow: wall.now,
    scheduler,
    ...(opts.scenarioId !== undefined ? { scenarioId: opts.scenarioId } : {}),
    ...(opts.speed !== undefined ? { speed: opts.speed } : {}),
    ...(opts.playing !== undefined ? { playing: opts.playing } : {}),
  });
  /** Advance wall time in driver-sized steps, running the driver after each. */
  const advance = (ms: number, stepMs = 250) => {
    let remaining = ms;
    while (remaining > 0) {
      const d = Math.min(stepMs, remaining);
      wall.advance(d);
      scheduler.runAll();
      remaining -= d;
    }
  };
  return { wall, scheduler, catalog, runtime, advance };
}

export const FIXTURE_SOURCE = {
  providerId: 'fixture-test-double',
  kind: 'fixture' as const,
  isSimulated: false,
  label: 'Test fixture',
};

/**
 * Minimal read-only test-double provider. Implements ITelemetryStreamPort only (no simulation control),
 * demonstrating that the telemetry service and UI depend on the contract rather than the simulation.
 */
export function createFixtureProvider(init: {
  nowMs: number;
  latest?: RawTelemetryReading[];
  history?: Record<string, SensorSample[]>;
  failInitialize?: string;
}) {
  const catalog = createStaticAssetCatalogProvider();
  let now = init.nowMs;
  let connection: ProviderConnectionState = { status: 'initializing', message: null };
  const subscribers = new Set<(e: TelemetryStreamEvent) => void>();
  let latest = init.latest ?? [];
  const provider: ITelemetryStreamPort = {
    metadata: { providerId: FIXTURE_SOURCE.providerId, providerKind: 'fixture', isReadOnly: true, isFictionalPrototype: true },
    capabilities: {
      supportsHistory: true,
      supportsSubscription: true,
      maxHistoryMs: 60 * 60_000,
      historyResolutionMs: 30_000,
      isSimulated: false,
      supportsSimulationControl: false,
    },
    async initialize() {
      if (init.failInitialize) {
        connection = { status: 'error', message: init.failInitialize };
        throw new Error(init.failInitialize);
      }
      connection = { status: 'online', message: null };
    },
    dispose() {
      subscribers.clear();
      connection = { status: 'disposed', message: null };
    },
    getConnectionState: () => connection,
    now: () => now,
    getSensorDefinitions: (assetId) => catalog.getSensorsForAsset(assetId),
    getLatestReadings: () => latest,
    getHistory: (sensorId, from, to) =>
      (init.history?.[sensorId] ?? []).filter((s) => s.timestampMs >= from && s.timestampMs <= to),
    subscribe(_assetId, onEvent) {
      subscribers.add(onEvent);
      return () => {
        subscribers.delete(onEvent);
      };
    },
  };
  return {
    provider,
    catalog,
    setNow(t: number) {
      now = t;
    },
    push(readings: RawTelemetryReading[]) {
      latest = readings;
      for (const s of [...subscribers]) s({ kind: 'readings', readings });
    },
    get subscriberCount() {
      return subscribers.size;
    },
  };
}

export function reading(
  sensorId: string,
  value: number | null,
  t: number,
  overrides: Partial<RawTelemetryReading> = {}
): RawTelemetryReading {
  const units: Record<string, string> = {
    'TT-101A-BDE': '°C',
    'VT-101A-BDE': 'mm/s RMS',
    'PT-101A-SUC': 'bar(g)',
    'PT-101A-DIS': 'bar(g)',
    'FT-101A-DIS': 'm³/h',
  };
  return {
    sensorId,
    assetId: 'P-101',
    value,
    unit: units[sensorId] ?? 'unknown',
    sourceTimestampMs: t,
    receivedTimestampMs: null,
    source: FIXTURE_SOURCE,
    quality: value === null ? 'bad' : 'good',
    connection: 'connected',
    ...overrides,
  };
}
