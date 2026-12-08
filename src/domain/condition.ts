/**
 * Condition-monitoring domain (Phase 5): severities, evaluation status and the sensor / component /
 * asset condition models produced by the rule-based ConditionMonitoringEngine.
 *
 * Mechanical severity and data availability are deliberately separate axes:
 * - NORMAL means only that the configured rules found nothing abnormal in the evaluated data.
 * - CANNOT_EVALUATE means the configured rules could not be applied (no data, stale, invalid,
 *   outside the configured range). It is never treated as NORMAL.
 *
 * Pure TypeScript: no Three.js, DOM, simulation or UI dependencies.
 */

import type { TelemetryAvailability } from './telemetry';

export type MechanicalSeverity = 'NORMAL' | 'MONITOR' | 'INSPECTION_REQUIRED' | 'CRITICAL';
export type ConditionSeverity = MechanicalSeverity | 'CANNOT_EVALUATE';

export const MECHANICAL_SEVERITIES: ReadonlyArray<MechanicalSeverity> = ['NORMAL', 'MONITOR', 'INSPECTION_REQUIRED', 'CRITICAL'];
export const CONDITION_SEVERITIES: ReadonlyArray<ConditionSeverity> = [...MECHANICAL_SEVERITIES, 'CANNOT_EVALUATE'];

export const SEVERITY_LABEL: Readonly<Record<ConditionSeverity, string>> = {
  NORMAL: 'Normal',
  MONITOR: 'Monitor',
  INSPECTION_REQUIRED: 'Inspection Required',
  CRITICAL: 'Critical',
  CANNOT_EVALUATE: 'Cannot Evaluate',
};

export function severityRank(s: MechanicalSeverity): number {
  return MECHANICAL_SEVERITIES.indexOf(s);
}

export function maxSeverity(a: MechanicalSeverity, b: MechanicalSeverity): MechanicalSeverity {
  return severityRank(a) >= severityRank(b) ? a : b;
}

export function isAbnormal(s: ConditionSeverity | null | undefined): s is Exclude<MechanicalSeverity, 'NORMAL'> {
  return s === 'MONITOR' || s === 'INSPECTION_REQUIRED' || s === 'CRITICAL';
}

/** Why a rule produced (or could not produce) a result. */
export type EvaluationStatus =
  | 'EVALUATED'
  | 'OUTSIDE_CONFIGURED_RANGE'
  | 'INSUFFICIENT_DATA'
  | 'DATA_UNAVAILABLE'
  | 'INVALID_DATA'
  | 'RULE_DISABLED'
  | 'NO_RULE'
  | 'NOT_STARTED';

export const EVALUATION_STATUS_LABEL: Readonly<Record<EvaluationStatus, string>> = {
  EVALUATED: 'Evaluated',
  OUTSIDE_CONFIGURED_RANGE: 'Outside configured range — not evaluated',
  INSUFFICIENT_DATA: 'Insufficient evidence',
  DATA_UNAVAILABLE: 'Data unavailable',
  INVALID_DATA: 'Invalid data',
  RULE_DISABLED: 'Rule disabled',
  NO_RULE: 'No rule configured',
  NOT_STARTED: 'Not evaluated yet',
};

/** One measured value that contributed to (or was missing from) a rule evaluation. */
export interface RuleEvidence {
  readonly sensorId: string;
  readonly unit: string;
  readonly value: number | null;
  /** Source timestamp of the reading (provider time base). */
  readonly timestampMs: number | null;
  readonly availability: TelemetryAvailability;
  readonly sourceId: string | null;
  /** Severity band the value falls into, when classified. */
  readonly band: MechanicalSeverity | null;
  /** Human-readable limit, e.g. "> 4.5 mm/s RMS". */
  readonly thresholdText: string | null;
  /** Least-squares rate for trend rules (unit / min). */
  readonly ratePerMinute?: number | null;
  readonly windowMs?: number;
  readonly validSampleCount?: number;
}

/** Result of evaluating one rule for one scope at one provider time. */
export interface RuleEvaluation {
  readonly ruleId: string;
  readonly ruleKind: 'threshold' | 'trend' | 'composite' | 'data_availability';
  readonly assetId: string;
  /** Sensor ID for sensor-scoped rules, asset ID for asset-scoped rules. */
  readonly scope: string;
  readonly configVersion: string;
  readonly evaluatedAtMs: number;
  readonly status: EvaluationStatus;
  /** Instantaneous classification of the latest evidence (before persistence). */
  readonly rawSeverity: MechanicalSeverity | null;
  /** Severity after persistence and recovery rules. NORMAL when nothing is confirmed. */
  readonly confirmedSeverity: MechanicalSeverity;
  /** Data-availability rules: whether the unavailability condition is confirmed. */
  readonly dataConditionConfirmed: boolean;
  /** Severity an alert should carry now (null = no confirmed condition). CANNOT_EVALUATE for data rules. */
  readonly alertSeverity: ConditionSeverity | null;
  /** Severity currently accruing persistence above the confirmed level (null = nothing pending). */
  readonly pendingSeverity: ConditionSeverity | null;
  readonly pendingSinceMs: number | null;
  readonly pendingRequiredMs: number | null;
  /** De-escalation / recovery timer start (provider time). */
  readonly recoveringSinceMs: number | null;
  readonly recoveryRequiredMs: number | null;
  /** False when the evidence behind a confirmed condition is currently unavailable. */
  readonly evidenceAvailable: boolean;
  readonly evidence: ReadonlyArray<RuleEvidence>;
  readonly summary: string;
}

