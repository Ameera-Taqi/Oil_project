/**
 * SimulationTelemetryProvider — deterministic, read-only telemetry source for P-101.
 *
 * Implements the general ITelemetryStreamPort. Scenario selection, play/pause, reset and speed are
 * exposed through a separate ISimulationControlPort so that real providers never need them.
 *
 * The provider is driven by its own wall-clock interval (not the render loop). On every driver step it
 * emits each sensor's sampling ticks crossed since the previous step. Values come from the stateless
 * signal model, so current readings, history and repeated runs are consistent and reproducible.
 */

import type {
  DataSource,
  RawTelemetryReading,
  SensorDefinition,
  SensorSample,
  SimulationScenario,
  SimulationSpeed,
  TelemetryProviderCapabilities,
} from '../../domain/telemetry';
import type {
  IAssetCatalogProvider,
  ISimulationControlPort,
  ITelemetryStreamPort,
  ProviderConnectionState,
  SimulationScenarioSummary,
  TelemetryStreamEvent,
} from '../contracts';
import { evaluateSensorAt } from './deterministicSignal';
import { DEFAULT_SCENARIO_ID, SIMULATION_SCENARIOS } from './scenarios';
import { createSimulationClock, type WallClock } from './simulationClock';
import {
  DEFAULT_SIMULATION_CONFIG,
  validateSimulationConfig,
  type SensorSimulationConfig,
  type SimulationConfig,
} from './simulationConfig';

