import type { MaintenanceAssessment } from '../../domain/assessment';
import {
  ASSESSMENT_STORE, ECOOIL_DB_NAME, ECOOIL_DB_VERSION, assertAssessmentStoreShape, idbTransaction,
  migrateEcoOilDb, openEcoOilDatabase,
} from '../storage/ecooilDb';
import {
  archiveAssessmentRecord, assertAssessmentUpdate, assertValidAssessment, decodeAssessmentBackup,
  encodeAssessmentBackup, filterAssessmentSummaries, reopenAssessmentRecord, summarizeAssessment,
  type AssessmentRepository,
} from './assessmentRepository';

export function createIndexedDbAssessmentRepository(): AssessmentRepository {
  let connection: Promise<IDBDatabase> | null = null;
  function open(): Promise<IDBDatabase> {
    if (!connection) {
      connection = openEcoOilDatabase({
        name: ECOOIL_DB_NAME,
        version: ECOOIL_DB_VERSION,
        migrate: migrateEcoOilDb,
        validate: assertAssessmentStoreShape,
      }).then(db => {
        db.onversionchange = () => { db.close(); connection = null; };
        db.onclose = () => { connection = null; };
        return db;
      }).catch(error => { connection = null; throw error; });
    }
    return connection;
  }

  const requireRecord = (value: unknown, id: string): MaintenanceAssessment => {
    if (value === undefined) throw new Error(`Assessment not found: ${id}`);
    assertValidAssessment(value);
    return value;
  };
  const all = async () => idbTransaction<MaintenanceAssessment[]>(await open(), ASSESSMENT_STORE, 'readonly',
    (stores, handle, done) => handle(stores[ASSESSMENT_STORE].getAll(), rows => {
      rows.forEach(row => assertValidAssessment(row));
      done(rows);
    }));
  const change = async (id: string, fn: (previous: MaintenanceAssessment) => MaintenanceAssessment) =>
    idbTransaction<MaintenanceAssessment>(await open(), ASSESSMENT_STORE, 'readwrite', (stores, handle, done) =>
      handle(stores[ASSESSMENT_STORE].get(id), value => {
        const next = fn(requireRecord(value, id));
        assertValidAssessment(next);
        stores[ASSESSMENT_STORE].put(next);
        done(next);
      }));

  return {
    async init() {
      try {
        await open();
        return { backend: 'indexeddb', available: true, persistent: true, message: 'Saved in this browser profile and origin.' };
      } catch (error) {
        return { backend: 'indexeddb', available: false, persistent: false,
          message: `Assessment storage unavailable: ${error instanceof Error ? error.message : String(error)}` };
      }
    },
    async create(record) {
      const copy = structuredClone(record);
      assertValidAssessment(copy);
      await idbTransaction<void>(await open(), ASSESSMENT_STORE, 'readwrite', stores => {
        stores[ASSESSMENT_STORE].add(copy);
      });
    },
    get: async id => idbTransaction<MaintenanceAssessment | null>(await open(), ASSESSMENT_STORE, 'readonly',
      (stores, handle, done) => handle(stores[ASSESSMENT_STORE].get(id),
        value => done(value === undefined ? null : requireRecord(value, id)))),
    async list(filter) { return filterAssessmentSummaries((await all()).map(summarizeAssessment), filter); },
    async listByAlert(id) {
      return filterAssessmentSummaries((await all()).map(summarizeAssessment).filter(row => row.alertIds.includes(id)));
    },
    async update(record) {
      const next = structuredClone(record);
      await change(next.id, previous => { assertAssessmentUpdate(previous, next); return next; });
    },
    saveRevision: (id, reason, atMs = Date.now()) => change(id, record => reopenAssessmentRecord(record, reason, atMs)),
    archive: (id, atMs = Date.now()) => change(id, record => archiveAssessmentRecord(record, atMs)),
    async exportBackup() { return encodeAssessmentBackup(await all()); },
    async importBackup(json) {
      const records = decodeAssessmentBackup(json);
      await idbTransaction<void>(await open(), ASSESSMENT_STORE, 'readwrite', stores => {
        for (const record of records) stores[ASSESSMENT_STORE].add(record);
      });
      return records.length;
    },
  };
}
