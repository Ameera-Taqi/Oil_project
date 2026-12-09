import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { createMemoryAssessmentRepository, encodeAssessmentBackup } from '../src/providers/assessment/assessmentRepository';
import { createIndexedDbAssessmentRepository } from '../src/providers/assessment/indexedDbAssessmentRepository';
import { createIndexedDbPlanningRepository } from '../src/providers/planning/indexedDbPlanningRepository';
import { createMemoryPlanningRepository } from '../src/providers/planning/planningRepository';
import { decodeWorkspaceBackup, encodeWorkspaceBackup } from '../src/providers/planning/workspaceBackup';
import { ECOOIL_DB_NAME } from '../src/providers/storage/ecooilDb';
import { createAssessmentService } from '../src/services/assessmentService';
import { createPreJobPlanningService } from '../src/services/preJobPlanningService';

const T0 = Date.UTC(2026, 7, 1);

async function resetDb() {
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(ECOOIL_DB_NAME);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    request.onblocked = () => resolve();
  });
}

afterEach(async () => { await resetDb(); });

async function completedAssessment() {
  const service = createAssessmentService({ repository: createMemoryAssessmentRepository(), now: () => T0 });
  const assessment = await service.createManualAssessment({
    assetId: 'P-101', equipmentTag: 'P-101', equipmentName: 'Pump', title: 'Review', purpose: 'Plan persistence',
  });
  return service.complete(assessment.id, true);
}

describe('Phase 7 planning persistence', () => {
  it('migrates IndexedDB v1 assessments to v2 and preserves them beside plans', async () => {
    await resetDb();
    // Seed a v1-only database (assessments store, version 1).
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open(ECOOIL_DB_NAME, 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore('assessments', { keyPath: 'id' });
      };
      request.onsuccess = () => { request.result.close(); resolve(); };
      request.onerror = () => reject(request.error);
    });

    const assessmentRepo = createIndexedDbAssessmentRepository();
    expect(await assessmentRepo.init()).toMatchObject({ available: true, persistent: true });
    const assessmentService = createAssessmentService({ repository: assessmentRepo, now: () => T0 + 1 });
    const assessment = await assessmentService.createManualAssessment({
      assetId: 'P-101', equipmentTag: 'P-101', equipmentName: 'Pump', title: 'Legacy', purpose: 'Preserve',
    });
    await assessmentService.complete(assessment.id, true);

    const planningRepo = createIndexedDbPlanningRepository();
    expect(await planningRepo.init()).toMatchObject({ available: true, persistent: true });
    const planning = createPreJobPlanningService({ repository: planningRepo, now: () => T0 + 2 });
    const plan = await planning.createFromAssessment(await assessmentService.get(assessment.id) ?? assessment);

    expect(await assessmentRepo.get(assessment.id)).toMatchObject({ id: assessment.id, status: 'COMPLETED' });
    expect(await planningRepo.get(plan.id)).toMatchObject({ id: plan.id, sourceAssessmentId: assessment.id });
  });

  it('round-trips workspace backups including Phase 6 assessment-only JSON', async () => {
    const assessment = await completedAssessment();
    const planning = createPreJobPlanningService({
      repository: createMemoryPlanningRepository(), now: () => T0 + 3,
    });
    const plan = await planning.createFromAssessment(assessment);
    const workspace = encodeWorkspaceBackup({ assessments: [assessment], plans: [plan] });
    const decoded = decodeWorkspaceBackup(workspace);
    expect(decoded.plans[0].id).toBe(plan.id);
    expect(decoded.assessments[0].id).toBe(assessment.id);

    const legacy = encodeAssessmentBackup([assessment]);
    const fromLegacy = decodeWorkspaceBackup(legacy);
    expect(fromLegacy.assessments).toHaveLength(1);
    expect(fromLegacy.plans).toEqual([]);
  });
});
