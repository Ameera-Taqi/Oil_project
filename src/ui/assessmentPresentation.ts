import type { Alert } from '../domain/alerts';
import type { AssessmentSession, MaintenanceAssessment } from '../domain/assessment';
import type { AlertAssessmentResult, AssessmentService } from '../services/assessmentService';

export type StartAlertAssessment = (alert: Alert, forceNew?: boolean) => Promise<AlertAssessmentResult>;
export const editable = (doc: MaintenanceAssessment) => doc.status === 'DRAFT' || doc.status === 'IN_PROGRESS';
export const humanize = (value: string) => value.replaceAll('_', ' ').toLowerCase();
export const errorText = (error: unknown) => error instanceof Error ? error.message : String(error);

// Desktop, markers, and the spatial panel consume the same immutable session notification.
// Share the detached read without retaining old revisions or full histories in a list cache.
const reads = new WeakMap<AssessmentSession, Promise<MaintenanceAssessment | null>>();

/** Present detached records on open/commit only. Ignore out-of-order reads after a switch or disposal.
 * The session also publishes selection, placement and keystroke events: none require a record read. */
export function observeAssessment(service: AssessmentService,
  receive: (doc: MaintenanceAssessment | null) => void, fail: (error: unknown) => void) {
  let generation = 0;
  function load(id: string | null) {
    const token = ++generation;
    if (!id) { receive(null); return; }
    const session = service.store.getState();
    const request = reads.get(session) ?? service.get(id);
    reads.set(session, request);
    void request.then(doc => {
      if (token === generation) receive(doc);
    }, error => { if (token === generation) fail(error); });
  }
  const unsubscribe = service.store.subscribe((next, prev) => {
    if (next.activeAssessmentId !== prev.activeAssessmentId) {
      if (next.activeAssessmentId) receive(null);
      load(next.activeAssessmentId);
    } else if (next.saveStatus === 'saved' && next.validationMessages !== prev.validationMessages) {
      load(next.activeAssessmentId);
    }
  });
  load(service.store.getState().activeAssessmentId);
  return () => { ++generation; unsubscribe(); };
}
