import type { PreJobReport, ReportRepository } from '../../domain/preJobReport';
import {
  ECOOIL_DB_NAME, ECOOIL_DB_VERSION, REPORT_STORE, assertAssessmentStoreShape, idbTransaction,
  migrateEcoOilDb, openEcoOilDatabase,
} from '../storage/ecooilDb';
import { createMemoryReportRepository } from './reportRepository';

function validate(db: IDBDatabase): void {
  assertAssessmentStoreShape(db);
  if (!db.objectStoreNames.contains(REPORT_STORE) || db.transaction(REPORT_STORE).objectStore(REPORT_STORE).keyPath !== 'id') {
    throw new Error('Unrecognized report database schema. Existing data was not modified.');
  }
}

function assertReport(value: unknown): asserts value is PreJobReport {
  if (!value || typeof value !== 'object' || !(value as PreJobReport).id || !(value as PreJobReport).snapshot) {
    throw new Error('Invalid stored report.');
  }
}

export function createIndexedDbReportRepository(): ReportRepository & {
  init(): Promise<{ backend: 'indexeddb'; available: boolean; persistent: boolean; message: string }>;
  list(): Promise<ReadonlyArray<PreJobReport>>;
} {
  let connection: Promise<IDBDatabase> | null = null;
  function open(): Promise<IDBDatabase> {
    if (!connection) {
      connection = openEcoOilDatabase({
        name: ECOOIL_DB_NAME, version: ECOOIL_DB_VERSION, migrate: migrateEcoOilDb, validate,
      }).then(db => {
        db.onversionchange = () => { db.close(); connection = null; };
        db.onclose = () => { connection = null; };
        return db;
      }).catch(error => { connection = null; throw error; });
    }
    return connection;
  }

  return {
    async init() {
      try {
        await open();
        return { backend: 'indexeddb', available: true, persistent: true, message: 'Reports saved in this browser profile and origin.' };
      } catch (error) {
        return {
          backend: 'indexeddb', available: false, persistent: false,
          message: `Report storage unavailable: ${error instanceof Error ? error.message : String(error)}`,
        };
      }
    },
    async create(report) {
      const copy = structuredClone(report);
      assertReport(copy);
      await idbTransaction<void>(await open(), REPORT_STORE, 'readwrite', stores => { stores[REPORT_STORE].add(copy); });
    },
    get: async id => idbTransaction<PreJobReport | null>(await open(), REPORT_STORE, 'readonly',
      (stores, handle, done) => handle(stores[REPORT_STORE].get(id), value => {
        if (value === undefined) done(null);
        else { assertReport(value); done(value); }
      })),
    async listByPlan(planId) {
      const rows = await idbTransaction<PreJobReport[]>(await open(), REPORT_STORE, 'readonly',
        (stores, handle, done) => handle(stores[REPORT_STORE].getAll(), all => {
          all.forEach(assertReport);
          done(all.filter(row => row.planId === planId).sort((a, b) => b.createdAtMs - a.createdAtMs));
        }));
      return rows;
    },
    async list() {
      return idbTransaction<PreJobReport[]>(await open(), REPORT_STORE, 'readonly',
        (stores, handle, done) => handle(stores[REPORT_STORE].getAll(), all => {
          all.forEach(assertReport);
          done(all.sort((a, b) => b.createdAtMs - a.createdAtMs));
        }));
    },
  };
}

/** Prefer IndexedDB; fall back to memory when unavailable (caller shows warning). */
export async function createPlanningReportRepository() {
  const indexed = createIndexedDbReportRepository();
  const status = await indexed.init();
  if (status.available) return { repository: indexed, storage: status };
  const memory = createMemoryReportRepository();
  return {
    repository: memory,
    storage: { backend: 'memory' as const, available: true, persistent: false, message: status.message },
  };
}
