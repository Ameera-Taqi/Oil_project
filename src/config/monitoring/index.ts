/**
 * Monitoring configuration registry and local (session) edits.
 *
 * Local edits produce a new configuration object with a derived version identifier
 * ("DEMO-P101-v1+local.N") and `modified: true`, so every evaluation and alert records exactly
 * which configuration produced it. Restoring defaults returns the packaged version unchanged.
 */

import type { MonitoringConfiguration, MonitoringRule } from '../../domain/monitoringRules';
import { DEMO_P101_V1 } from './demoP101v1';

export { DEMO_P101_V1, DEMO_P101_V1_ID, ILLUSTRATIVE_LIMITS_DISCLAIMER } from './demoP101v1';
export { P101_INSPECTION_AREAS } from './inspectionAreas';
export { SUPPORTED_MONITORING_UNITS, isMonitoringConfiguration, validateMonitoringConfig, type MonitoringCatalogContext } from './validateMonitoringConfig';

export const DEFAULT_MONITORING_CONFIGURATIONS: Readonly<Record<string, MonitoringConfiguration>> = {
  'P-101': DEMO_P101_V1,
};

let localRevision = 0;

function derive(config: MonitoringConfiguration, rules: ReadonlyArray<MonitoringRule>, description: string): MonitoringConfiguration {
  localRevision++;
  return {
    ...config,
    version: {
      ...config.version,
      version: `${config.version.baseVersion}+local.${localRevision}`,
      modified: true,
      description,
    },
    rules,
  };
}

export function withRuleEnabled(config: MonitoringConfiguration, ruleId: string, enabled: boolean): MonitoringConfiguration {
  const rule = config.rules.find((r) => r.id === ruleId);
  if (!rule || rule.enabled === enabled) return config;
  const rules = config.rules.map((r) => (r.id === ruleId ? ({ ...r, enabled } as MonitoringRule) : r));
  return derive(config, rules, `${config.version.baseVersion} with local edit: ${ruleId} ${enabled ? 'enabled' : 'disabled'}`);
}

/** Replace one rule definition (e.g. edited thresholds). The caller must validate the result. */
export function withRuleReplaced(config: MonitoringConfiguration, rule: MonitoringRule): MonitoringConfiguration {
  if (!config.rules.some((r) => r.id === rule.id)) return config;
  const rules = config.rules.map((r) => (r.id === rule.id ? rule : r));
  return derive(config, rules, `${config.version.baseVersion} with local edit: ${rule.id} modified`);
}

export function defaultConfigurationFor(assetId: string): MonitoringConfiguration | null {
  return DEFAULT_MONITORING_CONFIGURATIONS[assetId] ?? null;
}
