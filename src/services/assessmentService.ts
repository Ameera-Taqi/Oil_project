import { assessmentObjectId, nextAssessmentReference } from '../config/assessment/id';
import { getSuggestedInspectionPoints, type SuggestedInspectionPointTemplate } from '../config/assessment/suggestedInspectionPoints';
import type { Alert } from '../domain/alerts';
import type { SpatialAnnotation } from '../domain/annotations';
import {
  ASSESSMENT_SCHEMA_VERSION, MAX_ASSESSMENT_EVENTS, type AssessmentEventKind, type AssessmentSummary,
  type MaintenanceAssessment,
} from '../domain/assessment';
import type { ComponentAssessmentState, InspectionObservation, InspectionPoint } from '../domain/inspection';
import type { AssessmentRepository } from '../providers/assessment/assessmentRepository';
import type { IAssetCatalogProvider } from '../providers/contracts';
import { createAssessmentDraftQueue } from './assessmentDraftQueue';
import { buildAssessmentEvidenceSnapshot, type AssessmentEvidenceInput } from './assessmentEvidence';
import { createAssessmentStore } from './assessmentStore';

type Doc = MaintenanceAssessment;
class UneditableAssessmentError extends Error {}
export type ManualAssessmentInput = Pick<Doc, 'assetId' | 'equipmentTag' | 'equipmentName' | 'title' | 'purpose' | 'assessorName'>;
export interface AlertAssessmentInput {
  readonly alert: Alert;
  readonly evidence: AssessmentEvidenceInput;
  readonly suggestedPoints?: ReadonlyArray<SuggestedInspectionPointTemplate>;
}
export type AlertAssessmentResult =
  | { kind: 'created'; assessment: Doc }
  | { kind: 'existing'; summaries: ReadonlyArray<AssessmentSummary> };

const draftKeys = ['title', 'purpose', 'generalNotes', 'priority', 'components', 'inspectionPoints',
  'observations', 'annotations', 'findings', 'unresolvedQuestions', 'dataLimitations'] as const;
type DraftFields = Partial<Pick<Doc, typeof draftKeys[number]>>;
export type AssessmentDraftPatch = DraftFields & { notes?: string; points?: Doc['inspectionPoints'] };

function draftFields({ notes, points, ...fields }: AssessmentDraftPatch): DraftFields {
  for (const key of Object.keys(fields)) {
    if (!draftKeys.some(k => k === key)) throw new Error(`Not an editable draft field: ${key}`);
  }
  return structuredClone({ ...fields, ...(notes !== undefined && { generalNotes: notes }),
    ...(points !== undefined && { inspectionPoints: points }) });
}

type EntityMetadata = 'id' | 'assetId' | 'assessmentId' | 'createdAtMs' | 'updatedAtMs';
type ObservationInput = Omit<InspectionObservation, EntityMetadata>;
type AnnotationInput = Omit<SpatialAnnotation, EntityMetadata>;
type PointInput = Omit<InspectionPoint, EntityMetadata>;

function event(doc: Doc, kind: AssessmentEventKind, message: string, atMs: number): Doc {
  return { ...doc, events: [...doc.events, {
    id: assessmentObjectId('EVT', atMs), assessmentId: doc.id, kind, message, atMs,
  }].slice(-MAX_ASSESSMENT_EVENTS) };
}
function replaceItem<T extends { id: string }>(items: ReadonlyArray<T>, id: string, change: (item: T) => T): T[] {
  if (!items.some(item => item.id === id)) throw new Error(`Item not found: ${id}`);
  return items.map(item => item.id === id ? change(item) : item);
}
function removeItem<T extends { id: string }>(items: ReadonlyArray<T>, id: string): T[] {
  if (!items.some(item => item.id === id)) throw new Error(`Item not found: ${id}`);
  return items.filter(item => item.id !== id);
}

