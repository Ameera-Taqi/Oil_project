import { describe, expect, it } from 'vitest';
import { DEMO_P101_V1 } from '../src/config/monitoring';
import type { SimulationSpeed } from '../src/domain/telemetry';
import { createConditionMonitoringEngine } from '../src/services/conditionMonitoringEngine';
import { createTelemetryService } from '../src/services/telemetryService';
import { createConditionHarness, T0, VT } from './helpers/conditionHarness';
import { createSimHarness } from './helpers/telemetryHarness';

async function simEngine(scenarioId: string, speed: SimulationSpeed = 5) {
  const h = createSimHarness({ scenarioId, speed });
  const service = createTelemetryService({ provider: h.runtime.provider, catalog: h.catalog, scheduler: null });
  await service.start();
  const engine = createConditionMonitoringEngine({ telemetry: service, catalog: h.catalog, config: DEMO_P101_V1 });
  const start = service.getState().referenceTimeMs;
  /** Advance simulated minutes. */
  const minutes = (m: number) => h.advance((m * 60_000) / speed);
  const active = () => engine.alerts.store.list({ states: ['ACTIVE', 'ACKNOWLEDGED'] });
  const rules = () => new Set(active().map((a) => a.ruleId));
  return { h, service, engine, start, minutes, active, rules };
}

describe('Phase 5 scenario validation (A–E) — evaluated from telemetry values only', () => {
  it('A — normal operation: no alerts, NORMAL with full coverage', async () => {
    const s = await simEngine('A');
    s.minutes(25);
    expect(s.engine.alerts.store.list()).toHaveLength(0);
    expect(s.engine.getState().asset).toMatchObject({ overallSeverity: 'NORMAL', limitedCoverage: false, activeAlertCount: 0 });
  });

  it('B — high vibration: vibration threshold escalates to CRITICAL with a rising-vibration trend; no hydraulic alerts', async () => {
    const s = await simEngine('B');
    s.minutes(1);
    expect(s.engine.alerts.store.list().find((a) => a.ruleId === 'TH-VT-101A-BDE')).toMatchObject({ state: 'ACTIVE', severity: 'INSPECTION_REQUIRED' });
    s.minutes(14);
    const vt = s.active().find((a) => a.ruleId === 'TH-VT-101A-BDE')!;
    expect(vt.severity).toBe('CRITICAL');
    expect(vt.explanation.inspectionAreas.join()).toMatch(/Drive-end bearing/);
    expect(s.rules().has('TR-VT-RISING')).toBe(true);
    for (const r of ['TH-PT-101A-DIS', 'TH-FT-101A-DIS', 'TH-PT-101A-SUC', 'CMP-HYDRAULIC', 'TH-TT-101A-BDE', 'CMP-VIB-TEMP']) expect(s.rules().has(r), r).toBe(false);
    expect(s.engine.getState().asset!.overallSeverity).toBe('CRITICAL');
    expect(s.engine.getState().components.get('P-101:bearing_housing')!.severity).toBe('CRITICAL');
  });

  it('C — high bearing temperature: temperature threshold escalates to CRITICAL; no vibration alert', async () => {
    const s = await simEngine('C');
    s.minutes(1);
    expect(s.active().find((a) => a.ruleId === 'TH-TT-101A-BDE')!.severity).toBe('INSPECTION_REQUIRED');
    s.minutes(19);
    expect(s.active().find((a) => a.ruleId === 'TH-TT-101A-BDE')!.severity).toBe('CRITICAL');
    expect(s.rules().has('TR-TT-RISING')).toBe(true);
    expect(s.rules().has('TH-VT-101A-BDE')).toBe(false);
    expect(s.rules().has('CMP-VIB-TEMP')).toBe(false);
  });

  it('D — reduced performance: discharge pressure + flow and the hydraulic composite; suction stays normal', async () => {
    const s = await simEngine('D');
    s.minutes(1);
    expect(s.rules()).toEqual(new Set(['TH-PT-101A-DIS', 'TH-FT-101A-DIS', 'CMP-HYDRAULIC', 'TR-DIS-FALLING', 'TR-FT-FALLING']));
    s.minutes(10);
    expect(s.active().find((a) => a.ruleId === 'TH-PT-101A-DIS')!.severity).toBe('CRITICAL');
    expect(s.active().find((a) => a.ruleId === 'TH-FT-101A-DIS')!.severity).toBe('CRITICAL');
    const cmp = s.active().find((a) => a.ruleId === 'CMP-HYDRAULIC')!;
    expect(cmp.explanation.measurement).toMatch(/context: PT-101A-SUC/);
    expect(s.engine.getState().sensors.get('PT-101A-SUC')!.severity).toBe('NORMAL');
  });

  it('E — data unavailable: data-availability alerts only, never NORMAL for unavailable sensors, limited coverage', async () => {
    const s = await simEngine('E');
    s.minutes(2);
    expect(s.rules()).toEqual(new Set(['DA-SENSOR', 'DA-COVERAGE']));
    expect(s.active().filter((a) => a.ruleId === 'DA-SENSOR').map((a) => a.scope).sort()).toEqual(['TT-101A-BDE', 'VT-101A-BDE']);
    expect(s.active().every((a) => a.category === 'data_availability' && a.severity === 'CANNOT_EVALUATE')).toBe(true);
    const st = s.engine.getState();
    expect(st.sensors.get('VT-101A-BDE')!.severity).toBe('CANNOT_EVALUATE');
    expect(st.sensors.get('TT-101A-BDE')!.severity).toBe('CANNOT_EVALUATE');
    expect(st.asset).toMatchObject({ overallSeverity: 'NORMAL', limitedCoverage: true, dataAlertCount: 3 });
    expect(st.asset!.coverage).toMatchObject({ evaluatedSensors: 3, unavailableSensors: 2 });
    expect(st.asset!.summary).toMatch(/3 of 5 evaluated sensors — limited coverage/);
    expect(st.components.get('P-101:bearing_housing')!.severity).toBe('CANNOT_EVALUATE');
  });
});

