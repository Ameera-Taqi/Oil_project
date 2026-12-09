import { describe, expect, it } from 'vitest';
import type { MaintenanceAssessment } from '../src/domain/assessment';
import type { PreJobPlan } from '../src/domain/preJobPlan';
import { createMemoryAssessmentRepository } from '../src/providers/assessment/assessmentRepository';
import { buildReportHtml } from '../src/reports/reportHtml';
import {
  createEvidenceImageAttachment, createEvidenceImageMetadata, evidenceDataUrlByteLength,
  validateEvidenceImageMetadata,
} from '../src/services/evidenceImageCapture';
import { createAssessmentService } from '../src/services/assessmentService';
import { generateReportPdf, reportPdfFilename } from '../src/services/pdfExportService';
import { createPreJobPlanningService } from '../src/services/preJobPlanningService';
import { buildReportSnapshot } from '../src/services/reportGenerationService';

const T0 = Date.UTC(2026, 8, 7, 10, 30);

async function fixture(): Promise<{ assessment: MaintenanceAssessment; plan: PreJobPlan }> {
  const assessmentService = createAssessmentService({
    repository: createMemoryAssessmentRepository(),
    now: () => T0,
  });
  const draft = await assessmentService.createManualAssessment({
    assetId: 'P-101',
    equipmentTag: 'P-101',
    equipmentName: 'Centrifugal Pump',
    title: 'P-101 virtual review',
    purpose: 'Prepare a physical bearing inspection.',
  });
  await assessmentService.addInspectionPoint(draft.id, {
    componentIds: ['P-101:bearing_de'],
    sensorId: null,
    alertId: null,
    inspectionAreaId: null,
    title: 'Verify drive-end bearing',
    description: 'Physical access required.',
    reason: 'Virtual assessment cannot establish physical condition.',
    source: 'user',
    priority: 'HIGH',
    status: 'ACCEPTED',
    evidenceIds: [],
    fieldVerificationRequired: true,
  });
  const assessment = await assessmentService.complete(draft.id, true);
  const planningService = createPreJobPlanningService({ now: () => T0 + 1_000 });
  const plan = await planningService.createFromAssessment(assessment, { equipmentLocation: 'Gathering Centre GC-1' });
  return { assessment, plan };
}

describe('report snapshot, preview, and PDF export', () => {
  it('freezes detached section data and remains unchanged after source mutation', async () => {
    const { assessment, plan } = await fixture();
    const snapshot = buildReportSnapshot({ assessment, plan, generatedAtMs: T0 + 2_000, reportId: 'RPT-1' });
    expect(snapshot.sections).toHaveLength(15);
    expect(snapshot.sections.map(item => item.number)).toEqual(Array.from({ length: 15 }, (_, index) => index + 1));
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(Object.isFrozen(snapshot.plan)).toBe(true);

    (assessment.dataLimitations as string[]).push('Added after generation.');
    (plan.assessmentCapture.unresolvedQuestions as string[]).push('Added after generation.');
    expect(snapshot.assessment.dataLimitations).not.toContain('Added after generation.');
    expect(snapshot.plan.assessmentCapture.unresolvedQuestions).not.toContain('Added after generation.');
  });

  it('states missing telemetry and absent chart evidence without inventing values', async () => {
    const { assessment, plan } = await fixture();
    const snapshot = buildReportSnapshot({ assessment, plan, generatedAtMs: T0 + 2_000 });
    const sensorSection = snapshot.sections[5];
    expect(sensorSection.summary).toMatch(/No telemetry evidence was captured/i);
    expect(sensorSection.items).toContain('Chart image not captured; textual sensor evidence is shown when available.');
    const html = buildReportHtml(snapshot);
    expect(html).toMatch(/No telemetry evidence was captured/i);
    expect(html).toMatch(/Chart image not captured/i);
    expect(html).not.toMatch(/0(?:\.0+)? (?:bar|°C|mm\/s)/);
  });

  it('generates A4 PDF bytes with report references and section titles', async () => {
    const { assessment, plan } = await fixture();
    const snapshot = buildReportSnapshot({ assessment, plan, generatedAtMs: T0 + 2_000 });
    const bytes = await generateReportPdf(snapshot);
    expect(new TextDecoder('latin1').decode(bytes.slice(0, 4))).toBe('%PDF');
    const source = new TextDecoder('latin1').decode(bytes);
    expect(source).toContain(snapshot.reportReference);
    expect(source).toContain('Executive Summary');
    expect(source).toContain('Sensor Evidence and Trends');
  });

  it('builds the prescribed filename', async () => {
    const { assessment, plan } = await fixture();
    const snapshot = buildReportSnapshot({ assessment, plan, generatedAtMs: T0 + 2_000 });
    expect(reportPdfFilename(snapshot)).toBe('EcoOil_P101_VPA-0001_R01.pdf');
  });
});

describe('evidence image metadata', () => {
  const input = {
    captureId: 'CAP-001',
    assetId: 'P-101',
    componentId: 'P-101:bearing_de',
    assessmentId: 'ASM-001',
    assessmentReference: 'VA-P101-001',
    planId: 'PLAN-001',
    planReference: 'VPA-0001',
    capturedAtMs: T0,
    inspectionMode: 'desktop' as const,
    caption: 'Drive-end bearing virtual inspection view.',
    simulationId: 'scenario-a:run-1',
  };

  it('validates complete metadata and creates a bounded detached attachment', () => {
    const metadata = createEvidenceImageMetadata(input);
    expect(() => validateEvidenceImageMetadata(metadata)).not.toThrow();
    const dataUrl = 'data:image/png;base64,iVBORw0KGgo=';
    const attachment = createEvidenceImageAttachment(dataUrl, metadata);
    expect(attachment).toMatchObject({
      id: 'CAP-001',
      mediaType: 'image/png',
      kind: 'evidence',
      evidence: { inspectionMode: 'desktop', simulationId: 'scenario-a:run-1' },
    });
    expect(evidenceDataUrlByteLength(dataUrl)).toBeGreaterThan(0);
  });

  it('rejects incomplete metadata and oversized image data', () => {
    expect(() => createEvidenceImageMetadata({ ...input, caption: ' ' })).toThrow(/caption/);
    const metadata = createEvidenceImageMetadata(input);
    expect(() => createEvidenceImageAttachment(
      `data:image/jpeg;base64,${'A'.repeat(100)}`,
      metadata,
      { maxBytes: 10 },
    )).toThrow(/exceeds/);
  });
});
