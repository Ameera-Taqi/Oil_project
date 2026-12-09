/** Serializable model-space notes, not fault indicators or renderer objects. */
import type { AssessmentId, AssessmentPriority } from './assessment';
import type { Vec3 } from './twin';

export type AnnotationCategory =
  | 'general'
  | 'potential_inspection'
  | 'measurement_verification'
  | 'mechanical_concern'
  | 'accessibility'
  | 'additional_info_required';

export interface AnnotationAnchor {
  /** Frame of the canonical component, not the asset, a replica, or a world-space hit. */
  readonly componentId: string;
  readonly localPosition: Vec3;
  readonly localNormal?: Vec3 | null;
}

export interface SpatialAnnotation {
  readonly id: string;
  readonly assessmentId: AssessmentId;
  readonly assetId: string;
  readonly anchor: AnnotationAnchor;
  readonly sensorId: string | null;
  readonly inspectionPointId: string | null;
  readonly title: string;
  readonly text: string;
  readonly category: AnnotationCategory;
  readonly priority: AssessmentPriority;
  /** Wall-clock epoch milliseconds. */
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
}
