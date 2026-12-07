import { describe, expect, it } from 'vitest';
import { DEMO_P101_V1, validateMonitoringConfig, withRuleEnabled, withRuleReplaced } from '../src/config/monitoring';
import type { MonitoringConfiguration, ThresholdRule } from '../src/domain/monitoringRules';
import { bandText, checkBandChain, classifyValue, classifyWithHysteresis, entryLimitText } from '../src/domain/thresholdBands';
import { createStaticAssetCatalogProvider } from '../src/providers/catalog/p101';

const catalog = createStaticAssetCatalogProvider();
const ctx = {
  sensors: catalog.getSensorsForAsset('P-101'),
  componentIds: catalog.getComponentsForAsset('P-101').map((c) => c.id),
};
const rule = (id: string) => DEMO_P101_V1.rules.find((r) => r.id === id) as ThresholdRule;
const cls = (id: string, v: number) => classifyValue(v, rule(id).bands);

describe('DEMO-P101-v1 threshold bands (exact boundary operators)', () => {
  it('TT-101A-BDE: [45,72] normal, (72,77] monitor, (77,83) inspection, ≥83 critical', () => {
    const id = 'TH-TT-101A-BDE';
    expect(cls(id, 45)).toBe('NORMAL');
    expect(cls(id, 72)).toBe('NORMAL');
    expect(cls(id, 72.001)).toBe('MONITOR');
    expect(cls(id, 77)).toBe('MONITOR');
    expect(cls(id, 77.001)).toBe('INSPECTION_REQUIRED');
    expect(cls(id, 82.999)).toBe('INSPECTION_REQUIRED');
    expect(cls(id, 83)).toBe('CRITICAL');
    expect(cls(id, 140)).toBe('CRITICAL');
    expect(cls(id, 44.99)).toBeNull();
  });

  it('VT-101A-BDE: [0.8,3.5] normal, (3.5,4.5] monitor, (4.5,6.0] inspection, >6.0 critical', () => {
    const id = 'TH-VT-101A-BDE';
    expect(cls(id, 0.8)).toBe('NORMAL');
    expect(cls(id, 3.5)).toBe('NORMAL');
    expect(cls(id, 3.501)).toBe('MONITOR');
    expect(cls(id, 4.5)).toBe('MONITOR');
    expect(cls(id, 4.501)).toBe('INSPECTION_REQUIRED');
    expect(cls(id, 6.0)).toBe('INSPECTION_REQUIRED');
    expect(cls(id, 6.001)).toBe('CRITICAL');
    expect(cls(id, 0.79)).toBeNull();
    expect(cls(id, 0)).toBeNull();
  });

  it('PT-101A-SUC: [1.8,3.2] normal, [1.6,1.8) monitor, [1.3,1.6) inspection, <1.3 critical', () => {
    const id = 'TH-PT-101A-SUC';
    expect(cls(id, 3.2)).toBe('NORMAL');
    expect(cls(id, 1.8)).toBe('NORMAL');
    expect(cls(id, 1.799)).toBe('MONITOR');
    expect(cls(id, 1.6)).toBe('MONITOR');
    expect(cls(id, 1.599)).toBe('INSPECTION_REQUIRED');
    expect(cls(id, 1.3)).toBe('INSPECTION_REQUIRED');
    expect(cls(id, 1.299)).toBe('CRITICAL');
    expect(cls(id, 3.201)).toBeNull();
  });

  it('PT-101A-DIS: [8.5,11.2] normal, [8.0,8.5) monitor, [7.5,8.0) inspection, <7.5 critical', () => {
    const id = 'TH-PT-101A-DIS';
    expect(cls(id, 11.2)).toBe('NORMAL');
    expect(cls(id, 8.5)).toBe('NORMAL');
    expect(cls(id, 8.499)).toBe('MONITOR');
    expect(cls(id, 8.0)).toBe('MONITOR');
    expect(cls(id, 7.999)).toBe('INSPECTION_REQUIRED');
    expect(cls(id, 7.5)).toBe('INSPECTION_REQUIRED');
    expect(cls(id, 7.499)).toBe('CRITICAL');
    expect(cls(id, 11.3)).toBeNull();
  });

  it('FT-101A-DIS: [110,145] normal, [100,110) monitor, [85,100) inspection, <85 critical', () => {
    const id = 'TH-FT-101A-DIS';
    expect(cls(id, 145)).toBe('NORMAL');
    expect(cls(id, 110)).toBe('NORMAL');
    expect(cls(id, 109.99)).toBe('MONITOR');
    expect(cls(id, 100)).toBe('MONITOR');
    expect(cls(id, 99.99)).toBe('INSPECTION_REQUIRED');
    expect(cls(id, 85)).toBe('INSPECTION_REQUIRED');
    expect(cls(id, 84.99)).toBe('CRITICAL');
    expect(cls(id, 150)).toBeNull();
  });

  it('never classifies unspecified directions or non-finite values as NORMAL', () => {
    expect(cls('TH-TT-101A-BDE', 20)).toBeNull();
    expect(cls('TH-FT-101A-DIS', 200)).toBeNull();
    expect(cls('TH-PT-101A-DIS', 15)).toBeNull();
    expect(cls('TH-VT-101A-BDE', Number.NaN)).toBeNull();
  });

  it('formats limits with the configured operators', () => {
    expect(entryLimitText(rule('TH-VT-101A-BDE'), 'INSPECTION_REQUIRED')).toBe('> 4.5 mm/s RMS');
    expect(entryLimitText(rule('TH-TT-101A-BDE'), 'CRITICAL')).toBe('≥ 83 °C');
    expect(entryLimitText(rule('TH-PT-101A-DIS'), 'CRITICAL')).toBe('< 7.5 bar(g)');
    expect(entryLimitText(rule('TH-FT-101A-DIS'), 'MONITOR')).toBe('< 110 m³/h');
    expect(bandText(rule('TH-TT-101A-BDE').bands[2]!, '°C')).toBe('(77, 83) °C');
    expect(bandText(rule('TH-PT-101A-SUC').bands[1]!, 'bar(g)')).toBe('[1.6, 1.8) bar(g)');
  });

  it('applies unit-specific hysteresis only towards the abnormal side', () => {
    const vt = rule('TH-VT-101A-BDE');
    // De-escalation from a band needs the value to clear its boundary by the 0.2 mm/s margin.
    expect(classifyWithHysteresis(4.4, vt)).toBe('INSPECTION_REQUIRED');
    expect(classifyWithHysteresis(4.29, vt)).toBe('MONITOR');
    expect(classifyWithHysteresis(3.35, vt)).toBe('MONITOR');
    expect(classifyWithHysteresis(3.29, vt)).toBe('NORMAL');
    expect(classifyWithHysteresis(5.0, vt)).toBe('INSPECTION_REQUIRED');
    const dis = rule('TH-PT-101A-DIS');
    expect(classifyWithHysteresis(8.55, dis)).toBe('MONITOR');
    expect(classifyWithHysteresis(8.61, dis)).toBe('NORMAL');
    expect(classifyWithHysteresis(11.15, dis)).toBe('NORMAL');
  });
});

