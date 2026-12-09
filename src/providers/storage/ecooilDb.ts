/**
 * Shared EcoOil IndexedDB. Version 1 held assessments only (Phase 6).
 * Version 2 adds planning, report and evidence-image stores without deleting assessments.
 */
export const ECOOIL_DB_NAME = 'ecooil-assessments';
export const ECOOIL_DB_VERSION = 2 as const;

export const ASSESSMENT_STORE = 'assessments';
export const PLAN_STORE = 'plans';
export const REPORT_STORE = 'reports';
export const EVIDENCE_IMAGE_STORE = 'evidenceImages';

export function migrateEcoOilDb(db: IDBDatabase, oldVersion: number): void {
  if (oldVersion < 1) {
    db.createObjectStore(ASSESSMENT_STORE, { keyPath: 'id' });
  }
  if (oldVersion < 2) {
    if (!db.objectStoreNames.contains(PLAN_STORE)) db.createObjectStore(PLAN_STORE, { keyPath: 'id' });
    if (!db.objectStoreNames.contains(REPORT_STORE)) db.createObjectStore(REPORT_STORE, { keyPath: 'id' });
    if (!db.objectStoreNames.contains(EVIDENCE_IMAGE_STORE)) {
      db.createObjectStore(EVIDENCE_IMAGE_STORE, { keyPath: 'id' });
    }
  }
}

export function assertAssessmentStoreShape(db: IDBDatabase): void {
  if (!db.objectStoreNames.contains(ASSESSMENT_STORE)
    || db.transaction(ASSESSMENT_STORE).objectStore(ASSESSMENT_STORE).keyPath !== 'id') {
    throw new Error('Unrecognized assessment database schema. Existing data was not modified.');
  }
}

type OpenOptions = {
  readonly name?: string;
  readonly version?: number;
  readonly migrate?: (db: IDBDatabase, oldVersion: number) => void;
  readonly validate?: (db: IDBDatabase) => void;
};

/** Open (or upgrade) the EcoOil database. Callers must tolerate connection recycling on versionchange. */
export function openEcoOilDatabase(options: OpenOptions = {}): Promise<IDBDatabase> {
  const name = options.name ?? ECOOIL_DB_NAME;
  const version = options.version ?? ECOOIL_DB_VERSION;
  const migrate = options.migrate ?? migrateEcoOilDb;
  const validate = options.validate ?? assertAssessmentStoreShape;
  return new Promise<IDBDatabase>((resolve, reject) => {
    if (!globalThis.indexedDB) throw new Error('IndexedDB is unavailable in this environment.');
    const request = globalThis.indexedDB.open(name, version);
    let blocked = false;
    request.onupgradeneeded = event => {
      if (blocked) request.transaction?.abort();
      else migrate(request.result, event.oldVersion);
    };
    request.onblocked = () => {
      blocked = true;
      reject(new Error('EcoOil storage upgrade is blocked by another open tab.'));
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      if (blocked) { db.close(); return; }
      try {
        validate(db);
      } catch (error) {
        db.close();
        reject(error);
        return;
      }
      resolve(db);
    };
  });
}

export type IdbRequestHandler = <V>(request: IDBRequest<V>, onSuccess: (value: V) => void) => void;

export async function idbTransaction<T>(
  db: IDBDatabase,
  storeNames: string | string[],
  mode: IDBTransactionMode,
  work: (stores: Record<string, IDBObjectStore>, handle: IdbRequestHandler, result: (value: T) => void) => void,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const names = Array.isArray(storeNames) ? storeNames : [storeNames];
    const tx = db.transaction(names, mode);
    let value: T, failure: unknown;
    const guard = (fn: () => void) => {
      try { fn(); } catch (error) { failure = error; tx.abort(); }
    };
    tx.oncomplete = () => resolve(value);
    tx.onabort = () => reject(failure ?? tx.error ?? new Error('EcoOil storage transaction aborted.'));
    const handle: IdbRequestHandler = (req, ok) => { req.onsuccess = () => guard(() => ok(req.result)); };
    const stores = Object.fromEntries(names.map(name => [name, tx.objectStore(name)]));
    guard(() => work(stores, handle, result => { value = result; }));
  });
}
