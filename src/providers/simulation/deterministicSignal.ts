/**
 * Stateless deterministic signal model.
 *
 * Every simulated value is a pure function of (scenario, seed, sensor config, simulated timestamp).
 * There is no hidden generator state, so the same inputs always produce the same reading, history can
 * be generated for any past timestamp, and the current reading equals the history sample at the same
 * timestamp by construction.
 *
 * The integer hash is local on purpose: src/environment/noise.js exposes a stateful mulberry32
 * generator for terrain/vegetation placement, which cannot be evaluated at an arbitrary timestamp.
 */

import type { SensorScenarioResponse, SimulationScenario } from '../../domain/telemetry';
import type { SensorSimulationConfig } from './simulationConfig';

const MINUTE_MS = 60_000;
const TWO_POW_32 = 4_294_967_296;

function mix(h: number, v: number): number {
  let x = Math.imul((h ^ (v >>> 0)) >>> 0, 0x9e3779b1);
  x ^= x >>> 15;
  x = Math.imul(x, 0x85ebca77);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae3d);
  x ^= x >>> 16;
  return x >>> 0;
}

/** Stable 32-bit hash of an identifier string (FNV-1a). */
export function hashString(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** Deterministic value in [-1, 1] for an integer index (safe beyond 2^32). */
export function signedHash(seed: number, stream: number, index: number): number {
  const lo = ((index % TWO_POW_32) + TWO_POW_32) % TWO_POW_32;
  const hi = Math.floor(index / TWO_POW_32);
  const h = mix(mix(mix(mix(0x2545f491, seed), stream), lo), hi);
  return (h / 0xffffffff) * 2 - 1;
}

const smooth = (f: number): number => f * f * (3 - 2 * f);

/** Smooth 1-D value noise in [-1, 1]. */
export function valueNoise(seed: number, stream: number, x: number): number {
  const i = Math.floor(x);
  const u = smooth(x - i);
  const a = signedHash(seed, stream, i);
  const b = signedHash(seed, stream, i + 1);
  return a + (b - a) * u;
}

/** Scenario level at a simulated minute: eased between knots, held before the first and after the last. */
export function levelAt(response: SensorScenarioResponse, minute: number): number {
  const knots = response.level;
  const first = knots[0];
  if (!first) return 0;
  if (minute <= first.minute) return first.value;
  for (let k = 1; k < knots.length; k++) {
    const a = knots[k - 1]!;
    const b = knots[k]!;
    if (minute <= b.minute) {
      const span = b.minute - a.minute;
      const f = span > 0 ? (minute - a.minute) / span : 1;
      return a.value + (b.value - a.value) * smooth(Math.min(1, Math.max(0, f)));
    }
  }
  return knots[knots.length - 1]!.value;
}

export type SimulatedOutcome =
  | { readonly kind: 'value'; readonly value: number }
  | { readonly kind: 'disconnected' }
  | { readonly kind: 'no_sample' };

const NO_SAMPLE: SimulatedOutcome = { kind: 'no_sample' };
const DISCONNECTED: SimulatedOutcome = { kind: 'disconnected' };

export function minuteOf(simTimeMs: number, epochMs: number): number {
  return (simTimeMs - epochMs) / MINUTE_MS;
}

/** True when `simTimeMs` lies on the sensor's sampling grid. */
export function isSampleTick(simTimeMs: number, epochMs: number, cfg: SensorSimulationConfig): boolean {
  return (simTimeMs - epochMs) % cfg.samplingIntervalMs === 0;
}

/** Simulated outcome for one sensor at one simulated timestamp. */
export function evaluateSensorAt(
  scenario: SimulationScenario,
  cfg: SensorSimulationConfig,
  simTimeMs: number,
  epochMs: number
): SimulatedOutcome {
  if (!Number.isFinite(simTimeMs) || simTimeMs < epochMs) return NO_SAMPLE;
  const minute = minuteOf(simTimeMs, epochMs);

  for (const ev of scenario.availabilityEvents) {
    if (ev.sensorId !== cfg.sensorId) continue;
    const active = minute >= ev.startMinute && (ev.endMinute === undefined || minute < ev.endMinute);
    if (!active) continue;
    if (ev.kind === 'no_samples') return NO_SAMPLE;
    return DISCONNECTED;
  }

  const response = scenario.responses[cfg.sensorId];
  if (!response) return NO_SAMPLE;

  const stream = hashString(cfg.sensorId);
  const scale = response.fluctuationScale ?? 1;
  const slow = simTimeMs / cfg.fluctuationPeriodMs;
  const wander =
    0.7 * valueNoise(scenario.seed, stream, slow) + 0.3 * valueNoise(scenario.seed, stream ^ 0x5bd1e995, slow * 3.7);
  const jitter = signedHash(scenario.seed, stream ^ 0x27d4eb2f, Math.floor(simTimeMs / 1000));

  const raw = levelAt(response, minute) + scale * (cfg.fluctuationAmplitude * wander + cfg.jitterAmplitude * jitter);
  const clamped = Math.min(cfg.plausibleMax, Math.max(cfg.plausibleMin, raw));
  const p = 10 ** cfg.sourceResolutionDecimals;
  return { kind: 'value', value: Math.round(clamped * p) / p };
}
