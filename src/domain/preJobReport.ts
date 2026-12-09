import type { PreJobPlanDocument } from './preJobPlan';

export type PreJobReportId = string;
export const PRE_JOB_REPORT_SCHEMA_VERSION = 1 as const;
export const ECOOIL_VPA_REPORT_TITLE = 'EcoOil — Virtual Pre-Job Assessment Report';

export interface ReportAttachment {
  readonly id: string;
  readonly name: string;
  readonly mediaType: string;
  readonly description: string;
  /** Repository-owned content reference; domain snapshots do not contain Blob or DOM objects. */
  readonly contentRef: string;
  readonly capturedAtMs: number;
}

export interface ReportSnapshot {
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

/** Make the immutable-by-contract report snapshot detached from mutable caller data. */
export function cloneReportSnapshot(snapshot: ReportSnapshot): ReportSnapshot {
  return structuredClone(snapshot);
}
