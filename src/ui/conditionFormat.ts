/**
 * Shared condition / alert presentation vocabulary for desktop, spatial markers and VR.
 *
 * Mechanical severity uses colour + label + icon together (never colour alone). Availability
 * styling stays in telemetryFormat and remains deliberately neutral — the two axes are separate.
 */

import type { Alert, AlertCategory, AlertLifecycleState } from '../domain/alerts';
import { ILLUSTRATIVE_LIMITS_NOTICE, RULE_BASED_INDICATION_NOTICE } from '../domain/alerts';
import type { ComponentMonitoringRelation, ConditionSeverity, EvaluationStatus } from '../domain/condition';
import { COMPONENT_RELATION_LABEL, EVALUATION_STATUS_LABEL, SEVERITY_LABEL } from '../domain/condition';

export { ILLUSTRATIVE_LIMITS_NOTICE, RULE_BASED_INDICATION_NOTICE, SEVERITY_LABEL, EVALUATION_STATUS_LABEL, COMPONENT_RELATION_LABEL };

export interface SeverityStyle {
  readonly color: string;
  readonly fill: string;
  readonly border: string;
  readonly icon: string;
  readonly label: string;
}

export const SEVERITY_STYLE: Readonly<Record<ConditionSeverity, SeverityStyle>> = {
  NORMAL: { color: '#34d399', fill: 'rgba(52,211,153,0.14)', border: 'rgba(52,211,153,0.55)', icon: '✓', label: SEVERITY_LABEL.NORMAL },
  MONITOR: { color: '#fbbf24', fill: 'rgba(251,191,36,0.16)', border: 'rgba(251,191,36,0.55)', icon: '◆', label: SEVERITY_LABEL.MONITOR },
  INSPECTION_REQUIRED: { color: '#fb923c', fill: 'rgba(251,146,60,0.16)', border: 'rgba(251,146,60,0.55)', icon: '▲', label: SEVERITY_LABEL.INSPECTION_REQUIRED },
  CRITICAL: { color: '#f87171', fill: 'rgba(248,113,113,0.16)', border: 'rgba(248,113,113,0.55)', icon: '◼', label: SEVERITY_LABEL.CRITICAL },
  CANNOT_EVALUATE: { color: '#94a3b8', fill: 'rgba(148,163,184,0.14)', border: 'rgba(148,163,184,0.45)', icon: '⊘', label: SEVERITY_LABEL.CANNOT_EVALUATE },
};

export const ALERT_STATE_LABEL: Readonly<Record<AlertLifecycleState, string>> = {
  PENDING: 'Pending',
  ACTIVE: 'Active',
  ACKNOWLEDGED: 'Acknowledged',
  RESOLVED: 'Resolved',
};

export const ALERT_CATEGORY_LABEL: Readonly<Record<AlertCategory, string>> = {
  mechanical: 'Mechanical',
  data_availability: 'Data availability',
};

export function severityBadgeText(severity: ConditionSeverity): string {
  const st = SEVERITY_STYLE[severity];
  return `${st.icon} ${st.label}`;
}

export function relationNote(relation: ComponentMonitoringRelation): string {
  return COMPONENT_RELATION_LABEL[relation];
}

export function evaluationNote(status: EvaluationStatus): string {
  return EVALUATION_STATUS_LABEL[status];
}

export function alertShortTitle(a: Alert): string {
  return a.title;
}

export function alertStateBadge(a: Alert): string {
  if (!a.evidenceAvailable && a.state !== 'RESOLVED' && a.state !== 'PENDING') return `${ALERT_STATE_LABEL[a.state]} · Unverified`;
  return ALERT_STATE_LABEL[a.state];
}

/** Hex colour for canvas threshold lines (by severity). */
export const THRESHOLD_LINE_COLOR: Readonly<Record<'MONITOR' | 'INSPECTION_REQUIRED' | 'CRITICAL', string>> = {
  MONITOR: '#fbbf24',
  INSPECTION_REQUIRED: '#fb923c',
  CRITICAL: '#f87171',
};
