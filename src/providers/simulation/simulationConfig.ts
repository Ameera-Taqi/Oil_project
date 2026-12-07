/**
 * Centralised configuration for the deterministic P-101 telemetry simulation.
 * Every number the simulation uses is declared here, in the sensor's own unit.
 */

import type { MeasurementUnit } from '../../domain/telemetry';

const SECOND = 1000;
const MINUTE = 60 * SECOND;

export interface SensorSimulationConfig {
  readonly sensorId: string;
  readonly unit: MeasurementUnit;
  /** Interval between current readings, simulated ms. */
  readonly samplingIntervalMs: number;
  /** Slow deterministic operational wander amplitude (unit). */
  readonly fluctuationAmplitude: number;
  /** Lattice spacing of the slow wander, simulated ms (longer = smoother). */
  readonly fluctuationPeriodMs: number;
  /** Small per-second measurement jitter amplitude (unit). */
  readonly jitterAmplitude: number;
  /** Physically plausible bounds for the simulated signal (unit). */
  readonly plausibleMin: number;
  readonly plausibleMax: number;
  /** A reading older than this (provider time) is stale. */
  readonly freshnessTimeoutMs: number;
  /** Decimal places applied at the source, like a transmitter's output resolution. */
  readonly sourceResolutionDecimals: number;
}

export interface SimulationConfig {
  readonly epochMs: number;
  /** Wall-clock period of the simulation driver. Independent of the render loop. */
  readonly driverIntervalMs: number;
  readonly historyResolutionMs: number;
  readonly historyRetentionMs: number;
  /** Above this many emitted ticks per sensor in one driver step, only history-grid ticks are emitted. */
  readonly maxCatchUpTicks: number;
  readonly sensors: ReadonlyArray<SensorSimulationConfig>;
}

/** Fixed fictional epoch: 2026-01-15 05:00:00 UTC (simulated time base, not wall-clock). */
export const SIM_EPOCH_MS = Date.UTC(2026, 0, 15, 5, 0, 0);

export const DEFAULT_SIMULATION_CONFIG: SimulationConfig = {
  epochMs: SIM_EPOCH_MS,
  driverIntervalMs: 250,
  historyResolutionMs: 30 * SECOND,
  historyRetentionMs: 60 * MINUTE,
  maxCatchUpTicks: 64,
  sensors: [
    {
      sensorId: 'TT-101A-BDE',
      unit: '°C',
      samplingIntervalMs: 5 * SECOND,
      fluctuationAmplitude: 0.45,
      fluctuationPeriodMs: 150 * SECOND,
      jitterAmplitude: 0.06,
      plausibleMin: -20,
      plausibleMax: 160,
      freshnessTimeoutMs: 20 * SECOND,
      sourceResolutionDecimals: 2,
    },
    {
      sensorId: 'VT-101A-BDE',
      unit: 'mm/s RMS',
      samplingIntervalMs: 2 * SECOND,
      fluctuationAmplitude: 0.14,
      fluctuationPeriodMs: 60 * SECOND,
      jitterAmplitude: 0.04,
      plausibleMin: 0,
      plausibleMax: 50,
      freshnessTimeoutMs: 8 * SECOND,
      sourceResolutionDecimals: 3,
    },
    {
      sensorId: 'PT-101A-SUC',
      unit: 'bar(g)',
      samplingIntervalMs: 2 * SECOND,
      fluctuationAmplitude: 0.04,
      fluctuationPeriodMs: 75 * SECOND,
      jitterAmplitude: 0.01,
      plausibleMin: -1,
      plausibleMax: 10,
      freshnessTimeoutMs: 8 * SECOND,
      sourceResolutionDecimals: 3,
    },
    {
      sensorId: 'PT-101A-DIS',
      unit: 'bar(g)',
      samplingIntervalMs: 2 * SECOND,
      fluctuationAmplitude: 0.1,
      fluctuationPeriodMs: 75 * SECOND,
      jitterAmplitude: 0.025,
      plausibleMin: -1,
      plausibleMax: 25,
      freshnessTimeoutMs: 8 * SECOND,
      sourceResolutionDecimals: 3,
    },
    {
      sensorId: 'FT-101A-DIS',
      unit: 'm³/h',
      samplingIntervalMs: 2 * SECOND,
      fluctuationAmplitude: 1.3,
      fluctuationPeriodMs: 75 * SECOND,
      jitterAmplitude: 0.3,
      plausibleMin: 0,
      plausibleMax: 260,
      freshnessTimeoutMs: 8 * SECOND,
      sourceResolutionDecimals: 2,
    },
  ],
};

