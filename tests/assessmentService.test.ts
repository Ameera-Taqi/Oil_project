import { describe, expect, it, vi } from 'vitest';
import { P101_INSPECTION_AREAS } from '../src/config/monitoring/inspectionAreas';
import { ASSESSMENT_HISTORY_MAX_POINTS, MAX_ASSESSMENT_EVENTS } from '../src/domain/assessment';
import { createMemoryAssessmentRepository } from '../src/providers/assessment/assessmentRepository';
import { buildAssessmentEvidenceSnapshot, buildAssessmentSensorSnapshot } from '../src/services/assessmentEvidence';
import { createAssessmentService } from '../src/services/assessmentService';
import { T0, VT, createConditionHarness } from './helpers/conditionHarness';

const manual = { assetId: 'P-101', equipmentTag: 'P-101', equipmentName: 'Pump', title: 'Review P-101', purpose: '' };
const setup = () => createAssessmentService({ repository: createMemoryAssessmentRepository(), now: () => T0 });
async function alertFixture() {
  const h = await createConditionHarness();
  h.run(T0, 40_000, { [VT]: 5 });
  const alert = structuredClone(h.byRule('TH-VT-101A-BDE')[0]);
  const snapshot = structuredClone(h.service.getSnapshot(VT)!);
  const definition = h.fx.catalog.getSensorById(VT)!;
  const history = structuredClone(h.service.getHistory(VT));
  const thresholdBands = [{ severity: 'MONITOR' as const, lower: { value: 3, inclusive: false } }];
  const sensor = buildAssessmentSensorSnapshot({ snapshot, definition, history, thresholdBands, thresholdText: alert.thresholdText });
  const evidence = { assetId: alert.assetId, providerTimeMs: h.now(), configVersion: alert.configVersion,
    dataSource: alert.dataSource, sensors: [sensor], limitations: ['Fixture data only.'],
    inspectionAreas: structuredClone(P101_INSPECTION_AREAS.filter(a => alert.inspectionAreaIds.includes(a.id))) };
  const service = createAssessmentService({ repository: createMemoryAssessmentRepository(), catalog: h.fx.catalog, now: () => T0 });
  return { h, alert, evidence, service, sensor, snapshot, definition, history, thresholdBands };
}

