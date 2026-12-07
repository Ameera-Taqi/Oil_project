import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { TelemetrySnapshot } from '../src/domain/telemetry';
import { P101_SENSORS } from '../src/providers/catalog/p101';
import { buildSeries } from '../src/services/telemetryDerivation';
import { computeChartLayout, nearestPoint } from '../src/ui/telemetryChartRenderer';
import {
  AVAILABILITY_LABEL,
  AVAILABILITY_STYLE,
  SIMULATED_TELEMETRY_NOTICE,
  describeReading,
  formatAge,
  formatClock,
  formatRate,
  formatValue,
} from '../src/ui/telemetryFormat';
import { reading } from './helpers/telemetryHarness';

const T0 = Date.UTC(2026, 0, 15, 6, 0, 0);
const TT = P101_SENSORS.find((s) => s.id === 'TT-101A-BDE')!;

const snap = (over: Partial<TelemetrySnapshot>): TelemetrySnapshot => ({
  sensorId: TT.id,
  assetId: 'P-101',
  unit: TT.unit,
  availability: 'available',
  freshness: 'fresh',
  invalidReason: null,
  latest: reading(TT.id, 61.24, T0),
  lastValid: reading(TT.id, 61.24, T0),
  currentValue: 61.24,
  ageMs: 1000,
  evaluatedAtMs: T0 + 1000,
  trend: {
    sensorId: TT.id,
    unit: TT.unit,
    windowMs: 900_000,
    direction: 'rising',
    reason: null,
    validSampleCount: 30,
    expectedSampleCount: 30,
    current: 61.24,
    min: 60,
    max: 61.3,
    mean: 60.6,
    ratePerMinute: 0.08,
    lastValidSampleTimeMs: T0,
  },
  ...over,
});

describe('Phase 4 — telemetry presentation', () => {
  it('formats values, clock, ages and rates without inventing numbers', () => {
    expect(formatValue(61.236, 1)).toBe('61.2');
    expect(formatValue(null, 1)).toBe('—');
    expect(formatValue(Number.NaN, 1)).toBe('—');
    expect(formatValue(Number.POSITIVE_INFINITY, 1)).toBe('—');
    expect(formatClock(T0 + 65_000)).toBe('06:01:05');
    expect(formatClock(Number.NaN)).toBe('--:--');
    expect(formatAge(9_000)).toBe('9 s');
    expect(formatAge(1_089_000)).toBe('18 min 09 s');
    expect(formatAge(null)).toBe('—');
    expect(formatRate(0.08, '°C', 1)).toBe('+0.08 °C/min');
    expect(formatRate(null, '°C', 1)).toBe('—');
  });

  it('shows the current value only while available', () => {
    expect(describeReading(TT, snap({})).primary).toBe('61.2');
    const stale = describeReading(TT, snap({ availability: 'stale', freshness: 'stale', currentValue: null, ageMs: 600_000 }));
    expect(stale.primary).toBe('—');
    expect(stale.stateLabel).toBe('STALE');
    expect(stale.detail).toMatch(/No update for 10 min 00 s/);
    expect(stale.detail).toMatch(/Last valid 61\.2 °C at 06:00:00/);
  });

  it('never presents a disconnected sensor as zero and explains invalid readings', () => {
    const disc = describeReading(TT, snap({ availability: 'disconnected', currentValue: null, latest: reading(TT.id, null, T0, { connection: 'disconnected' }) }));
    expect(disc.primary).toBe('—');
    expect(disc.primary).not.toBe('0');
    expect(disc.detail).toMatch(/disconnected/i);
    const inv = describeReading(TT, snap({ availability: 'invalid', invalidReason: 'unit_mismatch', currentValue: null }));
    expect(inv.detail).toMatch(/unexpected unit/);
    expect(describeReading(TT, null)).toMatchObject({ primary: '—', availability: 'unknown', stateLabel: 'NO DATA' });
  });

  it('uses neutral, text-labelled availability styling (no traffic-light greens or reds)', () => {
    for (const [k, st] of Object.entries(AVAILABILITY_STYLE)) {
      expect(AVAILABILITY_LABEL[k as keyof typeof AVAILABILITY_LABEL].length).toBeGreaterThan(0);
      const hex = st.color.replace('#', '');
      const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
      expect(g > r + 60 && g > b + 60).toBe(false);
      expect(r > g + 60 && r > b + 60).toBe(false);
    }
    expect(SIMULATED_TELEMETRY_NOTICE).toBe('SIMULATED TELEMETRY — NOT LIVE INDUSTRIAL DATA');
  });

  it('maps chart coordinates to the nearest series point, including gap points', () => {
    const samples = Array.from({ length: 11 }, (_, i) => ({
      timestampMs: T0 - (10 - i) * 30_000,
      value: i === 5 ? null : 60 + i,
      quality: i === 5 ? ('bad' as const) : ('good' as const),
      connection: i === 5 ? ('disconnected' as const) : ('connected' as const),
      sourceId: 't',
    }));
    const series = buildSeries(samples, { sensorId: TT.id, unit: TT.unit, windowStartMs: T0 - 300_000, windowEndMs: T0, resolutionMs: 30_000, pendingGraceMs: 20_000 });
    const layout = computeChartLayout({ x: 0, y: 0, w: 600, h: 200 }, series, { sensorId: TT.id, unit: TT.unit, low: 45, high: 72, kind: 'illustrative_reference', sourceNote: '' }, 10);
    expect(layout.vMin).toBeLessThan(45);
    expect(layout.vMax).toBeGreaterThan(72);
    const xMid = layout.plot.x + layout.plot.w / 2;
    expect(nearestPoint(series, layout, xMid)).toMatchObject({ status: 'disconnected', value: null });
    expect(nearestPoint(series, layout, layout.plot.x + layout.plot.w)?.value).toBe(70);
    expect(nearestPoint(series, layout, -100)).toBeNull();
  });

  it('keeps UI and interaction layers independent of the concrete simulation provider', () => {
    for (const dir of ['src/ui', 'src/interaction', 'src/services']) {
      for (const f of readdirSync(resolve(process.cwd(), dir))) {
        if (!/\.(ts|js)$/.test(f)) continue;
        const src = readFileSync(resolve(process.cwd(), dir, f), 'utf8');
        expect(src, `${dir}/${f}`).not.toMatch(/providers\/simulation/);
      }
    }
  });

  it('labels every telemetry presentation surface with the simulated-data notice', () => {
    for (const rel of ['src/ui/telemetryDashboard.ts', 'src/interaction/vrSpatialPanel.ts', 'src/ui/inspectionWorkspace.ts']) {
      expect(readFileSync(resolve(process.cwd(), rel), 'utf8')).toMatch(/SIMULATED_TELEMETRY_NOTICE/);
    }
    expect(readFileSync(resolve(process.cwd(), 'src/ui/telemetryDashboard.ts'), 'utf8')).toMatch(/SIMULATION_CONTROLS_TITLE/);
    expect(readFileSync(resolve(process.cwd(), 'src/interaction/spatialMarkers.ts'), 'utf8')).toMatch(/'SIMULATED'/);
  });
});
