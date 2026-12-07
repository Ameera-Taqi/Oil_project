/**
 * Monitoring rule and configuration models (Phase 5).
 *
 * A MonitoringConfiguration is a versioned, validated, data-only description of the rule set for
 * one asset. Every rule has a stable ID; every evaluation and alert records the configuration
 * version that produced it. Thresholds are expressed in the sensor's own unit with explicit
 * boundary inclusivity so the exact operators of the configured table are preserved.
 */

import type { TelemetryAvailability } from './telemetry';
import type { MechanicalSeverity, PotentialInspectionArea } from './condition';
import type { AlertCategory } from './alerts';

export interface ThresholdBound {
  readonly value: number;
  readonly inclusive: boolean;
}

/** One severity band: lower < value < upper with the configured inclusivity. Missing bound = unbounded. */
export interface ThresholdBand {
  readonly severity: MechanicalSeverity;
  readonly lower?: ThresholdBound;
  readonly upper?: ThresholdBound;
}

/** Duration a raw severity must hold continuously before it is confirmed (provider time, ms). */
export interface PersistencePolicy {
  readonly MONITOR: number;
  readonly INSPECTION_REQUIRED: number;
  readonly CRITICAL: number;
}

export type MonitoringRuleKind = 'threshold' | 'trend' | 'composite' | 'data_availability';

interface MonitoringRuleBase {
  readonly id: string;
  readonly kind: MonitoringRuleKind;
  readonly name: string;
  readonly description: string;
  readonly assetId: string;
  readonly enabled: boolean;
  readonly category: AlertCategory;
  readonly inspectionAreaIds: ReadonlyArray<string>;
  /** Continuous time back in the recovered state required before de-escalation / resolution (ms). */
  readonly recoveryMs: number;
}

export interface ThresholdRule extends MonitoringRuleBase {
  readonly kind: 'threshold';
  readonly category: 'mechanical';
  readonly sensorId: string;
  readonly unit: string;
  /**
   * Direction in which the configured abnormal bands lie. Values on the other side of the NORMAL band
   * are OUTSIDE_CONFIGURED_RANGE: they are neither normal nor abnormal for this rule.
   */
  readonly abnormalDirection: 'high' | 'low';
  readonly bands: ReadonlyArray<ThresholdBand>;
  /** De-escalation requires the value to clear the boundary by this much (sensor unit). */
  readonly hysteresis: number;
}

export interface TrendRule extends MonitoringRuleBase {
  readonly kind: 'trend';
  readonly category: 'mechanical';
  readonly sensorId: string;
  readonly unit: string;
  readonly direction: 'rising' | 'falling';
  readonly windowMs: number;
  /** Minimum sustained least-squares rate magnitude (unit / min). */
  readonly minRatePerMinute: number;
  readonly minValidSamples: number;
  /** Minimum fraction of expected history samples that must be valid. */
  readonly minCoverage: number;
  readonly severity: MechanicalSeverity;
  readonly persistenceMs: number;
}

export interface CompositeCondition {
  readonly sensorId: string;
  /** Confirmed threshold severity of this sensor must be at least this level. */
  readonly minSeverity: MechanicalSeverity;
}

export interface CompositeRule extends MonitoringRuleBase {
  readonly kind: 'composite';
  readonly category: 'mechanical';
  readonly conditions: ReadonlyArray<CompositeCondition>;
  /** Shown as context in explanations; not required for the rule to trigger. */
  readonly contextSensorIds: ReadonlyArray<string>;
  readonly severity: MechanicalSeverity;
  readonly persistenceMs: number;
}

export interface DataAvailabilityRule extends MonitoringRuleBase {
  readonly kind: 'data_availability';
  readonly category: 'data_availability';
  /** 'sensor': one alert scope per listed sensor. 'coverage': one asset-level alert. */
  readonly scope: 'sensor' | 'coverage';
  readonly sensorIds: ReadonlyArray<string>;
  readonly triggerAvailability: ReadonlyArray<TelemetryAvailability>;
  /** Coverage rules: number of unavailable sensors at or above which the rule triggers. */
  readonly minUnavailable: number;
  readonly persistenceMs: number;
}

export type MonitoringRule = ThresholdRule | TrendRule | CompositeRule | DataAvailabilityRule;

export interface MonitoringConfigurationVersion {
  readonly version: string;
  /** Version this configuration was derived from (local edits). */
  readonly baseVersion: string;
  readonly modified: boolean;
  readonly description: string;
  readonly approval: 'illustrative_not_engineering_approved' | 'engineering_approved';
}

export interface SensorEvidencePolicy {
  readonly sensorId: string;
  /** A larger gap between consecutive samples interrupts persistence and recovery timers (ms). */
  readonly maxEvidenceGapMs: number;
  /** Components associated with (but not measured by) this sensor. */
  readonly associatedComponentIds: ReadonlyArray<string>;
}

export interface MonitoringConfiguration {
  readonly id: string;
  readonly assetId: string;
  readonly version: MonitoringConfigurationVersion;
  readonly disclaimer: string;
  readonly persistence: PersistencePolicy;
  readonly sensors: ReadonlyArray<SensorEvidencePolicy>;
  readonly rules: ReadonlyArray<MonitoringRule>;
  readonly inspectionAreas: ReadonlyArray<PotentialInspectionArea>;
}

export interface MonitoringConfigIssue {
  readonly path: string;
  readonly message: string;
}