export interface ConfigValidationIssue {
  readonly path: string;
  readonly message: string;
}

const positiveFinite = (v: number): boolean => Number.isFinite(v) && v > 0;

export function validateSimulationConfig(
  config: SimulationConfig,
  knownSensors: ReadonlyArray<{ readonly id: string; readonly unit: string }>
): ReadonlyArray<ConfigValidationIssue> {
  const issues: ConfigValidationIssue[] = [];
  const push = (path: string, message: string) => issues.push({ path, message });

  if (!Number.isFinite(config.epochMs)) push('epochMs', 'must be a finite epoch timestamp');
  if (!positiveFinite(config.driverIntervalMs)) push('driverIntervalMs', 'must be > 0');
  if (!positiveFinite(config.historyResolutionMs)) push('historyResolutionMs', 'must be > 0');
  if (!positiveFinite(config.historyRetentionMs)) push('historyRetentionMs', 'must be > 0');
  if (config.historyRetentionMs % config.historyResolutionMs !== 0) {
    push('historyRetentionMs', 'must be a whole multiple of historyResolutionMs');
  }
  if (!Number.isInteger(config.maxCatchUpTicks) || config.maxCatchUpTicks < 1) {
    push('maxCatchUpTicks', 'must be a positive integer');
  }

  const unitById = new Map(knownSensors.map((s) => [s.id, s.unit]));
  const seen = new Set<string>();
  config.sensors.forEach((s, i) => {
    const p = `sensors[${i}](${s.sensorId})`;
    if (seen.has(s.sensorId)) push(p, 'duplicate sensor configuration');
    seen.add(s.sensorId);
    const catalogUnit = unitById.get(s.sensorId);
    if (catalogUnit === undefined) push(p, 'sensor is not in the asset catalog');
    else if (catalogUnit !== s.unit) push(p, `unit "${s.unit}" does not match catalog unit "${catalogUnit}"`);
    if (!positiveFinite(s.samplingIntervalMs)) push(`${p}.samplingIntervalMs`, 'must be > 0');
    else if (config.historyResolutionMs % s.samplingIntervalMs !== 0) {
      push(`${p}.samplingIntervalMs`, 'historyResolutionMs must be a whole multiple of the sampling interval');
    }
    if (!(Number.isFinite(s.fluctuationAmplitude) && s.fluctuationAmplitude >= 0)) {
      push(`${p}.fluctuationAmplitude`, 'must be >= 0');
    }
    if (!positiveFinite(s.fluctuationPeriodMs)) push(`${p}.fluctuationPeriodMs`, 'must be > 0');
    if (!(Number.isFinite(s.jitterAmplitude) && s.jitterAmplitude >= 0)) push(`${p}.jitterAmplitude`, 'must be >= 0');
    if (!(Number.isFinite(s.plausibleMin) && Number.isFinite(s.plausibleMax) && s.plausibleMin < s.plausibleMax)) {
      push(`${p}.plausible`, 'plausibleMin must be < plausibleMax');
    }
    if (!(positiveFinite(s.freshnessTimeoutMs) && s.freshnessTimeoutMs > s.samplingIntervalMs)) {
      push(`${p}.freshnessTimeoutMs`, 'must exceed the sampling interval');
    }
    if (!Number.isInteger(s.sourceResolutionDecimals) || s.sourceResolutionDecimals < 0) {
      push(`${p}.sourceResolutionDecimals`, 'must be a non-negative integer');
    }
  });
  for (const k of knownSensors) {
    if (!seen.has(k.id)) push(`sensors(${k.id})`, 'catalog sensor has no simulation configuration');
  }
  return issues;
}