describe('virtual assessment service', () => {
  it('creates manual drafts with stable identities and date-scoped equipment references', async () => {
    const s = setup();
    const a = await s.createManualAssessment({ ...manual, assessorName: 'Casey' });
    const b = await s.createManualAssessment(manual);
    expect(a.id).toMatch(/^ASM-\d+-[a-f0-9]+$/);
    expect(a).toMatchObject({ reference: 'VA-P101-20260115-001', assessorName: 'Casey', priority: 'NOT_ASSIGNED',
      status: 'DRAFT', revision: 1, dataSource: null, alertRefs: [], evidenceSnapshots: [], events: [{ kind: 'created' }] });
    expect(b.reference).toBe('VA-P101-20260115-002');
    expect(b.id).not.toBe(a.id);
    expect(await s.resume(a.id)).toEqual(a);
    expect(s.store.getState()).toMatchObject({ activeAssessmentId: a.id, mode: 'review', dirty: false });
    expect(await s.list({ assetId: a.assetId, search: a.reference })).toHaveLength(1);
    expect(await s.get('missing')).toBeNull();
    await expect(s.open('missing')).rejects.toThrow(/not found/);
  });

  it('requires purpose and explicit confirmation; reopens a frozen revision and archives read-only', async () => {
    const s = setup();
    const { id } = await s.createManualAssessment(manual);
    await expect(s.complete(id, true)).rejects.toThrow(/purpose/);
    expect(s.store.getState().validationMessages[0]).toMatch(/purpose/);
    await s.updateDraft(id, { purpose: 'Review bearing evidence', notes: 'First review', priority: 'HIGH' });
    await s.markInProgress(id);
    await s.markInProgress(id);
    await expect(s.complete(id, false)).rejects.toThrow(/confirmation/);
    const completed = await s.complete(id, true);
    expect(completed.events.map(e => e.kind)).toEqual(['created', 'started', 'completed']);
    await expect(s.updateDraft(id, { priority: 'URGENT' })).rejects.toThrow(/read-only/);
    await expect(s.saveDraft(id, { notes: 'Late edit to completed revision' }, 0)).rejects.toThrow(/read-only/);
    await expect(s.reopen(id, '   ')).rejects.toThrow(/reason/);
    const reopened = await s.reopen(id, 'Additional review');
    expect(reopened).toMatchObject({ status: 'IN_PROGRESS', revision: 2, completedAtMs: null, generalNotes: 'First review',
      revisions: [{ revision: 1, reason: 'Additional review' }] });
    const { revisions: _history, ...document } = completed;
    expect(reopened.revisions[0].document).toEqual(document);
    await s.updateDraft(id, { notes: 'Second review', priority: 'MEDIUM' });
    const archived = await s.archive(id);
    expect(archived.status).toBe('ARCHIVED');
    expect(archived.events.slice(-2).map(e => e.kind)).toEqual(['reopened', 'archived']);
    expect(archived.revisions[0].document).toEqual(document);
    expect(await s.archive(id)).toEqual(archived);
    await expect(s.updateDraft(id, { notes: 'mutate archive' })).rejects.toThrow();
    await expect(s.reopen(id, 'Again')).rejects.toThrow();
  });

  it('offers existing open assessments, handles a concurrent click, and only duplicates on request', async () => {
    const { service, alert, evidence } = await alertFixture();
    const [first, second] = await Promise.all([service.createFromAlert({ alert, evidence }), service.createFromAlert({ alert, evidence })]);
    if (first.kind !== 'created') throw new Error('Expected initial assessment');
    expect(second).toMatchObject({ kind: 'existing', summaries: [{ id: first.assessment.id }] });
    await service.markInProgress(first.assessment.id);
    const forced = await service.createFromAlertForceNew({ alert, evidence });
    expect(forced.reference).not.toBe(first.assessment.reference);
    expect(await service.listByAlert(alert.id)).toHaveLength(2);
    await service.archive(forced.id);
    await service.complete(first.assessment.id, true);
    expect((await service.createFromAlert({ alert, evidence })).kind).toBe('created');
  });

  it('coordinates list-before-create decisions across service instances sharing the repository', async () => {
    const repository = createMemoryAssessmentRepository();
    const { alert, evidence } = await alertFixture();
    const services = [createAssessmentService({ repository }), createAssessmentService({ repository })];
    const results = await Promise.all(services.map(service => service.createFromAlert({ alert, evidence })));
    expect(results.map(r => r.kind).sort()).toEqual(['created', 'existing']);
    expect(await repository.listByAlert(alert.id)).toHaveLength(1);
  });

  it('captures detached evidence before async writes and retains the original alert across a new run', async () => {
    const { service, alert, evidence, history, thresholdBands, snapshot, sensor } = await alertFixture();
    const simulation = { scenarioId: 'bearing-trend', seed: 51, runId: 1 };
    const simulatedAlert = { ...alert, dataSource: { providerId: 'sim', kind: 'simulation', isSimulated: true } };
    const input = { ...evidence, dataSource: simulatedAlert.dataSource, simulation, alerts: [simulatedAlert] };
    const immutable = buildAssessmentEvidenceSnapshot({ ...input, assessmentId: 'asm', id: 'snapshot', capturedAtMs: T0 });
    const expected = structuredClone(immutable);
    const creation = service.createFromAlert({ alert: simulatedAlert, evidence: input });
    // The scenario and its owned buffers change while the initial database lookup is still pending.
    simulatedAlert.title = 'New run title';
    Object.assign(simulatedAlert.latestEvidence[0], { value: -99 });
    Object.assign(history[0], { value: -900 });
    Object.assign(snapshot.trend, { mean: -1 });
    thresholdBands[0].lower.value = 999;
    simulation.scenarioId = 'new-scenario';
    simulation.runId++;
    Object.assign(evidence.inspectionAreas[0], { label: 'New inspection area' });
    evidence.limitations[0] = 'New limitations';
    expect(immutable).toEqual(expected);
    expect(sensor.history.points[0].value).not.toBe(-900);
    expect(sensor.trend?.mean).not.toBe(-1);
    expect(sensor.thresholdBands[0].lower?.value).toBe(3);
    const result = await creation;
    if (result.kind !== 'created') throw new Error('Expected new assessment');
    const { id, evidenceSnapshots: [first] } = result.assessment;
    expect(first).toEqual({ ...expected, id: first.id, assessmentId: id });
    const next = await service.captureAdditionalEvidence(id, { ...input, configVersion: 'demo-v2' });
    expect(next.evidenceSnapshots[0]).toEqual(first);
    expect(next.evidenceSnapshots[1]).toMatchObject({ simulation, configVersion: 'demo-v2', alertRefs: [{ title: 'New run title' }] });
    expect(next.alertRefs).toEqual(first.alertRefs);
    await expect(service.updateDraft(id, { evidenceSnapshots: [] } as never)).rejects.toThrow(/editable/);
    expect((await service.get(id))?.evidenceSnapshots).toEqual(next.evidenceSnapshots);
    // A caller may also supply a previously detached capture; keep its reference and original capture time.
    const prepared = await service.captureAdditionalEvidence(id, { ...first, capturedAtMs: T0 - 20 });
    expect(prepared.evidenceSnapshots.at(-1)).toMatchObject({ alertRefs: first.alertRefs, capturedAtMs: T0 - 20 });
  });

  it('captures only bounded provider-time history; disconnected values stay null', async () => {
    const { snapshot, definition, history } = await alertFixture();
    const end = snapshot.evaluatedAtMs;
    const samples = Array.from({ length: 301 }, (_, i) => ({ ...history[0], timestampMs: end - (300 - i) * 1000, value: i }));
    samples.push({ ...samples[0], timestampMs: end - 16 * 60_000 }, { ...samples[0], timestampMs: end + 1 });
    const capture = buildAssessmentSensorSnapshot({ snapshot: { ...snapshot, availability: 'disconnected' }, definition, history: samples.reverse() });
    expect(capture).toMatchObject({ value: null, lastValidValue: snapshot.lastValid!.value, thresholdBands: [],
      history: { sourcePointCount: 301, toMs: end } });
    expect(capture.history.points).toHaveLength(ASSESSMENT_HISTORY_MAX_POINTS);
    expect(capture.history.points[0].value).toBe(0);
    expect(capture.history.points.at(-1)?.value).toBe(300);
  });

  it('tracks suggestion decisions, proposed priority, and component review without changing the alert', async () => {
    const { service, alert, evidence } = await alertFixture();
    const doc = await service.createFromAlertForceNew({ alert, evidence });
    const [a, b] = doc.inspectionPoints;
    expect(doc.inspectionPoints.every(p => p.status === 'SUGGESTED' && p.fieldVerificationRequired)).toBe(true);
    await service.acceptInspectionPoint(doc.id, a.id);
    await service.rejectInspectionPoint(doc.id, b.id);
    await service.updateInspectionPoint(doc.id, a.id, { priority: 'HIGH' });
    await expect(service.setComponentState(doc.id, 'other:asset', 'VIRTUALLY_REVIEWED')).rejects.toThrow(/component/);
    const next = await service.setComponentState(doc.id, a.componentIds[0], 'FIELD_INSPECTION_RECOMMENDED');
    expect(next.priority).toBe('NOT_ASSIGNED');
    expect(next.inspectionPoints[0]).toMatchObject({ priority: 'HIGH', status: 'ACCEPTED', evidenceIds: [doc.evidenceSnapshots[0].id] });
    expect(service.computeSummaryProgress(next)).toMatchObject({ totalPoints: doc.inspectionPoints.length,
      reviewedComponents: 1, acceptedPoints: 1, rejectedPoints: 1, suggestedPoints: doc.inspectionPoints.length - 2 });
    expect(alert.state).toBe('ACTIVE');
  });

  it('edits linked observations and local annotations and detaches links when a point is removed', async () => {
    const service = setup();
    const { id } = await service.createManualAssessment(manual);
    const { inspectionPoints: [point] } = await service.addInspectionPoint(id, { title: 'Review mounting', description: '',
      reason: '', componentIds: [], sensorId: null, alertId: null, inspectionAreaId: null, evidenceIds: [],
      source: 'user', status: 'ACCEPTED', priority: 'LOW', fieldVerificationRequired: true });
    const { observations: [obs] } = await service.addObservation(id, { componentId: null, inspectionPointId: point.id,
      text: 'Mount not visible', category: 'observed_virtual', evidenceIds: [] });
    const { annotations: [ann] } = await service.addAnnotation(id, { inspectionPointId: point.id, sensorId: null,
      title: 'Mount', category: 'general', text: '', priority: 'LOW', anchor: { componentId: 'P-101:baseplate', localPosition: { x: 1, y: 2, z: 3 } } });
    await service.updateDraft(id, { findings: [{ ...obs, id: 'finding', observationIds: [obs.id] }], unresolvedQuestions: ['Field access?'], dataLimitations: ['No site survey'] });
    await Promise.all([
      service.updateObservation(id, obs.id, { category: 'insufficient_information' }),
      service.updateAnnotation(id, ann.id, { text: 'Verify access' }),
    ]);
    service.store.selectInspectionPoint(point.id);
    service.store.selectAnnotation(ann.id);
    const next = await service.removeInspectionPoint(id, point.id);
    expect(next).toMatchObject({ observations: [{ category: 'insufficient_information', inspectionPointId: null }],
      findings: [{ inspectionPointId: null }], annotations: [{ text: 'Verify access', inspectionPointId: null }] });
    expect(service.store.getState().selectedInspectionPointId).toBeNull();
    expect((await service.removeObservation(id, obs.id)).findings[0].observationIds).toEqual([]);
    await service.removeAnnotation(id, ann.id);
    expect(service.store.getState().selectedAnnotationId).toBeNull();
    await expect(service.updateAnnotation(id, ann.id, {})).rejects.toThrow(/not found/);
  });

  it('coalesces draft writes, notifies subscribers, and flushes before completing', async () => {
    const repository = createMemoryAssessmentRepository();
    const update = vi.spyOn(repository, 'update');
    const s = createAssessmentService({ repository, now: () => T0 });
    const { id } = await s.createManualAssessment(manual);
    const states: string[] = [];
    const unsubscribe = s.store.subscribe(session => states.push(session.saveStatus));
    const first = s.saveDraft(id, { purpose: 'Review', notes: 'one' }, 60_000);
    const second = s.saveDraft(id, { notes: 'two' }, 60_000);
    expect(s.store.getState()).toMatchObject({ dirty: true, saveStatus: 'unsaved' });
    await s.complete(id, true);
    expect(await first).toEqual(await second);
    expect(await s.get(id)).toMatchObject({ purpose: 'Review', generalNotes: 'two', status: 'COMPLETED' });
    expect(states).toContain('saving');
    expect(update).toHaveBeenCalledTimes(2);
    expect(s.store.getState()).toMatchObject({ dirty: false, saveStatus: 'saved', lastSavedAtMs: T0 });
    unsubscribe();
    const length = states.length;
    s.store.close();
    expect(states).toHaveLength(length);
  });

  it('retains failed autosaves for retry and never marks another active document saved', async () => {
    const repo = createMemoryAssessmentRepository();
    const s = createAssessmentService({ repository: repo, now: () => T0 });
    const { id } = await s.createManualAssessment(manual);
    vi.spyOn(repo, 'update').mockRejectedValueOnce(new Error('Quota exceeded'));
    await expect(s.saveDraft(id, { notes: 'Retain me' }, 0)).rejects.toThrow(/Quota/);
    expect(s.store.getState()).toMatchObject({ dirty: true, saveStatus: 'error', validationMessages: ['Quota exceeded'] });
    const other = await s.createManualAssessment(manual);
    const unchanged = s.store.getState();
    const saved = await s.saveDraft(id, { priority: 'HIGH' }, 0);
    expect(saved).toMatchObject({ generalNotes: 'Retain me', priority: 'HIGH' });
    expect(s.store.getState()).toEqual(unchanged);
    expect(s.store.getState().activeAssessmentId).toBe(other.id);
  });

  it('allows immediate validation corrections without discarding other pending edits', async () => {
    const s = setup();
    const { id } = await s.createManualAssessment(manual);
    await expect(s.saveDraft(id, { priority: 'invalid' as never, notes: 'Still needed' }, 0)).rejects.toThrow();
    expect((await s.get(id))?.generalNotes).toBe('');
    expect(await s.updateDraft(id, { priority: 'HIGH' })).toMatchObject({ priority: 'HIGH', generalNotes: 'Still needed' });
    expect(s.store.getState()).toMatchObject({ dirty: false, saveStatus: 'saved', validationMessages: [] });
  });

  it('bounds lifecycle events without dropping the evidence to which the document refers', async () => {
    const s = setup();
    const { id } = await s.createManualAssessment(manual);
    const evidence = { assetId: manual.assetId, providerTimeMs: T0, configVersion: 'v1',
      dataSource: { providerId: 'fixture', kind: 'fixture', isSimulated: false } };
    for (let i = 0; i < MAX_ASSESSMENT_EVENTS + 1; i++) await s.captureAdditionalEvidence(id, evidence);
    const doc = (await s.get(id))!;
    expect(doc.events).toHaveLength(MAX_ASSESSMENT_EVENTS);
    expect(doc.events[0].kind).toBe('evidence_captured');
    expect(new Set(doc.events.map(e => e.id)).size).toBe(MAX_ASSESSMENT_EVENTS);
    expect(doc.evidenceSnapshots).toHaveLength(MAX_ASSESSMENT_EVENTS + 1);
  });
});
