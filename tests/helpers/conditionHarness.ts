import type { RawTelemetryReading } from '../../src/domain/telemetry';
import type { MonitoringConfiguration } from '../../src/domain/monitoringRules';
import { DEMO_P101_V1 } from '../../src/config/monitoring';
import { createConditionMonitoringEngine } from '../../src/services/conditionMonitoringEngine';
import { createTelemetryService } from '../../src/services/telemetryService';
import { createFixtureProvider, reading } from './telemetryHarness';

export const T0 = Date.UTC(2026, 0, 15, 6, 0, 0);
export const TT = 'TT-101A-BDE';
export const VT = 'VT-101A-BDE';
export const SUC = 'PT-101A-SUC';
export const DIS = 'PT-101A-DIS';
export const FT = 'FT-101A-DIS';
export const NORMAL_VALUES: Record<string, number> = { [TT]: 58, [VT]: 1.9, [SUC]: 2.4, [DIS]: 9.8, [FT]: 128 };

export type Override = number | null | { value: number | null; patch?: Partial<RawTelemetryReading> } | 'skip';

/**
 * Fixture-provider-driven condition engine: a read-only, non-simulation provider feeding the real
 * TelemetryService, proving the engine depends only on the telemetry contract.
 */
export async function createConditionHarness(opts: { config?: MonitoringConfiguration; history?: Parameters<typeof createFixtureProvider>[0]['history']; startMs?: number } = {}) {
  const start = opts.startMs ?? T0;
  const initial = Object.entries(NORMAL_VALUES).map(([id, v]) => reading(id, v, start));
  const fx = createFixtureProvider({ nowMs: start, latest: initial, ...(opts.history ? { history: opts.history } : {}) });
  const service = createTelemetryService({ provider: fx.provider, catalog: fx.catalog, scheduler: null });
  await service.start();
  const engine = createConditionMonitoringEngine({ telemetry: service, catalog: fx.catalog, config: opts.config ?? DEMO_P101_V1 });
  let now = start;

  /** Push one reading per sensor at time t (normal values unless overridden; 'skip' omits a sensor). */
  const step = (t: number, overrides: Record<string, Override> = {}) => {
    now = t;
    fx.setNow(t);
    const readings: RawTelemetryReading[] = [];
    for (const [id, normal] of Object.entries(NORMAL_VALUES)) {
      const o = overrides[id];
      if (o === 'skip') continue;
      if (o === undefined) readings.push(reading(id, normal, t));
      else if (o === null || typeof o === 'number') readings.push(reading(id, o, t));
      else readings.push(reading(id, o.value, t, o.patch ?? {}));
    }
    fx.push(readings);
  };

  /** Push readings every `everyMs` from `fromMs` (exclusive) for `durationMs`. */
  const run = (fromMs: number, durationMs: number, overrides: Record<string, Override> = {}, everyMs = 2000) => {
    let t = fromMs;
    while (t < fromMs + durationMs) {
      t += everyMs;
      step(t, overrides);
    }
    return t;
  };

  const alerts = () => engine.alerts.store.list();
  const open = () => engine.alerts.openAlerts();
  const byRule = (ruleId: string) => alerts().filter((a) => a.ruleId === ruleId);
  const sensor = (id: string) => engine.getState().sensors.get(id)!;
  const asset = () => engine.getState().asset!;

  return { fx, service, engine, step, run, alerts, open, byRule, sensor, asset, now: () => now, start };
}
