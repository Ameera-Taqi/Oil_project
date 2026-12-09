/**
 * Virtual preliminary assessment records. All identifiers refer to existing catalog,
 * alert and sensor identities. Wall-clock edit times never advance a provider's clock.
 * Data-only contracts: no scene objects, storage handles or live service references.
 */
import type { AlertCategory, AlertDataSource, AlertLifecycleState } from './alerts';
import type { ConditionSeverity, PotentialInspectionArea, RuleEvidence } from './condition';
import type { ThresholdBand } from './monitoringRules';
import type { DataSource, SensorSample, SimulationProvenance, TelemetryAvailability, TrendSummary } from './telemetry';
import type { ComponentAssessmentState, InspectionFinding, InspectionObservation, InspectionPoint } from './inspection';
import type { SpatialAnnotation } from './annotations';

export type AssessmentId = string;
export const ASSESSMENT_SCHEMA_VERSION = 1 as const;
export type AssessmentSchemaVersion = typeof ASSESSMENT_SCHEMA_VERSION;
export type AssessmentStatus = 'DRAFT' | 'IN_PROGRESS' | 'COMPLETED' | 'ARCHIVED';
/** A proposed inspection priority, not an operational instruction or a work-order priority. */
export type AssessmentPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT' | 'NOT_ASSIGNED';

export const VIRTUAL_PRELIMINARY_ASSESSMENT_NOTICE = 'VIRTUAL PRELIMINARY ASSESSMENT — PHYSICAL VERIFICATION REQUIRED';
export const SIMULATED_TELEMETRY_NOTICE = 'SIMULATED TELEMETRY — NOT LIVE INDUSTRIAL DATA';
export { ILLUSTRATIVE_LIMITS_NOTICE, RULE_BASED_INDICATION_NOTICE } from './alerts';

export interface AssessmentAlertReference {
  readonly alertId: string;
  readonly assetId: string;
  readonly title: string;
  readonly ruleId: string;
  readonly category: AlertCategory;
  readonly severity: ConditionSeverity;
  readonly state: AlertLifecycleState;
  /** First detection and activation are distinct; a pending alert has no activation time. */
  readonly firstDetectedMs: number;
  readonly activatedMs: number | null;
  readonly configVersion: string;
  readonly runKey: string;
  readonly dataSource: AlertDataSource;
  readonly sensorIds: ReadonlyArray<string>;
  readonly componentIds: ReadonlyArray<string>;
  readonly inspectionAreaIds: ReadonlyArray<string>;
  readonly thresholdText: string | null;
  readonly persistenceMs: number;
  readonly recoveryMs: number;
  readonly evidenceAvailable: boolean;
  readonly triggerEvidence: ReadonlyArray<RuleEvidence>;
  readonly latestEvidence: ReadonlyArray<RuleEvidence>;
}

/** At most 120 representative source points per sensor over the default 15-minute trend window.
 * No interpolation, zero filling or substitution of the last valid value for a gap. */
export const ASSESSMENT_HISTORY_MAX_POINTS = 120;
export const ASSESSMENT_HISTORY_WINDOW_MS = 15 * 60_000;

export interface AssessmentHistoryWindow {
  readonly fromMs: number;
  readonly toMs: number;
  readonly sourcePointCount: number;
  readonly points: ReadonlyArray<SensorSample>;
}

export function captureAssessmentHistory(samples: ReadonlyArray<SensorSample>, toMs: number): AssessmentHistoryWindow {
  if (!Number.isFinite(toMs)) throw new Error('Invalid evidence capture time.');
  const fromMs = toMs - ASSESSMENT_HISTORY_WINDOW_MS;
  const window = samples.filter(s => s.timestampMs >= fromMs && s.timestampMs <= toMs)
    .sort((a, b) => a.timestampMs - b.timestampMs);
  const count = Math.min(window.length, ASSESSMENT_HISTORY_MAX_POINTS);
  // Keep the first and last points when sampling a larger window. Copy each selected
  // sample so recycling a provider buffer cannot change the captured evidence.
  const points = Array.from({ length: count }, (_, i) => ({
    ...window[count === window.length ? i : Math.round(i * (window.length - 1) / (count - 1))],
  }));
  return { fromMs, toMs, sourcePointCount: window.length, points };
}

export interface AssessmentSensorSnapshot {
  readonly sensorId: string;
  readonly componentId: string;
  readonly label: string;
  readonly unit: string;
  readonly availability: TelemetryAvailability;
  /** Null unless currently usable. A last-valid reading is explicitly historical. */
  readonly value: number | null;
  readonly readingTimestampMs: number | null;
  readonly lastValidValue: number | null;
  readonly lastValidTimestampMs: number | null;
  readonly source: DataSource | null;
  readonly thresholdText: string | null;
  readonly thresholdBands: ReadonlyArray<ThresholdBand>;
  readonly trend: TrendSummary | null;
  readonly history: AssessmentHistoryWindow;
}

