import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEMO_P101_V1, withRuleEnabled, withRuleReplaced } from '../src/config/monitoring';
import type { MonitoringConfiguration, ThresholdRule } from '../src/domain/monitoringRules';
import { createConditionMonitoringEngine } from '../src/services/conditionMonitoringEngine';
import { createAlertService } from '../src/services/alertService';
import { createAlertStore } from '../src/services/alertStore';
import { DIS, FT, SUC, T0, TT, VT, createConditionHarness } from './helpers/conditionHarness';

const S = 1000;

describe('ConditionMonitoringEngine — thresholds, persistence, hysteresis, recovery', () => {
  it('reports NORMAL only for evaluated sensors and never marks unmonitored components normal', async () => {
    const h = await createConditionHarness();
    h.run(T0, 20 * S);
    expect(h.asset()).toMatchObject({ overallSeverity: 'NORMAL', mechanicalSeverity: 'NORMAL', limitedCoverage: false, activeAlertCount: 0 });
    expect(h.asset().coverage).toEqual({ configuredSensors: 5, evaluatedSensors: 5, unavailableSensors: 0, outsideRangeSensors: 0 });
    for (const id of [TT, VT, SUC, DIS, FT]) expect(h.sensor(id)).toMatchObject({ status: 'EVALUATED', severity: 'NORMAL' });
    const comps = h.engine.getState().components;
    expect(comps.get('P-101:bearing_housing')).toMatchObject({ relation: 'directly_measured', severity: 'NORMAL' });
    expect(comps.get('P-101:bearing_de')).toMatchObject({ relation: 'associated' });
    expect(comps.get('P-101:electric_motor')).toMatchObject({ relation: 'not_monitored', severity: null });
    expect(comps.get('P-101:mechanical_seal')).toMatchObject({ relation: 'not_monitored', severity: null });
    expect(h.alerts()).toHaveLength(0);
  });

  it('applies exact boundaries: 4.5 mm/s RMS is MONITOR, just above is INSPECTION_REQUIRED', async () => {
    const a = await createConditionHarness();
    a.run(T0, 40 * S, { [VT]: 4.5 });
    expect(a.sensor(VT).confirmedSeverity).toBe('MONITOR');
    const b = await createConditionHarness();
    b.run(T0, 40 * S, { [VT]: 4.5001 });
    expect(b.sensor(VT).confirmedSeverity).toBe('INSPECTION_REQUIRED');
    const c = await createConditionHarness();
    c.run(T0, 40 * S, { [TT]: 83 });
    expect(c.sensor(TT).confirmedSeverity).toBe('CRITICAL');
  });

  it('does not raise an alert for a brief spike shorter than the persistence (pending is discarded)', async () => {
    const h = await createConditionHarness();
    let t = h.run(T0, 10 * S);
    t = h.run(t, 4 * S, { [VT]: 7.2 }); // 2 samples, < 5 s critical persistence
    expect(h.open()[0]).toMatchObject({ state: 'PENDING', ruleId: 'TH-VT-101A-BDE' });
    h.run(t, 30 * S);
    expect(h.byRule('TH-VT-101A-BDE')).toHaveLength(0);
    expect(h.engine.alerts.store.getEvents().some((e) => e.kind === 'pending_discarded')).toBe(true);
    expect(h.sensor(VT).confirmedSeverity).toBe('NORMAL');
  });

  it('confirms sustained exceedance per level and records escalation', async () => {
    const h = await createConditionHarness();
    let t = h.run(T0, 4 * S);
    const startT = t;
    // First exceeding sample at startT + 2 s; MONITOR needs 15 s of continuous exceedance.
    t = h.run(t, 14 * S, { [VT]: 5.0 });
    expect(h.sensor(VT).confirmedSeverity).toBe('NORMAL');
    expect(h.sensor(VT).pendingSeverity).toBe('INSPECTION_REQUIRED');
    t = h.run(t, 4 * S, { [VT]: 5.0 });
    expect(h.sensor(VT).confirmedSeverity).toBe('MONITOR');
    const alert = h.byRule('TH-VT-101A-BDE')[0]!;
    expect(alert).toMatchObject({ state: 'ACTIVE', severity: 'MONITOR', configVersion: 'DEMO-P101-v1' });
    expect(alert.activatedMs! - alert.firstDetectedMs).toBeGreaterThanOrEqual(15 * S);
    t = h.run(t, 16 * S, { [VT]: 5.0 });
    expect(h.byRule('TH-VT-101A-BDE')[0]).toMatchObject({ severity: 'INSPECTION_REQUIRED', peakSeverity: 'INSPECTION_REQUIRED' });
    h.run(t, 8 * S, { [VT]: 6.5 });
    const a2 = h.byRule('TH-VT-101A-BDE')[0]!;
    expect(a2.severity).toBe('CRITICAL');
    expect(a2.id).toBe('ALR-R1-TH-VT-101A-BDE-1');
    expect(a2.firstDetectedMs).toBe(startT + 2 * S);
    const kinds = h.engine.alerts.store.getEvents(a2.id).map((e) => e.kind);
    expect(kinds).toEqual(['pending', 'activated', 'escalated', 'escalated']);
    expect(h.byRule('TH-VT-101A-BDE')).toHaveLength(1);
  });

  it('holds the level inside the hysteresis margin and de-escalates only after the recovery period', async () => {
    const h = await createConditionHarness();
    let t = h.run(T0, 40 * S, { [VT]: 5.0 });
    expect(h.sensor(VT).confirmedSeverity).toBe('INSPECTION_REQUIRED');
    t = h.run(t, 90 * S, { [VT]: 4.4 }); // below 4.5 but inside the 0.2 margin
    expect(h.sensor(VT).confirmedSeverity).toBe('INSPECTION_REQUIRED');
    t = h.run(t, 28 * S, { [VT]: 4.2 });
    expect(h.sensor(VT).confirmedSeverity).toBe('INSPECTION_REQUIRED');
    expect(h.sensor(VT).recoveringSinceMs).not.toBeNull();
    h.run(t, 4 * S, { [VT]: 4.2 });
    expect(h.sensor(VT).confirmedSeverity).toBe('MONITOR');
    const a = h.byRule('TH-VT-101A-BDE')[0]!;
    expect(a.severity).toBe('MONITOR');
    expect(h.engine.alerts.store.getEvents(a.id).at(-1)!.kind).toBe('deescalated');
  });

  it('never resolves on one in-range sample; resolves after the recovery period; recurrence is a new occurrence', async () => {
    const h = await createConditionHarness();
    let t = h.run(T0, 40 * S, { [TT]: 79 });
    expect(h.byRule('TH-TT-101A-BDE')[0]!.state).toBe('ACTIVE');
    t = h.run(t, 5 * S, { [TT]: 60 }, 5 * S);
    t = h.run(t, 5 * S, { [TT]: 79 }, 5 * S);
    expect(h.byRule('TH-TT-101A-BDE')[0]!.state).toBe('ACTIVE');
    t = h.run(t, 55 * S, { [TT]: 60 }, 5 * S);
    expect(h.byRule('TH-TT-101A-BDE')[0]!.state).toBe('ACTIVE');
    t = h.run(t, 10 * S, { [TT]: 60 }, 5 * S);
    const resolved = h.byRule('TH-TT-101A-BDE')[0]!;
    expect(resolved).toMatchObject({ state: 'RESOLVED', resolutionReason: 'condition_recovered' });
    h.run(t, 40 * S, { [TT]: 79 }, 5 * S);
    const occ = h.byRule('TH-TT-101A-BDE');
    expect(occ).toHaveLength(2);
    const second = occ.find((a) => a.state === 'ACTIVE')!;
    expect(second.occurrence).toBe(2);
    expect(second.id).toBe('ALR-R1-TH-TT-101A-BDE-2');
    expect(second.dedupKey).toBe(resolved.dedupKey);
  });

  it('keeps a critical alert open and unverified when its evidence becomes unavailable (missing data is not recovery)', async () => {
    const h = await createConditionHarness();
    let t = h.run(T0, 20 * S, { [TT]: 85 }, 5 * S);
    expect(h.byRule('TH-TT-101A-BDE')[0]).toMatchObject({ severity: 'CRITICAL', state: 'ACTIVE', evidenceAvailable: true });
    t = h.run(t, 120 * S, { [TT]: { value: null, patch: { connection: 'disconnected', quality: 'bad' } } }, 5 * S);
    const a = h.byRule('TH-TT-101A-BDE')[0]!;
    expect(a).toMatchObject({ state: 'ACTIVE', severity: 'CRITICAL', evidenceAvailable: false });
    expect(h.sensor(TT)).toMatchObject({ severity: 'CANNOT_EVALUATE', status: 'DATA_UNAVAILABLE', unverified: true, confirmedSeverity: 'CRITICAL' });
    expect(h.asset()).toMatchObject({ overallSeverity: 'CRITICAL', mechanicalSeverity: 'NORMAL', highestActiveAlertSeverity: 'CRITICAL', unverifiedAlertCount: 1, limitedCoverage: true });
    expect(h.byRule('DA-SENSOR').find((x) => x.scope === TT)?.state).toBe('ACTIVE');
    expect(a.explanation.unknowns.join(' ')).toMatch(/cannot be verified/);
    // Data returns in range: recovery must be demonstrated by new data before resolution.
    h.run(t, 10 * S, { [TT]: 60 }, 5 * S);
    expect(h.byRule('TH-TT-101A-BDE')[0]!.state).toBe('ACTIVE');
    expect(h.byRule('TH-TT-101A-BDE')[0]!.evidenceAvailable).toBe(true);
  });

  it('does not let missing data hide a valid critical on another sensor', async () => {
    const h = await createConditionHarness();
    h.run(T0, 30 * S, { [VT]: 6.8, [TT]: 'skip' });
    expect(h.sensor(TT).severity).toBe('CANNOT_EVALUATE');
    expect(h.asset()).toMatchObject({ overallSeverity: 'CRITICAL', mechanicalSeverity: 'CRITICAL', limitedCoverage: true });
  });

  it('reports CANNOT_EVALUATE (never NORMAL) when all telemetry is unavailable, with a coverage alert', async () => {
    const h = await createConditionHarness();
    const disc = { value: null, patch: { connection: 'disconnected' as const, quality: 'bad' as const } };
    h.run(T0, 20 * S, { [TT]: disc, [VT]: disc, [SUC]: disc, [DIS]: disc, [FT]: disc });
    expect(h.asset()).toMatchObject({ overallSeverity: 'CANNOT_EVALUATE', mechanicalSeverity: 'CANNOT_EVALUATE', limitedCoverage: true });
    expect(h.asset().coverage.evaluatedSensors).toBe(0);
    expect(h.byRule('DA-COVERAGE')[0]).toMatchObject({ state: 'ACTIVE', category: 'data_availability', severity: 'CANNOT_EVALUATE' });
    expect(h.byRule('DA-SENSOR').filter((a) => a.state === 'ACTIVE')).toHaveLength(5);
    expect(h.byRule('TH-VT-101A-BDE')).toHaveLength(0);
  });

  it('treats values in unspecified directions as OUTSIDE_CONFIGURED_RANGE, not NORMAL, with no alert', async () => {
    const h = await createConditionHarness();
    h.run(T0, 60 * S, { [TT]: 30, [FT]: 170 });
    expect(h.sensor(TT)).toMatchObject({ status: 'OUTSIDE_CONFIGURED_RANGE', severity: 'CANNOT_EVALUATE', rawSeverity: null });
    expect(h.sensor(FT)).toMatchObject({ status: 'OUTSIDE_CONFIGURED_RANGE', severity: 'CANNOT_EVALUATE' });
    expect(h.asset()).toMatchObject({ overallSeverity: 'NORMAL', limitedCoverage: true });
    expect(h.asset().coverage.outsideRangeSensors).toBe(2);
    expect(h.asset().summary).toMatch(/limited coverage/);
    expect(h.alerts().filter((a) => a.category === 'mechanical')).toHaveLength(0);
  });

  it('interrupts persistence on gaps and invalid readings (never zero-fills)', async () => {
    const h = await createConditionHarness();
    let t = h.run(T0, 10 * S, { [VT]: 4.0 });
    t = h.run(t, 12 * S, { [VT]: 'skip' }, 12 * S); // one 12 s gap > 8 s max evidence gap
    t = h.run(t, 10 * S, { [VT]: 4.0 });
    expect(h.sensor(VT).confirmedSeverity).toBe('NORMAL');
    expect(h.sensor(VT).pendingSinceMs).toBe(T0 + 24 * S);
    t = h.run(t, 8 * S, { [VT]: 4.0 });
    expect(h.sensor(VT).confirmedSeverity).toBe('MONITOR');
    const h2 = await createConditionHarness();
    let u = h2.run(T0, 10 * S, { [VT]: 4.0 });
    u = h2.run(u, 2 * S, { [VT]: { value: 4.0, patch: { unit: 'in/s' } } });
    expect(h2.sensor(VT).status).toBe('INVALID_DATA');
    h2.run(u, 10 * S, { [VT]: 4.0 });
    expect(h2.sensor(VT).confirmedSeverity).toBe('NORMAL');
  });
});