describe('Phase 5 timing behaviour with the simulation clock', () => {
  it('pause: persistence and evaluation time do not advance while the simulation is paused', async () => {
    const s = await simEngine('B');
    s.h.advance(1500); // 7.5 s sim: pending, not confirmed
    const pend = s.engine.alerts.store.list().find((a) => a.ruleId === 'TH-VT-101A-BDE')!;
    expect(pend.state).toBe('PENDING');
    s.h.runtime.control.pause();
    // Readings are published on sample ticks, so one freshness pass catches up to the frozen time once.
    s.service.evaluateFreshness();
    const t = s.engine.getState().evaluatedAtMs;
    expect(t).toBe(s.h.runtime.control.getClockState().simTimeMs);
    s.h.advance(120_000);
    s.service.evaluateFreshness();
    expect(s.engine.getState().evaluatedAtMs).toBe(t);
    expect(s.engine.alerts.store.getAlert(pend.id)!.state).toBe('PENDING');
    expect(s.engine.getState().sensors.get(VT)!.availability).toBe('available');
    s.h.runtime.control.play();
    s.h.advance(4000);
    expect(s.engine.alerts.store.getAlert(pend.id)!.state).toBe('ACTIVE');
  });

  it('acceleration: alerts confirm at the same simulated time at 1× and 5×', async () => {
    const one = await simEngine('D', 1);
    const five = await simEngine('D', 5);
    one.minutes(1);
    five.minutes(1);
    const a1 = one.engine.alerts.store.list().find((a) => a.ruleId === 'TH-PT-101A-DIS')!;
    const a5 = five.engine.alerts.store.list().find((a) => a.ruleId === 'TH-PT-101A-DIS')!;
    expect(a1.activatedMs! - one.start).toBeGreaterThanOrEqual(15_000);
    expect(Math.abs(a1.activatedMs! - one.start - (a5.activatedMs! - five.start))).toBeLessThanOrEqual(2_000);
    expect(a1.firstDetectedMs - one.start).toBe(a5.firstDetectedMs - five.start);
  });

  it('reset: closes previous-run alerts with telemetry_run_reset and starts a separate run history', async () => {
    const s = await simEngine('B');
    s.minutes(2);
    const before = s.active().find((a) => a.ruleId === 'TH-VT-101A-BDE')!;
    expect(before.runKey).toMatch(/#1$/);
    s.h.runtime.control.reset();
    expect(s.engine.alerts.store.getAlert(before.id)).toMatchObject({ state: 'RESOLVED', resolutionReason: 'telemetry_run_reset' });
    expect(s.engine.getState().runKey).toMatch(/#2$/);
    s.minutes(2);
    const after = s.active().find((a) => a.ruleId === 'TH-VT-101A-BDE')!;
    expect(after.runKey).toMatch(/#2$/);
    expect(after.id).toMatch(/^ALR-R2-/);
    expect(s.engine.alerts.store.list({ runKey: before.runKey }).every((a) => a.state === 'RESOLVED')).toBe(true);
  });

  it('scenario change behaves like a new run (history invalidated)', async () => {
    const s = await simEngine('D');
    s.minutes(1);
    expect(s.active().length).toBeGreaterThan(0);
    s.h.runtime.control.selectScenario('A-normal');
    expect(s.active()).toHaveLength(0);
    s.minutes(3);
    expect(s.active()).toHaveLength(0);
  });

  it('produces identical evaluations regardless of scenario provenance on the readings', async () => {
    const run = async (scenarioId: string) => {
      const h = await createConditionHarness();
      for (let i = 1; i <= 25; i++) h.step(T0 + i * 2000, { [VT]: { value: 5.1, patch: { simulation: { scenarioId, seed: 1, runId: 1 } } } });
      return { sensor: h.sensor(VT), alerts: h.alerts().map((a) => ({ id: a.id, state: a.state, severity: a.severity, explanation: a.explanation })) };
    };
    expect(await run('A-normal')).toEqual(await run('B-high-vibration'));
  });
});
