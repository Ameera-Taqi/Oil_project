/**
 * Alert domain (Phase 5): rule-based inspection indications with an explicit lifecycle.
 *
 * Lifecycle: PENDING (persistence accruing) → ACTIVE → ACKNOWLEDGED → RESOLVED.
 * - Acknowledging records awareness only; it never clears or changes the underlying condition.
 * - Escalation of an acknowledged alert returns it to ACTIVE (it must be acknowledged again).
 * - Resolution happens only when the rule confirms recovery (or the rule / run / config ends);
 *   missing data is never treated as recovery.
 * - Deduplication key: asset + rule + scope. A new occurrence is created only after resolution.
 */

import type { ConditionSeverity, MechanicalSeverity, RuleEvidence } from './condition';
import type { MonitoringRuleKind } from './monitoringRules';

export type AlertCategory = 'mechanical' | 'data_availability';

export type AlertLifecycleState = 'PENDING' | 'ACTIVE' | 'ACKNOWLEDGED' | 'RESOLVED';

export type AlertResolutionReason =
  | 'condition_recovered'
  | 'data_restored'
  | 'rule_disabled'
  | 'configuration_changed'
  | 'telemetry_run_reset'
  | 'provider_replaced';

export const RESOLUTION_REASON_LABEL: Readonly<Record<AlertResolutionReason, string>> = {
  condition_recovered: 'Condition returned within configured limits for the recovery period',
  data_restored: 'Telemetry availability restored for the recovery period',
  rule_disabled: 'Rule disabled in the monitoring configuration',
  configuration_changed: 'Rule definition changed in the monitoring configuration',
  telemetry_run_reset: 'Telemetry run reset (history invalidated)',
  provider_replaced: 'Telemetry provider replaced',
};

export type AlertEventKind =
  | 'pending'
  | 'pending_discarded'
  | 'activated'
  | 'escalated'
  | 'deescalated'
  | 'acknowledged'
  | 'evidence_unavailable'
  | 'evidence_restored'
  | 'resolved';

export interface AlertEvent {
  readonly id: string;
  readonly alertId: string;
  readonly kind: AlertEventKind;
  /** Provider time (simulated time for the simulation provider). */
  readonly atMs: number;
  readonly severity: ConditionSeverity;
  readonly message: string;
  readonly configVersion: string;
  readonly runKey: string;
}

export interface AlertAcknowledgement {
  /** Provider time of acknowledgement. */
  readonly atMs: number;
  /** Wall-clock ISO timestamp, informational. */
  readonly wallIso: string;
  readonly by: string;
  /** Severity at the time of acknowledgement. */
  readonly severity: ConditionSeverity;
}

export interface AlertExplanation {
  readonly what: string;
  readonly asset: string;
  readonly measurement: string;
  readonly value: string;
  readonly threshold: string;
  readonly persistence: string;
  readonly rule: string;
  readonly evidence: ReadonlyArray<string>;
  readonly inspectionAreas: ReadonlyArray<string>;
  readonly unknowns: ReadonlyArray<string>;
  readonly disclaimer: string;
}

export interface AlertDataSource {
  readonly providerId: string;
  readonly kind: string;
  readonly isSimulated: boolean;
}

export interface Alert {
  readonly id: string;
  readonly dedupKey: string;
  readonly occurrence: number;
  readonly runKey: string;
  readonly assetId: string;
  readonly ruleId: string;
  readonly ruleName: string;
  readonly ruleKind: MonitoringRuleKind;
  readonly category: AlertCategory;
  readonly scope: string;
  readonly sensorIds: ReadonlyArray<string>;
  readonly componentIds: ReadonlyArray<string>;
  readonly inspectionAreaIds: ReadonlyArray<string>;
  /** Current severity (CANNOT_EVALUATE for data-availability alerts). */
  readonly severity: ConditionSeverity;
  readonly peakSeverity: ConditionSeverity;
  /** Pending escalation above the current severity, if accruing. */
  readonly pendingSeverity: MechanicalSeverity | null;
  readonly pendingSinceMs: number | null;
  readonly pendingRequiredMs: number | null;
  readonly state: AlertLifecycleState;
  readonly title: string;
  readonly triggerValue: number | null;
  readonly triggerUnit: string | null;
  readonly thresholdText: string | null;
  readonly persistenceMs: number;
  readonly recoveryMs: number;
  /** Provider time when the condition was first detected (persistence start). */
  readonly firstDetectedMs: number;
  readonly activatedMs: number | null;
  readonly lastUpdatedMs: number;
  readonly acknowledgement: AlertAcknowledgement | null;
  readonly resolvedMs: number | null;
  readonly resolutionReason: AlertResolutionReason | null;
  /** False while the evidence behind the confirmed condition is unavailable (alert shown as unverified). */
  readonly evidenceAvailable: boolean;
  readonly recoveringSinceMs: number | null;
  readonly triggerEvidence: ReadonlyArray<RuleEvidence>;
  readonly latestEvidence: ReadonlyArray<RuleEvidence>;
  readonly explanation: AlertExplanation;
  readonly configVersion: string;
  readonly dataSource: AlertDataSource;
  readonly eventIds: ReadonlyArray<string>;
}

export interface AlertFilter {
  readonly severities?: ReadonlyArray<ConditionSeverity>;
  readonly states?: ReadonlyArray<AlertLifecycleState>;
  readonly categories?: ReadonlyArray<AlertCategory>;
  readonly assetId?: string;
  readonly runKey?: string;
}

export type AlertSortKey = 'severity' | 'time' | 'state';

export const RULE_BASED_INDICATION_NOTICE = 'RULE-BASED INSPECTION INDICATION — NOT CONFIRMED FAULT DIAGNOSIS';
export const ILLUSTRATIVE_LIMITS_NOTICE = 'ILLUSTRATIVE MONITORING LIMITS — NOT ENGINEERING APPROVED';
export const PHYSICAL_INSPECTION_NOTICE =
  'Does not replace physical inspection, approved procedures, permit-to-work, isolation, lockout/tagout, site safety requirements or qualified engineering judgement.';
