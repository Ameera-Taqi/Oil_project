import type { PreJobPlan } from './preJobPlan';

export type ChecklistItemStatus =
  | 'NOT_STARTED'
  | 'IN_PROGRESS'
  | 'COMPLETED_AS_REPORTED'
  | 'BLOCKED'
  | 'NOT_APPLICABLE';

export type ChecklistCategory =
  | 'Assessment Review'
  | 'Tools Preparation'
  | 'Spare Parts Preparation'
  | 'Documentation Preparation'
  | 'Site Requirements';

export interface PreparationChecklistItem {
  readonly id: string;
  readonly requirementId: string;
  readonly category: ChecklistCategory;
  readonly title: string;
  readonly description: string;
  readonly required: boolean;
  readonly status: ChecklistItemStatus;
  readonly notApplicableReason: string | null;
  readonly notes: string;
  readonly source: 'template' | 'suggestion_rule' | 'manual';
  readonly sourceId: string | null;
  readonly updatedAtMs: number;
}

export interface PreparationChecklist {
  readonly id: string;
  readonly templateVersion: string;
  readonly items: ReadonlyArray<PreparationChecklistItem>;
}

export type PreparationReadinessClass =
  | 'NOT_STARTED'
  | 'PREPARATION_IN_PROGRESS'
  | 'OUTSTANDING_REQUIREMENTS'
  | 'BLOCKED'
  | 'PREPARATION_DOCUMENTATION_COMPLETE';

export interface OutstandingRequirement {
  readonly id: string;
  readonly title: string;
  readonly category: string;
  readonly reason: string;
  readonly source: 'checklist' | 'resource' | 'planning';
  readonly sourceId: string;
}

export interface PreparationReadiness {
  readonly classification: PreparationReadinessClass;
  readonly completedRequiredItems: number;
  readonly totalRequiredItems: number;
  readonly outstandingRequirements: ReadonlyArray<OutstandingRequirement>;
  readonly message: string;
}

export function assertValidChecklistItem(item: PreparationChecklistItem): void {
  if (!item.id.trim() || !item.title.trim()) throw new Error('Checklist items need an ID and title.');
  if (item.status === 'NOT_APPLICABLE' && item.required && !item.notApplicableReason?.trim()) {
    throw new Error('A required checklist item marked not applicable needs a reason.');
  }
  if (item.status !== 'NOT_APPLICABLE' && item.notApplicableReason !== null) {
    throw new Error('A not-applicable reason is only valid for a not-applicable checklist item.');
  }
}

/** Documentation readiness only. It never indicates equipment safety or operability. */
export function computePreparationReadiness(plan: PreJobPlan): PreparationReadiness {
  plan.checklist.items.forEach(assertValidChecklistItem);
  const required = plan.checklist.items.filter(item => item.required);
  const complete = required.filter(item =>
    item.status === 'COMPLETED_AS_REPORTED' || item.status === 'NOT_APPLICABLE').length;
  const checklistOutstanding: OutstandingRequirement[] = required
    .filter(item => item.status !== 'COMPLETED_AS_REPORTED' && item.status !== 'NOT_APPLICABLE')
    .map(item => ({
      id: `checklist:${item.id}`, title: item.title, category: item.category,
      reason: item.status === 'BLOCKED' ? 'Checklist item is blocked.' : 'Required preparation is not complete.',
      source: 'checklist', sourceId: item.id,
    }));
  const outstanding = [...checklistOutstanding, ...plan.outstandingRequirements];
  const blocked = required.some(item => item.status === 'BLOCKED');
  const started = plan.checklist.items.some(item => item.status !== 'NOT_STARTED')
    || plan.tools.length + plan.spareParts.length + plan.supportingResources.length > 0;
  let classification: PreparationReadinessClass;
  if (blocked) classification = 'BLOCKED';
  else if (!started) classification = 'NOT_STARTED';
  else if (outstanding.length > 0) classification = complete > 0 ? 'OUTSTANDING_REQUIREMENTS' : 'PREPARATION_IN_PROGRESS';
  else classification = 'PREPARATION_DOCUMENTATION_COMPLETE';
  const messages: Record<PreparationReadinessClass, string> = {
    NOT_STARTED: 'Preparation documentation has not started.',
    PREPARATION_IN_PROGRESS: 'Preparation documentation is in progress.',
    OUTSTANDING_REQUIREMENTS: 'Preparation documentation has outstanding requirements.',
    BLOCKED: 'Preparation documentation contains blocked requirements.',
    PREPARATION_DOCUMENTATION_COMPLETE: 'Preparation documentation is complete as reported; this is not maintenance authorization.',
  };
  return {
    classification, completedRequiredItems: complete, totalRequiredItems: required.length,
    outstandingRequirements: structuredClone(outstanding), message: messages[classification],
  };
}
