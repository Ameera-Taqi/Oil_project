/**
 * Alert lifecycle management: turns rule evaluations into deduplicated alerts.
 *
 * - One open alert per dedup key (asset + rule + scope). Recurrence after resolution creates a new
 *   occurrence with a new ID.
 * - PENDING while persistence accrues; discarded (event only) if the condition clears first.
 * - Escalation is recorded; an acknowledged alert that escalates becomes ACTIVE again.
 * - Acknowledgement records awareness only and never changes the evaluated condition.
 * - Resolution only on confirmed recovery, rule disable, rule change, run reset or provider change.
 */

import type {
  Alert,
  AlertDataSource,
  AlertEvent,
  AlertEventKind,
  AlertExplanation,
  AlertResolutionReason,
} from '../domain/alerts';
import { RESOLUTION_REASON_LABEL } from '../domain/alerts';
import type { ConditionSeverity, RuleEvaluation } from '../domain/condition';
import { SEVERITY_LABEL } from '../domain/condition';
import type { MonitoringRule } from '../domain/monitoringRules';
import { SEVERITY_SORT_RANK, isOpenAlert, type AlertStore } from './alertStore';

export interface AlertReconcileContext {
  readonly tMs: number;
  readonly runKey: string;
  /** Short run label used in alert IDs (e.g. "R2"). */
  readonly runLabel: string;
  readonly configVersion: string;
  readonly dataSource: AlertDataSource;
  getRule(ruleId: string): MonitoringRule | null;
  describe(rule: MonitoringRule, evaluation: RuleEvaluation): AlertDescription;
}

export interface AlertDescription {
  readonly title: string;
  readonly sensorIds: ReadonlyArray<string>;
  readonly componentIds: ReadonlyArray<string>;
  readonly triggerValue: number | null;
  readonly triggerUnit: string | null;
  readonly thresholdText: string | null;
  readonly persistenceMs: number;
  readonly explanation: AlertExplanation;
}

export interface AlertServiceDiagnostics {
  readonly openAlerts: number;
  readonly totalAlerts: number;
  readonly events: number;
  readonly created: number;
  readonly activated: number;
  readonly resolved: number;
  readonly discardedPending: number;
  readonly acknowledged: number;
  readonly lastReconcileCostMs: number;
}

export interface AlertService {
  readonly store: AlertStore;
  reconcile(evaluations: ReadonlyArray<RuleEvaluation>, ctx: AlertReconcileContext): void;
  /** ACTIVE → ACKNOWLEDGED. Returns false for pending, resolved, already acknowledged or unknown alerts. */
  acknowledge(alertId: string, atMs: number, by?: string): boolean;
  resolveWhere(predicate: (a: Alert) => boolean, reason: AlertResolutionReason, tMs: number): number;
  openAlerts(): Alert[];
  getDiagnostics(): AlertServiceDiagnostics;
}

const rank = (s: ConditionSeverity | null): number => (s === null ? -1 : SEVERITY_SORT_RANK[s]);
const nowPerf = (): number => globalThis.performance?.now?.() ?? Date.now();

export function dedupKeyOf(assetId: string, ruleId: string, scope: string): string {
  return `${assetId}|${ruleId}|${scope}`;
}

