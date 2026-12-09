/**
 * Replaceable persistence port. A returned promise resolves only after the whole change
 * commits. A memory repository is deliberately non-durable; never label it as device storage.
 */
import {
  ASSESSMENT_SCHEMA_VERSION, MAX_ASSESSMENT_EVENTS,
  type AssessmentDocument, type AssessmentEventKind, type AssessmentId, type AssessmentStatus,
  type AssessmentStorageStatus, type AssessmentSummary, type MaintenanceAssessment,
} from '../../domain/assessment';
import { assertValidAssessment } from './assessmentValidation';

export { assertValidAssessment } from './assessmentValidation';

export interface AssessmentListFilter {
  readonly assetId?: string;
  readonly status?: AssessmentStatus;
  readonly search?: string;
}

export interface AssessmentRepository {
  init(): Promise<AssessmentStorageStatus>;
  create(assessment: MaintenanceAssessment): Promise<void>;
  get(id: AssessmentId): Promise<MaintenanceAssessment | null>;
  list(filter?: AssessmentListFilter): Promise<ReadonlyArray<AssessmentSummary>>;
  update(assessment: MaintenanceAssessment): Promise<void>;
  /** Atomically preserve the completed document and reopen a new in-progress revision. */
  saveRevision(id: AssessmentId, reason: string, atMs?: number): Promise<MaintenanceAssessment>;
  /** Archive rather than delete. The caller collects explicit confirmation. */
  archive(id: AssessmentId, atMs?: number): Promise<MaintenanceAssessment>;
  listByAlert(alertId: string): Promise<ReadonlyArray<AssessmentSummary>>;
  /** Versioned JSON for manual transfer, not a Phase 7 assessment report. */
  exportBackup(): Promise<string>;
  /** Additive and atomic. Any malformed record or conflicting ID rejects the entire import. */
  importBackup(json: string): Promise<number>;
}

export function summarizeAssessment(record: MaintenanceAssessment): AssessmentSummary {
  const { id, reference, assetId, equipmentTag, title, status, priority, createdAtMs, updatedAtMs, revision } = record;
  return { id, reference, assetId, equipmentTag, title, status, priority, createdAtMs, updatedAtMs, revision,
    alertIds: record.alertRefs.map(ref => ref.alertId) };
}

export function filterAssessmentSummaries(
  summaries: ReadonlyArray<AssessmentSummary>, filter: AssessmentListFilter = {},
): AssessmentSummary[] {
  const search = filter.search?.trim().toLowerCase();
  return summaries.filter(s => (!filter.assetId || filter.assetId === s.assetId)
    && (!filter.status || filter.status === s.status)
    && (!search || [s.reference, s.title, s.assetId, s.equipmentTag, ...s.alertIds]
      .some(value => value.toLowerCase().includes(search))))
    .sort((a, b) => b.updatedAtMs - a.updatedAtMs || a.id.localeCompare(b.id));
}

const BACKUP_FORMAT = 'ecooil-assessment-backup';
export function encodeAssessmentBackup(records: ReadonlyArray<MaintenanceAssessment>): string {
  records.forEach(record => assertValidAssessment(record));
  return JSON.stringify({ format: BACKUP_FORMAT, schemaVersion: ASSESSMENT_SCHEMA_VERSION, assessments: records });
}