export interface Scheduler {
  setInterval(callback: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
}

export const defaultScheduler: Scheduler = {
  setInterval: (cb, ms) => globalThis.setInterval(cb, ms),
  clearInterval: (h) => globalThis.clearInterval(h as ReturnType<typeof globalThis.setInterval>),
};

export interface SimulationTelemetryProviderOptions {
  readonly catalog: IAssetCatalogProvider;
  readonly assetId?: string;
  readonly config?: SimulationConfig;
  readonly scenarios?: ReadonlyArray<SimulationScenario>;
  readonly scenarioId?: string;
  readonly speed?: SimulationSpeed;
  readonly playing?: boolean;
  readonly wallNow?: WallClock;
  readonly scheduler?: Scheduler;
}

export interface SimulationProviderDiagnostics {
  readonly driverActive: boolean;
  readonly subscriberCount: number;
  readonly clockListenerCount: number;
  readonly readingsEmitted: number;
  readonly driverSteps: number;
  readonly lastStepCostMs: number;
}

export interface SimulationTelemetryRuntime {
  readonly provider: ITelemetryStreamPort;
  readonly control: ISimulationControlPort;
  getDiagnostics(): SimulationProviderDiagnostics;
}

export const SIMULATION_DATA_SOURCE: DataSource = {
  providerId: 'ecooil-simulation-p101-v1',
  kind: 'simulation',
  isSimulated: true,
  label: 'EcoOil deterministic simulation',
};

const summarize = (s: SimulationScenario): SimulationScenarioSummary => ({
  id: s.id,
  code: s.code,
  name: s.name,
  description: s.description,
  isIllustrative: s.isIllustrative,
});

const floorToGrid = (t: number, origin: number, step: number): number =>
  origin + Math.floor((t - origin) / step) * step;

export function createSimulationTelemetryProvider(
  options: SimulationTelemetryProviderOptions
): SimulationTelemetryRuntime {
  const catalog = options.catalog;
  const assetId = options.assetId ?? 'P-101';
  const config = options.config ?? DEFAULT_SIMULATION_CONFIG;
  const scenarios = options.scenarios ?? SIMULATION_SCENARIOS;
  const wallNow = options.wallNow ?? (() => globalThis.performance.now());
  const scheduler = options.scheduler ?? defaultScheduler;
  const sensors: ReadonlyArray<SensorDefinition> = catalog.getSensorsForAsset(assetId);

  const issues = validateSimulationConfig(config, sensors);
  if (issues.length > 0) {
    throw new Error(`Invalid simulation configuration: ${issues.map((i) => `${i.path}: ${i.message}`).join('; ')}`);
  }
  if (scenarios.length === 0) throw new Error('Simulation scenario catalog is empty');

  const cfgById = new Map<string, SensorSimulationConfig>(config.sensors.map((c) => [c.sensorId, c]));
  const unitById = new Map(sensors.map((s) => [s.id, s.unit]));

  let scenario: SimulationScenario =
    scenarios.find((s) => s.id === (options.scenarioId ?? DEFAULT_SCENARIO_ID) || s.code === options.scenarioId) ??
    scenarios[0]!;
  const startMsOf = (s: SimulationScenario): number => config.epochMs + s.startMinute * 60_000;

  const clock = createSimulationClock({
    wallNow,
    epochMs: config.epochMs,
    startMs: startMsOf(scenario),
    scenarioId: scenario.id,
    speed: options.speed ?? 1,
    playing: options.playing ?? true,
  });

  const subscribers = new Set<(event: TelemetryStreamEvent) => void>();
  const clockListeners = new Set<() => void>();
  const lastEmittedTick = new Map<string, number>();
  let driverHandle: unknown = null;
  let connection: ProviderConnectionState = { status: 'initializing', message: null };
  let initialized = false;
  let readingsEmitted = 0;
  let driverSteps = 0;
  let lastStepCostMs = 0;

  const toReading = (sensorId: string, t: number): RawTelemetryReading | null => {
    const cfg = cfgById.get(sensorId)!;
    const out = evaluateSensorAt(scenario, cfg, t, config.epochMs);
    if (out.kind === 'no_sample') return null;
    return {
      sensorId,
      assetId,
      value: out.kind === 'value' ? out.value : null,
      unit: unitById.get(sensorId) ?? cfg.unit,
      sourceTimestampMs: t,
      receivedTimestampMs: null,
      source: SIMULATION_DATA_SOURCE,
      quality: out.kind === 'value' ? 'good' : 'bad',
      connection: out.kind === 'value' ? 'connected' : 'disconnected',
      simulation: { scenarioId: scenario.id, seed: scenario.seed, runId: clock.getState().runId },
    };
  };

  const resetEmissionCursor = (): void => {
    const now = clock.now();
    for (const cfg of config.sensors) {
      lastEmittedTick.set(cfg.sensorId, floorToGrid(now, config.epochMs, cfg.samplingIntervalMs));
    }
  };

  const emit = (event: TelemetryStreamEvent): void => {
    for (const s of [...subscribers]) s(event);
  };

  const step = (): void => {
    const t0 = globalThis.performance?.now?.() ?? 0;
    driverSteps++;
    const now = clock.now();
    const batch: RawTelemetryReading[] = [];
    for (const cfg of config.sensors) {
      const interval = cfg.samplingIntervalMs;
      const last = lastEmittedTick.get(cfg.sensorId) ?? floorToGrid(now, config.epochMs, interval);
      const latest = floorToGrid(now, config.epochMs, interval);
      if (latest <= last) continue;
      const count = (latest - last) / interval;
      if (count <= config.maxCatchUpTicks) {
        for (let t = last + interval; t <= latest; t += interval) {
          const r = toReading(cfg.sensorId, t);
          if (r) batch.push(r);
        }
      } else {
        // Long gap (e.g. throttled background tab): emit only history-grid ticks plus the latest tick.
        const res = config.historyResolutionMs;
        for (let t = floorToGrid(last, config.epochMs, res) + res; t < latest; t += res) {
          const r = toReading(cfg.sensorId, t);
          if (r) batch.push(r);
        }
        const r = toReading(cfg.sensorId, latest);
        if (r) batch.push(r);
      }
      lastEmittedTick.set(cfg.sensorId, latest);
    }
    if (batch.length > 0 && subscribers.size > 0) {
      readingsEmitted += batch.length;
      emit({ kind: 'readings', readings: batch });
    }
    lastStepCostMs = (globalThis.performance?.now?.() ?? 0) - t0;
  };

  const startDriver = (): void => {
    if (driverHandle !== null) return;
    driverHandle = scheduler.setInterval(step, config.driverIntervalMs);
  };

  const stopDriver = (): void => {
    if (driverHandle === null) return;
    scheduler.clearInterval(driverHandle);
    driverHandle = null;
  };

  const restartRun = (next: SimulationScenario, reason: string): void => {
    scenario = next;
    clock.restart(next.id, startMsOf(next));
    resetEmissionCursor();
    emit({ kind: 'history_invalidated', reason });
  };

  const capabilities: TelemetryProviderCapabilities = {
    supportsHistory: true,
    supportsSubscription: true,
    maxHistoryMs: config.historyRetentionMs,
    historyResolutionMs: config.historyResolutionMs,
    isSimulated: true,
    supportsSimulationControl: true,
  };

  const provider: ITelemetryStreamPort = {
    metadata: {
      providerId: SIMULATION_DATA_SOURCE.providerId,
      providerKind: 'simulation',
      isReadOnly: true,
      isFictionalPrototype: true,
    },
    capabilities,
    async initialize() {
      if (connection.status === 'disposed') throw new Error('Simulation provider has been disposed');
      if (initialized) return;
      initialized = true;
      resetEmissionCursor();
      startDriver();
      connection = { status: 'online', message: null };
    },
    dispose() {
      stopDriver();
      subscribers.clear();
      for (const unsub of [...clockListeners]) unsub();
      clockListeners.clear();
      connection = { status: 'disposed', message: null };
    },
    getConnectionState: () => connection,
    now: () => clock.now(),
    getSensorDefinitions: (id) => (id === assetId ? sensors : []),
    getLatestReadings(id) {
      if (id !== assetId) return [];
      const now = clock.now();
      const out: RawTelemetryReading[] = [];
      for (const cfg of config.sensors) {
        const latest = Math.min(
          floorToGrid(now, config.epochMs, cfg.samplingIntervalMs),
          lastEmittedTick.get(cfg.sensorId) ?? Number.POSITIVE_INFINITY
        );
        const oldest = Math.max(config.epochMs, latest - config.historyRetentionMs);
        for (let t = latest; t >= oldest; t -= cfg.samplingIntervalMs) {
          const r = toReading(cfg.sensorId, t);
          if (r) {
            out.push(r);
            break;
          }
        }
      }
      return out;
    },
    getHistory(sensorId, fromMs, toMs) {
      const cfg = cfgById.get(sensorId);
      if (!cfg || !Number.isFinite(fromMs) || !Number.isFinite(toMs)) return [];
      const res = config.historyResolutionMs;
      const now = clock.now();
      const end = Math.min(toMs, now);
      const begin = Math.max(fromMs, now - config.historyRetentionMs, config.epochMs);
      const out: SensorSample[] = [];
      let t = floorToGrid(begin, config.epochMs, res);
      if (t < begin) t += res;
      for (; t <= end; t += res) {
        const r = toReading(sensorId, t);
        if (!r) continue;
        out.push({
          timestampMs: t,
          value: r.value,
          quality: r.quality,
          connection: r.connection,
          sourceId: SIMULATION_DATA_SOURCE.providerId,
        });
      }
      return out;
    },
    subscribe(id, onEvent) {
      if (id !== assetId || connection.status === 'disposed') return () => {};
      subscribers.add(onEvent);
      return () => {
        subscribers.delete(onEvent);
      };
    },
  };

  const control: ISimulationControlPort = {
    getClockState: () => clock.getState(),
    listScenarios: () => scenarios.map(summarize),
    getScenario: () => summarize(scenario),
    selectScenario(idOrCode) {
      const next = scenarios.find((s) => s.id === idOrCode || s.code === idOrCode);
      if (!next) return false;
      restartRun(next, `scenario ${next.id} selected`);
      return true;
    },
    play: () => clock.play(),
    pause: () => clock.pause(),
    reset: () => restartRun(scenario, `scenario ${scenario.id} reset`),
    setSpeed: (speed) => clock.setSpeed(speed),
    subscribeClock(listener) {
      if (connection.status === 'disposed') return () => {};
      const unsubClock = clock.subscribe(() => listener(clock.getState()));
      clockListeners.add(unsubClock);
      return () => {
        clockListeners.delete(unsubClock);
        unsubClock();
      };
    },
  };

  return {
    provider,
    control,
    getDiagnostics: () => ({
      driverActive: driverHandle !== null,
      subscriberCount: subscribers.size,
      clockListenerCount: clockListeners.size,
      readingsEmitted,
      driverSteps,
      lastStepCostMs: +lastStepCostMs.toFixed(3),
    }),
  };
}
