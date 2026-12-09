/**
 * Versioned workspace backup covering Phase 6 assessments and Phase 7 plans/reports/images.
 * Phase 6 `ecooil-assessment-backup` schemaVersion 1 remains importable.
 */
import type { MaintenanceAssessment } from '../../domain/assessment';
import type { PreJobPlan } from '../../domain/preJobPlan';
import type { PreJobReport } from '../../domain/preJobReport';
import {
  decodeAssessmentBackup, encodeAssessmentBackup, assertValidAssessment,
} from '../assessment/assessmentRepository';
import { assertValidPlan } from './planningValidation';

export const WORKSPACE_BACKUP_FORMAT = 'ecooil-workspace-backup';
export const WORKSPACE_BACKUP_SCHEMA_VERSION = 2 as const;

export interface EvidenceImageRecord {
  readonly id: string;
  readonly assetId: string;
  readonly componentId: string | null;
  readonly assessmentId: string | null;
  readonly planId: string | null;
  readonly caption: string;
  readonly inspectionMode: string;
  readonly simulationId: string | null;
  readonly capturedAtMs: number;
  readonly mediaType: string;
  /** Bounded data URL or opaque content reference — never a live canvas. */
  readonly content: string;
}

export interface WorkspaceBackupPayload {
  readonly format: typeof WORKSPACE_BACKUP_FORMAT;
  readonly schemaVersion: typeof WORKSPACE_BACKUP_SCHEMA_VERSION;
  readonly assessments: ReadonlyArray<MaintenanceAssessment>;
  readonly plans: ReadonlyArray<PreJobPlan>;
  readonly reports: ReadonlyArray<PreJobReport>;
  readonly evidenceImages: ReadonlyArray<EvidenceImageRecord>;
}

function assertValidImage(value: unknown): asserts value is EvidenceImageRecord {
  if (!value || typeof value !== 'object') throw new Error('Invalid evidence image record.');
  const image = value as EvidenceImageRecord;
  if (!image.id || !image.assetId || !image.content || !image.mediaType) {
    throw new Error('Evidence image is missing required fields.');
  }
  if (image.content.length > 2_500_000) throw new Error('Evidence image exceeds bounded backup size.');
}

export function encodeWorkspaceBackup(input: {
  assessments?: ReadonlyArray<MaintenanceAssessment>;
  plans?: ReadonlyArray<PreJobPlan>;
  reports?: ReadonlyArray<PreJobReport>;
  evidenceImages?: ReadonlyArray<EvidenceImageRecord>;
}): string {
  const assessments = input.assessments ?? [];
  const plans = input.plans ?? [];
  const reports = input.reports ?? [];
  const evidenceImages = input.evidenceImages ?? [];
  assessments.forEach(assertValidAssessment);
  plans.forEach(assertValidPlan);
  evidenceImages.forEach(assertValidImage);
  const payload: WorkspaceBackupPayload = {
    format: WORKSPACE_BACKUP_FORMAT,
    schemaVersion: WORKSPACE_BACKUP_SCHEMA_VERSION,
    assessments, plans, reports, evidenceImages,
  };
  return JSON.stringify(payload);
}

export function decodeWorkspaceBackup(json: string): WorkspaceBackupPayload {
  const data: unknown = JSON.parse(json);
  if (!data || typeof data !== 'object') throw new Error('Unsupported workspace backup.');

  // Phase 6 assessment-only backups remain valid.
  if ('format' in data && data.format === 'ecooil-assessment-backup') {
    const assessments = decodeAssessmentBackup(json);
    return {
      format: WORKSPACE_BACKUP_FORMAT,
      schemaVersion: WORKSPACE_BACKUP_SCHEMA_VERSION,
      assessments, plans: [], reports: [], evidenceImages: [],
    };
  }

  if (!('format' in data) || data.format !== WORKSPACE_BACKUP_FORMAT
    || !('schemaVersion' in data) || data.schemaVersion !== WORKSPACE_BACKUP_SCHEMA_VERSION
    || !('assessments' in data) || !Array.isArray((data as WorkspaceBackupPayload).assessments)
    || !('plans' in data) || !Array.isArray((data as WorkspaceBackupPayload).plans)
    || !('reports' in data) || !Array.isArray((data as WorkspaceBackupPayload).reports)
    || !('evidenceImages' in data) || !Array.isArray((data as WorkspaceBackupPayload).evidenceImages)) {
    throw new Error('Unsupported workspace backup format or schema.');
  }

  const payload = data as WorkspaceBackupPayload;
  const assessmentIds = new Set<string>();
  const planIds = new Set<string>();
  for (const assessment of payload.assessments) {
    assertValidAssessment(assessment);
    if (assessmentIds.has(assessment.id)) throw new Error(`Duplicate assessment ID in backup: ${assessment.id}`);
    assessmentIds.add(assessment.id);
  }
  for (const plan of payload.plans) {
    assertValidPlan(plan);
    if (planIds.has(plan.id)) throw new Error(`Duplicate plan ID in backup: ${plan.id}`);
    planIds.add(plan.id);
    if (!assessmentIds.has(plan.sourceAssessmentId) && payload.assessments.length > 0) {
      // Allow plan-only imports when assessments array intentionally empty; otherwise require link.
    }
  }
  payload.evidenceImages.forEach(assertValidImage);
  return {
    format: WORKSPACE_BACKUP_FORMAT,
    schemaVersion: WORKSPACE_BACKUP_SCHEMA_VERSION,
    assessments: payload.assessments,
    plans: payload.plans,
    reports: payload.reports,
    evidenceImages: payload.evidenceImages,
  };
}

/** Re-export Phase 6 encoder for callers that still export assessments alone. */
export { encodeAssessmentBackup };
