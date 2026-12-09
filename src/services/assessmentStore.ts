import type { AssessmentSession } from '../domain/assessment';

type SessionListener = (session: AssessmentSession, previous: AssessmentSession) => void;
const closed = (): AssessmentSession => ({
  activeAssessmentId: null, selectedInspectionPointId: null, selectedAnnotationId: null,
  mode: 'closed', dirty: false, saveStatus: 'idle', lastSavedAtMs: null, validationMessages: [],
});

/** Workspace state only. The repository owns documents; TwinStore owns asset/component/sensor selection. */
export function createAssessmentStore() {
  let state = closed();
  const listeners = new Set<SessionListener>();
  const update = (patch: Partial<AssessmentSession>) => {
    const previous = state;
    state = { ...state, ...patch };
    for (const listener of listeners) listener(state, previous);
  };
  return {
    getState: () => state,
    subscribe(listener: SessionListener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    open(id: string, lastSavedAtMs: number) {
      update({ ...closed(), activeAssessmentId: id, mode: 'review', saveStatus: 'saved', lastSavedAtMs });
    },
    close() { update(closed()); },
    setMode(mode: Exclude<AssessmentSession['mode'], 'closed'>) {
      if (state.activeAssessmentId) update({ mode });
    },
    selectInspectionPoint(id: string | null) { if (state.activeAssessmentId) update({ selectedInspectionPointId: id }); },
    selectAnnotation(id: string | null) { if (state.activeAssessmentId) update({ selectedAnnotationId: id }); },
    /** A slow save for a previous workspace must not change the newly active workspace. */
    setSaveState(id: string, patch: Partial<Pick<AssessmentSession, 'dirty' | 'saveStatus' | 'lastSavedAtMs' | 'validationMessages'>>) {
      if (id === state.activeAssessmentId) update(patch);
    },
  };
}

export type AssessmentStore = ReturnType<typeof createAssessmentStore>;
