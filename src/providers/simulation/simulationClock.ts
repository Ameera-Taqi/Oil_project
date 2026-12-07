/**
 * Shared simulation clock.
 *
 * Time bases are kept separate:
 * - wall-clock time: injected `wallNow()` (performance.now() / Date.now() in the app, a manual
 *   counter in tests). Never used to timestamp readings.
 * - simulated time: derived from wall-clock deltas × speed while playing; frozen while paused.
 *   Readings are timestamped and evaluated for freshness in simulated time, so pausing never makes
 *   data stale merely because wall-clock time continues.
 * - UI refresh timing: owned by presentation adapters, unrelated to this clock.
 */

import type { SimulationClockState, SimulationSpeed } from '../../domain/telemetry';

export type WallClock = () => number;

export interface SimulationClock {
  getState(): SimulationClockState;
  /** Current simulated time (integer epoch ms). */
  now(): number;
  play(): void;
  pause(): void;
  setSpeed(speed: SimulationSpeed): void;
  /** Start a new run (new runId) at `startMs` for `scenarioId`, keeping play state and speed. */
  restart(scenarioId: string, startMs: number): void;
  subscribe(listener: (state: SimulationClockState) => void): () => void;
}

export interface SimulationClockOptions {
  readonly wallNow: WallClock;
  readonly epochMs: number;
  readonly startMs: number;
  readonly scenarioId: string;
  readonly speed?: SimulationSpeed;
  readonly playing?: boolean;
}

export function createSimulationClock(options: SimulationClockOptions): SimulationClock {
  const { wallNow, epochMs } = options;
  let scenarioId = options.scenarioId;
  let startMs = options.startMs;
  let runId = 1;
  let speed: SimulationSpeed = options.speed ?? 1;
  let playing = options.playing ?? true;
  let anchorWall = wallNow();
  let anchorSim = startMs;
  const listeners = new Set<(s: SimulationClockState) => void>();

  const now = (): number =>
    Math.floor(playing ? anchorSim + (wallNow() - anchorWall) * speed : anchorSim);

  const reanchor = (): void => {
    anchorSim = now();
    anchorWall = wallNow();
  };

  const getState = (): SimulationClockState => ({
    scenarioId,
    runId,
    epochMs,
    startMs,
    simTimeMs: now(),
    playing,
    speed,
  });

  const emit = (): void => {
    const s = getState();
    for (const l of listeners) l(s);
  };

  return {
    getState,
    now,
    play() {
      if (playing) return;
      anchorWall = wallNow();
      playing = true;
      emit();
    },
    pause() {
      if (!playing) return;
      reanchor();
      playing = false;
      emit();
    },
    setSpeed(next) {
      if (next !== 1 && next !== 5) return;
      if (next === speed) return;
      reanchor();
      speed = next;
      emit();
    },
    restart(nextScenarioId, nextStartMs) {
      scenarioId = nextScenarioId;
      startMs = nextStartMs;
      runId += 1;
      anchorSim = nextStartMs;
      anchorWall = wallNow();
      emit();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