export function createAlertService(store: AlertStore, options: { wallIso?: () => string; defaultUser?: string } = {}): AlertService {
  const wallIso = options.wallIso ?? (() => new Date().toISOString());
  const defaultUser = options.defaultUser ?? 'Local demo user';
  const openByKey = new Map<string, string>();
  const occurrences = new Map<string, number>();
  let eventSeq = 0;
  const counters = { created: 0, activated: 0, resolved: 0, discardedPending: 0, acknowledged: 0 };
  let lastCost = 0;

  const event = (alert: Alert, kind: AlertEventKind, atMs: number, message: string): string => {
    const e: AlertEvent = {
      id: `EVT-${++eventSeq}`,
      alertId: alert.id,
      kind,
      atMs,
      severity: alert.severity,
      message,
      configVersion: alert.configVersion,
      runKey: alert.runKey,
    };
    store.appendEvent(e);
    return e.id;
  };

  const withEvent = (alert: Alert, kind: AlertEventKind, atMs: number, message: string): Alert => {
    const id = event(alert, kind, atMs, message);
    return { ...alert, lastUpdatedMs: atMs, eventIds: [...alert.eventIds.slice(-49), id] };
  };

  const resolve = (alert: Alert, reason: AlertResolutionReason, tMs: number): void => {
    let next: Alert = {
      ...alert,
      state: 'RESOLVED',
      resolvedMs: tMs,
      resolutionReason: reason,
      lastUpdatedMs: tMs,
      pendingSeverity: null,
      pendingSinceMs: null,
      pendingRequiredMs: null,
      recoveringSinceMs: null,
    };
    next = withEvent(next, 'resolved', tMs, RESOLUTION_REASON_LABEL[reason]);
    store.upsert(next);
    openByKey.delete(alert.dedupKey);
    counters.resolved++;
  };

  const discardPending = (alert: Alert, tMs: number): void => {
    event(alert, 'pending_discarded', tMs, 'Condition cleared before the persistence duration elapsed; no alert raised.');
    store.remove(alert.id);
    openByKey.delete(alert.dedupKey);
    counters.discardedPending++;
  };

  const create = (ev: RuleEvaluation, rule: MonitoringRule, ctx: AlertReconcileContext, active: boolean): Alert => {
    const key = dedupKeyOf(ev.assetId, ev.ruleId, ev.scope);
    const occKey = `${ctx.runKey}|${key}`;
    const occ = (occurrences.get(occKey) ?? 0) + 1;
    const d = ctx.describe(rule, ev);
    const scopeSuffix = ev.scope === ev.assetId || ('sensorId' in rule && rule.sensorId === ev.scope) ? '' : `-${ev.scope}`;
    const severity = (active ? ev.alertSeverity : ev.pendingSeverity) ?? 'CANNOT_EVALUATE';
    const alert: Alert = {
      id: `ALR-${ctx.runLabel}-${ev.ruleId}${scopeSuffix}-${occ}`,
      dedupKey: key,
      occurrence: occ,
      runKey: ctx.runKey,
      assetId: ev.assetId,
      ruleId: ev.ruleId,
      ruleName: rule.name,
      ruleKind: rule.kind,
      category: rule.category,
      scope: ev.scope,
      sensorIds: d.sensorIds,
      componentIds: d.componentIds,
      inspectionAreaIds: rule.inspectionAreaIds,
      severity,
      peakSeverity: severity,
      pendingSeverity: active ? ev.pendingSeverity : null,
      pendingSinceMs: active ? ev.pendingSinceMs : null,
      pendingRequiredMs: active ? ev.pendingRequiredMs : null,
      state: active ? 'ACTIVE' : 'PENDING',
      title: d.title,
      triggerValue: d.triggerValue,
      triggerUnit: d.triggerUnit,
      thresholdText: d.thresholdText,
      persistenceMs: d.persistenceMs,
      recoveryMs: rule.recoveryMs,
      firstDetectedMs: ev.pendingSinceMs ?? ctx.tMs,
      activatedMs: active ? ctx.tMs : null,
      lastUpdatedMs: ctx.tMs,
      acknowledgement: null,
      resolvedMs: null,
      resolutionReason: null,
      evidenceAvailable: ev.evidenceAvailable,
      recoveringSinceMs: ev.recoveringSinceMs,
      triggerEvidence: ev.evidence,
      latestEvidence: ev.evidence,
      explanation: d.explanation,
      configVersion: ctx.configVersion,
      dataSource: ctx.dataSource,
      eventIds: [],
    };
    counters.created++;
    if (active) {
      occurrences.set(occKey, occ);
      counters.activated++;
    }
    openByKey.set(key, alert.id);
    return active
      ? withEvent(alert, 'activated', ctx.tMs, `${SEVERITY_LABEL[severity]} confirmed after persistence.`)
      : withEvent(alert, 'pending', ctx.tMs, `${SEVERITY_LABEL[severity]} detected; persistence accruing.`);
  };

  const update = (prev: Alert, ev: RuleEvaluation, rule: MonitoringRule, ctx: AlertReconcileContext): Alert => {
    const d = ctx.describe(rule, ev);
    let next: Alert = {
      ...prev,
      latestEvidence: ev.evidence,
      recoveringSinceMs: ev.recoveringSinceMs,
      triggerValue: prev.state === 'PENDING' ? d.triggerValue : prev.triggerValue,
      thresholdText: d.thresholdText,
      explanation: d.explanation,
      sensorIds: d.sensorIds,
      componentIds: d.componentIds,
    };
    const confirmed = ev.alertSeverity;
    if (confirmed !== null) {
      next = { ...next, pendingSeverity: ev.pendingSeverity, pendingSinceMs: ev.pendingSinceMs, pendingRequiredMs: ev.pendingRequiredMs };
      if (prev.state === 'PENDING') {
        const occKey = `${prev.runKey}|${prev.dedupKey}`;
        occurrences.set(occKey, prev.occurrence);
        counters.activated++;
        next = { ...next, state: 'ACTIVE', severity: confirmed, peakSeverity: confirmed, activatedMs: ctx.tMs, triggerValue: d.triggerValue, triggerEvidence: ev.evidence, persistenceMs: d.persistenceMs };
        next = withEvent(next, 'activated', ctx.tMs, `${SEVERITY_LABEL[confirmed]} confirmed after persistence.`);
      } else if (rank(confirmed) > rank(prev.severity)) {
        next = {
          ...next,
          severity: confirmed,
          peakSeverity: rank(confirmed) > rank(prev.peakSeverity) ? confirmed : prev.peakSeverity,
          state: 'ACTIVE',
          triggerValue: d.triggerValue,
          triggerEvidence: ev.evidence,
          persistenceMs: d.persistenceMs,
        };
        next = withEvent(next, 'escalated', ctx.tMs, `Escalated ${SEVERITY_LABEL[prev.severity]} → ${SEVERITY_LABEL[confirmed]}${prev.state === 'ACKNOWLEDGED' ? '; acknowledgement cleared by escalation' : ''}.`);
      } else if (rank(confirmed) < rank(prev.severity)) {
        next = { ...next, severity: confirmed };
        next = withEvent(next, 'deescalated', ctx.tMs, `De-escalated ${SEVERITY_LABEL[prev.severity]} → ${SEVERITY_LABEL[confirmed]} after the recovery period.`);
      }
    } else {
      // Still pending.
      const pend = ev.pendingSeverity ?? prev.severity;
      next = { ...next, severity: pend, peakSeverity: rank(pend) > rank(prev.peakSeverity) ? pend : prev.peakSeverity, firstDetectedMs: ev.pendingSinceMs ?? prev.firstDetectedMs };
    }
    if (prev.state !== 'PENDING' && prev.evidenceAvailable !== ev.evidenceAvailable) {
      next = { ...next, evidenceAvailable: ev.evidenceAvailable };
      next = ev.evidenceAvailable
        ? withEvent(next, 'evidence_restored', ctx.tMs, 'Evidence available again; condition re-evaluated from new data.')
        : withEvent(next, 'evidence_unavailable', ctx.tMs, 'Evidence unavailable; alert kept open and marked unverified (missing data is not recovery).');
    } else {
      next = { ...next, evidenceAvailable: ev.evidenceAvailable };
    }
    return next;
  };

  const service: AlertService = {
    store,
    reconcile(evaluations, ctx) {
      const t0 = nowPerf();
      for (const ev of evaluations) {
        const rule = ctx.getRule(ev.ruleId);
        if (!rule || !rule.enabled) continue;
        const key = dedupKeyOf(ev.assetId, ev.ruleId, ev.scope);
        const openId = openByKey.get(key);
        let open = openId ? store.getAlert(openId) : null;
        if (open && !isOpenAlert(open)) {
          openByKey.delete(key);
          open = null;
        }

        if (open && ev.alertSeverity === null && open.state !== 'PENDING') {
          resolve(open, rule.category === 'data_availability' ? 'data_restored' : 'condition_recovered', ctx.tMs);
          open = null;
        }
        if (open && open.state === 'PENDING' && ev.alertSeverity === null && ev.pendingSeverity === null) {
          discardPending(open, ctx.tMs);
          open = null;
        }

        if (ev.alertSeverity !== null || ev.pendingSeverity !== null) {
          if (!open) store.upsert(create(ev, rule, ctx, ev.alertSeverity !== null));
          else store.upsert(update(open, ev, rule, ctx));
        }
      }
      store.commit();
      lastCost = nowPerf() - t0;
    },

    acknowledge(alertId, atMs, by) {
      const a = store.getAlert(alertId);
      if (!a || a.state !== 'ACTIVE') return false;
      let next: Alert = {
        ...a,
        state: 'ACKNOWLEDGED',
        acknowledgement: { atMs, wallIso: wallIso(), by: by ?? defaultUser, severity: a.severity },
        lastUpdatedMs: atMs,
      };
      next = withEvent(next, 'acknowledged', atMs, `Acknowledged at ${SEVERITY_LABEL[a.severity]}. Acknowledgement does not clear the condition.`);
      store.upsert(next);
      store.commit();
      counters.acknowledged++;
      return true;
    },

    resolveWhere(predicate, reason, tMs) {
      let n = 0;
      for (const a of store.getState().alerts) {
        if (!isOpenAlert(a) || !predicate(a)) continue;
        if (a.state === 'PENDING') discardPending(a, tMs);
        else resolve(a, reason, tMs);
        n++;
      }
      store.commit();
      return n;
    },

    openAlerts: () => store.list({ states: ['PENDING', 'ACTIVE', 'ACKNOWLEDGED'] }),

    getDiagnostics() {
      const st = store.getState();
      return {
        openAlerts: st.alerts.filter(isOpenAlert).length,
        totalAlerts: st.alerts.length,
        events: store.getEvents().length,
        ...counters,
        lastReconcileCostMs: +lastCost.toFixed(3),
      };
    },
  };
  return service;
}
