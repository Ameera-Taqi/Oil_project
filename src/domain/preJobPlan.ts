import type { AssessmentPriority } from './assessment';
import type { ResourceRequirement, ResourceSuggestion } from './maintenanceResources';
import type { OutstandingRequirement, PreparationChecklist } from './preparationChecklist';

export type PreJobPlanId = string;
export const PRE_JOB_PLAN_SCHEMA_VERSION = 1 as const;
export type PreJobPlanSchemaVersion = typeof PRE_JOB_PLAN_SCHEMA_VERSION;
export const PRE_JOB_PREPARATION_NOTICE = 'PRE-JOB PREPARATION DOCUMENT — NOT MAINTENANCE AUTHORIZATION';

export type PreJobPlanStatus = 'DRAFT' | 'IN_PREPARATION' | 'REVIEWED' | 'FINALIZED' | 'ARCHIVED';

export interface AssessmentCapture {
  readonly assessmentId: string;
  readonly revision: number;
  readonly status: string;
  readonly alertIds: ReadonlyArray<string>;
  readonly inspectionPointIds: ReadonlyArray<string>;
  readonly observationIds: ReadonlyArray<string>;
  readonly annotationIds: ReadonlyArray<string>;
  readonly priority: AssessmentPriority;
  readonly unresolvedQuestions: ReadonlyArray<string>;
  readonly dataLimitations: ReadonlyArray<string>;
  readonly capturedAtMs: number;
}

export interface PlanningAssumption {
  readonly id: string;
  readonly text: string;
  readonly basis: string;
  readonly requiresVerification: boolean;
  readonly resolved: boolean;
}

export type PlanningEventKind =
  | 'created'
  | 'updated'
  | 'reviewed'
  | 'finalized'
  | 'revised'
  | 'archived';

export interface PlanningEvent {
  readonly id: string;
  readonly planId: PreJobPlanId;
  readonly kind: PlanningEventKind;
  readonly atMs: number;
  readonly message: string;
}

export interface PreJobPlanDocument {
  readonly schemaVersion: PreJobPlanSchemaVersion;
  readonly id: PreJobPlanId;
  readonly reference: string;
  readonly sourceAssessmentId: string;
  readonly sourceAssessmentRevision: number;
  readonly assessmentCapture: AssessmentCapture;
  readonly sourceAssessmentIsProvisional: boolean;
  readonly assetId: string;
  readonly equipmentTag: string;
  readonly equipmentName: string;
  readonly equipmentLocation: string;
  readonly title: string;
  readonly purpose: string;
  readonly proposedInspectionPriority: AssessmentPriority;
  readonly selectedInspectionPointIds: ReadonlyArray<string>;
  readonly observationIds: ReadonlyArray<string>;
  readonly annotationIds: ReadonlyArray<string>;
  readonly tools: ReadonlyArray<ResourceRequirement>;
  readonly spareParts: ReadonlyArray<ResourceRequirement>;
  readonly supportingResources: ReadonlyArray<ResourceRequirement>;
  readonly resourceSuggestions: ReadonlyArray<ResourceSuggestion>;
  readonly checklist: PreparationChecklist;
  readonly outstandingRequirements: ReadonlyArray<OutstandingRequirement>;
  readonly assumptions: ReadonlyArray<PlanningAssumption>;
  readonly estimatedDurationMinutes?: number;
  readonly durationIsPreliminaryEstimate: boolean;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
  readonly reviewedAtMs: number | null;
  readonly finalizedAtMs: number | null;
  readonly status: PreJobPlanStatus;
  readonly revision: number;
  readonly events: ReadonlyArray<PlanningEvent>;
}

export interface PlanningRevision {
  readonly revision: number;
  readonly savedAtMs: number;
  readonly reason: string;
  /** Detached finalized document. It cannot be changed through normal repository updates. */
  readonly document: PreJobPlanDocument;
}

export interface PreJobPlan extends PreJobPlanDocument {
  readonly revisions: ReadonlyArray<PlanningRevision>;
}

export interface PreJobPlanSummary extends Pick<PreJobPlanDocument,
  'id' | 'reference' | 'sourceAssessmentId' | 'assetId' | 'equipmentTag' | 'title' |
  'status' | 'revision' | 'createdAtMs' | 'updatedAtMs'> {
  readonly sourceAssessmentRevision: number;
}

export interface PlanningListFilter {
  readonly assetId?: string;
  readonly sourceAssessmentId?: string;
  readonly status?: PreJobPlanStatus;
  readonly search?: string;
}

export interface PlanningRepository {
  create(plan: PreJobPlan): Promise<void>;
  get(id: PreJobPlanId): Promise<PreJobPlan | null>;
  list(filter?: PlanningListFilter): Promise<ReadonlyArray<PreJobPlanSummary>>;
  update(plan: PreJobPlan): Promise<void>;
  /** Atomically preserves a finalized plan and opens a new preparation revision. */
  createRevision(id: PreJobPlanId, reason: string, atMs?: number): Promise<PreJobPlan>;
  archive(id: PreJobPlanId, atMs?: number): Promise<PreJobPlan>;
}
