import { describe, expect, it } from 'vitest';
import { SPARE_PARTS_CATALOG } from '../src/config/maintenance/sparePartsCatalog';
import { RESOURCE_SUGGESTION_RULES, validateSuggestionRules } from '../src/config/maintenance/suggestionRules';
import { TOOLS_CATALOG } from '../src/config/maintenance/toolsCatalog';
import { ECOOIL_VPA_REPORT_TITLE, PRE_JOB_REPORT_SCHEMA_VERSION, cloneReportSnapshot } from '../src/domain/preJobReport';
import { computePreparationReadiness } from '../src/domain/preparationChecklist';
import { createMemoryAssessmentRepository } from '../src/providers/assessment/assessmentRepository';
import { createMemoryPlanningRepository } from '../src/providers/planning/planningRepository';
import { assertValidPlan } from '../src/providers/planning/planningValidation';
import { createAssessmentService } from '../src/services/assessmentService';
import { createPreJobPlanningService } from '../src/services/preJobPlanningService';
import { generateResourceSuggestions } from '../src/services/resourceSuggestionEngine';

const T0 = Date.UTC(2026, 6, 1);
const manual = {
  assetId: 'P-101', equipmentTag: 'P-101', equipmentName: 'Pump', title: 'Review pump',
  purpose: 'Review elevated vibration evidence',
};

async function assessmentFixture(completed = true) {
  const service = createAssessmentService({ repository: createMemoryAssessmentRepository(), now: () => T0 });
  const assessment = await service.createManualAssessment(manual);
  const withPoint = await service.addInspectionPoint(assessment.id, {
    componentIds: ['P-101:bearing_housing', 'P-101:bearing_de'], sensorId: null, alertId: null,
    inspectionAreaId: 'vibration', title: 'Verify elevated vibration', description: '',
    reason: 'Elevated vibration requires physical verification.', source: 'user', priority: 'HIGH',
    status: 'ACCEPTED', evidenceIds: [], fieldVerificationRequired: true,
  });
  const withObservation = await service.addObservation(assessment.id, {
    componentId: 'P-101:bearing_housing', inspectionPointId: withPoint.inspectionPoints[0].id,
    text: 'Elevated bearing temperature should also be checked.', category: 'indicated_telemetry', evidenceIds: [],
  });
  await service.updateDraft(assessment.id, {
    priority: 'HIGH', unresolvedQuestions: ['Confirm site access.'], dataLimitations: ['No physical inspection.'],
  });
  return completed ? service.complete(assessment.id, true) : withObservation;
}

