/**
 * Pure derivation of telemetry information from raw readings and stored samples:
 * reading classification, availability/freshness, descriptive trends and chart series.
 *
 * Descriptive only. Nothing here evaluates mechanical condition, severity or causes.
 */

import type {
  DataQuality,
  FreshnessStatus,
  InvalidReadingReason,
  RawTelemetryReading,
  SensorSample,
  TelemetryAvailability,
  TrendDirection,
  TrendSummary,
} from '../domain/telemetry';
import type { TrendPolicy } from './telemetryConfig';

export interface ReadingClassification {
  readonly usable: boolean;
  readonly disconnected: boolean;
  readonly invalidReason: InvalidReadingReason | null;
}

const USABLE_QUALITY: ReadonlySet<DataQuality> = new Set(['good', 'uncertain']);

export const isValidTimestamp = (t: unknown): t is number =>
  typeof t === 'number' && Number.isFinite(t) && t > 0;

/** Classify a raw reading against the sensor's catalog unit. Never coerces invalid values. */
export function classifyReading(reading: RawTelemetryReading, expectedUnit: string): ReadingClassification {
  if (!isValidTimestamp(reading.sourceTimestampMs)) {
    return { usable: false, disconnected: false, invalidReason: 'invalid_timestamp' };
  }
  if (reading.connection === 'disconnected') {
    return { usable: false, disconnected: true, invalidReason: null };
  }
  if (reading.unit !== expectedUnit) {
    return { usable: false, disconnected: false, invalidReason: 'unit_mismatch' };
  }
  if (reading.value === null || typeof reading.value !== 'number' || !Number.isFinite(reading.value)) {
    return {
      usable: false,
      disconnected: false,
      invalidReason: reading.value === null && reading.quality !== 'good' ? 'bad_quality' : 'non_finite_value',
    };
  }
  if (!USABLE_QUALITY.has(reading.quality)) {
    return { usable: false, disconnected: false, invalidReason: 'bad_quality' };
  }
  return { usable: true, disconnected: false, invalidReason: null };
}

export function classifySample(sample: SensorSample): 'valid' | 'disconnected' | 'invalid' | 'missing' {
  if (sample.quality === 'missing') return 'missing';
  if (sample.connection === 'disconnected') return 'disconnected';
  if (sample.value === null || !Number.isFinite(sample.value) || !USABLE_QUALITY.has(sample.quality)) return 'invalid';
  return 'valid';
}

export interface AvailabilityResult {
  readonly availability: TelemetryAvailability;
  readonly freshness: FreshnessStatus;
  readonly ageMs: number | null;
}

/**
 * Availability of the latest reading, evaluated at `referenceNowMs` in the provider's time base
 * (simulated time for the simulation, wall-clock time for real providers).
 */
export function evaluateAvailability(
  latest: RawTelemetryReading | null,
  classification: ReadingClassification | null,
  referenceNowMs: number,
  freshnessTimeoutMs: number
): AvailabilityResult {
  if (!latest || !classification) return { availability: 'unknown', freshness: 'no_data', ageMs: null };
  const ageMs = Math.max(0, referenceNowMs - latest.sourceTimestampMs);
  const freshness: FreshnessStatus = ageMs > freshnessTimeoutMs ? 'stale' : 'fresh';
  if (classification.disconnected) return { availability: 'disconnected', freshness, ageMs };
  if (classification.invalidReason) return { availability: 'invalid', freshness, ageMs };
  if (freshness === 'stale') return { availability: 'stale', freshness, ageMs };
  return { availability: 'available', freshness, ageMs };
}

export interface TrendOptions {
  readonly sensorId: string;
  readonly unit: string;
  readonly windowMs: number;
  readonly nowMs: number;
  readonly resolutionMs: number;
  readonly minValidSamples: number;
  readonly minCoverage: number;
  readonly policy: TrendPolicy;
}

