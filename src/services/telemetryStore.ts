/**
 * Telemetry application state: bounded per-sensor history buffers plus an observable snapshot of
 * derived telemetry shared by every presentation (desktop dashboard, spatial markers, VR panel,
 * charts) and by future condition monitoring.
 *
 * Holds no Three.js objects and no equipment selection state (selection stays in TwinStore).
 */

import type { DataSource, SensorSample, TelemetrySnapshot } from '../domain/telemetry';
import type { ProviderConnectionState } from '../providers/contracts';

export type TelemetryServiceStatus = 'idle' | 'loading' | 'ready' | 'error' | 'disposed';

export interface TelemetryState {
  readonly status: TelemetryServiceStatus;
  readonly error: string | null;
  readonly source: DataSource | null;
  readonly connection: ProviderConnectionState;
  /** Provider reference time used for the current snapshots. */
  readonly referenceTimeMs: number;
  /** Increments whenever snapshots or history change. */
  readonly revision: number;
  /** Increments whenever history is rebuilt (start, provider reset / run restart). */
  readonly historyGeneration: number;
  readonly snapshots: ReadonlyMap<string, TelemetrySnapshot>;
  /** Shared chart window so desktop and VR charts show the same span. */
  readonly chartWindowMs: number;
}

export type TelemetryListener = (state: TelemetryState, prev: TelemetryState) => void;

/** Fixed-resolution ring of samples: one sample per bucket, bounded by the retention window. */
export class SensorHistoryBuffer {
  private samples: SensorSample[] = [];

  constructor(
    readonly resolutionMs: number,
    readonly retentionMs: number
  ) {}

  get size(): number {
    return this.samples.length;
  }

  get maxSamples(): number {
    return Math.floor(this.retentionMs / this.resolutionMs) + 1;
  }

  /** Insert keeping time order. Returns false when the bucket already holds a sample. */
  insert(sample: SensorSample): boolean {
    const bucket = Math.floor(sample.timestampMs / this.resolutionMs);
    const arr = this.samples;
    let lo = 0;
    let hi = arr.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (Math.floor(arr[mid]!.timestampMs / this.resolutionMs) < bucket) lo = mid + 1;
      else hi = mid;
    }
    const existing = arr[lo];
    if (existing && Math.floor(existing.timestampMs / this.resolutionMs) === bucket) return false;
    arr.splice(lo, 0, sample);
    return true;
  }

  /** Drop samples older than the retention window relative to `nowMs`; enforce the sample cap. */
  prune(nowMs: number): void {
    const cutoff = nowMs - this.retentionMs;
    let drop = 0;
    while (drop < this.samples.length && this.samples[drop]!.timestampMs < cutoff) drop++;
    const excess = this.samples.length - drop - this.maxSamples;
    if (excess > 0) drop += excess;
    if (drop > 0) this.samples.splice(0, drop);
  }

  clear(): void {
    this.samples = [];
  }

  toArray(): ReadonlyArray<SensorSample> {
    return this.samples;
  }
}

export interface TelemetryStore {
  getState(): TelemetryState;
  update(patch: Partial<TelemetryState>): void;
  subscribe(listener: TelemetryListener): () => void;
  listenerCount(): number;
  history(sensorId: string): SensorHistoryBuffer;
  historySizes(): Readonly<Record<string, number>>;
  clearHistory(): void;
}

export function createTelemetryStore(
  sensorIds: ReadonlyArray<string>,
  options: { resolutionMs: number; retentionMs: number; chartWindowMs: number }
): TelemetryStore {
  let state: TelemetryState = {
    status: 'idle',
    error: null,
    source: null,
    connection: { status: 'initializing', message: null },
    referenceTimeMs: 0,
    revision: 0,
    historyGeneration: 0,
    snapshots: new Map(),
    chartWindowMs: options.chartWindowMs,
  };
  const listeners = new Set<TelemetryListener>();
  const buffers = new Map<string, SensorHistoryBuffer>(
    sensorIds.map((id) => [id, new SensorHistoryBuffer(options.resolutionMs, options.retentionMs)])
  );

  return {
    getState: () => state,
    update(patch) {
      const prev = state;
      state = { ...state, ...patch };
      for (const l of [...listeners]) l(state, prev);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    listenerCount: () => listeners.size,
    history(sensorId) {
      let b = buffers.get(sensorId);
      if (!b) {
        b = new SensorHistoryBuffer(options.resolutionMs, options.retentionMs);
        buffers.set(sensorId, b);
      }
      return b;
    },
    historySizes() {
      const out: Record<string, number> = {};
      for (const [id, b] of buffers) out[id] = b.size;
      return out;
    },
    clearHistory() {
      for (const b of buffers.values()) b.clear();
    },
  };
}
