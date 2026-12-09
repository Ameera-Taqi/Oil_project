/**
 * Review of a virtual model and its measured context. Neither a review state nor an
 * accepted inspection point records physical condition, maintenance or work authorization.
 */
import type { AssessmentId, AssessmentPriority } from './assessment';

export type ComponentAssessmentState =
  | 'NOT_REVIEWED'
  | 'VIRTUALLY_REVIEWED'
  | 'FIELD_INSPECTION_RECOMMENDED'
  | 'INSUFFICIENT_INFORMATION'
  | 'NOT_APPLICABLE';

export type InspectionPointStatus = 'SUGGESTED' | 'ACCEPTED' | 'REJECTED';

export type ObservationCategory =
  | 'observed_virtual'
  | 'indicated_telemetry'
  | 'suggested_by_rule'
  | 'user_hypothesis'
  | 'requires_physical_verification'
  | 'insufficient_information';

export interface InspectionPoint {
  readonly id: string;
  readonly assessmentId: AssessmentId;
  readonly assetId: string;
  /** Empty for an asset-level point. Only canonical catalog IDs belong here. */
  readonly componentIds: ReadonlyArray<string>;
  readonly sensorId: string | null;
  readonly alertId: string | null;
  readonly inspectionAreaId: string | null;
  readonly title: string;
  readonly description: string;
  readonly reason: string;
  readonly source: 'monitoring_rule' | 'user';
  readonly priority: AssessmentPriority;
  readonly status: InspectionPointStatus;
  readonly evidenceIds: ReadonlyArray<string>;
  readonly fieldVerificationRequired: boolean;
  // Observations and annotations link back by inspectionPointId; no second mutable index.
}

export interface InspectionObservation {
  readonly id: string;
  readonly assessmentId: AssessmentId;
  readonly componentId: string | null;
  readonly inspectionPointId: string | null;
  readonly text: string;
  readonly category: ObservationCategory;
  readonly evidenceIds: ReadonlyArray<string>;
  /** Wall-clock epoch milliseconds, not simulated telemetry time. */
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
}

/** Preliminary interpretation with attribution; a hypothesis is not a confirmed fault. */
export interface InspectionFinding extends InspectionObservation {
  readonly observationIds: ReadonlyArray<string>;
}