describe('Phase 7 pre-job planning foundation', () => {
  it('creates a detached plan with captured assessment references and blocks an active duplicate', async () => {
    const assessment = await assessmentFixture();
    const repository = createMemoryPlanningRepository();
    const service = createPreJobPlanningService({ repository, now: () => T0 + 1 });
    const plan = await service.createFromAssessment(assessment, { equipmentLocation: 'GC-1' });
    expect(plan).toMatchObject({
      reference: 'VPA-0001', sourceAssessmentId: assessment.id, sourceAssessmentRevision: assessment.revision,
      sourceAssessmentIsProvisional: false, status: 'DRAFT', revision: 1,
      assessmentCapture: { priority: 'HIGH', unresolvedQuestions: ['Confirm site access.'] },
    });
    expect(plan.selectedInspectionPointIds).toEqual([assessment.inspectionPoints[0].id]);
    expect(plan.resourceSuggestions.length).toBeGreaterThan(0);
    assertValidPlan(plan);
    (assessment.unresolvedQuestions as string[])[0] = 'Changed outside';
    expect((await service.get(plan.id))?.assessmentCapture.unresolvedQuestions).toEqual(['Confirm site access.']);
    await expect(service.createFromAssessment(assessment)).rejects.toThrow(/already exists/);
    expect((await service.createFromAssessment(assessment, { allowDuplicate: true })).reference).toBe('VPA-0002');
  });

  it('labels incomplete assessment plans provisional', async () => {
    const assessment = await assessmentFixture(false);
    const service = createPreJobPlanningService({ now: () => T0 + 2 });
    const plan = await service.createFromAssessment(assessment);
    expect(plan.sourceAssessmentIsProvisional).toBe(true);
    expect(plan.title).toMatch(/^Provisional/);
    expect(plan.outstandingRequirements).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'planning:provisional-assessment' }),
    ]));
  });

  it('finalizes only with confirmation and preserves the finalized revision on revise', async () => {
    const assessment = await assessmentFixture();
    const service = createPreJobPlanningService({ now: () => T0 + 3 });
    const plan = await service.createFromAssessment(assessment);
    await service.review(plan.id);
    await expect(service.finalize(plan.id, false)).rejects.toThrow(/confirmation/);
    const finalized = await service.finalize(plan.id, true);
    expect(finalized.status).toBe('FINALIZED');
    await expect(service.updateDraft(plan.id, { title: 'Mutation' })).rejects.toThrow(/immutable/);
    const revised = await service.createRevision(plan.id, 'Additional preparation');
    expect(revised).toMatchObject({ revision: 2, status: 'IN_PREPARATION' });
    const { revisions: _revisions, ...document } = finalized;
    expect(revised.revisions[0].document).toEqual(document);
    await service.updateDraft(plan.id, { title: 'Revision 2' });
    expect(revised.revisions[0].document.title).not.toBe('Revision 2');
  });

  it('validates catalog references and missing telemetry never suggests replacement parts', () => {
    expect(TOOLS_CATALOG).toHaveLength(10);
    expect(SPARE_PARTS_CATALOG).toHaveLength(10);
    expect(() => validateSuggestionRules()).not.toThrow();
    expect(() => validateSuggestionRules([{
      ...RESOURCE_SUGGESTION_RULES.at(-1)!, potentialSparePartIds: ['PART-DEMO-DE-BEARING'],
    }])).toThrow(/cannot recommend/);
    const suggestions = generateResourceSuggestions({
      assetType: 'centrifugal_pump', componentIds: ['P-101:bearing_housing'],
      acceptedInspectionPoints: [], observations: [], alertCategories: ['data_availability'],
      alertSeverities: ['CANNOT_EVALUATE'], inspectionContexts: ['missing_telemetry'],
    });
    expect(suggestions.length).toBeGreaterThan(0);
    expect(suggestions.every(item => item.kind === 'tool')).toBe(true);
    expect(suggestions.every(item => item.evidence[0].ruleId === 'RULE-PLAN-MISSING-TELEMETRY')).toBe(true);
  });

  it('deduplicates resources while preserving rule traceability', () => {
    const suggestions = generateResourceSuggestions({
      assetType: 'centrifugal_pump', componentIds: ['P-101:bearing_housing'],
      acceptedInspectionPoints: [{
        id: 'IP-1', componentIds: ['P-101:bearing_housing'], title: 'Vibration and temperature',
      }],
      observations: [], alertCategories: ['mechanical'], alertSeverities: ['INSPECTION_REQUIRED'],
      inspectionContexts: ['elevated_vibration', 'elevated_bearing_temperature'],
    });
    const vibrationAnalyzer = suggestions.filter(item => item.catalogItemId === 'TOOL-VIBRATION-ANALYZER');
    expect(vibrationAnalyzer).toHaveLength(1);
    expect(vibrationAnalyzer[0].evidence.map(item => item.ruleId)).toEqual([
      'RULE-PLAN-ELEVATED-VIBRATION', 'RULE-PLAN-BEARING-TEMPERATURE',
    ]);
    expect(vibrationAnalyzer[0].suggestedQuantity).toBe(1);
  });

  it('supports manual resources, reported state, checklist rules and readiness language', async () => {
    const service = createPreJobPlanningService({ now: () => T0 + 4 });
    const plan = await service.createFromAssessment(await assessmentFixture());
    const withPart = await service.addSparePart(plan.id, {
      catalogItemId: 'PART-DEMO-DE-BEARING', name: 'Drive-end bearing', quantity: 2,
    });
    const part = withPart.spareParts[0];
    expect(part).toMatchObject({
      quantity: 2, availabilityStatus: 'NOT_CHECKED', compatibilityStatus: 'REQUIRES_VERIFICATION',
    });
    const available = await service.updateResource(plan.id, part.id, {
      availabilityStatus: 'AVAILABLE_AS_REPORTED', compatibilityStatus: 'COMPATIBLE_AS_REPORTED',
    });
    expect(available.spareParts[0].origin).toBe('modified_by_user');
    const required = available.checklist.items.find(item => item.required)!;
    await expect(service.updateChecklistItem(plan.id, required.id, 'NOT_APPLICABLE')).rejects.toThrow(/reason/);
    const updated = await service.updateChecklistItem(plan.id, required.id, 'NOT_APPLICABLE', {
      notApplicableReason: 'Covered by an approved equivalent review.',
    });
    expect(updated.checklist.items.find(item => item.id === required.id)).toMatchObject({
      status: 'NOT_APPLICABLE', notApplicableReason: 'Covered by an approved equivalent review.',
    });
    const readiness = computePreparationReadiness(updated);
    expect(readiness.classification).toBe('OUTSTANDING_REQUIREMENTS');
    expect(JSON.stringify(readiness)).not.toMatch(/SAFE_TO_OPERATE/i);
  });

  it('clones immutable report snapshot shapes without aliasing the finalized plan', async () => {
    const service = createPreJobPlanningService({ now: () => T0 + 5 });
    const created = await service.createFromAssessment(await assessmentFixture());
    const finalized = await service.finalize(created.id, true);
    const { revisions: _revisions, ...document } = finalized;
    const snapshot = {
      schemaVersion: PRE_JOB_REPORT_SCHEMA_VERSION, id: 'RPT-1', title: ECOOIL_VPA_REPORT_TITLE,
      planId: finalized.id, planRevision: finalized.revision, generatedAtMs: T0 + 6,
      plan: document, attachments: [], disclaimer: 'Not maintenance authorization.',
    } as const;
    const copy = cloneReportSnapshot(snapshot);
    (copy.plan.assessmentCapture.unresolvedQuestions as string[])[0] = 'Changed copy';
    expect(snapshot.plan.assessmentCapture.unresolvedQuestions[0]).toBe('Confirm site access.');
    expect(copy).toMatchObject({ title: ECOOIL_VPA_REPORT_TITLE, planId: finalized.id, planRevision: 1 });
  });
});
