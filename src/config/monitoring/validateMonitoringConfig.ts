/**
 * Validation of a MonitoringConfiguration against the asset catalog. A configuration with any
 * issue must not be activated; the engine keeps the previous valid configuration instead.
 */

import { MECHANICAL_SEVERITIES } from '../../domain/condition';
import type { MonitoringConfigIssue, MonitoringConfiguration, ThresholdRule } from '../../domain/monitoringRules';
import { checkBandChain, narrowestBandWidth } from '../../domain/thresholdBands';

export const SUPPORTED_MONITORING_UNITS: ReadonlyArray<string> = ['°C', 'mm/s RMS', 'bar(g)', 'm³/h'];

export interface MonitoringCatalogContext {
  readonly sensors: ReadonlyArray<{ readonly id: string; readonly unit: string; readonly assetId: string }>;
  readonly componentIds: ReadonlyArray<string>;
}

const isDuration = (v: unknown): boolean => typeof v === 'number' && Number.isFinite(v) && v >= 0;

export function validateMonitoringConfig(config: MonitoringConfiguration | null | undefined, ctx: MonitoringCatalogContext): MonitoringConfigIssue[] {
  const issues: MonitoringConfigIssue[] = [];
  const push = (path: string, message: string) => issues.push({ path, message });
  if (!config) return [{ path: '', message: 'monitoring configuration is missing' }];

  if (!config.version?.version?.trim()) push('version.version', 'version identifier is required');
  if (!config.disclaimer?.trim()) push('disclaimer', 'disclaimer is required');

  const sensorById = new Map(ctx.sensors.map((s) => [s.id, s]));
  const componentIds = new Set(ctx.componentIds);

  for (const lvl of ['MONITOR', 'INSPECTION_REQUIRED', 'CRITICAL'] as const) {
    if (!isDuration(config.persistence?.[lvl])) push(`persistence.${lvl}`, 'must be a non-negative duration');
  }

  const sensorPolicyIds = new Set<string>();
  config.sensors.forEach((s, i) => {
    const p = `sensors[${i}](${s.sensorId})`;
    if (sensorPolicyIds.has(s.sensorId)) push(p, 'duplicate sensor policy');
    sensorPolicyIds.add(s.sensorId);
    if (!sensorById.has(s.sensorId)) push(p, 'unknown sensor reference');
    if (!(isDuration(s.maxEvidenceGapMs) && s.maxEvidenceGapMs > 0)) push(`${p}.maxEvidenceGapMs`, 'must be a positive duration');
    for (const c of s.associatedComponentIds) if (!componentIds.has(c)) push(`${p}.associatedComponentIds`, `unknown component ${c}`);
  });

  const areaIds = new Set<string>();
  config.inspectionAreas.forEach((a, i) => {
    const p = `inspectionAreas[${i}](${a.id})`;
    if (areaIds.has(a.id)) push(p, 'duplicate inspection area ID');
    areaIds.add(a.id);
    for (const c of a.componentIds) if (!componentIds.has(c)) push(`${p}.componentIds`, `unknown component ${c}`);
  });

  const ruleIds = new Set<string>();
  const thresholdBySensor = new Map<string, ThresholdRule>();
  for (const r of config.rules) if (r.kind === 'threshold') thresholdBySensor.set(r.sensorId, r);

  const checkSensor = (p: string, sensorId: string, unit?: string) => {
    const s = sensorById.get(sensorId);
    if (!s) {
      push(p, `unknown sensor reference ${sensorId}`);
      return;
    }
    if (s.assetId !== config.assetId) push(p, `sensor ${sensorId} does not belong to ${config.assetId}`);
    if (unit !== undefined) {
      if (!SUPPORTED_MONITORING_UNITS.includes(unit)) push(p, `unsupported unit "${unit}"`);
      else if (unit !== s.unit) push(p, `unit "${unit}" does not match sensor unit "${s.unit}"`);
    }
  };

  const thresholdSensors = new Set<string>();
  config.rules.forEach((r, i) => {
    const p = `rules[${i}](${r.id})`;
    if (!r.id?.trim()) push(p, 'rule ID is required');
    if (ruleIds.has(r.id)) push(p, 'duplicate rule ID');
    ruleIds.add(r.id);
    if (r.assetId !== config.assetId) push(p, `rule asset ${r.assetId} does not match configuration asset ${config.assetId}`);
    if (!isDuration(r.recoveryMs)) push(`${p}.recoveryMs`, 'must be a non-negative duration');
    for (const a of r.inspectionAreaIds) if (!areaIds.has(a)) push(`${p}.inspectionAreaIds`, `unknown inspection area ${a}`);

    switch (r.kind) {
      case 'threshold': {
        checkSensor(p, r.sensorId, r.unit);
        if (thresholdSensors.has(r.sensorId)) push(p, `contradictory configuration: more than one threshold rule for ${r.sensorId}`);
        thresholdSensors.add(r.sensorId);
        for (const issue of checkBandChain(r)) push(`${p}.bands${issue.index >= 0 ? `[${issue.index}]` : ''}`, issue.message);
        if (!(typeof r.hysteresis === 'number' && Number.isFinite(r.hysteresis) && r.hysteresis >= 0)) {
          push(`${p}.hysteresis`, 'must be a non-negative number');
        } else if (r.hysteresis >= narrowestBandWidth(r.bands)) {
          push(`${p}.hysteresis`, 'must be smaller than the narrowest band');
        }
        break;
      }
      case 'trend': {
        checkSensor(p, r.sensorId, r.unit);
        if (!(isDuration(r.windowMs) && r.windowMs > 0)) push(`${p}.windowMs`, 'must be a positive duration');
        if (!(Number.isFinite(r.minRatePerMinute) && r.minRatePerMinute > 0)) push(`${p}.minRatePerMinute`, 'must be > 0');
        if (!(Number.isInteger(r.minValidSamples) && r.minValidSamples >= 3)) push(`${p}.minValidSamples`, 'must be an integer ≥ 3');
        if (!(r.minCoverage > 0 && r.minCoverage <= 1)) push(`${p}.minCoverage`, 'must be in (0, 1]');
        if (!isDuration(r.persistenceMs)) push(`${p}.persistenceMs`, 'must be a non-negative duration');
        if (r.severity === 'NORMAL') push(`${p}.severity`, 'contradictory: a trend rule cannot raise NORMAL');
        break;
      }
      case 'composite': {
        if (r.conditions.length < 2) push(`${p}.conditions`, 'composite rules need at least two conditions');
        const seen = new Set<string>();
        for (const c of r.conditions) {
          checkSensor(`${p}.conditions`, c.sensorId);
          if (seen.has(c.sensorId)) push(`${p}.conditions`, `duplicate condition sensor ${c.sensorId}`);
          seen.add(c.sensorId);
          if (!thresholdBySensor.has(c.sensorId)) push(`${p}.conditions`, `no threshold rule for ${c.sensorId}`);
          if (!MECHANICAL_SEVERITIES.includes(c.minSeverity) || c.minSeverity === 'NORMAL') {
            push(`${p}.conditions`, `contradictory minimum severity ${String(c.minSeverity)} for ${c.sensorId}`);
          }
        }
        for (const s of r.contextSensorIds) {
          checkSensor(`${p}.contextSensorIds`, s);
          if (seen.has(s)) push(`${p}.contextSensorIds`, `${s} is both a condition and context`);
        }
        if (r.severity === 'NORMAL') push(`${p}.severity`, 'contradictory: a composite rule cannot raise NORMAL');
        if (!isDuration(r.persistenceMs)) push(`${p}.persistenceMs`, 'must be a non-negative duration');
        break;
      }
      case 'data_availability': {
        if (r.sensorIds.length === 0) push(`${p}.sensorIds`, 'at least one sensor is required');
        for (const s of r.sensorIds) checkSensor(`${p}.sensorIds`, s);
        if (r.triggerAvailability.length === 0 || r.triggerAvailability.includes('available')) {
          push(`${p}.triggerAvailability`, 'must list unavailable states only');
        }
        if (r.scope === 'coverage' && !(Number.isInteger(r.minUnavailable) && r.minUnavailable >= 1 && r.minUnavailable <= r.sensorIds.length)) {
          push(`${p}.minUnavailable`, 'must be between 1 and the number of sensors');
        }
        if (!isDuration(r.persistenceMs)) push(`${p}.persistenceMs`, 'must be a non-negative duration');
        break;
      }
      default:
        push(p, `unsupported rule kind ${(r as { kind: string }).kind}`);
    }
  });
  return issues;
}

/** Minimal shape check for unknown input (e.g. a configuration loaded from storage). */
export function isMonitoringConfiguration(v: unknown): v is MonitoringConfiguration {
  const c = v as MonitoringConfiguration | null;
  return Boolean(c && typeof c === 'object' && typeof c.assetId === 'string' && c.version && Array.isArray(c.rules) && Array.isArray(c.sensors) && Array.isArray(c.inspectionAreas) && c.persistence);
}