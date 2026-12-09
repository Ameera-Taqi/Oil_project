import { createPreparationChecklist } from '../config/maintenance/checklistTemplates';
import { planningObjectId, preJobPlanId, nextPlanReference } from '../config/maintenance/id';
import { SPARE_PARTS_CATALOG } from '../config/maintenance/sparePartsCatalog';
import { RESOURCE_SUGGESTION_RULES, type MaintenanceInspectionContext } from '../config/maintenance/suggestionRules';
import { TOOLS_CATALOG } from '../config/maintenance/toolsCatalog';
import type { MaintenanceAssessment } from '../domain/assessment';
import type {
  AvailabilityStatus, CompatibilityStatus, ResourceKind, ResourceOrigin,
  ResourceRequirement, ResourceSuggestion,
} from '../domain/maintenanceResources';
import {
  PRE_JOB_PLAN_SCHEMA_VERSION, type PlanningAssumption, type PlanningEventKind,
  type PlanningRepository, type PreJobPlan,
} from '../domain/preJobPlan';
import {
  computePreparationReadiness, type ChecklistItemStatus, type OutstandingRequirement,
} from '../domain/preparationChecklist';
import { createMemoryPlanningRepository } from '../providers/planning/planningRepository';
import { generateResourceSuggestions, type ResourceSuggestionContext } from './resourceSuggestionEngine';
import { createPreJobPlanStore } from './preJobPlanStore';

export interface CreatePreJobPlanOptions {
  readonly equipmentLocation?: string;
  readonly title?: string;
  readonly purpose?: string;
  readonly assetType?: string;
  readonly allowDuplicate?: boolean;
}

export interface ResourceInput {
  readonly catalogItemId?: string | null;
  readonly name: string;
  readonly quantity?: number;
  readonly unit?: string;
  readonly availabilityStatus?: AvailabilityStatus;
  readonly compatibilityStatus?: CompatibilityStatus;
  readonly notes?: string;
  readonly origin?: ResourceOrigin;
  readonly suggestionIds?: ReadonlyArray<string>;
}

export interface SuggestionDecision {
  readonly suggestionId: string;
  readonly action: 'accept' | 'reject' | 'modify';
  readonly resource?: Partial<ResourceInput>;
}

export interface PlanDraftPatch {
  readonly title?: string;
  readonly purpose?: string;
  readonly proposedInspectionPriority?: PreJobPlan['proposedInspectionPriority'];
  readonly selectedInspectionPointIds?: ReadonlyArray<string>;
  readonly observationIds?: ReadonlyArray<string>;
  readonly annotationIds?: ReadonlyArray<string>;
  readonly assumptions?: ReadonlyArray<PlanningAssumption>;
  readonly estimatedDurationMinutes?: number | undefined;
  readonly durationIsPreliminaryEstimate?: boolean;
}

function inspectionContexts(assessment: MaintenanceAssessment): MaintenanceInspectionContext[] {
  const values = new Set<MaintenanceInspectionContext>();
  for (const snapshot of assessment.evidenceSnapshots) {
    for (const area of snapshot.inspectionAreas) {
      if (area.category === 'vibration') values.add('elevated_vibration');
      if (area.category === 'temperature') values.add('elevated_bearing_temperature');
      if (area.category === 'hydraulic') values.add('reduced_hydraulic_performance');
      if (area.category === 'telemetry') values.add('missing_telemetry');
    }
  }
  if (assessment.alertRefs.some(alert => alert.category === 'data_availability')) values.add('missing_telemetry');
  return [...values];
}

