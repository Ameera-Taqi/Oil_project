import {
  type PlanningListFilter, type PlanningRepository, type PreJobPlan, type PreJobPlanId, type PreJobPlanSummary,
} from '../../domain/preJobPlan';
import { assertValidPlan, assertValidPlanUpdate } from './planningValidation';

export type { PlanningRepository } from '../../domain/preJobPlan';
export { assertValidPlan, assertValidPlanUpdate } from './planningValidation';

export function summarizePlan(plan: PreJobPlan): PreJobPlanSummary {
  const {
    id, reference, sourceAssessmentId, sourceAssessmentRevision, assetId, equipmentTag,
    title, status, revision, createdAtMs, updatedAtMs,
  } = plan;
  return {
    id, reference, sourceAssessmentId, sourceAssessmentRevision, assetId, equipmentTag,
    title, status, revision, createdAtMs, updatedAtMs,
  };
}

export function filterPlanSummaries(
  items: ReadonlyArray<PreJobPlanSummary>, filter: PlanningListFilter = {},
): PreJobPlanSummary[] {
  const search = filter.search?.trim().toLowerCase();
  return items.filter(item => (!filter.assetId || item.assetId === filter.assetId)
    && (!filter.sourceAssessmentId || item.sourceAssessmentId === filter.sourceAssessmentId)
    && (!filter.status || item.status === filter.status)
    && (!search || [item.reference, item.title, item.assetId, item.equipmentTag]
      .some(value => value.toLowerCase().includes(search))))
    .sort((a, b) => b.updatedAtMs - a.updatedAtMs || a.id.localeCompare(b.id));
}

export function createPlanningRevision(record: PreJobPlan, reason: string, atMs: number): PreJobPlan {
  if (record.status !== 'FINALIZED') throw new Error('Only a finalized plan can start a new revision.');
  if (!reason.trim()) throw new Error('A planning revision needs a reason.');
  if (!Number.isFinite(atMs) || atMs < record.updatedAtMs) throw new Error('Invalid planning revision time.');
  const { revisions, ...document } = record;
  const revision = record.revision + 1;
  const next: PreJobPlan = {
    ...document, revision, status: 'IN_PREPARATION', reviewedAtMs: null, finalizedAtMs: null, updatedAtMs: atMs,
    revisions: [...revisions, { revision: record.revision, reason: reason.trim(), savedAtMs: atMs, document }],
    events: [...record.events, {
      id: `${record.id}:${revision}:revised`, planId: record.id, kind: 'revised',
      atMs, message: reason.trim(),
    }],
  };
  assertValidPlan(next);
  return next;
}

export function archivePlan(record: PreJobPlan, atMs: number): PreJobPlan {
  if (record.status === 'ARCHIVED') return record;
  if (!Number.isFinite(atMs) || atMs < record.updatedAtMs) throw new Error('Invalid planning archive time.');
  const next: PreJobPlan = {
    ...record, status: 'ARCHIVED', updatedAtMs: atMs,
    events: [...record.events, {
      id: `${record.id}:${record.revision}:archived`, planId: record.id, kind: 'archived',
      atMs, message: 'Pre-job plan archived.',
    }],
  };
  assertValidPlan(next);
  return next;
}

export function createMemoryPlanningRepository(): PlanningRepository {
  const records = new Map<PreJobPlanId, PreJobPlan>();
  const requireRecord = (id: PreJobPlanId) => {
    const record = records.get(id);
    if (!record) throw new Error(`Pre-job plan not found: ${id}`);
    return record;
  };
  const store = (plan: PreJobPlan) => {
    assertValidPlan(plan);
    records.set(plan.id, structuredClone(plan));
  };
  return {
    async create(plan) {
      if (records.has(plan.id)) throw new Error(`Pre-job plan ID already exists: ${plan.id}`);
      store(plan);
    },
    async get(id) { return structuredClone(records.get(id) ?? null); },
    async list(filter) { return structuredClone(filterPlanSummaries([...records.values()].map(summarizePlan), filter)); },
    async update(plan) {
      assertValidPlanUpdate(requireRecord(plan.id), plan);
      records.set(plan.id, structuredClone(plan));
    },
    async createRevision(id, reason, atMs = Date.now()) {
      const next = createPlanningRevision(requireRecord(id), reason, atMs);
      store(next);
      return structuredClone(next);
    },
    async archive(id, atMs = Date.now()) {
      const next = archivePlan(requireRecord(id), atMs);
      store(next);
      return structuredClone(next);
    },
  };
}