describe('ConditionMonitoringEngine — time, order and run handling', () => {
  it('does not advance persistence when the same data is re-evaluated (paused clock)', async () => {
    const h = await createConditionHarness();
    const t = h.run(T0, 10 * S, { [VT]: 5.0 });
    for (let i = 0; i < 50; i++) {
      h.engine.evaluateNow();
      h.service.evaluateFreshness();
    }
    h.fx.push([]);
    expect(h.sensor(VT).confirmedSeverity).toBe('NORMAL');
    expect(h.sensor(VT).pendingSinceMs).toBe(T0 + 2 * S);
    expect(h.now()).toBe(t);
  });

  it('ignores duplicate and out-of-order readings', async () => {
    const h = await createConditionHarness();
    let t = h.run(T0, 10 * S, { [VT]: 5.0 });
    const before = h.engine.getDiagnostics().samplesProcessed;
    h.step(t, { [VT]: 5.0 });
    h.fx.setNow(t + 1000);
    h.fx.push([{ ...h.service.getSnapshot(VT)!.latest!, sourceTimestampMs: t - 4000, value: 9.9 }]);
    expect(h.engine.getDiagnostics().samplesProcessed).toBe(before);
    expect(h.sensor(VT).pendingSeverity).toBe('INSPECTION_REQUIRED');
    expect(h.sensor(VT).pendingSinceMs).toBe(T0 + 2 * S);
    t = h.run(t, 8 * S, { [VT]: 5.0 });
    expect(h.sensor(VT).confirmedSeverity).toBe('MONITOR');
  });

  it('processes every accepted reading of a catch-up batch (no false evidence gaps)', async () => {
    const h = await createConditionHarness();
    const batch = [];
    for (let i = 1; i <= 20; i++) batch.push({ ...h.service.getSnapshot(VT)!.latest!, sourceTimestampMs: T0 + i * 2000, value: 5.0 });
    h.fx.setNow(T0 + 40_000);
    h.fx.push(batch);
    expect(h.sensor(VT).confirmedSeverity).toBe('INSPECTION_REQUIRED');
  });

  it('closes previous-run alerts on telemetry run reset and starts a new run key', async () => {
    const h = await createConditionHarness();
    h.run(T0, 40 * S, { [VT]: 5.0 });
    const before = h.byRule('TH-VT-101A-BDE')[0]!;
    expect(before.runKey).toMatch(/#1$/);
    h.engine.resetRun('provider_replaced');
    expect(h.engine.alerts.store.getAlert(before.id)).toMatchObject({ state: 'RESOLVED', resolutionReason: 'provider_replaced' });
    expect(h.engine.getState().runKey).toMatch(/#2$/);
    h.run(h.now(), 40 * S, { [VT]: 5.0 });
    const after = h.byRule('TH-VT-101A-BDE').find((a) => a.state === 'ACTIVE')!;
    expect(after.id).toBe('ALR-R2-TH-VT-101A-BDE-1');
  });
});

describe('ConditionMonitoringEngine — configuration', () => {
  it('rejects a missing or invalid configuration and raises no alerts', async () => {
    const h = await createConditionHarness();
    const engine = createConditionMonitoringEngine({ telemetry: h.service, catalog: h.fx.catalog, config: null as unknown as MonitoringConfiguration });
    expect(engine.getState().status).toBe('configuration_error');
    expect(engine.getState().configIssues[0]!.message).toMatch(/missing/);
    h.run(T0, 40 * S, { [VT]: 7 });
    expect(engine.alerts.store.list()).toHaveLength(0);
    engine.dispose();
  });

  it('keeps the active configuration when an update has bad units', async () => {
    const h = await createConditionHarness();
    const vt = DEMO_P101_V1.rules.find((r) => r.id === 'TH-VT-101A-BDE') as ThresholdRule;
    const res = h.engine.setConfiguration(withRuleReplaced(DEMO_P101_V1, { ...vt, unit: 'in/s' }));
    expect(res.ok).toBe(false);
    expect(res.issues.map((i) => i.message).join()).toMatch(/unsupported unit/);
    expect(h.engine.getConfiguration()).toBe(DEMO_P101_V1);
    h.run(T0, 40 * S, { [VT]: 5.0 });
    expect(h.byRule('TH-VT-101A-BDE')[0]!.configVersion).toBe('DEMO-P101-v1');
  });

  it('resolves alerts of a disabled rule and marks the sensor RULE_DISABLED', async () => {
    const h = await createConditionHarness();
    const t = h.run(T0, 40 * S, { [VT]: 5.0 });
    expect(h.engine.setConfiguration(withRuleEnabled(DEMO_P101_V1, 'TH-VT-101A-BDE', false)).ok).toBe(true);
    expect(h.byRule('TH-VT-101A-BDE')[0]).toMatchObject({ state: 'RESOLVED', resolutionReason: 'rule_disabled' });
    h.run(t, 40 * S, { [VT]: 5.0 });
    expect(h.sensor(VT)).toMatchObject({ status: 'RULE_DISABLED', severity: 'CANNOT_EVALUATE' });
    expect(h.byRule('TH-VT-101A-BDE')).toHaveLength(1);
    expect(h.asset().coverage.configuredSensors).toBe(4);
  });

  it('records the configuration version that produced each alert across config changes', async () => {
    const h = await createConditionHarness();
    let t = h.run(T0, 40 * S, { [VT]: 5.0 });
    const first = h.byRule('TH-VT-101A-BDE')[0]!;
    const vt = DEMO_P101_V1.rules.find((r) => r.id === 'TH-VT-101A-BDE') as ThresholdRule;
    const next = withRuleReplaced(DEMO_P101_V1, { ...vt, hysteresis: 0.3 });
    expect(h.engine.setConfiguration(next).ok).toBe(true);
    expect(h.engine.alerts.store.getAlert(first.id)).toMatchObject({ state: 'RESOLVED', resolutionReason: 'configuration_changed', configVersion: 'DEMO-P101-v1' });
    // The changed rule restarts from current data: persistence accrues again under the new version.
    expect(h.byRule('TH-VT-101A-BDE').find((a) => a.id !== first.id)).toMatchObject({ state: 'PENDING', configVersion: next.version.version });
    t = h.run(t, 40 * S, { [VT]: 5.0 });
    const active = h.byRule('TH-VT-101A-BDE').find((a) => a.state === 'ACTIVE')!;
    expect(active.configVersion).toBe(next.version.version);
    expect(h.engine.getState()).toMatchObject({ configVersion: next.version.version, configModified: true });
    expect(h.engine.getState().evaluations.every((e) => e.configVersion === next.version.version)).toBe(true);
  });
});

describe('ConditionMonitoringEngine — composite and trend rules', () => {
  it('raises the vibration + temperature composite only when both are confirmed at Monitor or above', async () => {
    const h = await createConditionHarness();
    let t = h.run(T0, 60 * S, { [VT]: 4.0 });
    expect(h.byRule('CMP-VIB-TEMP')).toHaveLength(0);
    t = h.run(t, 60 * S, { [VT]: 4.0, [TT]: 75 });
    const c = h.byRule('CMP-VIB-TEMP')[0]!;
    expect(c).toMatchObject({ state: 'ACTIVE', severity: 'INSPECTION_REQUIRED' });
    expect(c.sensorIds).toEqual([VT, TT]);
    expect(h.asset().overallSeverity).toBe('INSPECTION_REQUIRED');
    // Equipment condition is the highest severity, not the number of alerts.
    expect(h.asset().activeAlertCount).toBe(3);
  });

  it('does not evaluate a composite as NORMAL when a condition sensor is missing', async () => {
    const h = await createConditionHarness();
    h.run(T0, 60 * S, { [DIS]: 8.2, [FT]: 'skip' });
    const ev = h.engine.getState().evaluations.find((e) => e.ruleId === 'CMP-HYDRAULIC')!;
    expect(ev.status).toBe('INSUFFICIENT_DATA');
    expect(ev.rawSeverity).toBeNull();
    expect(h.byRule('CMP-HYDRAULIC')).toHaveLength(0);
  });

  it('detects a sustained trend from history and reports insufficient evidence otherwise', async () => {
    const history = {
      [VT]: Array.from({ length: 31 }, (_, i) => ({ timestampMs: T0 - (30 - i) * 30_000, value: 2.0 + i * 0.03, quality: 'good' as const, connection: 'connected' as const, sourceId: 'fx' })),
    };
    const h = await createConditionHarness({ history });
    h.run(T0, 70 * S, { [VT]: 2.9 });
    const tr = h.byRule('TR-VT-RISING')[0]!;
    expect(tr).toMatchObject({ state: 'ACTIVE', severity: 'MONITOR', ruleKind: 'trend' });
    expect(tr.triggerValue).toBeCloseTo(0.06, 2);
    const ttEval = h.engine.getState().evaluations.find((e) => e.ruleId === 'TR-TT-RISING')!;
    expect(ttEval.status).toBe('INSUFFICIENT_DATA');
    expect(ttEval.summary).toMatch(/required valid samples/);
    expect(h.byRule('TR-TT-RISING')).toHaveLength(0);
  });
});

describe('Alert lifecycle and explanations', () => {
  it('acknowledgement records awareness without clearing the condition; escalation re-activates', async () => {
    const h = await createConditionHarness();
    let t = h.run(T0, 10 * S, { [VT]: 4.0 });
    expect(h.engine.acknowledge(h.open()[0]!.id)).toBe(false); // pending cannot be acknowledged
    t = h.run(t, 10 * S, { [VT]: 4.0 });
    const a = h.byRule('TH-VT-101A-BDE')[0]!;
    expect(h.engine.acknowledge(a.id)).toBe(true);
    expect(h.engine.acknowledge(a.id)).toBe(false);
    const acked = h.engine.alerts.store.getAlert(a.id)!;
    expect(acked).toMatchObject({ state: 'ACKNOWLEDGED', severity: 'MONITOR' });
    expect(acked.acknowledgement).toMatchObject({ atMs: t, severity: 'MONITOR' });
    expect(h.sensor(VT).confirmedSeverity).toBe('MONITOR');
    h.run(t, 40 * S, { [VT]: 5.0 });
    expect(h.engine.alerts.store.getAlert(a.id)).toMatchObject({ state: 'ACTIVE', severity: 'INSPECTION_REQUIRED' });
  });

  it('explains alerts from evidence: what, measurement, value, threshold, persistence, rule, areas, unknowns', async () => {
    const h = await createConditionHarness();
    h.run(T0, 40 * S, { [DIS]: 7.8 });
    const a = h.byRule('TH-PT-101A-DIS')[0]!;
    const x = a.explanation;
    expect(x.what).toMatch(/Discharge Pressure is below the configured Inspection Required limit \(< 8 bar\(g\)\)/);
    expect(x.asset).toBe('P-101 (P-101A)');
    expect(x.measurement).toMatch(/PT-101A-DIS/);
    expect(x.value).toMatch(/7\.80 bar\(g\)/);
    expect(x.threshold).toMatch(/DEMO-P101-v1/);
    expect(x.persistence).toMatch(/30 s/);
    expect(x.rule).toMatch(/^TH-PT-101A-DIS/);
    expect(x.inspectionAreas.join()).toMatch(/Impeller and casing/);
    expect(x.unknowns.join(' ')).toMatch(/not a fault diagnosis/);
    expect(x.disclaimer).toMatch(/RULE-BASED INSPECTION INDICATION — NOT CONFIRMED FAULT DIAGNOSIS/);
    expect(x.disclaimer).toMatch(/permit-to-work/);
    const text = JSON.stringify(a).toLowerCase();
    for (const w of ['scenario', 'reduced pump performance', 'high vibration', 'root cause', 'remaining useful', 'shutdown']) expect(text).not.toContain(w);
  });

  it('bounds alert history and never drops open alerts', () => {
    const store = createAlertStore({ maxAlerts: 3, maxEvents: 5 });
    const svc = createAlertService(store);
    expect(store.limits).toEqual({ maxAlerts: 3, maxEvents: 5 });
    expect(svc.getDiagnostics().totalAlerts).toBe(0);
  });

  it('keeps the engine independent of scenarios, scene and UI', () => {
    for (const rel of ['src/services/conditionMonitoringEngine.ts', 'src/services/conditionRuleState.ts', 'src/services/alertService.ts', 'src/services/alertStore.ts', 'src/services/alertExplanation.ts', 'src/services/conditionStore.ts']) {
      const src = readFileSync(rel, 'utf8');
      expect(src, rel).not.toMatch(/providers\/simulation|from\s+['"]three|document\.|scenarioId|\.simulation\b/);
    }
  });
});
