/**
 * Bounded in-memory alert history for the current browser session.
 *
 * Telemetry is in-memory and every page load starts a new telemetry run, so alert history is kept
 * in a documented bounded session store rather than IndexedDB: at most `maxAlerts` alerts (oldest
 * resolved alerts are dropped first; open alerts are never dropped) and `maxEvents` lifecycle events.
 * Alerts carry a `runKey` so history from different telemetry runs is never mixed in views.
 */

import type { Alert, AlertEvent, AlertFilter, AlertSortKey } from '../domain/alerts';
import type { ConditionSeverity } from '../domain/condition';

export interface AlertStoreState {
  readonly revision: number;
  readonly alerts: ReadonlyArray<Alert>;
  readonly droppedAlerts: number;
  readonly droppedEvents: number;
}

export type AlertStoreListener = (state: AlertStoreState) => void;

export interface AlertStore {
  getState(): AlertStoreState;
  getAlert(id: string): Alert | null;
  upsert(alert: Alert): void;
  remove(id: string): void;
  appendEvent(event: AlertEvent): void;
  getEvents(alertId?: string): ReadonlyArray<AlertEvent>;
  list(filter?: AlertFilter, sort?: AlertSortKey): Alert[];
  /** Apply pending mutations and notify listeners once. */
  commit(): void;
  subscribe(listener: AlertStoreListener): () => void;
  listenerCount(): number;
  clear(): void;
  readonly limits: { readonly maxAlerts: number; readonly maxEvents: number };
}

export const SEVERITY_SORT_RANK: Readonly<Record<ConditionSeverity, number>> = {
  CRITICAL: 4,
  INSPECTION_REQUIRED: 3,
  MONITOR: 2,
  CANNOT_EVALUATE: 1,
  NORMAL: 0,
};

const STATE_SORT_RANK: Readonly<Record<Alert['state'], number>> = { ACTIVE: 3, PENDING: 2, ACKNOWLEDGED: 1, RESOLVED: 0 };

export const isOpenAlert = (a: Alert): boolean => a.state !== 'RESOLVED';

export function matchesFilter(a: Alert, f: AlertFilter | undefined): boolean {
  if (!f) return true;
  if (f.severities && f.severities.length > 0 && !f.severities.includes(a.severity)) return false;
  if (f.states && f.states.length > 0 && !f.states.includes(a.state)) return false;
  if (f.categories && f.categories.length > 0 && !f.categories.includes(a.category)) return false;
  if (f.assetId && a.assetId !== f.assetId) return false;
  if (f.runKey && a.runKey !== f.runKey) return false;
  return true;
}

export function sortAlerts(list: Alert[], sort: AlertSortKey = 'severity'): Alert[] {
  const time = (a: Alert) => a.lastUpdatedMs;
  return list.sort((a, b) => {
    if (sort === 'time') return time(b) - time(a);
    if (sort === 'state') return STATE_SORT_RANK[b.state] - STATE_SORT_RANK[a.state] || SEVERITY_SORT_RANK[b.severity] - SEVERITY_SORT_RANK[a.severity] || time(b) - time(a);
    const openDiff = Number(isOpenAlert(b)) - Number(isOpenAlert(a));
    return openDiff || SEVERITY_SORT_RANK[b.severity] - SEVERITY_SORT_RANK[a.severity] || time(b) - time(a);
  });
}

export function createAlertStore(options: { maxAlerts?: number; maxEvents?: number } = {}): AlertStore {
  const maxAlerts = options.maxAlerts ?? 200;
  const maxEvents = options.maxEvents ?? 1000;
  const alerts = new Map<string, Alert>();
  let events: AlertEvent[] = [];
  let revision = 0;
  let droppedAlerts = 0;
  let droppedEvents = 0;
  let dirty = false;
  let cached: AlertStoreState | null = null;
  const listeners = new Set<AlertStoreListener>();

  const prune = () => {
    if (alerts.size <= maxAlerts) return;
    const resolved = [...alerts.values()].filter((a) => !isOpenAlert(a)).sort((a, b) => (a.resolvedMs ?? 0) - (b.resolvedMs ?? 0));
    for (const a of resolved) {
      if (alerts.size <= maxAlerts) break;
      alerts.delete(a.id);
      droppedAlerts++;
    }
  };

  const state = (): AlertStoreState => {
    cached ??= { revision, alerts: [...alerts.values()], droppedAlerts, droppedEvents };
    return cached;
  };

  return {
    limits: { maxAlerts, maxEvents },
    getState: state,
    getAlert: (id) => alerts.get(id) ?? null,
    upsert(alert) {
      alerts.set(alert.id, alert);
      dirty = true;
    },
    remove(id) {
      if (alerts.delete(id)) dirty = true;
    },
    appendEvent(event) {
      events.push(event);
      if (events.length > maxEvents) {
        const drop = events.length - maxEvents;
        events = events.slice(drop);
        droppedEvents += drop;
      }
      dirty = true;
    },
    getEvents(alertId) {
      return alertId ? events.filter((e) => e.alertId === alertId) : events;
    },
    list(filter, sort) {
      return sortAlerts([...alerts.values()].filter((a) => matchesFilter(a, filter)), sort);
    },
    commit() {
      if (!dirty) return;
      dirty = false;
      prune();
      revision++;
      cached = null;
      const s = state();
      for (const l of [...listeners]) l(s);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    listenerCount: () => listeners.size,
    clear() {
      alerts.clear();
      events = [];
      dirty = true;
    },
  };
}