export interface AssessmentComponentReference {
  readonly componentId: string;
  readonly state: ComponentAssessmentState;
}

/** Append-only, detached capture. Historical references retain their own rule/run context
 * even if additional evidence is captured for the same assessment on another run. */
export interface AssessmentEvidenceSnapshot {
  readonly id: string;
  readonly assessmentId: AssessmentId;
  readonly assetId: string;
  readonly capturedAtMs: number;
  readonly providerTimeMs: number;
  readonly dataSource: AlertDataSource;
  readonly simulation: SimulationProvenance | null;
  readonly configVersion: string;
  readonly alertRefs: ReadonlyArray<AssessmentAlertReference>;
  readonly sensors: ReadonlyArray<AssessmentSensorSnapshot>;
  readonly inspectionAreas: ReadonlyArray<PotentialInspectionArea>;
  readonly limitations: ReadonlyArray<string>;
}

export type AssessmentEventKind = 'created' | 'started' | 'evidence_captured' | 'completed' | 'reopened' | 'archived';
export interface AssessmentEvent {
  readonly id: string;
  readonly assessmentId: AssessmentId;
  readonly kind: AssessmentEventKind;
  readonly atMs: number;
  readonly message: string;
}

/** A compact lifecycle log, not a per-render or per-keystroke edit log. */
export const MAX_ASSESSMENT_EVENTS = 200;

/** Fields that belong to one revision of the document. Revisions never contain revisions. */
export interface AssessmentDocument {
  readonly schemaVersion: AssessmentSchemaVersion;
  readonly id: AssessmentId;
  readonly reference: string;
  readonly assetId: string;
  readonly equipmentTag: string;
  readonly equipmentName: string;
  readonly title: string;
  readonly purpose: string;
  /** Unauthenticated local display label only. */
  readonly assessorName?: string;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
  readonly completedAtMs: number | null;
  readonly status: AssessmentStatus;
  readonly priority: AssessmentPriority;
  readonly revision: number;
  readonly dataSource: AlertDataSource | null;
  readonly alertRefs: ReadonlyArray<AssessmentAlertReference>;
  readonly evidenceSnapshots: ReadonlyArray<AssessmentEvidenceSnapshot>;
  readonly components: ReadonlyArray<AssessmentComponentReference>;
  readonly inspectionPoints: ReadonlyArray<InspectionPoint>;
  readonly observations: ReadonlyArray<InspectionObservation>;
  readonly annotations: ReadonlyArray<SpatialAnnotation>;
  readonly findings: ReadonlyArray<InspectionFinding>;
  readonly generalNotes: string;
  readonly unresolvedQuestions: ReadonlyArray<string>;
  readonly dataLimitations: ReadonlyArray<string>;
  readonly events: ReadonlyArray<AssessmentEvent>;
}

export interface AssessmentRevision {
  readonly revision: number;
  readonly savedAtMs: number;
  readonly reason: string;
  /** Completed virtual assessment before an explicit reopen. */
  readonly document: AssessmentDocument;
}

export interface MaintenanceAssessment extends AssessmentDocument {
  readonly revisions: ReadonlyArray<AssessmentRevision>;
}

/** Lightweight listing; no telemetry histories need to enter presentation state. */
export interface AssessmentSummary extends Pick<AssessmentDocument,
  'id' | 'reference' | 'assetId' | 'equipmentTag' | 'title' | 'status' | 'priority' | 'createdAtMs' | 'updatedAtMs' | 'revision'> {
  readonly alertIds: ReadonlyArray<string>;
}

export interface AssessmentStorageStatus {
  readonly backend: 'memory' | 'indexeddb';
  readonly available: boolean;
  readonly persistent: boolean;
  readonly message: string;
}

/** Transient workspace state; canonical equipment/component selection remains in TwinStore. */
export interface AssessmentSession {
  readonly activeAssessmentId: AssessmentId | null;
  readonly selectedInspectionPointId: string | null;
  readonly selectedAnnotationId: string | null;
  readonly mode: 'closed' | 'review' | 'place_annotation';
  readonly dirty: boolean;
  readonly saveStatus: 'idle' | 'unsaved' | 'saving' | 'saved' | 'error';
  readonly lastSavedAtMs: number | null;
  readonly validationMessages: ReadonlyArray<string>;
}