export function decodeAssessmentBackup(json: string): MaintenanceAssessment[] {
  const data: unknown = JSON.parse(json);
  if (!data || typeof data !== 'object' || !('format' in data) || data.format !== BACKUP_FORMAT
    || !('schemaVersion' in data) || data.schemaVersion !== ASSESSMENT_SCHEMA_VERSION
    || !('assessments' in data) || !Array.isArray(data.assessments)) throw new Error('Unsupported assessment backup format or schema.');
  const ids = new Set<string>();
  return data.assessments.map((value: unknown) => {
    assertValidAssessment(value);
    if (ids.has(value.id)) throw new Error(`Duplicate assessment ID in backup: ${value.id}`);
    ids.add(value.id);
    return value;
  });
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(k => Object.hasOwn(b, k)
    && sameValue((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/** Repositories must not allow ordinary saves to rewrite captured evidence or revision history. */
export function assertAssessmentUpdate(previous: MaintenanceAssessment, next: MaintenanceAssessment): void {
  assertValidAssessment(next);
  if (previous.status === 'ARCHIVED' || previous.status === 'COMPLETED') throw new Error('Assessment is read-only.');
  if (next.status === 'ARCHIVED') throw new Error('Use the explicit archive operation.');
  if (previous.status === 'IN_PROGRESS' && next.status === 'DRAFT') throw new Error('Cannot return an in-progress assessment to draft.');
  if (previous.id !== next.id || previous.assetId !== next.assetId || previous.reference !== next.reference
    || previous.createdAtMs !== next.createdAtMs || previous.revision !== next.revision
    || next.updatedAtMs < previous.updatedAtMs || !sameValue(previous.revisions, next.revisions)) {
    throw new Error('Assessment identity, revision history or edit time conflict.');
  }
  if (!previous.evidenceSnapshots.every((snapshot, i) => sameValue(snapshot, next.evidenceSnapshots[i]))
    || !previous.alertRefs.every((ref, i) => sameValue(ref, next.alertRefs[i]))) {
    throw new Error('Previously captured evidence and alert references are immutable.');
  }
}

function appendEvent(doc: AssessmentDocument, kind: AssessmentEventKind, message: string, atMs: number) {
  if (!Number.isFinite(atMs) || atMs < doc.updatedAtMs) throw new Error('Invalid assessment change time.');
  const event = { id: `${doc.id}:${doc.revision}:${kind}`, assessmentId: doc.id, kind, message, atMs };
  return [...doc.events, event].slice(-MAX_ASSESSMENT_EVENTS);
}

export function reopenAssessmentRecord(record: MaintenanceAssessment, reason: string, atMs: number): MaintenanceAssessment {
  if (record.status !== 'COMPLETED') throw new Error('Only a completed virtual assessment can be reopened.');
  if (!reason.trim()) throw new Error('An assessment revision needs a reason.');
  const { revisions, ...document } = record;
  return {
    ...document, revision: record.revision + 1, status: 'IN_PROGRESS', completedAtMs: null, updatedAtMs: atMs,
    revisions: [...revisions, { revision: record.revision, reason: reason.trim(), savedAtMs: atMs, document }],
    events: appendEvent(document, 'reopened', reason.trim(), atMs),
  };
}

export function archiveAssessmentRecord(record: MaintenanceAssessment, atMs: number): MaintenanceAssessment {
  if (record.status === 'ARCHIVED') return record;
  return { ...record, status: 'ARCHIVED', updatedAtMs: atMs,
    events: appendEvent(record, 'archived', 'Virtual assessment archived.', atMs) };
}

export function createMemoryAssessmentRepository(): AssessmentRepository {
  const records = new Map<AssessmentId, MaintenanceAssessment>();
  const requireRecord = (id: AssessmentId) => {
    const record = records.get(id);
    if (!record) throw new Error(`Assessment not found: ${id}`);
    return record;
  };
  const summaries = () => Array.from(records.values(), summarizeAssessment);
  const store = (record: MaintenanceAssessment) => {
    assertValidAssessment(record);
    records.set(record.id, structuredClone(record));
  };
  return {
    async init() { return { backend: 'memory', available: true, persistent: false, message: 'In-memory session only.' }; },
    async create(record) {
      if (records.has(record.id)) throw new Error(`Assessment ID already exists: ${record.id}`);
      store(record);
    },
    async get(id) { return structuredClone(records.get(id) ?? null); },
    async list(filter) { return filterAssessmentSummaries(summaries(), filter); },
    async update(record) {
      assertAssessmentUpdate(requireRecord(record.id), record);
      records.set(record.id, structuredClone(record));
    },
    async saveRevision(id, reason, atMs = Date.now()) {
      const next = reopenAssessmentRecord(requireRecord(id), reason, atMs);
      store(next);
      return structuredClone(next);
    },
    async archive(id, atMs = Date.now()) {
      const next = archiveAssessmentRecord(requireRecord(id), atMs);
      store(next);
      return structuredClone(next);
    },
    async listByAlert(id) { return filterAssessmentSummaries(summaries().filter(s => s.alertIds.includes(id))); },
    async exportBackup() { return encodeAssessmentBackup(Array.from(records.values())); },
    async importBackup(json) {
      const additions = decodeAssessmentBackup(json);
      for (const record of additions) {
        if (records.has(record.id)) throw new Error(`Assessment ID already exists: ${record.id}`);
      }
      // Validation and conflict checks completed before the first write. Parsed records
      // have no aliases outside this call; there is no await inside the commit.
      for (const record of additions) records.set(record.id, record);
      return additions.length;
    },
  };
}
