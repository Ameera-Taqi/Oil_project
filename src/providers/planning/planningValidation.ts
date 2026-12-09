import { PRE_JOB_PLAN_SCHEMA_VERSION, type PreJobPlan, type PreJobPlanDocument, type PreJobPlanStatus } from '../../domain/preJobPlan';
import { assertValidChecklistItem } from '../../domain/preparationChecklist';

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(key => Object.hasOwn(b, key)
    && sameValue((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]));
}

function unique(values: ReadonlyArray<string>, label: string): Set<string> {
  const set = new Set(values);
  if (set.size !== values.length) throw new Error(`Duplicate ${label} identifiers.`);
  return set;
}

function validDocument(doc: PreJobPlanDocument): void {
  if (doc.schemaVersion !== PRE_JOB_PLAN_SCHEMA_VERSION || !doc.id?.trim() || !doc.reference?.trim()
    || !doc.sourceAssessmentId?.trim() || !doc.assetId?.trim() || !doc.equipmentTag?.trim()
    || !doc.title?.trim() || !doc.purpose?.trim()) throw new Error('Malformed plan or unsupported planning schema version.');
  if (!Number.isSafeInteger(doc.revision) || doc.revision < 1 || !Number.isSafeInteger(doc.sourceAssessmentRevision)
    || doc.sourceAssessmentRevision < 1 || !Number.isFinite(doc.createdAtMs) || !Number.isFinite(doc.updatedAtMs)
    || doc.updatedAtMs < doc.createdAtMs) throw new Error('Invalid planning revision or timestamps.');
  const statuses: ReadonlyArray<PreJobPlanStatus> = ['DRAFT', 'IN_PREPARATION', 'REVIEWED', 'FINALIZED', 'ARCHIVED'];
  if (!statuses.includes(doc.status)) throw new Error('Invalid planning status.');
  if (doc.sourceAssessmentRevision !== doc.assessmentCapture.revision
    || doc.sourceAssessmentId !== doc.assessmentCapture.assessmentId) throw new Error('Assessment capture does not match the plan source.');
  if (doc.status === 'FINALIZED' && doc.finalizedAtMs === null) throw new Error('A finalized plan needs a finalization time.');
  if (doc.status !== 'FINALIZED' && doc.status !== 'ARCHIVED' && doc.finalizedAtMs !== null) {
    throw new Error('Only finalized or archived plans can have a finalization time.');
  }
  if (doc.reviewedAtMs !== null && (doc.reviewedAtMs < doc.createdAtMs || doc.reviewedAtMs > doc.updatedAtMs)
    || doc.finalizedAtMs !== null && (doc.finalizedAtMs < doc.createdAtMs || doc.finalizedAtMs > doc.updatedAtMs)) {
    throw new Error('Invalid planning lifecycle timestamp.');
  }
  if (doc.estimatedDurationMinutes !== undefined
    && (!Number.isFinite(doc.estimatedDurationMinutes) || doc.estimatedDurationMinutes <= 0)) {
    throw new Error('Estimated duration must be a positive number of minutes.');
  }
  const capture = doc.assessmentCapture;
  const pointIds = unique([...capture.inspectionPointIds], 'captured inspection-point');
  const observationIds = unique([...capture.observationIds], 'captured observation');
  const annotationIds = unique([...capture.annotationIds], 'captured annotation');
  unique([...capture.alertIds], 'captured alert');
  unique([...doc.selectedInspectionPointIds], 'selected inspection-point');
  unique([...doc.observationIds], 'selected observation');
  unique([...doc.annotationIds], 'selected annotation');
  if (doc.selectedInspectionPointIds.some(id => !pointIds.has(id))
    || doc.observationIds.some(id => !observationIds.has(id))
    || doc.annotationIds.some(id => !annotationIds.has(id))) throw new Error('Plan selection is not present in the assessment capture.');
  const resources = [...doc.tools, ...doc.spareParts, ...doc.supportingResources];
  unique(resources.map(item => item.id), 'resource');
  for (const resource of resources) {
    if (!resource.id.trim() || !resource.name.trim() || !Number.isFinite(resource.quantity) || resource.quantity <= 0
      || !resource.unit.trim()) throw new Error('Invalid planning resource requirement.');
  }
  unique(doc.resourceSuggestions.map(item => item.id), 'resource suggestion');
  unique(doc.checklist.items.map(item => item.id), 'checklist item');
  doc.checklist.items.forEach(assertValidChecklistItem);
  unique(doc.assumptions.map(item => item.id), 'assumption');
  unique(doc.events.map(item => item.id), 'planning event');
  if (doc.events.some(item => item.planId !== doc.id)) throw new Error('Planning event belongs to another plan.');
}

export function assertValidPlan(value: unknown): asserts value is PreJobPlan {
  if (!value || typeof value !== 'object' || Array.isArray(value) || !('revisions' in value)
    || !Array.isArray(value.revisions)) throw new Error('Malformed plan or unsupported planning schema version.');
  const plan = value as PreJobPlan;
  validDocument(plan);
  if (plan.revision !== plan.revisions.length + 1) throw new Error('Incomplete planning revision history.');
  plan.revisions.forEach((revision, index) => {
    validDocument(revision.document);
    if (revision.revision !== index + 1 || revision.document.revision !== revision.revision
      || revision.document.status !== 'FINALIZED' || revision.document.id !== plan.id
      || revision.document.reference !== plan.reference || revision.savedAtMs < revision.document.updatedAtMs
      || !revision.reason.trim()) throw new Error('Invalid planning revision history.');
  });
}

export function assertPlanningTransition(from: PreJobPlanStatus, to: PreJobPlanStatus): void {
  const allowed: Readonly<Record<PreJobPlanStatus, ReadonlyArray<PreJobPlanStatus>>> = {
    DRAFT: ['DRAFT', 'IN_PREPARATION', 'REVIEWED', 'FINALIZED'],
    IN_PREPARATION: ['IN_PREPARATION', 'REVIEWED', 'FINALIZED'],
    REVIEWED: ['REVIEWED', 'IN_PREPARATION', 'FINALIZED'],
    FINALIZED: [],
    ARCHIVED: [],
  };
  if (!allowed[from].includes(to)) throw new Error(`Invalid planning lifecycle transition: ${from} to ${to}.`);
}

/** Ordinary updates cannot rewrite finalized snapshots, captured assessment evidence or revision history. */
export function assertValidPlanUpdate(previous: PreJobPlan, next: PreJobPlan): void {
  assertValidPlan(next);
  if (previous.status === 'FINALIZED' || previous.status === 'ARCHIVED') throw new Error('Finalized planning revisions are immutable.');
  if (next.status === 'ARCHIVED') throw new Error('Use the explicit archive operation.');
  assertPlanningTransition(previous.status, next.status);
  if (previous.id !== next.id || previous.reference !== next.reference || previous.assetId !== next.assetId
    || previous.sourceAssessmentId !== next.sourceAssessmentId || previous.sourceAssessmentRevision !== next.sourceAssessmentRevision
    || previous.createdAtMs !== next.createdAtMs || previous.revision !== next.revision
    || next.updatedAtMs < previous.updatedAtMs || !sameValue(previous.assessmentCapture, next.assessmentCapture)
    || !sameValue(previous.revisions, next.revisions)) throw new Error('Planning identity, source capture, revision history or edit time conflict.');
}

export const isSamePlanningValue = sameValue;
