import type { PlanningRepository, PreJobPlan } from '../../domain/preJobPlan';
import {
  ECOOIL_DB_NAME, ECOOIL_DB_VERSION, PLAN_STORE, assertAssessmentStoreShape, idbTransaction,
  migrateEcoOilDb, openEcoOilDatabase,
} from '../storage/ecooilDb';
import {
  archivePlan, createPlanningRevision, filterPlanSummaries, summarizePlan, assertValidPlan, assertValidPlanUpdate,
} from './planningRepository';

function validatePlanningDb(db: IDBDatabase): void {
  assertAssessmentStoreShape(db);
  if (!db.objectStoreNames.contains(PLAN_STORE) || db.transaction(PLAN_STORE).objectStore(PLAN_STORE).keyPath !== 'id') {
    throw new Error('Unrecognized planning database schema. Existing data was not modified.');
  }
}

export function createIndexedDbPlanningRepository(): PlanningRepository & {
  init(): Promise<{ backend: 'indexeddb'; available: boolean; persistent: boolean; message: string }>;
} {
  let connection: Promise<IDBDatabase> | null = null;
  function open(): Promise<IDBDatabase> {
    if (!connection) {
      connection = openEcoOilDatabase({
        name: ECOOIL_DB_NAME,
        version: ECOOIL_DB_VERSION,
        migrate: migrateEcoOilDb,
        validate: validatePlanningDb,
      }).then(db => {
        db.onversionchange = () => { db.close(); connection = null; };
        db.onclose = () => { connection = null; };
        return db;
      }).catch(error => { connection = null; throw error; });
    }
    return connection;
  }

  const requireRecord = (value: unknown, id: string): PreJobPlan => {
    if (value === undefined) throw new Error(`Pre-job plan not found: ${id}`);
    assertValidPlan(value);
    return value;
  };
  const all = async () => idbTransaction<PreJobPlan[]>(await open(), PLAN_STORE, 'readonly',
    (stores, handle, done) => handle(stores[PLAN_STORE].getAll(), rows => {
      rows.forEach(row => assertValidPlan(row));
      done(rows);
    }));
  const change = async (id: string, fn: (previous: PreJobPlan) => PreJobPlan) =>
    idbTransaction<PreJobPlan>(await open(), PLAN_STORE, 'readwrite', (stores, handle, done) =>
      handle(stores[PLAN_STORE].get(id), value => {
        const next = fn(requireRecord(value, id));
        assertValidPlan(next);
        stores[PLAN_STORE].put(next);
        done(next);
      }));

  return {
    async init() {
      try {
        await open();
        return { backend: 'indexeddb', available: true, persistent: true, message: 'Plans saved in this browser profile and origin.' };
      } catch (error) {
        return {
          backend: 'indexeddb', available: false, persistent: false,
          message: `Planning storage unavailable: ${error instanceof Error ? error.message : String(error)}`,
        };
      }
    },
    async create(plan) {
      const copy = structuredClone(plan);
      assertValidPlan(copy);
      await idbTransaction<void>(await open(), PLAN_STORE, 'readwrite', stores => { stores[PLAN_STORE].add(copy); });
    },
    get: async id => idbTransaction<PreJobPlan | null>(await open(), PLAN_STORE, 'readonly',
      (stores, handle, done) => handle(stores[PLAN_STORE].get(id),
        value => done(value === undefined ? null : requireRecord(value, id)))),
    async list(filter) {
      return filterPlanSummaries((await all()).map(summarizePlan), filter);
    },
    async update(plan) {
      const next = structuredClone(plan);
      await change(next.id, previous => { assertValidPlanUpdate(previous, next); return next; });
    },
    createRevision: (id, reason, atMs = Date.now()) => change(id, record => createPlanningRevision(record, reason, atMs)),
    archive: (id, atMs = Date.now()) => change(id, record => archivePlan(record, atMs)),
  };
}
