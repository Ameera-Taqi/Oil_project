import type { MaintenanceAssessment } from '../../domain/assessment';
import {
  archiveAssessmentRecord, assertAssessmentUpdate, assertValidAssessment, decodeAssessmentBackup,
  encodeAssessmentBackup, filterAssessmentSummaries, reopenAssessmentRecord, summarizeAssessment,
  type AssessmentRepository,
} from './assessmentRepository';

const DATABASE = 'ecooil-assessments', VERSION = 1, STORE = 'assessments';

function migrate(db: IDBDatabase, oldVersion: number) {
  if (oldVersion < 1) db.createObjectStore(STORE, { keyPath: 'id' });
  // Future versions append incremental migrations here, within the upgrade transaction.
}

export function createIndexedDbAssessmentRepository(): AssessmentRepository {
  let connection: Promise<IDBDatabase> | null = null;
  function open(): Promise<IDBDatabase> {
    if (!connection) {
      connection = new Promise<IDBDatabase>((resolve, reject) => {
        if (!globalThis.indexedDB) throw new Error('IndexedDB is unavailable in this environment.');
        const request = globalThis.indexedDB.open(DATABASE, VERSION);
        let blocked = false;
        request.onupgradeneeded = event => {
          if (blocked) request.transaction?.abort();
          else migrate(request.result, event.oldVersion);
        };
        request.onblocked = () => {
          blocked = true;
          reject(new Error('Assessment storage upgrade is blocked by another open tab.'));
        };
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          if (blocked) { db.close(); return; }
          if (!db.objectStoreNames.contains(STORE) || db.transaction(STORE).objectStore(STORE).keyPath !== 'id') {
            db.close();
            reject(new Error('Unrecognized assessment database schema. Existing data was not modified.'));
            return;
          }
          db.onversionchange = () => { db.close(); connection = null; };
          db.onclose = () => { connection = null; };
          resolve(db);
        };
      }).catch(error => { connection = null; throw error; });
    }
    return connection;
  }

  // Keep reads, validation and dependent writes in the same live transaction. Only oncomplete
  // signifies success (a successful put/add can still be rolled back, e.g. on quota failure).
  type RequestHandler = <V>(request: IDBRequest<V>, onSuccess: (value: V) => void) => void;
  async function transaction<T>(mode: IDBTransactionMode, work: (
    store: IDBObjectStore, handle: RequestHandler, result: (value: T) => void,
  ) => void): Promise<T> {
    const db = await open();
    return new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      let value: T, failure: unknown;
      const guard = (fn: () => void) => {
        try { fn(); } catch (error) { failure = error; tx.abort(); }
      };
      tx.oncomplete = () => resolve(value);
      tx.onabort = () => reject(failure ?? tx.error ?? new Error('Assessment transaction aborted.'));
      const handle: RequestHandler = (req, ok) => { req.onsuccess = () => guard(() => ok(req.result)); };
      guard(() => work(tx.objectStore(STORE), handle, result => { value = result; }));
    });
  }
  const requireRecord = (value: unknown, id: string): MaintenanceAssessment => {
    if (value === undefined) throw new Error(`Assessment not found: ${id}`);
    assertValidAssessment(value);
    return value;
  };
  const all = () => transaction<MaintenanceAssessment[]>('readonly', (store, handle, done) =>
    handle(store.getAll(), rows => { rows.forEach(row => assertValidAssessment(row)); done(rows); }));
  const change = (id: string, fn: (previous: MaintenanceAssessment) => MaintenanceAssessment) =>
    transaction<MaintenanceAssessment>('readwrite', (store, handle, done) =>
      handle(store.get(id), value => {
        const next = fn(requireRecord(value, id));
        assertValidAssessment(next);
        store.put(next);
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
      await transaction<void>('readwrite', store => { store.add(copy); });
    },
    get: id => transaction<MaintenanceAssessment | null>('readonly', (store, handle, done) =>
      handle(store.get(id), value => done(value === undefined ? null : requireRecord(value, id)))),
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
      // add (never put) makes conflicts abort the entire batch, even across tabs.
      await transaction<void>('readwrite', store => { for (const record of records) store.add(record); });
      return records.length;
    },
  };
}
