/**
 * Telemetry application service.
 *
 * Owns the provider lifecycle and turns raw provider readings into the shared derived state that all
 * presentations read: latest / last-valid readings, availability, bounded history and descriptive
 * trends. Consumers depend on this service and on ITelemetryStreamPort only, never on a concrete
 * provider, so the simulation can be replaced by any read-only provider without UI changes.
 */

import type {
  DataSource,
  OperatingRange,
  RawTelemetryReading,
  SensorDefinition,
  SensorSample,
  TelemetrySnapshot,
} from '../domain/telemetry';
import type {
  IAssetCatalogProvider,
  IOperatingRangeProvider,
  ITelemetryStreamPort,
  TelemetryStreamEvent,
} from '../providers/contracts';
import {
  DEFAULT_TELEMETRY_SERVICE_CONFIG,
  policyFor,
  type TelemetryServiceConfig,
} from './telemetryConfig';
import {
  buildSeries,
  classifyReading,
  computeTrend,
  evaluateAvailability,
  isValidTimestamp,
  type ReadingClassification,
  type TelemetrySeries,
} from './telemetryDerivation';
import { createTelemetryStore, type TelemetryListener, type TelemetryState } from './telemetryStore';

export const SIMULATED_TELEMETRY_NOTICE = 'SIMULATED TELEMETRY — NOT LIVE INDUSTRIAL DATA';

