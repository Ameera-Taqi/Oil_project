import {
  ECOOIL_VPA_REPORT_TITLE, cloneReportSnapshot, type PreJobReport, type PreJobReportId,
  type ReportRepository, type ReportSnapshot,
} from '../../domain/preJobReport';

export interface MemoryReportRepository extends ReportRepository {
  list(): Promise<ReadonlyArray<PreJobReport>>;
  saveRevision(id: PreJobReportId, snapshot: ReportSnapshot, reason: string, savedAtMs?: number): Promise<PreJobReport>;
  saveSnapshot(snapshot: ReportSnapshot, reason?: string, savedAtMs?: number): Promise<PreJobReport>;
}

function cloneReport(report: PreJobReport): PreJobReport {
  return structuredClone(report);
}

export function createReportRecord(snapshot: ReportSnapshot): PreJobReport {
  return {
    id: snapshot.id,
    planId: snapshot.planId,
    title: ECOOIL_VPA_REPORT_TITLE,
    revision: snapshot.reportRevision,
    createdAtMs: snapshot.generatedAtMs,
    snapshot: cloneReportSnapshot(snapshot),
    revisions: [],
  };
}

/** Session-local history store. Every read and write is detached from caller-owned objects. */
export function createMemoryReportRepository(): MemoryReportRepository {
  const records = new Map<PreJobReportId, PreJobReport>();
  return {
    async create(report) {
      if (records.has(report.id)) throw new Error(`Report ID already exists: ${report.id}`);
      if (report.snapshot.id !== report.id || report.snapshot.planId !== report.planId) {
        throw new Error('Report identity does not match its snapshot.');
      }
      records.set(report.id, cloneReport(report));
    },
    async get(id) {
      const report = records.get(id);
      return report ? cloneReport(report) : null;
    },
    async listByPlan(planId) {
      return [...records.values()]
        .filter(report => report.planId === planId)
        .sort((a, b) => b.createdAtMs - a.createdAtMs || a.id.localeCompare(b.id))
        .map(cloneReport);
    },
    async list() {
      return [...records.values()]
        .sort((a, b) => b.createdAtMs - a.createdAtMs || a.id.localeCompare(b.id))
        .map(cloneReport);
    },
    async saveRevision(id, snapshot, reason, savedAtMs = snapshot.generatedAtMs) {
      const current = records.get(id);
      if (!current) throw new Error(`Report not found: ${id}`);
      if (!reason.trim()) throw new Error('A report revision needs a reason.');
      if (snapshot.id !== id || snapshot.planId !== current.planId) {
        throw new Error('Revised snapshot identity does not match the report.');
      }
      if (snapshot.reportRevision !== current.revision + 1) {
        throw new Error('Report revisions must be sequential.');
      }
      if (!Number.isFinite(savedAtMs) || savedAtMs < current.createdAtMs) {
        throw new Error('Invalid report revision save time.');
      }
      const next: PreJobReport = {
        ...current,
        revision: snapshot.reportRevision,
        snapshot: cloneReportSnapshot(snapshot),
        revisions: [...current.revisions, {
          revision: current.revision,
          savedAtMs,
          reason: reason.trim(),
          snapshot: cloneReportSnapshot(current.snapshot),
        }],
      };
      records.set(id, cloneReport(next));
      return cloneReport(next);
    },
    async saveSnapshot(snapshot, reason = 'Report snapshot saved', savedAtMs = snapshot.generatedAtMs) {
      const current = records.get(snapshot.id);
      if (!current) {
        const created = createReportRecord(snapshot);
        records.set(created.id, cloneReport(created));
        return cloneReport(created);
      }
      return this.saveRevision(snapshot.id, snapshot, reason, savedAtMs);
    },
  };
}