/** Descriptive trend over valid samples in (now - window, now]. Gaps are excluded, never interpolated. */
export function computeTrend(samples: ReadonlyArray<SensorSample>, o: TrendOptions): TrendSummary {
  const from = o.nowMs - o.windowMs;
  const valid: SensorSample[] = [];
  for (const s of samples) {
    if (s.timestampMs > from && s.timestampMs <= o.nowMs && classifySample(s) === 'valid') valid.push(s);
  }
  const expected = Math.max(1, Math.floor(o.windowMs / o.resolutionMs));
  const base = {
    sensorId: o.sensorId,
    unit: o.unit,
    windowMs: o.windowMs,
    validSampleCount: valid.length,
    expectedSampleCount: expected,
  };
  if (valid.length === 0) {
    return {
      ...base,
      direction: 'unknown',
      reason: 'No valid samples in the trend window',
      current: null,
      min: null,
      max: null,
      mean: null,
      ratePerMinute: null,
      lastValidSampleTimeMs: null,
    };
  }

  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  let sum = 0;
  for (const s of valid) {
    const v = s.value as number;
    if (v < min) min = v;
    if (v > max) max = v;
    sum += v;
  }
  const mean = sum / valid.length;
  const last = valid[valid.length - 1]!;
  const stats = {
    current: last.value,
    min,
    max,
    mean,
    lastValidSampleTimeMs: last.timestampMs,
  };

  const coverage = valid.length / expected;
  if (valid.length < o.minValidSamples || coverage < o.minCoverage) {
    return {
      ...base,
      ...stats,
      direction: 'unknown',
      reason: `Insufficient valid data (${valid.length} of ${expected} expected samples)`,
      ratePerMinute: null,
    };
  }

  // Least-squares slope, x in minutes relative to the newest valid sample.
  let sx = 0;
  let sy = 0;
  for (const s of valid) {
    sx += (s.timestampMs - last.timestampMs) / 60_000;
    sy += s.value as number;
  }
  const mx = sx / valid.length;
  const my = sy / valid.length;
  let sxx = 0;
  let sxy = 0;
  for (const s of valid) {
    const dx = (s.timestampMs - last.timestampMs) / 60_000 - mx;
    sxx += dx * dx;
    sxy += dx * ((s.value as number) - my);
  }
  const slope = sxx > 0 ? sxy / sxx : 0;
  let ss = 0;
  for (const s of valid) {
    const fit = my + slope * ((s.timestampMs - last.timestampMs) / 60_000 - mx);
    ss += ((s.value as number) - fit) ** 2;
  }
  const residual = Math.sqrt(ss / valid.length);
  const change = slope * (o.windowMs / 60_000);

  let direction: TrendDirection;
  if (residual > o.policy.erraticResidual && residual > Math.abs(change) * 0.5) direction = 'erratic';
  else if (Math.abs(change) < o.policy.stableDelta) direction = 'stable';
  else direction = change > 0 ? 'rising' : 'falling';

  return { ...base, ...stats, direction, reason: null, ratePerMinute: slope };
}

export type SeriesPointStatus = 'valid' | 'missing' | 'disconnected' | 'invalid';

export interface SeriesPoint {
  readonly t: number;
  readonly value: number | null;
  readonly status: SeriesPointStatus;
}

export interface TelemetrySeries {
  readonly sensorId: string;
  readonly unit: string;
  readonly windowStartMs: number;
  readonly windowEndMs: number;
  readonly resolutionMs: number;
  readonly points: ReadonlyArray<SeriesPoint>;
  readonly lastValid: { readonly t: number; readonly value: number } | null;
}

export interface SeriesOptions {
  readonly sensorId: string;
  readonly unit: string;
  readonly windowStartMs: number;
  readonly windowEndMs: number;
  readonly resolutionMs: number;
  /** A bucket younger than this is not yet reported as missing (its sample may still arrive). */
  readonly pendingGraceMs: number;
}

/**
 * Fixed-resolution chart series. Every grid bucket in the window is present; buckets without a
 * stored sample become explicit `missing` points so charts break the line instead of bridging gaps.
 */
export function buildSeries(samples: ReadonlyArray<SensorSample>, o: SeriesOptions): TelemetrySeries {
  const res = o.resolutionMs;
  const byBucket = new Map<number, SensorSample>();
  for (const s of samples) {
    if (s.timestampMs < o.windowStartMs - res || s.timestampMs > o.windowEndMs) continue;
    const b = Math.floor(s.timestampMs / res);
    if (!byBucket.has(b)) byBucket.set(b, s);
  }
  const points: SeriesPoint[] = [];
  let lastValid: { t: number; value: number } | null = null;
  const firstBucket = Math.ceil(o.windowStartMs / res);
  const lastBucket = Math.floor(o.windowEndMs / res);
  for (let b = firstBucket; b <= lastBucket; b++) {
    const t = b * res;
    const s = byBucket.get(b);
    if (!s) {
      if (t + o.pendingGraceMs < o.windowEndMs) points.push({ t, value: null, status: 'missing' });
      continue;
    }
    const status = classifySample(s);
    if (status === 'valid') {
      points.push({ t: s.timestampMs, value: s.value, status });
      lastValid = { t: s.timestampMs, value: s.value as number };
    } else {
      points.push({ t: s.timestampMs, value: null, status });
    }
  }
  return {
    sensorId: o.sensorId,
    unit: o.unit,
    windowStartMs: o.windowStartMs,
    windowEndMs: o.windowEndMs,
    resolutionMs: res,
    points,
    lastValid,
  };
}