export interface IntervalScheduler {
  setInterval(callback: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
}

export interface TelemetryServiceOptions {
  readonly provider: ITelemetryStreamPort;
  readonly catalog: IAssetCatalogProvider;
  readonly assetId?: string;
  readonly ranges?: IOperatingRangeProvider | null;
  readonly config?: TelemetryServiceConfig;
  /** Wall-clock scheduler for periodic freshness re-evaluation. Pass null to disable (tests). */
  readonly scheduler?: IntervalScheduler | null;
}

export interface TelemetryIngestCounters {
  readonly accepted: number;
  readonly unknownSensor: number;
  readonly invalidTimestamp: number;
  readonly futureTimestamp: number;
  readonly duplicate: number;
  readonly outOfOrder: number;
  readonly invalidValue: number;
}

export interface TelemetryServiceDiagnostics {
  readonly status: TelemetryState['status'];
  readonly providerId: string;
  readonly isSimulated: boolean;
  readonly stateListeners: number;
  readonly providerSubscriptionActive: boolean;
  readonly freshnessTimerActive: boolean;
  readonly historySamples: Readonly<Record<string, number>>;
  readonly historyCapacityPerSensor: number;
  readonly batchesReceived: number;
  readonly recomputes: number;
  readonly lastRecomputeCostMs: number;
  readonly seriesCacheEntries: number;
  readonly counters: TelemetryIngestCounters;
}

/** A reading that became the sensor's current reading (in order, not a duplicate). */
export interface AcceptedReading {
  readonly reading: RawTelemetryReading;
  readonly usable: boolean;
  readonly invalidReason: ReadingClassification['invalidReason'];
}

/** Called with each provider batch's accepted readings, before snapshots are recomputed and published. */
export type AcceptedReadingsListener = (batch: ReadonlyArray<AcceptedReading>) => void;

export interface TelemetryService {
  readonly assetId: string;
  readonly sensors: ReadonlyArray<SensorDefinition>;
  readonly provider: Pick<ITelemetryStreamPort, 'metadata' | 'capabilities'>;
  start(): Promise<void>;
  dispose(): void;
  getState(): TelemetryState;
  subscribe(listener: TelemetryListener): () => void;
  /**
   * Every accepted in-order reading, including those superseded within the same batch, so consumers
   * that need per-sample evidence (condition monitoring persistence) never miss intermediate samples.
   */
  subscribeAccepted(listener: AcceptedReadingsListener): () => void;
  getSnapshot(sensorId: string): TelemetrySnapshot | null;
  getSnapshots(): ReadonlyArray<TelemetrySnapshot>;
  getHistory(sensorId: string): ReadonlyArray<SensorSample>;
  getHistorySeries(sensorId: string, windowMs?: number): TelemetrySeries | null;
  getOperatingRange(sensorId: string): OperatingRange | null;
  getChartWindows(): ReadonlyArray<number>;
  setChartWindowMs(windowMs: number): boolean;
  /** Re-evaluate freshness now (normally driven by the internal wall-clock timer). */
  evaluateFreshness(): void;
  /** Inject readings exactly as a provider would deliver them (used by tests and replay tools). */
  ingest(readings: ReadonlyArray<RawTelemetryReading>): void;
  getDiagnostics(): TelemetryServiceDiagnostics;
  exportSnapshot(): Readonly<Record<string, unknown>>;
}

interface SensorRuntime {
  latest: RawTelemetryReading | null;
  latestClass: ReadingClassification | null;
  lastValid: RawTelemetryReading | null;
}

const nowMsPerf = (): number => globalThis.performance?.now?.() ?? Date.now();

export function createTelemetryService(options: TelemetryServiceOptions): TelemetryService {
  const { provider, catalog } = options;
  const assetId = options.assetId ?? 'P-101';
  const config = options.config ?? DEFAULT_TELEMETRY_SERVICE_CONFIG;
  const scheduler = options.scheduler === undefined ? defaultIntervalScheduler() : options.scheduler;
  const ranges = options.ranges ?? null;
  const sensors = catalog.getSensorsForAsset(assetId);
  const sensorById = new Map(sensors.map((s) => [s.id, s]));
  const resolutionMs = provider.capabilities.historyResolutionMs || config.historyResolutionMs;
  const retentionMs = Math.min(config.historyRetentionMs, provider.capabilities.maxHistoryMs || config.historyRetentionMs);

  const store = createTelemetryStore(
    sensors.map((s) => s.id),
    { resolutionMs, retentionMs, chartWindowMs: config.defaultChartWindowMs }
  );
  const runtime = new Map<string, SensorRuntime>(
    sensors.map((s) => [s.id, { latest: null, latestClass: null, lastValid: null }])
  );

  let unsubscribeProvider: (() => void) | null = null;
  let freshnessHandle: unknown = null;
  let batchesReceived = 0;
  let recomputes = 0;
  let lastRecomputeCostMs = 0;
  let generation = 0;
  let historyGeneration = 0;
  const acceptedListeners = new Set<AcceptedReadingsListener>();
  let acceptedBatch: AcceptedReading[] | null = null;
  const counters = {
    accepted: 0,
    unknownSensor: 0,
    invalidTimestamp: 0,
    futureTimestamp: 0,
    duplicate: 0,
    outOfOrder: 0,
    invalidValue: 0,
  };
  const seriesCache = new Map<string, { revision: number; series: TelemetrySeries }>();

  const toSample = (r: RawTelemetryReading, cls: ReadingClassification): SensorSample => ({
    timestampMs: r.sourceTimestampMs,
    value: cls.usable ? r.value : null,
    quality: cls.usable ? r.quality : r.quality === 'good' ? 'bad' : r.quality,
    connection: r.connection,
    sourceId: r.source.providerId,
  });

  const ingestOne = (r: RawTelemetryReading, referenceNow: number): boolean => {
    const sensor = sensorById.get(r.sensorId);
    if (!sensor || r.assetId !== assetId) {
      counters.unknownSensor++;
      return false;
    }
    if (!isValidTimestamp(r.sourceTimestampMs)) {
      counters.invalidTimestamp++;
      return false;
    }
    if (r.sourceTimestampMs > referenceNow + config.futureToleranceMs) {
      counters.futureTimestamp++;
      return false;
    }
    const rt = runtime.get(sensor.id)!;
    const cls = classifyReading(r, sensor.unit);
    if (cls.invalidReason === 'non_finite_value' || cls.invalidReason === 'unit_mismatch' || cls.invalidReason === 'bad_quality') {
      counters.invalidValue++;
    }

    if (rt.latest && r.sourceTimestampMs === rt.latest.sourceTimestampMs) {
      counters.duplicate++;
      return false;
    }
    const inserted = store.history(sensor.id).insert(toSample(r, cls));
    if (rt.latest && r.sourceTimestampMs < rt.latest.sourceTimestampMs) {
      // Late sample: may fill an empty history bucket, never replaces the current reading.
      counters.outOfOrder++;
      if (cls.usable && (!rt.lastValid || r.sourceTimestampMs > rt.lastValid.sourceTimestampMs)) rt.lastValid = r;
      return inserted;
    }
    rt.latest = r;
    rt.latestClass = cls;
    if (cls.usable) rt.lastValid = r;
    counters.accepted++;
    acceptedBatch?.push({ reading: r, usable: cls.usable, invalidReason: cls.invalidReason });
    return true;
  };

  const recompute = (): void => {
    const t0 = nowMsPerf();
    const ref = provider.now();
    const snapshots = new Map<string, TelemetrySnapshot>();
    for (const sensor of sensors) {
      const rt = runtime.get(sensor.id)!;
      const policy = policyFor(config, sensor.id);
      const buf = store.history(sensor.id);
      buf.prune(ref);
      const avail = evaluateAvailability(rt.latest, rt.latestClass, ref, policy.freshnessTimeoutMs);
      const trend = computeTrend(buf.toArray(), {
        sensorId: sensor.id,
        unit: sensor.unit,
        windowMs: config.trendWindowMs,
        nowMs: ref,
        resolutionMs,
        minValidSamples: config.trendMinValidSamples,
        minCoverage: config.trendMinCoverage,
        policy: policy.trend,
      });
      snapshots.set(sensor.id, {
        sensorId: sensor.id,
        assetId,
        unit: sensor.unit,
        availability: avail.availability,
        freshness: avail.freshness,
        invalidReason: rt.latestClass?.invalidReason ?? null,
        latest: rt.latest,
        lastValid: rt.lastValid,
        currentValue: avail.availability === 'available' ? (rt.latest?.value ?? null) : null,
        ageMs: avail.ageMs,
        evaluatedAtMs: ref,
        trend,
      });
    }
    recomputes++;
    seriesCache.clear();
    store.update({
      snapshots,
      referenceTimeMs: ref,
      revision: store.getState().revision + 1,
      historyGeneration,
      connection: provider.getConnectionState(),
    });
    lastRecomputeCostMs = nowMsPerf() - t0;
  };

  const backfill = (): void => {
    const ref = provider.now();
    historyGeneration++;
    for (const rt of runtime.values()) {
      rt.latest = null;
      rt.latestClass = null;
      rt.lastValid = null;
    }
    store.clearHistory();
    if (provider.capabilities.supportsHistory) {
      for (const sensor of sensors) {
        const buf = store.history(sensor.id);
        for (const s of provider.getHistory(sensor.id, ref - retentionMs, ref)) {
          if (!isValidTimestamp(s.timestampMs)) continue;
          buf.insert(s);
          if (s.value !== null && Number.isFinite(s.value) && s.connection !== 'disconnected') {
            // Seed last-valid from history so a sensor that stopped long ago still shows its last value.
            const rt = runtime.get(sensor.id)!;
            if (!rt.lastValid || s.timestampMs > rt.lastValid.sourceTimestampMs) {
              rt.lastValid = {
                sensorId: sensor.id,
                assetId,
                value: s.value,
                unit: sensor.unit,
                sourceTimestampMs: s.timestampMs,
                receivedTimestampMs: null,
                source: providerSource(),
                quality: s.quality,
                connection: s.connection,
              };
            }
          }
        }
      }
    }
    for (const r of provider.getLatestReadings(assetId)) ingestOne(r, ref);
  };

  const onProviderEvent = (event: TelemetryStreamEvent): void => {
    if (store.getState().status === 'disposed') return;
    batchesReceived++;
    if (event.kind === 'history_invalidated') {
      seriesCache.clear();
      backfill();
      recompute();
      return;
    }
    const ref = provider.now();
    acceptedBatch = acceptedListeners.size > 0 ? [] : null;
    for (const r of event.readings) ingestOne(r, ref);
    const batch = acceptedBatch;
    acceptedBatch = null;
    if (batch && batch.length > 0) for (const l of [...acceptedListeners]) l(batch);
    recompute();
  };

  const stopTimer = (): void => {
    if (freshnessHandle !== null && scheduler) scheduler.clearInterval(freshnessHandle);
    freshnessHandle = null;
  };

  function providerSource(): DataSource {
    const latest = provider.getLatestReadings(assetId)[0];
    if (latest) return latest.source;
    const kind = provider.metadata.providerKind;
    return {
      providerId: provider.metadata.providerId,
      kind: kind === 'static_catalog' ? 'fixture' : kind,
      isSimulated: provider.capabilities.isSimulated,
      label: provider.metadata.providerId,
    };
  }

  const service: TelemetryService = {
    assetId,
    sensors,
    provider: { metadata: provider.metadata, capabilities: provider.capabilities },

    async start() {
      const state = store.getState();
      if (state.status === 'loading' || state.status === 'ready') return;
      if (state.status === 'disposed') throw new Error('Telemetry service has been disposed');
      const gen = ++generation;
      store.update({ status: 'loading', error: null });
      try {
        await provider.initialize();
        if (gen !== generation || store.getState().status === 'disposed') return;
        backfill();
        unsubscribeProvider = provider.subscribe(assetId, onProviderEvent);
        if (scheduler) {
          freshnessHandle = scheduler.setInterval(() => service.evaluateFreshness(), config.freshnessEvaluationIntervalMs);
        }
        store.update({ status: 'ready', source: providerSource() });
        recompute();
      } catch (err) {
        store.update({
          status: 'error',
          error: err instanceof Error ? err.message : String(err),
          connection: provider.getConnectionState(),
        });
      }
    },

    dispose() {
      generation++;
      unsubscribeProvider?.();
      unsubscribeProvider = null;
      stopTimer();
      seriesCache.clear();
      acceptedListeners.clear();
      store.clearHistory();
      store.update({ status: 'disposed', snapshots: new Map() });
    },

    getState: () => store.getState(),
    subscribe: (listener) => store.subscribe(listener),
    subscribeAccepted(listener) {
      acceptedListeners.add(listener);
      return () => {
        acceptedListeners.delete(listener);
      };
    },
    getSnapshot: (sensorId) => store.getState().snapshots.get(sensorId) ?? null,
    getSnapshots: () => [...store.getState().snapshots.values()],
    getHistory: (sensorId) => (sensorById.has(sensorId) ? store.history(sensorId).toArray() : []),

    getHistorySeries(sensorId, windowMs) {
      const sensor = sensorById.get(sensorId);
      if (!sensor) return null;
      const st = store.getState();
      const span = windowMs ?? st.chartWindowMs;
      const key = `${sensorId}:${span}`;
      const cached = seriesCache.get(key);
      if (cached && cached.revision === st.revision) return cached.series;
      const series = buildSeries(store.history(sensorId).toArray(), {
        sensorId,
        unit: sensor.unit,
        windowStartMs: st.referenceTimeMs - span,
        windowEndMs: st.referenceTimeMs,
        resolutionMs,
        pendingGraceMs: policyFor(config, sensorId).freshnessTimeoutMs,
      });
      seriesCache.set(key, { revision: st.revision, series });
      return series;
    },

    getOperatingRange: (sensorId) => ranges?.getRange(sensorId) ?? null,
    getChartWindows: () => config.chartWindowsMs,
    setChartWindowMs(windowMs) {
      if (!config.chartWindowsMs.includes(windowMs)) return false;
      if (store.getState().chartWindowMs === windowMs) return true;
      seriesCache.clear();
      store.update({ chartWindowMs: windowMs, revision: store.getState().revision + 1 });
      return true;
    },

    evaluateFreshness() {
      // Paused simulation: reference time is frozen, so nothing can become stale.
      if (store.getState().status !== 'ready') return;
      if (provider.now() === store.getState().referenceTimeMs) return;
      recompute();
    },

    ingest(readings) {
      onProviderEvent({ kind: 'readings', readings });
    },

    getDiagnostics() {
      const st = store.getState();
      return {
        status: st.status,
        providerId: provider.metadata.providerId,
        isSimulated: provider.capabilities.isSimulated,
        stateListeners: store.listenerCount(),
        providerSubscriptionActive: unsubscribeProvider !== null,
        freshnessTimerActive: freshnessHandle !== null,
        historySamples: store.historySizes(),
        historyCapacityPerSensor: Math.floor(retentionMs / resolutionMs) + 1,
        batchesReceived,
        recomputes,
        lastRecomputeCostMs: +lastRecomputeCostMs.toFixed(3),
        seriesCacheEntries: seriesCache.size,
        counters: { ...counters },
      };
    },

    exportSnapshot() {
      const st = store.getState();
      return {
        notice: provider.capabilities.isSimulated ? SIMULATED_TELEMETRY_NOTICE : 'Read-only telemetry',
        providerId: provider.metadata.providerId,
        assetId,
        referenceTimeIso: st.referenceTimeMs > 0 ? new Date(st.referenceTimeMs).toISOString() : null,
        sensors: [...st.snapshots.values()].map((s) => ({
          sensorId: s.sensorId,
          unit: s.unit,
          availability: s.availability,
          currentValue: s.currentValue,
          lastValidValue: s.lastValid?.value ?? null,
          lastValidTimeIso: s.lastValid ? new Date(s.lastValid.sourceTimestampMs).toISOString() : null,
          trend: s.trend.direction,
          ratePerMinute: s.trend.ratePerMinute,
        })),
      };
    },
  };
  return service;
}

function defaultIntervalScheduler(): IntervalScheduler {
  return {
    setInterval: (cb, ms) => globalThis.setInterval(cb, ms),
    clearInterval: (h) => globalThis.clearInterval(h as ReturnType<typeof globalThis.setInterval>),
  };
}

/** Override per-sensor freshness timeouts (e.g. from a provider's publishing contract). */
export function withFreshnessTimeouts(
  config: TelemetryServiceConfig,
  timeouts: ReadonlyArray<{ readonly sensorId: string; readonly freshnessTimeoutMs: number }>
): TelemetryServiceConfig {
  const sensorPolicies = { ...config.sensorPolicies };
  for (const t of timeouts) {
    const base = sensorPolicies[t.sensorId] ?? config.defaultPolicy;
    sensorPolicies[t.sensorId] = { ...base, freshnessTimeoutMs: t.freshnessTimeoutMs };
  }
  return { ...config, sensorPolicies };
}