export interface SensorCondition {
  readonly sensorId: string;
  readonly assetId: string;
  readonly componentId: string;
  readonly unit: string;
  /** Displayed severity: confirmed threshold severity when evaluable, otherwise CANNOT_EVALUATE. */
  readonly severity: ConditionSeverity;
  readonly status: EvaluationStatus;
  readonly availability: TelemetryAvailability;
  readonly rawSeverity: MechanicalSeverity | null;
  readonly confirmedSeverity: MechanicalSeverity;
  readonly pendingSeverity: MechanicalSeverity | null;
  readonly pendingSinceMs: number | null;
  readonly pendingRequiredMs: number | null;
  readonly recoveringSinceMs: number | null;
  /** Previously confirmed abnormal condition whose evidence is currently unavailable. */
  readonly unverified: boolean;
  readonly value: number | null;
  readonly valueTimestampMs: number | null;
  readonly thresholdRuleId: string | null;
  readonly thresholdText: string | null;
  /** Highest confirmed trend-rule severity for this sensor (NORMAL when none). */
  readonly trendSeverity: MechanicalSeverity;
  readonly trendStatus: EvaluationStatus | null;
  readonly trendRatePerMinute: number | null;
  readonly evaluatedAtMs: number;
  readonly configVersion: string;
}

export type ComponentMonitoringRelation = 'directly_measured' | 'associated' | 'potential_inspection_area' | 'not_monitored';

export const COMPONENT_RELATION_LABEL: Readonly<Record<ComponentMonitoringRelation, string>> = {
  directly_measured: 'Directly measured',
  associated: 'Associated with a measurement',
  potential_inspection_area: 'Potential inspection area',
  not_monitored: 'Not monitored',
};

export interface ComponentCondition {
  readonly componentId: string;
  readonly relation: ComponentMonitoringRelation;
  /**
   * Directly measured: highest severity of its sensors (CANNOT_EVALUATE when none can be evaluated).
   * Associated: indicated severity of the associated measurements (not a measurement of the component).
   * Potential inspection area / not monitored: null — never reported as NORMAL.
   */
  readonly severity: ConditionSeverity | null;
  readonly sensorIds: ReadonlyArray<string>;
  readonly alertIds: ReadonlyArray<string>;
  readonly inspectionAreaIds: ReadonlyArray<string>;
  readonly note: string;
}

export interface MonitoringCoverage {
  readonly configuredSensors: number;
  readonly evaluatedSensors: number;
  readonly unavailableSensors: number;
  readonly outsideRangeSensors: number;
}

export interface AssetCondition {
  readonly assetId: string;
  /** Highest confirmed mechanical severity over currently evaluated sensors and rules; CANNOT_EVALUATE if none. */
  readonly mechanicalSeverity: ConditionSeverity;
  /**
   * Displayed equipment condition: CANNOT_EVALUATE when nothing can be evaluated, otherwise the higher
   * of the evaluated severity and any open mechanical alert (so unavailable data never hides an alert).
   */
  readonly overallSeverity: ConditionSeverity;
  /** Highest severity of any open (active / acknowledged) mechanical alert, including unverified ones. */
  readonly highestActiveAlertSeverity: MechanicalSeverity | null;
  readonly coverage: MonitoringCoverage;
  readonly limitedCoverage: boolean;
  readonly activeAlertCount: number;
  readonly unacknowledgedAlertCount: number;
  readonly pendingAlertCount: number;
  readonly unverifiedAlertCount: number;
  readonly dataAlertCount: number;
  readonly lastEvaluationMs: number;
  readonly configVersion: string;
  readonly configModified: boolean;
  readonly summary: string;
}

export type InspectionAreaCategory = 'vibration' | 'temperature' | 'hydraulic' | 'telemetry';

/**
 * A place where qualified personnel may choose to look. Guidance only: no checklist, procedure or
 * diagnosis is implied.
 */
export interface PotentialInspectionArea {
  readonly id: string;
  readonly category: InspectionAreaCategory;
  readonly label: string;
  readonly componentIds: ReadonlyArray<string>;
  readonly rationale: string;
}