describe('monitoring configuration validation', () => {
  it('accepts the packaged DEMO-P101-v1 configuration', () => {
    expect(validateMonitoringConfig(DEMO_P101_V1, ctx)).toEqual([]);
    expect(DEMO_P101_V1.version.version).toBe('DEMO-P101-v1');
    expect(DEMO_P101_V1.disclaimer).toBe('Illustrative Monitoring Limits — Not Engineering Approved');
    expect(DEMO_P101_V1.persistence).toEqual({ MONITOR: 15_000, INSPECTION_REQUIRED: 30_000, CRITICAL: 5_000 });
  });

  const mutateRule = (id: string, patch: Partial<ThresholdRule>): MonitoringConfiguration => ({
    ...DEMO_P101_V1,
    rules: DEMO_P101_V1.rules.map((r) => (r.id === id ? ({ ...r, ...patch } as ThresholdRule) : r)),
  });
  const messages = (c: MonitoringConfiguration | null) => validateMonitoringConfig(c, ctx).map((i) => `${i.path}: ${i.message}`).join('\n');

  it('rejects a missing configuration', () => {
    expect(messages(null)).toMatch(/missing/);
  });

  it('detects gaps, overlaps and contradictory bands', () => {
    const base = rule('TH-TT-101A-BDE').bands;
    expect(messages(mutateRule('TH-TT-101A-BDE', { bands: [base[0]!, { ...base[1]!, lower: { value: 73, inclusive: false } }, base[2]!, base[3]!] }))).toMatch(/gap between NORMAL and MONITOR/);
    expect(messages(mutateRule('TH-TT-101A-BDE', { bands: [base[0]!, { ...base[1]!, lower: { value: 71, inclusive: false } }, base[2]!, base[3]!] }))).toMatch(/overlap between NORMAL and MONITOR/);
    expect(messages(mutateRule('TH-TT-101A-BDE', { bands: [base[0]!, { ...base[1]!, lower: { value: 72, inclusive: true } }, base[2]!, base[3]!] }))).toMatch(/overlap at 72/);
    expect(messages(mutateRule('TH-TT-101A-BDE', { bands: [base[0]!, base[1]!, { severity: 'INSPECTION_REQUIRED', lower: { value: 77, inclusive: false }, upper: { value: 76, inclusive: false } }, base[3]!] }))).toMatch(/contradictory band/);
    expect(messages(mutateRule('TH-TT-101A-BDE', { bands: [{ severity: 'NORMAL', upper: { value: 72, inclusive: true } }, base[1]!, base[2]!, base[3]!] }))).toMatch(/bounded on the non-abnormal side/);
  });

  it('detects unsupported units, unit mismatches and invalid sensor references', () => {
    expect(messages(mutateRule('TH-TT-101A-BDE', { unit: '°F' }))).toMatch(/unsupported unit "°F"/);
    expect(messages(mutateRule('TH-TT-101A-BDE', { unit: 'bar(g)' }))).toMatch(/does not match sensor unit/);
    expect(messages(mutateRule('TH-TT-101A-BDE', { sensorId: 'TT-999' }))).toMatch(/unknown sensor reference TT-999/);
  });

  it('detects duplicate IDs, negative durations, bad hysteresis and unknown inspection areas', () => {
    const dup: MonitoringConfiguration = { ...DEMO_P101_V1, rules: [...DEMO_P101_V1.rules, DEMO_P101_V1.rules[0]!] };
    expect(messages(dup)).toMatch(/duplicate rule ID/);
    expect(messages(mutateRule('TH-VT-101A-BDE', { recoveryMs: -1 }))).toMatch(/recoveryMs: must be a non-negative duration/);
    expect(messages({ ...DEMO_P101_V1, persistence: { ...DEMO_P101_V1.persistence, CRITICAL: -5 } })).toMatch(/persistence.CRITICAL/);
    expect(messages(mutateRule('TH-VT-101A-BDE', { hysteresis: 5 }))).toMatch(/narrowest band/);
    expect(messages(mutateRule('TH-VT-101A-BDE', { inspectionAreaIds: ['IA-NOPE'] }))).toMatch(/unknown inspection area IA-NOPE/);
    const dupArea: MonitoringConfiguration = { ...DEMO_P101_V1, inspectionAreas: [...DEMO_P101_V1.inspectionAreas, DEMO_P101_V1.inspectionAreas[0]!] };
    expect(messages(dupArea)).toMatch(/duplicate inspection area ID/);
  });

  it('detects contradictory rule combinations', () => {
    const twoThresholds: MonitoringConfiguration = {
      ...DEMO_P101_V1,
      rules: [...DEMO_P101_V1.rules, { ...rule('TH-TT-101A-BDE'), id: 'TH-TT-DUP' }],
    };
    expect(messages(twoThresholds)).toMatch(/more than one threshold rule/);
    const badComposite: MonitoringConfiguration = {
      ...DEMO_P101_V1,
      rules: DEMO_P101_V1.rules.map((r) =>
        r.id === 'CMP-HYDRAULIC' && r.kind === 'composite' ? { ...r, conditions: [{ sensorId: 'PT-101A-DIS', minSeverity: 'NORMAL' as const }, r.conditions[1]!] } : r
      ),
    };
    expect(messages(badComposite)).toMatch(/contradictory minimum severity NORMAL/);
  });

  it('checks band chains independently of the catalog', () => {
    expect(checkBandChain(rule('TH-FT-101A-DIS'))).toEqual([]);
    expect(checkBandChain({ abnormalDirection: 'low', bands: [] })[0]!.message).toMatch(/no bands/);
  });

  it('versions local edits and keeps them valid', () => {
    const edited = withRuleEnabled(DEMO_P101_V1, 'TR-VT-RISING', false);
    expect(edited.version.modified).toBe(true);
    expect(edited.version.version).toMatch(/^DEMO-P101-v1\+local\.\d+$/);
    expect(edited.rules.find((r) => r.id === 'TR-VT-RISING')!.enabled).toBe(false);
    expect(DEMO_P101_V1.rules.find((r) => r.id === 'TR-VT-RISING')!.enabled).toBe(true);
    expect(validateMonitoringConfig(edited, ctx)).toEqual([]);
    expect(withRuleEnabled(DEMO_P101_V1, 'TR-VT-RISING', true)).toBe(DEMO_P101_V1);
    const replaced = withRuleReplaced(DEMO_P101_V1, { ...rule('TH-VT-101A-BDE'), hysteresis: 0.3 });
    expect(replaced.version.modified).toBe(true);
    expect((replaced.rules.find((r) => r.id === 'TH-VT-101A-BDE') as ThresholdRule).hysteresis).toBe(0.3);
  });

  it('keeps the monitoring domain free of Three.js, DOM and simulation dependencies', async () => {
    const { readFileSync } = await import('node:fs');
    for (const rel of ['src/domain/condition.ts', 'src/domain/alerts.ts', 'src/domain/monitoringRules.ts', 'src/domain/thresholdBands.ts', 'src/config/monitoring/demoP101v1.ts', 'src/config/monitoring/validateMonitoringConfig.ts']) {
      const src = readFileSync(rel, 'utf8');
      expect(src, rel).not.toMatch(/from\s+['"]three|document\.|window\.|providers\/simulation/);
    }
  });
});
