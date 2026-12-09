export interface PreJobPlanSession {
  readonly activePlanId: string | null;
  readonly selectedChecklistItemId: string | null;
  readonly mode: 'closed' | 'planning' | 'review';
  readonly dirty: boolean;
  readonly saveStatus: 'idle' | 'unsaved' | 'saving' | 'saved' | 'error';
  readonly lastSavedAtMs: number | null;
  readonly validationMessages: ReadonlyArray<string>;
}

type Listener = (session: PreJobPlanSession, previous: PreJobPlanSession) => void;
const closed = (): PreJobPlanSession => ({
  activePlanId: null, selectedChecklistItemId: null, mode: 'closed', dirty: false,
  saveStatus: 'idle', lastSavedAtMs: null, validationMessages: [],
});

export function createPreJobPlanStore() {
  let state = closed();
  const listeners = new Set<Listener>();
  const update = (patch: Partial<PreJobPlanSession>) => {
    const previous = state;
    state = { ...state, ...patch };
    for (const listener of listeners) listener(state, previous);
  };
  return {
    getState: () => state,
    subscribe(listener: Listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    open(id: string, lastSavedAtMs: number) {
      update({ ...closed(), activePlanId: id, mode: 'planning', saveStatus: 'saved', lastSavedAtMs });
    },
    close() { update(closed()); },
    setMode(mode: Exclude<PreJobPlanSession['mode'], 'closed'>) {
      if (state.activePlanId) update({ mode });
    },
    selectChecklistItem(id: string | null) {
      if (state.activePlanId) update({ selectedChecklistItemId: id });
    },
    setSaveState(id: string, patch: Partial<Pick<PreJobPlanSession,
      'dirty' | 'saveStatus' | 'lastSavedAtMs' | 'validationMessages'>>) {
      if (id === state.activePlanId) update(patch);
    },
  };
}

export type PreJobPlanStore = ReturnType<typeof createPreJobPlanStore>;
