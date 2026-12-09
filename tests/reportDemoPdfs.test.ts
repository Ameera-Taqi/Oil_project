import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createMemoryAssessmentRepository } from '../src/providers/assessment/assessmentRepository';
import { createMemoryPlanningRepository } from '../src/providers/planning/planningRepository';
import { generateReportPdf, reportPdfFilename } from '../src/services/pdfExportService';
import { createAssessmentService } from '../src/services/assessmentService';
import { createPreJobPlanningService } from '../src/services/preJobPlanningService';
import { buildReportSnapshot } from '../src/services/reportGenerationService';

const outDir = path.resolve('docs/reports/phase7');
const T0 = Date.UTC(2026, 4, 8, 12, 0, 0);

async function fixture(complete: boolean, title: string, purpose: string) {
  const service = createAssessmentService({
    repository: createMemoryAssessmentRepository(), now: () => T0,
  });
  const assessment = await service.createManualAssessment({
    assetId: 'P-101', equipmentTag: 'P-101',
    equipmentName: 'Crude Oil Transfer Centrifugal Pump', title, purpose,
  });
  await service.updateDraft(assessment.id, {
    priority: 'HIGH',
    unresolvedQuestions: complete ? [] : ['Confirm sensor channel routing.'],
    dataLimitations: complete
      ? ['Virtual model only — physical verification required.']
      : ['Telemetry channel unavailable during the simulated run.'],
  });
  return complete ? service.complete(assessment.id, true) : service.get(assessment.id);
}

describe('Phase 7 demonstration PDF artifacts', () => {
  it('writes fictional Scenario B, Scenario E and manual assessment PDFs', async () => {
    await mkdir(outDir, { recursive: true });
    const planning = createPreJobPlanningService({
      repository: createMemoryPlanningRepository(), now: () => T0 + 1,
    });
    const demos = [
      { hint: 'scenario_b_complete', title: 'P-101 elevated vibration preparation', purpose: 'Prepare after simulated elevated vibration evidence.', complete: true },
      { hint: 'scenario_e_incomplete_telemetry', title: 'P-101 missing telemetry provisional preparation', purpose: 'Document incomplete telemetry coverage.', complete: false },
      { hint: 'manual_assessment', title: 'P-101 manual virtual assessment preparation', purpose: 'Prepare from a manual assessment without an alert.', complete: true },
    ] as const;

    for (const demo of demos) {
      const assessment = await fixture(demo.complete, demo.title, demo.purpose);
      if (!assessment) throw new Error('Assessment fixture failed.');
      const plan = await planning.createFromAssessment(assessment, {
        equipmentLocation: 'Gathering Centre GC-1 · PS-101', allowDuplicate: true,
      });
      const snapshot = buildReportSnapshot({ plan, assessment, reportRevision: 1 });
      const bytes = await generateReportPdf(snapshot);
      expect(String.fromCharCode(...bytes.slice(0, 5))).toBe('%PDF-');
      expect(bytes.byteLength).toBeGreaterThan(1000);
      const text = new TextDecoder('latin1').decode(bytes);
      expect(text).toContain(snapshot.reportReference);
      expect(text).toContain('Virtual Pre-Job Assessment Report');
      const filename = reportPdfFilename(snapshot).replace('.pdf', `_${demo.hint}.pdf`);
      await writeFile(path.join(outDir, filename), bytes);
    }
  }, 60_000);
});
