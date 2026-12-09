import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createMemoryAssessmentRepository } from '../src/providers/assessment/assessmentRepository';
import { createMemoryPlanningRepository } from '../src/providers/planning/planningRepository';
import { createAssessmentService } from '../src/services/assessmentService';
import { createPreJobPlanningService } from '../src/services/preJobPlanningService';
import { buildReportSnapshot } from '../src/services/reportGenerationService';
import { buildReportHtml } from '../src/reports/reportHtml';

const outDir = path.resolve('docs/screenshots/phase7');
const T0 = Date.UTC(2026, 4, 8);

describe('Phase 7 report HTML artifact', () => {
  it('writes HTML previews for screenshot capture', async () => {
    await mkdir(outDir, { recursive: true });
    const assessments = createAssessmentService({
      repository: createMemoryAssessmentRepository(), now: () => T0,
    });
    let complete = await assessments.createManualAssessment({
      assetId: 'P-101', equipmentTag: 'P-101', equipmentName: 'Pump',
      title: 'Complete preparation report', purpose: 'Screenshot artifact',
    });
    complete = await assessments.complete(complete.id, true);
    let incomplete = await assessments.createManualAssessment({
      assetId: 'P-101', equipmentTag: 'P-101', equipmentName: 'Pump',
      title: 'Incomplete telemetry report', purpose: 'Scenario E style limitations',
    });
    await assessments.updateDraft(incomplete.id, {
      priority: 'HIGH',
      dataLimitations: ['Telemetry channel unavailable during the simulated run.'],
      unresolvedQuestions: ['Confirm sensor channel routing.'],
    });
    incomplete = (await assessments.get(incomplete.id))!;

    const planning = createPreJobPlanningService({
      repository: createMemoryPlanningRepository(), now: () => T0 + 1,
    });
    const completePlan = await planning.createFromAssessment(complete, {
      equipmentLocation: 'GC-1', allowDuplicate: true,
    });
    const incompletePlan = await planning.createFromAssessment(incomplete, {
      equipmentLocation: 'GC-1', allowDuplicate: true,
    });
    const completeHtml = buildReportHtml(buildReportSnapshot({
      plan: completePlan, assessment: complete, reportRevision: 1,
    }));
    const incompleteHtml = buildReportHtml(buildReportSnapshot({
      plan: incompletePlan, assessment: incomplete, reportRevision: 1,
    }));
    expect(completeHtml).toContain('Virtual Pre-Job Assessment Report');
    await writeFile(path.join(outDir, '_report_preview.html'), completeHtml);
    await writeFile(path.join(outDir, '_report_e.html'), incompleteHtml);
  });
});