function suggestionContext(assessment: MaintenanceAssessment, assetType: string): ResourceSuggestionContext {
  const accepted = assessment.inspectionPoints.filter(point => point.status === 'ACCEPTED');
  return {
    assetType,
    componentIds: [...new Set([
      ...assessment.components.map(item => item.componentId),
      ...accepted.flatMap(point => point.componentIds),
    ])],
    acceptedInspectionPoints: accepted.map(point => ({
      id: point.id, componentIds: [...point.componentIds], inspectionAreaId: point.inspectionAreaId,
      title: point.title, reason: point.reason,
    })),
    observations: assessment.observations.map(item => ({
      id: item.id, componentId: item.componentId, inspectionPointId: item.inspectionPointId,
      text: item.text, category: item.category,
    })),
    alertCategories: assessment.alertRefs.map(item => item.category),
    alertSeverities: assessment.alertRefs.map(item => item.severity),
    inspectionContexts: inspectionContexts(assessment),
  };
}

function deriveOutstanding(plan: PreJobPlan): OutstandingRequirement[] {
  const items: OutstandingRequirement[] = [];
  if (plan.sourceAssessmentIsProvisional) items.push({
    id: 'planning:provisional-assessment', title: 'Verify provisional source assessment',
    category: 'Assessment Review', reason: 'The source assessment was not completed when captured.',
    source: 'planning', sourceId: plan.sourceAssessmentId,
  });
  plan.assessmentCapture.unresolvedQuestions.forEach((question, index) => items.push({
    id: `planning:question:${index}`, title: question, category: 'Assessment Review',
    reason: 'Unresolved question captured from the assessment.', source: 'planning', sourceId: plan.sourceAssessmentId,
  }));
  plan.assessmentCapture.dataLimitations.forEach((limitation, index) => items.push({
    id: `planning:limitation:${index}`, title: limitation, category: 'Assessment Review',
    reason: 'Assessment data limitation requires acknowledgement or verification.',
    source: 'planning', sourceId: plan.sourceAssessmentId,
  }));
  for (const resource of [...plan.tools, ...plan.spareParts, ...plan.supportingResources]) {
    if (resource.availabilityStatus === 'NOT_CHECKED' || resource.availabilityStatus === 'UNAVAILABLE_AS_REPORTED'
      || resource.availabilityStatus === 'REQUIRES_VERIFICATION') items.push({
      id: `resource:availability:${resource.id}`, title: `Verify availability: ${resource.name}`,
      category: 'Resource Availability', reason: `Availability is ${resource.availabilityStatus.toLowerCase().replaceAll('_', ' ')}.`,
      source: 'resource', sourceId: resource.id,
    });
    if (resource.kind === 'spare_part'
      && (resource.compatibilityStatus === 'NOT_CHECKED' || resource.compatibilityStatus === 'INCOMPATIBLE_AS_REPORTED'
        || resource.compatibilityStatus === 'REQUIRES_VERIFICATION')) items.push({
      id: `resource:compatibility:${resource.id}`, title: `Verify compatibility: ${resource.name}`,
      category: 'Spare Parts Preparation', reason: `Compatibility is ${resource.compatibilityStatus.toLowerCase().replaceAll('_', ' ')}.`,
      source: 'resource', sourceId: resource.id,
    });
  }
  return items;
}

function withOutstanding(plan: PreJobPlan): PreJobPlan {
  return { ...plan, outstandingRequirements: deriveOutstanding(plan) };
}

const repositoryTails = new WeakMap<PlanningRepository, Promise<void>>();

