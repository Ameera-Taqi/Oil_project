import type { AssessmentDocument } from './assessment';
import type { PreJobPlanDocument } from './preJobPlan';

export type PreJobReportId = string;
export const PRE_JOB_REPORT_SCHEMA_VERSION = 1 as const;
export const ECOOIL_VPA_REPORT_TITLE = 'EcoOil — Virtual Pre-Job Assessment Report';

export type ReportSectionKey =
  | 'executive_summary'
  | 'document_control'
  | 'asset_context'
  | 'assessment_scope'
  | 'monitoring_context'
  | 'sensor_evidence'
  | 'inspection_coverage'
  | 'observations_findings'
  | 'spatial_annotations'
  | 'planning_assumptions'
  | 'resources'
  | 'preparation_checklist'
  | 'outstanding_requirements'
  | 'evidence_attachments'
  | 'limitations_disclaimers';

export interface ReportTable {
  readonly caption: string;
  readonly columns: ReadonlyArray<string>;
  readonly rows: ReadonlyArray<ReadonlyArray<string>>;
}

export interface ReportSection {
  readonly number: number;
  readonly key: ReportSectionKey;
  readonly title: string;
  readonly summary: string;
  readonly items: ReadonlyArray<string>;
  readonly tables: ReadonlyArray<ReportTable>;
  readonly attachmentIds: ReadonlyArray<string>;
}

export type EvidenceInspectionMode = 'desktop' | 'virtual_reality' | 'augmented_reality' | 'unknown';

export interface EvidenceImageMetadata {
  readonly captureId: string;
  readonly assetId: string;
  readonly componentId?: string;
  readonly assessmentId: string;
  readonly assessmentReference: string;
  readonly planId: string;
  readonly planReference: string;
  readonly capturedAtMs: number;
  readonly inspectionMode: EvidenceInspectionMode;
  readonly caption: string;
  readonly simulationId: string | null;
}

export interface ReportAttachment {
  readonly id: string;
  readonly name: string;
  readonly mediaType: string;
  readonly description: string;
  /** Repository-owned content reference; domain snapshots do not contain Blob or DOM objects. */
  readonly contentRef: string;
  readonly capturedAtMs: number;
  readonly kind?: 'evidence' | 'chart' | 'supporting';
  readonly sectionKey?: ReportSectionKey;
  readonly evidence?: EvidenceImageMetadata;
}

export interface ReportSnapshot {
  readonly schemaVersion: typeof PRE_JOB_REPORT_SCHEMA_VERSION;
  readonly id: PreJobReportId;
  readonly title: typeof ECOOIL_VPA_REPORT_TITLE;
  readonly reportReference: string;
  readonly reportRevision: number;
  readonly planId: string;
  readonly planRevision: number;
  readonly assessmentId: string;
  readonly assessmentRevision: number;
  readonly generatedAtMs: number;
  readonly plan: PreJobPlanDocument;
  readonly assessment: AssessmentDocument;
  readonly executiveSummary: string;
  /** Exactly 15 sections, ordered by `number`, detached from live providers. */
  readonly sections: ReadonlyArray<ReportSection>;
  readonly attachments: ReadonlyArray<ReportAttachment>;
  readonly disclaimer: string;
}

export interface ReportRevision {
  readonly revision: number;
  readonly savedAtMs: number;
  readonly reason: string;
  readonly snapshot: ReportSnapshot;
}

export interface PreJobReport {
  readonly id: PreJobReportId;
  readonly planId: string;
  readonly title: typeof ECOOIL_VPA_REPORT_TITLE;
  readonly revision: number;
  readonly createdAtMs: number;
  readonly snapshot: ReportSnapshot;
  readonly revisions: ReadonlyArray<ReportRevision>;
}

export interface ReportRepository {
  create(report: PreJobReport): Promise<void>;
  get(id: PreJobReportId): Promise<PreJobReport | null>;
  listByPlan(planId: string): Promise<ReadonlyArray<PreJobReport>>;
}

interface CloneableReportSnapshot {
  readonly schemaVersion: typeof PRE_JOB_REPORT_SCHEMA_VERSION;
  readonly id: PreJobReportId;
  readonly title: typeof ECOOIL_VPA_REPORT_TITLE;
  readonly planId: string;
  readonly planRevision: number;
  readonly generatedAtMs: number;
  readonly plan: PreJobPlanDocument;
  readonly attachments: ReadonlyArray<ReportAttachment>;
  readonly disclaimer: string;
}

/** Make a report snapshot shape detached from mutable caller data. */
export function cloneReportSnapshot<T extends CloneableReportSnapshot>(snapshot: T): T {
  return structuredClone(snapshot);
}