export function computeSummaryProgress(doc: Doc) {
  const points = doc.inspectionPoints;
  return {
    totalComponents: doc.components.length,
    reviewedComponents: doc.components.filter(c => c.state !== 'NOT_REVIEWED').length,
    totalPoints: points.length,
    suggestedPoints: points.filter(p => p.status === 'SUGGESTED').length,
    acceptedPoints: points.filter(p => p.status === 'ACCEPTED').length,
    rejectedPoints: points.filter(p => p.status === 'REJECTED').length,
    observations: doc.observations.length, annotations: doc.annotations.length, findings: doc.findings.length,
    evidenceSnapshots: doc.evidenceSnapshots.length, unresolvedQuestions: doc.unresolvedQuestions.length,
  };
}

// Multiple services can share a repository (for example separate editors of the same record).
const repositoryTails = new WeakMap<AssessmentRepository, Promise<void>>();

export function createAssessmentService({ repository, catalog, now = Date.now }: {
  repository: AssessmentRepository; catalog?: IAssetCatalogProvider; now?: () => number;
}) {
  const store = createAssessmentStore();
  // Serialize read-modify-write and list-before-create, including other tabs where Web Locks are available.
  function enqueue<T>(work: () => Promise<T>): Promise<T> {
    const tail = repositoryTails.get(repository) ?? Promise.resolve();
    const task = tail.then(() => globalThis.navigator?.locks
      ? navigator.locks.request('ecooil-assessment-commands', work) : work());
    repositoryTails.set(repository, task.then(() => {}, () => {}));
    return task;
  }
  const requireDoc = async (id: string) => {
    const doc = await repository.get(id);
    if (!doc) throw new UneditableAssessmentError(`Assessment not found: ${id}`);
    return doc;
  };
  const editTime = (doc: Doc) => Math.max(doc.updatedAtMs, now());
  const errorMessage = (error: unknown) => error instanceof Error ? error.message : String(error);
  const isEditable = (doc: { status: Doc['status'] }) => doc.status === 'DRAFT' || doc.status === 'IN_PROGRESS';

  function validateCatalog(doc: Doc, previous?: Doc) {
    if (!catalog) return;
    // Validate new links without making old records uneditable after a catalog change.
    const links = (d?: Doc) => ({
      components: new Set(d ? [...d.components.map(c => c.componentId), ...d.inspectionPoints.flatMap(p => p.componentIds),
        ...d.annotations.map(a => a.anchor.componentId), ...d.observations.map(o => o.componentId), ...d.findings.map(f => f.componentId)] : []),
      sensors: new Set(d ? [...d.inspectionPoints.map(p => p.sensorId), ...d.annotations.map(a => a.sensorId)] : []),
    });
    const before = links(previous), after = links(doc);
    for (const id of after.components) {
      if (id !== null && !before.components.has(id) && catalog.getComponentById(id)?.assetId !== doc.assetId) {
        throw new Error(`Unknown component for asset: ${id}`);
      }
    }
    for (const id of after.sensors) {
      if (id !== null && !before.sensors.has(id) && catalog.getSensorById(id)?.assetId !== doc.assetId) {
        throw new Error(`Unknown sensor for asset: ${id}`);
      }
    }
  }

  function saved(doc: Doc) {
    const session = store.getState();
    if (session.activeAssessmentId !== doc.id) return;
    if (session.selectedAnnotationId && !doc.annotations.some(a => a.id === session.selectedAnnotationId)) store.selectAnnotation(null);
    if (session.selectedInspectionPointId && !doc.inspectionPoints.some(p => p.id === session.selectedInspectionPointId)) store.selectInspectionPoint(null);
    const dirty = drafts.hasPending(doc.id);
    store.setSaveState(doc.id, { dirty, saveStatus: dirty ? 'unsaved' : 'saved', lastSavedAtMs: doc.updatedAtMs, validationMessages: [] });
  }
  type Change = (doc: Doc, at: number) => Doc;
  async function write(id: string, change: Change): Promise<Doc> {
    const previous = await requireDoc(id);
    if (!isEditable(previous)) throw new UneditableAssessmentError('Assessment is read-only.');
    const at = editTime(previous);
    const doc = { ...change(previous, at), updatedAtMs: at };
    validateCatalog(doc, previous);
    await repository.update(doc);
    saved(doc);
    return doc;
  }
  const drafts = createAssessmentDraftQueue<DraftFields, Doc>(
    (id, patch) => enqueue(() => {
      store.setSaveState(id, { dirty: true, saveStatus: 'saving', validationMessages: [] });
      return write(id, doc => ({ ...doc, ...patch }));
    }),
    id => store.setSaveState(id, { dirty: true, saveStatus: 'unsaved', validationMessages: [] }),
    // Late edits against a closed revision must never be replayed into its successor.
    error => !(error instanceof UneditableAssessmentError),
    (id, error, dirty) => store.setSaveState(id, { dirty, saveStatus: 'error', validationMessages: [errorMessage(error)] }),
  );
  /** Drain pending keystrokes before a lifecycle transition, so a timer cannot write into a closed revision. */
  async function command<T>(id: string, work: () => Promise<T>): Promise<T> {
    try {
      const flush = drafts.flush(id);
      if (flush) await flush;
      return await enqueue(work);
    } catch (error) {
      store.setSaveState(id, { validationMessages: [errorMessage(error)] });
      throw error;
    }
  }
  const edit = (id: string, change: Change) => command(id, () => write(id, change));
  function openDoc(doc: Doc) {
    store.open(doc.id, doc.updatedAtMs);
    if (drafts.hasPending(doc.id)) store.setSaveState(doc.id, { saveStatus: 'unsaved', dirty: true });
    return doc;
  }
  const open = (id: string) => command(id, async () => openDoc(await requireDoc(id)));
  async function blank(input: ManualAssessmentInput): Promise<Doc> {
    if (catalog && !catalog.getAssetById(input.assetId)) throw new Error(`Unknown asset: ${input.assetId}`);
    const at = now(), id = assessmentObjectId('ASM', at);
    const reference = nextAssessmentReference(input.equipmentTag, at, await repository.list());
    const doc: Doc = {
      ...input, schemaVersion: ASSESSMENT_SCHEMA_VERSION, id, reference, status: 'DRAFT', priority: 'NOT_ASSIGNED',
      createdAtMs: at, updatedAtMs: at, completedAtMs: null, revision: 1, dataSource: null, alertRefs: [],
      evidenceSnapshots: [], components: (catalog?.getComponentsForAsset(input.assetId) ?? [])
        .map(c => ({ componentId: c.id, state: 'NOT_REVIEWED' })),
      inspectionPoints: [], observations: [], annotations: [], findings: [], generalNotes: '',
      unresolvedQuestions: [], dataLimitations: [], events: [], revisions: [],
    };
    return event(doc, 'created', 'Virtual assessment created.', at);
  }
  async function create(doc: Doc) {
    validateCatalog(doc);
    await repository.create(doc);
    return openDoc(doc);
  }
  function capture(doc: Doc, input: AssessmentEvidenceInput, at: number): Doc {
    if (input.assetId !== doc.assetId) throw new Error('Captured evidence belongs to another asset.');
    const snapshot = buildAssessmentEvidenceSnapshot({ ...input, id: assessmentObjectId('EVD', at),
      assessmentId: doc.id, capturedAtMs: input.capturedAtMs ?? at });
    const refs = new Map(doc.alertRefs.map(ref => [ref.alertId, ref]));
    for (const ref of snapshot.alertRefs) if (!refs.has(ref.alertId)) refs.set(ref.alertId, ref);
    return event({ ...doc, dataSource: doc.dataSource ?? snapshot.dataSource, alertRefs: [...refs.values()],
      evidenceSnapshots: [...doc.evidenceSnapshots, snapshot] }, 'evidence_captured', 'Historical evidence captured.', at);
  }
  async function fromAlert({ alert, evidence, suggestedPoints }: AlertAssessmentInput): Promise<Doc> {
    const asset = catalog?.getAssetById(alert.assetId);
    let doc = await blank({
      assetId: alert.assetId, equipmentTag: asset?.tag ?? alert.assetId, equipmentName: asset?.name ?? alert.assetId,
      title: alert.title, purpose: `Review the indication: ${alert.title}`,
    });
    doc = capture(doc, { ...evidence, alerts: [alert, ...(evidence.alerts ?? []).filter(a => a.id !== alert.id)] }, doc.createdAtMs);
    const suggestions = suggestedPoints ?? getSuggestedInspectionPoints(alert.inspectionAreaIds, alert.category);
    return create({ ...doc, dataLimitations: [...(evidence.limitations ?? [])],
      components: catalog ? doc.components : [...new Set(alert.componentIds)].map(componentId => ({ componentId, state: 'NOT_REVIEWED' })),
      inspectionPoints: suggestions.map(point => ({
        ...point, id: assessmentObjectId('IP', doc.createdAtMs), assetId: doc.assetId, assessmentId: doc.id,
        sensorId: alert.sensorIds.length === 1 ? alert.sensorIds[0] : null, alertId: alert.id, source: 'monitoring_rule',
        status: 'SUGGESTED', evidenceIds: [doc.evidenceSnapshots[0].id], fieldVerificationRequired: true,
      })),
    });
  }
  const pointStatus = (id: string, pointId: string, status: 'ACCEPTED' | 'REJECTED') =>
    edit(id, doc => ({ ...doc, inspectionPoints: replaceItem(doc.inspectionPoints, pointId, p => ({ ...p, status })) }));

  return {
    store, open, resume: open, get: (id: string) => repository.get(id),
    list: (filter?: Parameters<AssessmentRepository['list']>[0]) => repository.list(filter),
    listByAlert: (alertId: string) => repository.listByAlert(alertId),
    createManualAssessment(input: ManualAssessmentInput) {
      const copy = structuredClone(input);
      return enqueue(async () => create(await blank(copy)));
    },
    createFromAlert(input: AlertAssessmentInput): Promise<AlertAssessmentResult> {
      const copy = structuredClone(input);
      return enqueue(async () => {
        const summaries = (await repository.listByAlert(copy.alert.id)).filter(isEditable);
        return summaries.length ? { kind: 'existing', summaries } : { kind: 'created', assessment: await fromAlert(copy) };
      });
    },
    createFromAlertForceNew(input: AlertAssessmentInput) {
      const copy = structuredClone(input);
      return enqueue(() => fromAlert(copy));
    },
    async updateDraft(id: string, patch: AssessmentDraftPatch) {
      const fields = draftFields(patch);
      // An immediate save can repair a rejected autosave (e.g. fix an invalid field); do
      // not retry the old invalid patch before giving the correction a chance to replace it.
      if (drafts.hasRetainedChanges(id)) {
        const result = drafts.save(id, fields, 0);
        drafts.flush(id);
        return result;
      }
      return edit(id, doc => ({ ...doc, ...fields }));
    },
    async saveDraft(id: string, patch: AssessmentDraftPatch, delayMs = 350) {
      return drafts.save(id, draftFields(patch), delayMs);
    },
    flushDraft: (id: string) => drafts.flush(id),
    acceptInspectionPoint: (id: string, pointId: string) => pointStatus(id, pointId, 'ACCEPTED'),
    rejectInspectionPoint: (id: string, pointId: string) => pointStatus(id, pointId, 'REJECTED'),
    setComponentState(id: string, componentId: string, state: ComponentAssessmentState) {
      return edit(id, doc => ({ ...doc, components: doc.components.some(c => c.componentId === componentId)
        ? doc.components.map(c => c.componentId === componentId ? { componentId, state } : c)
        : [...doc.components, { componentId, state }] }));
    },
    addInspectionPoint(id: string, input: PointInput) {
      const point = structuredClone(input);
      return edit(id, (doc, at) => ({ ...doc, inspectionPoints: [...doc.inspectionPoints, {
        ...point, id: assessmentObjectId('IP', at), assessmentId: id, assetId: doc.assetId,
      }] }));
    },
    updateInspectionPoint(id: string, pointId: string, input: Partial<PointInput>) {
      const patch = structuredClone(input);
      return edit(id, doc => ({ ...doc, inspectionPoints: replaceItem(doc.inspectionPoints, pointId,
        p => ({ ...p, ...patch, id: p.id, assessmentId: id, assetId: doc.assetId })) }));
    },
    removeInspectionPoint(id: string, pointId: string) {
      return edit(id, (doc, at) => {
        const unlink = <T extends InspectionObservation | SpatialAnnotation>(item: T): T =>
          item.inspectionPointId === pointId ? { ...item, inspectionPointId: null, updatedAtMs: at } : item;
        return { ...doc, inspectionPoints: removeItem(doc.inspectionPoints, pointId), annotations: doc.annotations.map(unlink),
          observations: doc.observations.map(unlink), findings: doc.findings.map(unlink) };
      });
    },
    addObservation(id: string, input: ObservationInput) {
      const observation = structuredClone(input);
      return edit(id, (doc, at) => ({ ...doc, observations: [...doc.observations, {
        ...observation, id: assessmentObjectId('OBS', at), assessmentId: id, createdAtMs: at, updatedAtMs: at,
      }] }));
    },
    updateObservation(id: string, itemId: string, input: Partial<ObservationInput>) {
      const patch = structuredClone(input);
      return edit(id, (doc, at) => ({ ...doc, observations: replaceItem(doc.observations, itemId,
        o => ({ ...o, ...patch, id: o.id, assessmentId: id, createdAtMs: o.createdAtMs, updatedAtMs: at })) }));
    },
    removeObservation(id: string, itemId: string) {
      return edit(id, (doc, at) => ({ ...doc, observations: removeItem(doc.observations, itemId),
        findings: doc.findings.map(f => f.observationIds.includes(itemId)
          ? { ...f, observationIds: f.observationIds.filter(o => o !== itemId), updatedAtMs: at } : f) }));
    },
    addAnnotation(id: string, input: AnnotationInput) {
      const annotation = structuredClone(input);
      return edit(id, (doc, at) => ({ ...doc, annotations: [...doc.annotations, {
        ...annotation, id: assessmentObjectId('ANN', at), assetId: doc.assetId, assessmentId: id, createdAtMs: at, updatedAtMs: at,
      }] }));
    },
    updateAnnotation(id: string, itemId: string, input: Partial<AnnotationInput>) {
      const patch = structuredClone(input);
      return edit(id, (doc, at) => ({ ...doc, annotations: replaceItem(doc.annotations, itemId,
        a => ({ ...a, ...patch, id: a.id, assetId: doc.assetId, assessmentId: id, createdAtMs: a.createdAtMs, updatedAtMs: at })) }));
    },
    removeAnnotation: (id: string, itemId: string) => edit(id, doc => ({ ...doc, annotations: removeItem(doc.annotations, itemId) })),
    captureAdditionalEvidence(id: string, input: AssessmentEvidenceInput) {
      const copy = structuredClone(input);
      return edit(id, (doc, at) => capture(doc, copy, at));
    },
    markInProgress(id: string) {
      return edit(id, (doc, at) => doc.status === 'IN_PROGRESS' ? doc
        : event({ ...doc, status: 'IN_PROGRESS' }, 'started', 'Virtual assessment started.', at));
    },
    complete(id: string, confirmed: boolean) {
      return edit(id, (doc, at) => {
        if (confirmed !== true) throw new Error('Explicit confirmation is required to complete the virtual assessment.');
        if (!doc.purpose.trim() || !doc.assetId.trim()) throw new Error('An asset and purpose are required for completion.');
        return event({ ...doc, status: 'COMPLETED', completedAtMs: at }, 'completed', 'Virtual assessment completed.', at);
      });
    },
    reopen(id: string, reason: string) {
      return command(id, async () => {
        const doc = await repository.saveRevision(id, reason, editTime(await requireDoc(id)));
        saved(doc);
        return doc;
      });
    },
    archive(id: string) {
      return command(id, async () => {
        const doc = await repository.archive(id, editTime(await requireDoc(id)));
        saved(doc);
        return doc;
      });
    },
    computeSummaryProgress,
    async exportBackup() { await drafts.flushAll(); return enqueue(() => repository.exportBackup()); },
    importBackup: (json: string) => enqueue(() => repository.importBackup(json)),
  };
}

export type AssessmentService = ReturnType<typeof createAssessmentService>;