export function createPreJobPlanningService({
  repository = createMemoryPlanningRepository(), now = Date.now,
}: { repository?: PlanningRepository; now?: () => number } = {}) {
  const store = createPreJobPlanStore();
  function enqueue<T>(work: () => Promise<T>): Promise<T> {
    const tail = repositoryTails.get(repository) ?? Promise.resolve();
    const task = tail.then(work);
    repositoryTails.set(repository, task.then(() => {}, () => {}));
    return task;
  }
  const requirePlan = async (id: string) => {
    const plan = await repository.get(id);
    if (!plan) throw new Error(`Pre-job plan not found: ${id}`);
    return plan;
  };
  const editTime = (plan: PreJobPlan) => Math.max(plan.updatedAtMs, now());
  const event = (plan: PreJobPlan, kind: PlanningEventKind, message: string, atMs: number): PreJobPlan => ({
    ...plan,
    events: [...plan.events, {
      id: planningObjectId('PEV', atMs), planId: plan.id, kind, message, atMs,
    }],
  });
  const saved = (plan: PreJobPlan) => {
    store.setSaveState(plan.id, {
      dirty: false, saveStatus: 'saved', lastSavedAtMs: plan.updatedAtMs, validationMessages: [],
    });
  };
  const openPlan = (plan: PreJobPlan) => {
    store.open(plan.id, plan.updatedAtMs);
    return structuredClone(plan);
  };
  async function write(id: string, change: (plan: PreJobPlan, atMs: number) => PreJobPlan): Promise<PreJobPlan> {
    const previous = await requirePlan(id);
    if (previous.status === 'FINALIZED' || previous.status === 'ARCHIVED') {
      throw new Error('Finalized planning revisions are immutable.');
    }
    const atMs = editTime(previous);
    const next = withOutstanding({ ...change(previous, atMs), updatedAtMs: atMs });
    await repository.update(next);
    saved(next);
    return structuredClone(next);
  }
  const edit = (id: string, change: (plan: PreJobPlan, atMs: number) => PreJobPlan) =>
    enqueue(() => write(id, change));
  const resourceList = (plan: PreJobPlan, kind: ResourceKind) =>
    kind === 'tool' ? plan.tools : kind === 'spare_part' ? plan.spareParts : plan.supportingResources;
  const replaceResourceList = (plan: PreJobPlan, kind: ResourceKind, values: ReadonlyArray<ResourceRequirement>) =>
    kind === 'tool' ? { ...plan, tools: values }
      : kind === 'spare_part' ? { ...plan, spareParts: values } : { ...plan, supportingResources: values };
  const buildResource = (kind: ResourceKind, input: ResourceInput, atMs: number): ResourceRequirement => {
    if (!input.name.trim()) throw new Error('A resource name is required.');
    const quantity = input.quantity ?? 1;
    if (!Number.isFinite(quantity) || quantity <= 0) throw new Error('Resource quantity must be positive.');
    return {
      id: planningObjectId(kind === 'tool' ? 'TL' : kind === 'spare_part' ? 'SP' : 'RS', atMs),
      kind, catalogItemId: input.catalogItemId ?? null, name: input.name.trim(), quantity,
      unit: input.unit?.trim() || 'item', origin: input.origin ?? 'manual',
      availabilityStatus: input.availabilityStatus ?? 'NOT_CHECKED',
      compatibilityStatus: input.compatibilityStatus ?? (kind === 'spare_part' ? 'REQUIRES_VERIFICATION' : 'NOT_CHECKED'),
      notes: input.notes?.trim() ?? '', suggestionIds: [...(input.suggestionIds ?? [])],
    };
  };
  const addResource = (id: string, kind: ResourceKind, input: ResourceInput) => {
    const copy = structuredClone(input);
    return edit(id, (plan, atMs) => {
      const item = buildResource(kind, copy, atMs);
      return event(replaceResourceList(plan, kind, [...resourceList(plan, kind), item]),
        'updated', `${item.name} added to preparation resources.`, atMs);
    });
  };

  async function buildPlan(assessment: MaintenanceAssessment, options: CreatePreJobPlanOptions): Promise<PreJobPlan> {
    const atMs = now();
    const id = preJobPlanId(atMs);
    const summaries = await repository.list();
    const provisional = assessment.status !== 'COMPLETED';
    const suggestions = generateResourceSuggestions(suggestionContext(assessment, options.assetType ?? 'centrifugal_pump'));
    const usedRules = new Set(suggestions.flatMap(item => item.evidence.map(evidence => evidence.ruleId)));
    const requirements = RESOURCE_SUGGESTION_RULES.filter(rule => usedRules.has(rule.ruleId))
      .flatMap(rule => rule.preparationRequirementIds.map((requirementId, index) => ({
        id: requirementId, title: rule.preparationRequirementTitles[index], sourceId: rule.ruleId,
      })));
    const capture = {
      assessmentId: assessment.id, revision: assessment.revision, status: assessment.status,
      alertIds: assessment.alertRefs.map(item => item.alertId),
      inspectionPointIds: assessment.inspectionPoints.map(item => item.id),
      observationIds: assessment.observations.map(item => item.id),
      annotationIds: assessment.annotations.map(item => item.id),
      priority: assessment.priority, unresolvedQuestions: [...assessment.unresolvedQuestions],
      dataLimitations: [...assessment.dataLimitations], capturedAtMs: atMs,
    };
    let plan: PreJobPlan = {
      schemaVersion: PRE_JOB_PLAN_SCHEMA_VERSION, id, reference: nextPlanReference(summaries),
      sourceAssessmentId: assessment.id, sourceAssessmentRevision: assessment.revision,
      assessmentCapture: structuredClone(capture), sourceAssessmentIsProvisional: provisional,
      assetId: assessment.assetId, equipmentTag: assessment.equipmentTag, equipmentName: assessment.equipmentName,
      equipmentLocation: options.equipmentLocation?.trim() ?? '',
      title: options.title?.trim() || `${provisional ? 'Provisional ' : ''}Pre-job preparation — ${assessment.title}`,
      purpose: options.purpose?.trim() || `Prepare resources and verification requirements from ${assessment.reference}.`,
      proposedInspectionPriority: assessment.priority,
      selectedInspectionPointIds: assessment.inspectionPoints.filter(item => item.status === 'ACCEPTED').map(item => item.id),
      observationIds: assessment.observations.map(item => item.id),
      annotationIds: assessment.annotations.map(item => item.id),
      tools: [], spareParts: [], supportingResources: [], resourceSuggestions: suggestions,
      checklist: createPreparationChecklist(id, atMs, requirements),
      outstandingRequirements: [], assumptions: [],
      durationIsPreliminaryEstimate: true, createdAtMs: atMs, updatedAtMs: atMs,
      reviewedAtMs: null, finalizedAtMs: null, status: 'DRAFT', revision: 1, events: [], revisions: [],
    };
    plan = event(plan, 'created',
      provisional ? 'Provisional pre-job plan created from an incomplete assessment.' : 'Pre-job plan created from a completed assessment.',
      atMs);
    return withOutstanding(plan);
  }

  return {
    store,
    get: (id: string) => repository.get(id),
    list: (filter?: Parameters<PlanningRepository['list']>[0]) => repository.list(filter),
    open: (id: string) => enqueue(async () => openPlan(await requirePlan(id))),
    resume: (id: string) => enqueue(async () => openPlan(await requirePlan(id))),
    async createFromAssessment(assessment: MaintenanceAssessment, options: CreatePreJobPlanOptions = {}) {
      const source = structuredClone(assessment);
      const settings = structuredClone(options);
      return enqueue(async () => {
        if (!settings.allowDuplicate) {
          const active = (await repository.list({ sourceAssessmentId: source.id }))
            .filter(item => item.status !== 'ARCHIVED');
          if (active.length) throw new Error(`An active pre-job plan already exists for assessment ${source.id}.`);
        }
        const plan = await buildPlan(source, settings);
        await repository.create(plan);
        return openPlan(plan);
      });
    },
    createFromAssessmentForceNew(assessment: MaintenanceAssessment, options: Omit<CreatePreJobPlanOptions, 'allowDuplicate'> = {}) {
      return this.createFromAssessment(assessment, { ...options, allowDuplicate: true });
    },
    updateDraft(id: string, patch: PlanDraftPatch) {
      const copy = structuredClone(patch);
      return edit(id, (plan, atMs) => event({ ...plan, ...copy }, 'updated', 'Pre-job plan updated.', atMs));
    },
    edit(id: string, patch: PlanDraftPatch) {
      return this.updateDraft(id, patch);
    },
    save(id: string, patch: PlanDraftPatch) {
      return this.updateDraft(id, patch);
    },
    review(id: string) {
      return edit(id, (plan, atMs) => event({ ...plan, status: 'REVIEWED', reviewedAtMs: atMs },
        'reviewed', 'Preparation document reviewed.', atMs));
    },
    finalize(id: string, confirmed: boolean) {
      return edit(id, (plan, atMs) => {
        if (confirmed !== true) throw new Error('Explicit confirmation is required to finalize a pre-job plan.');
        if (!plan.title.trim() || !plan.purpose.trim()) throw new Error('A title and purpose are required for finalization.');
        return event({ ...plan, status: 'FINALIZED', finalizedAtMs: atMs },
          'finalized', 'Preparation document finalized; this is not maintenance authorization.', atMs);
      });
    },
    createRevision(id: string, reason: string) {
      return enqueue(async () => {
        const current = await requirePlan(id);
        const next = await repository.createRevision(id, reason, editTime(current));
        saved(next);
        return openPlan(next);
      });
    },
    reopen(id: string, reason: string) {
      return this.createRevision(id, reason);
    },
    archive(id: string) {
      return enqueue(async () => {
        const current = await requirePlan(id);
        const next = await repository.archive(id, editTime(current));
        saved(next);
        return structuredClone(next);
      });
    },
    applySuggestions(id: string, decisions: ReadonlyArray<SuggestionDecision>) {
      const copy = structuredClone(decisions);
      return edit(id, (plan, atMs) => {
        const byId = new Map(copy.map(item => [item.suggestionId, item]));
        let next = plan;
        const suggestions: ResourceSuggestion[] = plan.resourceSuggestions.map(suggestion => {
          const decision = byId.get(suggestion.id);
          if (!decision) return suggestion;
          if (decision.action === 'reject') return { ...suggestion, status: 'REJECTED' };
          const catalog = suggestion.kind === 'tool'
            ? TOOLS_CATALOG.find(item => item.toolId === suggestion.catalogItemId)
            : SPARE_PARTS_CATALOG.find(item => item.partId === suggestion.catalogItemId);
          if (!catalog) throw new Error(`Suggestion catalog item not found: ${suggestion.catalogItemId}`);
          const list = resourceList(next, suggestion.kind);
          const existing = list.find(item => item.catalogItemId === suggestion.catalogItemId);
          if (existing) {
            const values = list.map(item => item.id === existing.id ? {
              ...item, origin: 'modified_by_user' as const,
              suggestionIds: [...new Set([...item.suggestionIds, suggestion.id])],
              ...(decision.resource ?? {}),
              id: item.id, kind: item.kind, catalogItemId: item.catalogItemId,
            } : item);
            next = replaceResourceList(next, suggestion.kind, values);
          } else {
            const resource = buildResource(suggestion.kind, {
              catalogItemId: suggestion.catalogItemId, name: catalog.name,
              origin: decision.action === 'modify' ? 'modified_by_user' : 'suggested_by_rule',
              suggestionIds: [suggestion.id], notes: suggestion.rationale.join(' '),
              ...(decision.resource ?? {}),
            }, atMs);
            next = replaceResourceList(next, suggestion.kind, [...list, resource]);
          }
          return { ...suggestion, status: decision.action === 'modify' ? 'MODIFIED' : 'ACCEPTED' };
        });
        for (const decision of copy) if (!plan.resourceSuggestions.some(item => item.id === decision.suggestionId)) {
          throw new Error(`Resource suggestion not found: ${decision.suggestionId}`);
        }
        return event({ ...next, resourceSuggestions: suggestions }, 'updated', 'Resource suggestions reviewed.', atMs);
      });
    },
    acceptSuggestion(id: string, suggestionId: string) {
      return this.applySuggestions(id, [{ suggestionId, action: 'accept' }]);
    },
    rejectSuggestion(id: string, suggestionId: string) {
      return this.applySuggestions(id, [{ suggestionId, action: 'reject' }]);
    },
    modifySuggestion(id: string, suggestionId: string, resource: Partial<ResourceInput>) {
      return this.applySuggestions(id, [{ suggestionId, action: 'modify', resource }]);
    },
    applySuggestion(id: string, decision: SuggestionDecision) {
      return this.applySuggestions(id, [decision]);
    },
    addResource,
    addTool: (id: string, input: ResourceInput) => addResource(id, 'tool', input),
    addSparePart: (id: string, input: ResourceInput) => addResource(id, 'spare_part', input),
    addSupportingResource: (id: string, input: ResourceInput) => addResource(id, 'supporting_resource', input),
    updateResource(id: string, resourceId: string, patch: Partial<Omit<ResourceRequirement, 'id' | 'kind'>>) {
      const copy = structuredClone(patch);
      return edit(id, (plan, atMs) => {
        const kind = (['tool', 'spare_part', 'supporting_resource'] as const)
          .find(value => resourceList(plan, value).some(item => item.id === resourceId));
        if (!kind) throw new Error(`Resource not found: ${resourceId}`);
        const values = resourceList(plan, kind).map(item => item.id === resourceId
          ? { ...item, ...copy, id: item.id, kind: item.kind, origin: 'modified_by_user' as const } : item);
        const changed = values.find(item => item.id === resourceId)!;
        if (!Number.isFinite(changed.quantity) || changed.quantity <= 0) throw new Error('Resource quantity must be positive.');
        return event(replaceResourceList(plan, kind, values), 'updated', 'Preparation resource updated.', atMs);
      });
    },
    removeResource(id: string, resourceId: string) {
      return edit(id, (plan, atMs) => {
        const kind = (['tool', 'spare_part', 'supporting_resource'] as const)
          .find(value => resourceList(plan, value).some(item => item.id === resourceId));
        if (!kind) throw new Error(`Resource not found: ${resourceId}`);
        return event(replaceResourceList(plan, kind, resourceList(plan, kind).filter(item => item.id !== resourceId)),
          'updated', 'Preparation resource removed.', atMs);
      });
    },
    setResourceQuantity(id: string, resourceId: string, quantity: number) {
      return this.updateResource(id, resourceId, { quantity });
    },
    setResourceAvailability(id: string, resourceId: string, availabilityStatus: AvailabilityStatus) {
      return this.updateResource(id, resourceId, { availabilityStatus });
    },
    setResourceCompatibility(id: string, resourceId: string, compatibilityStatus: CompatibilityStatus) {
      return this.updateResource(id, resourceId, { compatibilityStatus });
    },
    updateChecklistItem(id: string, itemId: string, status: ChecklistItemStatus, options: {
      readonly notApplicableReason?: string | null; readonly notes?: string;
    } = {}) {
      const copy = structuredClone(options);
      return edit(id, (plan, atMs) => {
        if (!plan.checklist.items.some(item => item.id === itemId)) throw new Error(`Checklist item not found: ${itemId}`);
        const items = plan.checklist.items.map(item => item.id === itemId ? {
          ...item, status, notApplicableReason: status === 'NOT_APPLICABLE' ? copy.notApplicableReason?.trim() || null : null,
          notes: copy.notes ?? item.notes, updatedAtMs: atMs,
        } : item);
        const changed = items.find(item => item.id === itemId)!;
        if (changed.required && changed.status === 'NOT_APPLICABLE' && !changed.notApplicableReason) {
          throw new Error('A required checklist item marked not applicable needs a reason.');
        }
        return event({ ...plan, checklist: { ...plan.checklist, items } }, 'updated', 'Preparation checklist updated.', atMs);
      });
    },
    computeOutstandingRequirements(plan: PreJobPlan) { return structuredClone(deriveOutstanding(plan)); },
    computeReadiness(plan: PreJobPlan) { return computePreparationReadiness(withOutstanding(structuredClone(plan))); },
  };
}

export type PreJobPlanningService = ReturnType<typeof createPreJobPlanningService>;
