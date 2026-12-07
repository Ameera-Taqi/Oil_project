/**
 * Shared telemetry presentation vocabulary for desktop, spatial markers and VR.
 *
 * Availability styling is deliberately neutral (cyan / slate / violet, never green-amber-red):
 * it describes the data, not the equipment condition. Every state is also spelled out in text.
 */

import type { SensorDefinition, TelemetryAvailability, TelemetrySnapshot, TrendDirection } from '../domain/telemetry';
import { SIMULATED_TELEMETRY_NOTICE } from '../services/telemetryService';

export { SIMULATED_TELEMETRY_NOTICE };

export const SIMULATION_CONTROLS_TITLE = 'Simulation Controls — Demonstration Only';

export const AVAILABILITY_LABEL: Readonly<Record<TelemetryAvailability, string>> = {
  available: 'AVAILABLE',
  stale: 'STALE',
  disconnected: 'DISCONNECTED',
  invalid: 'INVALID',
  unknown: 'NO DATA',
};

export const AVAILABILITY_DESCRIPTION: Readonly<Record<TelemetryAvailability, string>> = {
  available: 'Receiving readings within the freshness window',
  stale: 'No new reading within the freshness window',
  disconnected: 'Source reports the sensor input as disconnected',
  invalid: 'Latest reading is not usable',
  unknown: 'No reading received yet',
};

export interface AvailabilityStyle {
  readonly color: string;
  readonly fill: string;
  readonly dashed: boolean;
  readonly hatched: boolean;
  readonly glyph: string;
}

export const AVAILABILITY_STYLE: Readonly<Record<TelemetryAvailability, AvailabilityStyle>> = {
  available: { color: '#5fd3e6', fill: 'rgba(95,211,230,0.14)', dashed: false, hatched: false, glyph: '●' },
  stale: { color: '#a3adb8', fill: 'rgba(163,173,184,0.12)', dashed: true, hatched: false, glyph: '◷' },
  disconnected: { color: '#7d8a99', fill: 'rgba(125,138,153,0.14)', dashed: false, hatched: true, glyph: '⊘' },
  invalid: { color: '#b48cf0', fill: 'rgba(180,140,240,0.14)', dashed: false, hatched: false, glyph: '◇' },
  unknown: { color: '#6b7682', fill: 'rgba(107,118,130,0.12)', dashed: true, hatched: false, glyph: '○' },
};

export const TREND_LABEL: Readonly<Record<TrendDirection, string>> = {
  rising: 'Rising',
  falling: 'Falling',
  stable: 'Stable',
  erratic: 'Erratic',
  unknown: 'Unknown',
};

export const TREND_GLYPH: Readonly<Record<TrendDirection, string>> = {
  rising: '↗',
  falling: '↘',
  stable: '→',
  erratic: '≈',
  unknown: '?',
};

const INVALID_REASON_LABEL: Readonly<Record<string, string>> = {
  non_finite_value: 'non-numeric value',
  unit_mismatch: 'unexpected unit',
  bad_quality: 'bad quality flag',
  invalid_timestamp: 'invalid timestamp',
};

const pad2 = (n: number): string => String(n).padStart(2, '0');

export function formatValue(value: number | null | undefined, decimals: number): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return value.toFixed(decimals);
}

/** Simulated / provider time as HH:MM:SS (UTC base, so the fictional epoch reads 05:00:00). */
export function formatClock(ms: number, withSeconds = true): string {
  if (!Number.isFinite(ms) || ms <= 0) return '--:--';
  const d = new Date(ms);
  const hm = `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
  return withSeconds ? `${hm}:${pad2(d.getUTCSeconds())}` : hm;
}

export function formatAge(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return '—';
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ${pad2(s % 60)} s`;
  return `${Math.floor(m / 60)} h ${pad2(m % 60)} min`;
}

export function formatWindow(ms: number): string {
  const m = Math.round(ms / 60_000);
  return m >= 60 && m % 60 === 0 ? `${m / 60} h` : `${m} min`;
}

export function formatRate(rate: number | null, unit: string, decimals: number): string {
  if (rate === null || !Number.isFinite(rate)) return '—';
  const sign = rate > 0 ? '+' : rate < 0 ? '−' : '±';
  return `${sign}${Math.abs(rate).toFixed(Math.max(decimals, 2))} ${unit}/min`;
}

export interface ReadingDisplay {
  readonly primary: string;
  readonly unit: string;
  readonly availability: TelemetryAvailability;
  readonly stateLabel: string;
  /** Context line: last valid value / age / reason. Never presents stale data as current. */
  readonly detail: string;
  readonly trend: TrendDirection;
  readonly trendText: string;
}

export function describeReading(sensor: SensorDefinition, snapshot: TelemetrySnapshot | null): ReadingDisplay {
  const unit = sensor.unit;
  if (!snapshot) {
    return {
      primary: '—',
      unit,
      availability: 'unknown',
      stateLabel: AVAILABILITY_LABEL.unknown,
      detail: 'Telemetry not started',
      trend: 'unknown',
      trendText: `${TREND_GLYPH.unknown} ${TREND_LABEL.unknown}`,
    };
  }
  const a = snapshot.availability;
  const lv = snapshot.lastValid;
  const lastValidText = lv
    ? `Last valid ${formatValue(lv.value, sensor.displayDecimals)} ${unit} at ${formatClock(lv.sourceTimestampMs)}`
    : 'No valid reading in history';
  let detail: string;
  switch (a) {
    case 'available':
      detail = `Updated ${formatClock(snapshot.latest?.sourceTimestampMs ?? 0)} · age ${formatAge(snapshot.ageMs)}`;
      break;
    case 'stale':
      detail = `No update for ${formatAge(snapshot.ageMs)} · ${lastValidText}`;
      break;
    case 'disconnected':
      detail = `Input disconnected · ${lastValidText}`;
      break;
    case 'invalid':
      detail = `Invalid reading (${INVALID_REASON_LABEL[snapshot.invalidReason ?? ''] ?? 'unusable'}) · ${lastValidText}`;
      break;
    default:
      detail = 'No reading received yet';
  }
  const t = snapshot.trend.direction;
  return {
    primary: a === 'available' ? formatValue(snapshot.currentValue, sensor.displayDecimals) : '—',
    unit,
    availability: a,
    stateLabel: AVAILABILITY_LABEL[a],
    detail,
    trend: t,
    trendText: `${TREND_GLYPH[t]} ${TREND_LABEL[t]}`,
  };
}
