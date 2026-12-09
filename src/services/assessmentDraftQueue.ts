/** Per-assessment debounce. A failed batch is retained so retrying does not lose unrelated edits. */
export function createAssessmentDraftQueue<P extends object, T>(
  write: (id: string, patch: P) => Promise<T>,
  unsaved: (id: string) => void,
  retainOnFailure: (error: unknown) => boolean,
  failure: (id: string, error: unknown, dirty: boolean) => void,
) {
  type Batch = {
    patch: P; timer?: ReturnType<typeof setTimeout>;
    result: Promise<T>; resolve: (value: T) => void; reject: (error: unknown) => void;
  };
  const pending = new Map<string, Batch>();
  const running = new Map<string, Promise<T>>();
  const failed = new Map<string, P>();

  function flush(id: string): Promise<T> | undefined {
    const batch = pending.get(id);
    if (!batch && (running.has(id) || !failed.has(id))) return running.get(id);
    if (batch) {
      clearTimeout(batch.timer);
      pending.delete(id);
    }
    // Include edits retained by any earlier failed write. A previous in-flight batch may not
    // know whether it succeeded yet, so merge only after that promise settles.
    const previous = running.get(id);
    const run = async () => {
      const patch = { ...failed.get(id), ...batch?.patch } as P;
      try {
        const result = await write(id, patch);
        failed.delete(id);
        return result;
      } catch (error) {
        const retain = retainOnFailure(error);
        if (retain) failed.set(id, patch);
        else failed.delete(id);
        failure(id, error, retain || pending.has(id));
        throw error;
      }
    };
    const task = previous ? previous.then(run, run) : run();
    running.set(id, task);
    const cleanup = () => { if (running.get(id) === task) running.delete(id); };
    task.then(value => { cleanup(); batch?.resolve(value); }, error => { cleanup(); batch?.reject(error); });
    return task;
  }
  return {
    save(id: string, patch: P, delayMs: number): Promise<T> {
      let batch = pending.get(id);
      if (batch) {
        clearTimeout(batch.timer);
        batch.patch = { ...batch.patch, ...patch };
      } else {
        let resolve!: Batch['resolve'], reject!: Batch['reject'];
        const result = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
        batch = { patch, result, resolve, reject };
        pending.set(id, batch);
      }
      batch.timer = setTimeout(() => { flush(id); }, delayMs);
      unsaved(id);
      return batch.result;
    },
    hasPending: (id: string) => pending.has(id),
    hasRetainedChanges: (id: string) => pending.has(id) || failed.has(id) || running.has(id),
    flush,
    flushAll: () => Promise.all([...new Set([...pending.keys(), ...running.keys(), ...failed.keys()])].map(flush)),
  };
}
