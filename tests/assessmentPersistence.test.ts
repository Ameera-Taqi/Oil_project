import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { createMemoryAssessmentRepository, encodeAssessmentBackup } from '../src/providers/assessment/assessmentRepository';
import { createIndexedDbAssessmentRepository } from '../src/providers/assessment/indexedDbAssessmentRepository';
import { createAssessmentService } from '../src/services/assessmentService';

const manual = { assetId: 'P-101', equipmentTag: 'P-101', equipmentName: 'Pump', title: 'Review pump', purpose: 'Review mounting' };
const evidence = { assetId: manual.assetId, providerTimeMs: 99, configVersion: 'demo-v1',
  dataSource: { providerId: 'fx', kind: 'fixture', isSimulated: false }, limitations: ['Fixture data'] };

async function resetIndexedDb(name = 'ecooil-assessments') {
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    request.onblocked = () => resolve();
  });
}

afterEach(async () => {
  await resetIndexedDb();
});

describe('assessment repository contract', () => {
  it('distinguishes session-only storage and returns detached data', async () => {
    const repo = createMemoryAssessmentRepository();
    expect(await repo.init()).toMatchObject({ backend: 'memory', available: true, persistent: false });
    const s = createAssessmentService({ repository: repo });
    const doc = await s.createManualAssessment(manual);
    await expect(repo.create(doc)).rejects.toThrow(/exists/);
    Object.assign(doc, { title: 'External mutation' });
    expect((await repo.get(doc.id))?.title).toBe(manual.title);
    const snapshot = await s.captureAdditionalEvidence(doc.id, evidence);
    Object.assign(snapshot.evidenceSnapshots[0], { configVersion: 'changed' });
    await expect(repo.update(snapshot)).rejects.toThrow(/immutable/);
    const original = (await repo.get(doc.id))!;
    expect(original.evidenceSnapshots[0].configVersion).toBe('demo-v1');
    await expect(repo.update({ ...original, evidenceSnapshots: [] })).rejects.toThrow(/immutable/);
    expect(await repo.list({ search: 'unrelated' })).toEqual([]);
  });

  it('round-trips an archived aggregate and revision history through service backup APIs', async () => {
    const s = createAssessmentService({ repository: createMemoryAssessmentRepository() });
    const { id } = await s.createManualAssessment(manual);
    await s.captureAdditionalEvidence(id, evidence);
    await s.complete(id, true);
    await s.reopen(id, 'Check access');
    const pending = s.saveDraft(id, { notes: 'Unexported change' }, 60_000);
    const json = await s.exportBackup();
    const next = await pending;
    const target = createAssessmentService({ repository: createMemoryAssessmentRepository() });
    expect(await target.importBackup(json)).toBe(1);
    expect(await target.get(id)).toEqual(next);
    const archived = await s.archive(id);
    const final = createMemoryAssessmentRepository();
    expect(await final.importBackup(await s.exportBackup())).toBe(1);
    expect(await final.get(id)).toEqual(archived);
    expect(await final.list({ status: 'IN_PROGRESS' })).toEqual([]);
  });

  it('rejects a conflicting ID, duplicate ID, malformed nested record, or unsupported version atomically', async () => {
    const s = createAssessmentService({ repository: createMemoryAssessmentRepository() });
    const a = await s.createManualAssessment(manual);
    const b = await s.createManualAssessment(manual);
    const target = createMemoryAssessmentRepository();
    await target.create(b);
    const json = encodeAssessmentBackup([a, b]);
    await expect(target.importBackup(json)).rejects.toThrow(/exists/);
    await expect(target.importBackup(encodeAssessmentBackup([a, a]))).rejects.toThrow(/Duplicate/);
    const malformed = JSON.parse(json);
    malformed.assessments[1].events[0].assessmentId = 'another-assessment';
    await expect(target.importBackup(JSON.stringify(malformed))).rejects.toThrow();
    await expect(target.importBackup(JSON.stringify({ ...malformed, schemaVersion: 999 }))).rejects.toThrow(/schema/);
    expect(await target.get(a.id)).toBeNull();
    expect(await target.get(b.id)).toEqual(b);
  });

  it('reports unavailable IndexedDB and does not fall back on writes', async () => {
    const original = globalThis.indexedDB;
    // Simulate environments where IndexedDB is missing (private mode / unsupported hosts).
    Object.defineProperty(globalThis, 'indexedDB', { configurable: true, writable: true, value: undefined });
    try {
      const repo = createIndexedDbAssessmentRepository();
      expect(await repo.init()).toMatchObject({
        backend: 'indexeddb', available: false, persistent: false, message: expect.stringMatching(/unavailable/i),
      });
      await expect(repo.importBackup(encodeAssessmentBackup([]))).rejects.toThrow(/unavailable/i);
    } finally {
      Object.defineProperty(globalThis, 'indexedDB', { configurable: true, writable: true, value: original });
    }
  });

  it('commits IndexedDB revisions and aborts conflicting multi-record imports', async () => {
    await resetIndexedDb();
    const repo = createIndexedDbAssessmentRepository();
    expect(await repo.init()).toMatchObject({ backend: 'indexeddb', available: true, persistent: true });
    const s = createAssessmentService({ repository: repo });
    const doc = await s.createManualAssessment(manual);
    const captured = await s.captureAdditionalEvidence(doc.id, evidence);
    await expect(repo.update({ ...captured, evidenceSnapshots: [] })).rejects.toThrow(/immutable/);
    await s.complete(doc.id, true);
    const next = await s.reopen(doc.id, 'Additional check');
    const secondConnection = createIndexedDbAssessmentRepository();
    expect(await secondConnection.get(doc.id)).toEqual(next);
    const fresh = await createAssessmentService({ repository: createMemoryAssessmentRepository() }).createManualAssessment(manual);
    await expect(repo.importBackup(encodeAssessmentBackup([fresh, next]))).rejects.toThrow();
    expect(await secondConnection.get(fresh.id)).toBeNull();
    expect(await repo.importBackup(encodeAssessmentBackup([fresh]))).toBe(1);
    expect(await secondConnection.get(fresh.id)).toEqual(fresh);
    expect(await repo.list({ search: doc.reference })).toContainEqual(expect.objectContaining({ id: doc.id }));
    await s.archive(doc.id);
    await expect(repo.update(next)).rejects.toThrow(/read-only/);
    expect(JSON.parse(await repo.exportBackup()).assessments).toContainEqual(
      expect.objectContaining({ id: doc.id, status: 'ARCHIVED' }),
    );
  });
});
