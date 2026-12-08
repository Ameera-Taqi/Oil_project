/**
 * ConditionMonitoringEngine — deterministic, rule-based condition evaluation for one asset.
 *
 * Inputs: accepted telemetry readings and snapshots from TelemetryService (any read-only provider),
 * telemetry history, data availability, the validated MonitoringConfiguration and the provider clock.
 * It never reads scenario names / IDs, scene objects or UI state, and it is not driven by the render
 * loop: evaluation runs only when the telemetry service publishes new state.
 *
 * Pipeline per telemetry update:
 *  1. Detect a new telemetry run (history generation) → close previous-run alerts, reset rule state.
 *  2. Take accepted readings in source order (duplicates / out-of-order already rejected; re-checked).
 *  3. Data-quality gate per reading: unusable readings interrupt timers (never zero-filled).
 *  4. Classify usable values against threshold bands (exact boundary operators).
 *  5. Values outside every configured band → OUTSIDE_CONFIGURED_RANGE (not NORMAL, not recovery).
 *  6. Evidence gaps > maxEvidenceGapMs interrupt persistence / recovery.
 *  7. Per-level persistence on sample timestamps → confirmed severity.
 *  8. Hysteresis + recovery duration before de-escalation; one sample never resolves.
 *  9. Snapshot availability gate (stale / disconnected / invalid / unknown) → CANNOT_EVALUATE.
 * 10. If provider time advanced: trend rules over history (insufficient evidence → no result).
 * 11. Composite rules over confirmed sensor severities (missing evidence → no result, never NORMAL).
 * 12. Data-availability rules (per sensor, coverage).
 * 13. Build traceable RuleEvaluations (rule ID, scope, config version, evidence with timestamps).
 * 14. Reconcile alerts (lifecycle, dedup, escalation, unverified evidence).
 * 15. Map conditions to components (measured / associated / potential inspection area / not monitored).
 * 16. Aggregate the asset condition and publish to the ConditionStore.
 */

import type { AlertDataSource } from '../domain/alerts';
import type {
  AssetCondition,
  ComponentCondition,
  ConditionSeverity,
  EvaluationStatus,
  MechanicalSeverity,
  RuleEvaluation,
  RuleEvidence,
  SensorCondition,
} from '../domain/condition';
import { SEVERITY_LABEL, isAbnormal, maxSeverity, severityRank } from '../domain/condition';
import type {
  CompositeRule,
  DataAvailabilityRule,
  MonitoringConfigIssue,
  MonitoringConfiguration,
  MonitoringRule,
  SensorEvidencePolicy,
  ThresholdRule,
  TrendRule,
} from '../domain/monitoringRules';
import type { TelemetryAvailability, TelemetrySnapshot } from '../domain/telemetry';
import { bandText, entryLimitText } from '../domain/thresholdBands';
import type { IAssetCatalogProvider } from '../providers/contracts';
import { validateMonitoringConfig } from '../config/monitoring/validateMonitoringConfig';
import { explainEvaluation, type ExplainContext, type ExplainSensorInfo } from './alertExplanation';
import { createAlertService, type AlertDescription, type AlertService } from './alertService';
import { createAlertStore } from './alertStore';
import {
  computeTrendEvidence,
  createLevelState,
  createThresholdState,
  interruptThreshold,
  stepLevel,
  stepThreshold,
  thresholdPending,
  trendActive,
  type LevelState,
  type ThresholdState,
  type TrendEvidence,
} from './conditionRuleState';
import { createConditionStore, type ConditionListener, type ConditionState, type ConditionStore } from './conditionStore';
import type { AcceptedReading, TelemetryService } from './telemetryService';

export type ConditionTelemetrySource = Pick<
  TelemetryService,
  'assetId' | 'sensors' | 'provider' | 'getState' | 'subscribe' | 'subscribeAccepted' | 'getSnapshot' | 'getHistory'
>;

export interface ConditionMonitoringEngineOptions {
  readonly telemetry: ConditionTelemetrySource;
  readonly catalog: IAssetCatalogProvider;
  readonly config: MonitoringConfiguration;
  readonly alertService?: AlertService;
}

export interface ConfigChangeResult {
  readonly ok: boolean;
  readonly issues: ReadonlyArray<MonitoringConfigIssue>;
}

export interface ConditionEngineDiagnostics {
  readonly status: ConditionState['status'];
  readonly configVersion: string;
  readonly runKey: string;
  readonly cycles: number;
  readonly ticks: number;
  readonly samplesProcessed: number;
  readonly samplesIgnored: number;
  readonly maxQueuedReadings: number;
  readonly lastCycleCostMs: number;
  readonly meanCycleCostMs: number;
  readonly maxCycleCostMs: number;
  readonly evaluations: number;
  readonly queuedReadings: number;
  readonly conditionListeners: number;
  readonly alertListeners: number;
}

export interface ConditionMonitoringEngine {
  readonly store: ConditionStore;
  readonly alerts: AlertService;
  getState(): ConditionState;
  subscribe(listener: ConditionListener): () => void;
  getConfiguration(): MonitoringConfiguration;
  /** Validate and activate a configuration. Invalid configurations are rejected; the current one stays. */
  setConfiguration(config: MonitoringConfiguration): ConfigChangeResult;
  getThresholdRule(sensorId: string): ThresholdRule | null;
  acknowledge(alertId: string, by?: string): boolean;
  /** Close current-run alerts and restart evaluation (e.g. provider replacement). */
  resetRun(reason: 'telemetry_run_reset' | 'provider_replaced'): void;
  /** Run one evaluation cycle now from the current telemetry state. */
  evaluateNow(): void;
  getDiagnostics(): ConditionEngineDiagnostics;
  dispose(): void;
}

interface SensorEvidenceRecord {
  value: number | null;
  timestampMs: number | null;
  sourceId: string | null;
  usable: boolean;
}

const nowPerf = (): number => globalThis.performance?.now?.() ?? Date.now();
const UNAVAILABLE_STATUS: Readonly<Record<Exclude<TelemetryAvailability, 'available'>, EvaluationStatus>> = {
  stale: 'DATA_UNAVAILABLE',
  disconnected: 'DATA_UNAVAILABLE',
  unknown: 'DATA_UNAVAILABLE',
  invalid: 'INVALID_DATA',
};

export function createConditionMonitoringEngine(options: ConditionMonitoringEngineOptions): ConditionMonitoringEngine {
  const { telemetry, catalog } = options;
  const assetId = telemetry.assetId;
  const asset = catalog.getAssetById(assetId);
  const sensors = telemetry.sensors;
  const components = catalog.getComponentsForAsset(assetId);
  const store = createConditionStore();
  const alerts = options.alertService ?? createAlertService(createAlertStore());
  const validationCtx = { sensors: catalog.getSensorsForAsset(assetId), componentIds: components.map((c) => c.id) };
  const resolutionMs = telemetry.provider.capabilities.historyResolutionMs || 30_000;

  let config: MonitoringConfiguration = options.config;
  let configIssues: MonitoringConfigIssue[] = validateMonitoringConfig(config, validationCtx);
  let configValid = configIssues.length === 0;

  const thresholdStates = new Map<string, ThresholdState>();
  const levelStates = new Map<string, LevelState>();
  const trendEvidence = new Map<string, TrendEvidence>();
  const lastProcessed = new Map<string, number>();
  const evidence = new Map<string, SensorEvidenceRecord>();
  let queue: AcceptedReading[] = [];
  let historyGeneration: number | null = null;
  let runSeq = 0;
  let lastTickMs: number | null = null;
  let disposed = false;

  const stats = { cycles: 0, ticks: 0, samplesProcessed: 0, samplesIgnored: 0, maxQueued: 0, lastCost: 0, totalCost: 0, maxCost: 0 };

  const sensorInfo = new Map<string, ExplainSensorInfo>(sensors.map((s) => [s.id, s]));
  const componentNames = new Map(components.map((c) => [c.id, c.name]));
  let explainCtx: ExplainContext;
  const rebuildExplainCtx = () => {
    explainCtx = {
      config,
      assetLabel: asset ? `${asset.id} (${asset.tag})` : assetId,
      sensors: sensorInfo,
      componentNames,
      isSimulated: telemetry.provider.capabilities.isSimulated,
    };
  };
  rebuildExplainCtx();

  const thresholdRuleFor = (sensorId: string): ThresholdRule | null =>
    (config.rules.find((r) => r.kind === 'threshold' && r.sensorId === sensorId) as ThresholdRule | undefined) ?? null;
  const policyFor = (sensorId: string): SensorEvidencePolicy | null => config.sensors.find((s) => s.sensorId === sensorId) ?? null;
  const thState = (ruleId: string): ThresholdState => {
    let s = thresholdStates.get(ruleId);
    if (!s) thresholdStates.set(ruleId, (s = createThresholdState()));
    return s;
  };
  const lvState = (key: string): LevelState => {
    let s = levelStates.get(key);
    if (!s) levelStates.set(key, (s = createLevelState()));
    return s;
  };
  const resetRuleState = (ruleId: string) => {
    thresholdStates.delete(ruleId);
    for (const k of [...levelStates.keys()]) if (k === ruleId || k.startsWith(`${ruleId}|`)) levelStates.delete(k);
    trendEvidence.delete(ruleId);
  };
  const resetAllState = () => {
    thresholdStates.clear();
    levelStates.clear();
    trendEvidence.clear();
    lastProcessed.clear();
    evidence.clear();
    queue = [];
    lastTickMs = null;
  };

  const runKey = () => `${telemetry.provider.metadata.providerId}#${runSeq}`;
  const dataSource = (): AlertDataSource => {
    const src = telemetry.getState().source;
    return {
      providerId: src?.providerId ?? telemetry.provider.metadata.providerId,
      kind: src?.kind ?? String(telemetry.provider.metadata.providerKind),
      isSimulated: telemetry.provider.capabilities.isSimulated,
    };
  };

  // ---------------------------------------------------------------- per-sample processing

  const processReading = (ar: AcceptedReading) => {
    const r = ar.reading;
    if (r.assetId !== assetId || !sensorInfo.has(r.sensorId)) return;
    const prevT = lastProcessed.get(r.sensorId);
    if (prevT !== undefined && r.sourceTimestampMs <= prevT) {
      stats.samplesIgnored++;
      return;
    }
    lastProcessed.set(r.sensorId, r.sourceTimestampMs);
    stats.samplesProcessed++;
    const usable = ar.usable && r.value !== null && Number.isFinite(r.value);
    evidence.set(r.sensorId, { value: usable ? r.value : null, timestampMs: r.sourceTimestampMs, sourceId: r.source.providerId, usable });
    const rule = thresholdRuleFor(r.sensorId);
    if (!rule || !rule.enabled) return;
    const s = thState(rule.id);
    if (!usable) {
      interruptThreshold(s);
      return;
    }
    const gap = policyFor(r.sensorId)?.maxEvidenceGapMs ?? 30_000;
    stepThreshold(s, r.sourceTimestampMs, r.value as number, rule, config.persistence, gap);
  };

  const snapshotUsable = (snap: TelemetrySnapshot): boolean =>
    snap.latest !== null && snap.latest === snap.lastValid && snap.invalidReason === null;

  // ---------------------------------------------------------------- evaluation building

  const sensorEvidence = (sensorId: string, band: MechanicalSeverity | null, thresholdText: string | null): RuleEvidence => {
    const snap = telemetry.getSnapshot(sensorId);
    const rec = evidence.get(sensorId);
    const unit = sensorInfo.get(sensorId)?.unit ?? '';
    const available = snap?.availability === 'available';
    return {
      sensorId,
      unit,
      value: available ? (rec?.value ?? null) : null,
      timestampMs: rec?.timestampMs ?? snap?.latest?.sourceTimestampMs ?? null,
      availability: snap?.availability ?? 'unknown',
      sourceId: rec?.sourceId ?? null,
      band: available ? band : null,
      thresholdText,
    };
  };

  const sensorEvaluable = (sensorId: string): boolean => {
    const rule = thresholdRuleFor(sensorId);
    if (!rule || !rule.enabled) return false;
    const snap = telemetry.getSnapshot(sensorId);
    return snap?.availability === 'available' && thresholdStates.get(rule.id)?.lastRaw != null;
  };

  const tickRules = (t: number) => {
    for (const rule of config.rules) {
      if (!rule.enabled) continue;
      if (rule.kind === 'trend') {
        const snap = telemetry.getSnapshot(rule.sensorId);
        const ev = computeTrendEvidence(telemetry.getHistory(rule.sensorId), t, rule, resolutionMs);
        trendEvidence.set(rule.id, ev);
        const active = snap?.availability === 'available' ? trendActive(ev, rule) : null;
        stepLevel(lvState(rule.id), t, active, rule.persistenceMs, rule.recoveryMs);
      } else if (rule.kind === 'composite') {
        let active: boolean | null = true;
        for (const c of rule.conditions) {
          if (!sensorEvaluable(c.sensorId)) {
            active = null;
            break;
          }
          const th = thresholdRuleFor(c.sensorId)!;
          if (severityRank(thresholdStates.get(th.id)!.confirmed) < severityRank(c.minSeverity)) active = false;
        }
        stepLevel(lvState(rule.id), t, active, rule.persistenceMs, rule.recoveryMs);
      } else if (rule.kind === 'data_availability') {
        const unavailable = (id: string) => rule.triggerAvailability.includes(telemetry.getSnapshot(id)?.availability ?? 'unknown');
        if (rule.scope === 'sensor') {
          for (const sid of rule.sensorIds) stepLevel(lvState(`${rule.id}|${sid}`), t, unavailable(sid), rule.persistenceMs, rule.recoveryMs);
        } else {
          const n = rule.sensorIds.filter(unavailable).length;
          stepLevel(lvState(rule.id), t, n >= rule.minUnavailable, rule.persistenceMs, rule.recoveryMs);
        }
      }
    }
  };

  const baseEval = (rule: MonitoringRule, scope: string, t: number) => ({
    ruleId: rule.id,
    ruleKind: rule.kind,
    assetId,
    scope,
    configVersion: config.version.version,
    evaluatedAtMs: t,
  });

  const thresholdEvaluation = (rule: ThresholdRule, t: number): RuleEvaluation => {
    const s = thState(rule.id);
    const snap = telemetry.getSnapshot(rule.sensorId);
    const availability = snap?.availability ?? 'unknown';
    const pending = thresholdPending(s, config.persistence);
    let status: EvaluationStatus;
    if (availability !== 'available') status = UNAVAILABLE_STATUS[availability];
    else if (s.lastSampleMs === null) status = 'NOT_STARTED';
    else if (s.lastRaw === null) status = 'OUTSIDE_CONFIGURED_RANGE';
    else status = 'EVALUATED';
    const shown = pending?.severity ?? s.confirmed;
    const limit = isAbnormal(shown) ? entryLimitText(rule, shown) : null;
    const band = s.lastRaw ? rule.bands.find((b) => b.severity === s.lastRaw) : undefined;
    const ev = sensorEvidence(rule.sensorId, s.lastRaw, limit ?? (band ? bandText(band, rule.unit) : null));
    return {
      ...baseEval(rule, rule.sensorId, t),
      status,
      rawSeverity: status === 'EVALUATED' ? s.lastRaw : null,
      confirmedSeverity: s.confirmed,
      dataConditionConfirmed: false,
      alertSeverity: isAbnormal(s.confirmed) ? s.confirmed : null,
      pendingSeverity: pending?.severity ?? null,
      pendingSinceMs: pending?.sinceMs ?? null,
      pendingRequiredMs: pending?.requiredMs ?? null,
      recoveringSinceMs: s.recoverSince,
      recoveryRequiredMs: rule.recoveryMs,
      evidenceAvailable: status === 'EVALUATED',
      evidence: [ev],
      summary: status === 'EVALUATED' ? `${rule.sensorId} ${SEVERITY_LABEL[s.lastRaw!]} band` : `${rule.sensorId} ${status}`,
    };
  };

  const trendEvaluation = (rule: TrendRule, t: number): RuleEvaluation => {
    const s = lvState(rule.id);
    const te = trendEvidence.get(rule.id) ?? null;
    const snap = telemetry.getSnapshot(rule.sensorId);
    const status: EvaluationStatus =
      snap?.availability !== 'available' ? UNAVAILABLE_STATUS[(snap?.availability ?? 'unknown') as Exclude<TelemetryAvailability, 'available'>] : !te ? 'NOT_STARTED' : te.sufficient ? 'EVALUATED' : 'INSUFFICIENT_DATA';
    const base = sensorEvidence(rule.sensorId, null, `${rule.direction === 'rising' ? '≥ +' : '≤ −'}${rule.minRatePerMinute} ${rule.unit}/min`);
    const ev: RuleEvidence = { ...base, ratePerMinute: te?.ratePerMinute ?? null, windowMs: rule.windowMs, validSampleCount: te?.validSampleCount ?? 0 };
    const pending = !s.confirmed && s.activeSince !== null;
    return {
      ...baseEval(rule, rule.sensorId, t),
      status,
      rawSeverity: status === 'EVALUATED' ? (trendActive(te!, rule) ? rule.severity : 'NORMAL') : null,
      confirmedSeverity: s.confirmed ? rule.severity : 'NORMAL',
      dataConditionConfirmed: false,
      alertSeverity: s.confirmed ? rule.severity : null,
      pendingSeverity: pending ? rule.severity : null,
      pendingSinceMs: pending ? s.activeSince : null,
      pendingRequiredMs: pending ? rule.persistenceMs : null,
      recoveringSinceMs: s.recoverSince,
      recoveryRequiredMs: rule.recoveryMs,
      evidenceAvailable: status === 'EVALUATED',
      evidence: [ev],
      summary: te?.reason ?? (te?.ratePerMinute != null ? `rate ${te.ratePerMinute.toFixed(3)} ${rule.unit}/min` : status),
    };
  };

  const compositeEvaluation = (rule: CompositeRule, t: number): RuleEvaluation => {
    const s = lvState(rule.id);
    const allEvaluable = rule.conditions.every((c) => sensorEvaluable(c.sensorId));
    const ev: RuleEvidence[] = [...rule.conditions.map((c) => c.sensorId), ...rule.contextSensorIds].map((sid) => {
      const th = thresholdRuleFor(sid);
      const st = th ? thresholdStates.get(th.id) : undefined;
      const cond = rule.conditions.find((c) => c.sensorId === sid);
      return sensorEvidence(sid, st?.lastRaw ?? null, cond ? `confirmed ≥ ${SEVERITY_LABEL[cond.minSeverity]}` : 'context');
    });
    const pending = !s.confirmed && s.activeSince !== null;
    return {
      ...baseEval(rule, assetId, t),
      status: allEvaluable ? 'EVALUATED' : 'INSUFFICIENT_DATA',
      rawSeverity: allEvaluable ? (s.activeSince !== null || s.confirmed ? rule.severity : 'NORMAL') : null,
      confirmedSeverity: s.confirmed ? rule.severity : 'NORMAL',
      dataConditionConfirmed: false,
      alertSeverity: s.confirmed ? rule.severity : null,
      pendingSeverity: pending ? rule.severity : null,
      pendingSinceMs: pending ? s.activeSince : null,
      pendingRequiredMs: pending ? rule.persistenceMs : null,
      recoveringSinceMs: s.recoverSince,
      recoveryRequiredMs: rule.recoveryMs,
      evidenceAvailable: allEvaluable,
      evidence: ev,
      summary: allEvaluable ? 'all condition sensors evaluated' : 'one or more condition sensors cannot be evaluated',
    };
  };

  const dataEvaluation = (rule: DataAvailabilityRule, scope: string, key: string, t: number, ids: ReadonlyArray<string>): RuleEvaluation => {
    const s = lvState(key);
    const pending = !s.confirmed && s.activeSince !== null;
    return {
      ...baseEval(rule, scope, t),
      status: 'EVALUATED',
      rawSeverity: null,
      confirmedSeverity: 'NORMAL',
      dataConditionConfirmed: s.confirmed,
      alertSeverity: s.confirmed ? 'CANNOT_EVALUATE' : null,
      pendingSeverity: pending ? 'CANNOT_EVALUATE' : null,
      pendingSinceMs: pending ? s.activeSince : null,
      pendingRequiredMs: pending ? rule.persistenceMs : null,
      recoveringSinceMs: s.recoverSince,
      recoveryRequiredMs: rule.recoveryMs,
      evidenceAvailable: true,
      evidence: ids.map((sid) => sensorEvidence(sid, null, null)),
      summary: s.confirmed ? 'data unavailable (confirmed)' : 'data availability evaluated',
    };
  };

  const buildEvaluations = (t: number): RuleEvaluation[] => {
    const out: RuleEvaluation[] = [];
    for (const rule of config.rules) {
      if (!rule.enabled) continue;
      if (rule.kind === 'threshold') out.push(thresholdEvaluation(rule, t));
      else if (rule.kind === 'trend') out.push(trendEvaluation(rule, t));
      else if (rule.kind === 'composite') out.push(compositeEvaluation(rule, t));
      else if (rule.scope === 'sensor') for (const sid of rule.sensorIds) out.push(dataEvaluation(rule, sid, `${rule.id}|${sid}`, t, [sid]));
      else out.push(dataEvaluation(rule, assetId, rule.id, t, rule.sensorIds));
    }
    return out;
  };

  // ---------------------------------------------------------------- alert descriptions

  const describe = (rule: MonitoringRule, ev: RuleEvaluation): AlertDescription => {
    const sev = ev.alertSeverity ?? ev.pendingSeverity ?? 'CANNOT_EVALUATE';
    const first = ev.evidence[0];
    const sensorIds = rule.kind === 'composite' ? rule.conditions.map((c) => c.sensorId) : rule.kind === 'data_availability' ? (rule.scope === 'sensor' ? [ev.scope] : ev.evidence.filter((e) => e.availability !== 'available').map((e) => e.sensorId)) : [rule.sensorId];
    const compIds = new Set<string>();
    for (const sid of sensorIds) {
      const def = catalog.getSensorById(sid);
      if (def) compIds.add(def.componentId);
      if (rule.category === 'mechanical') for (const c of policyFor(sid)?.associatedComponentIds ?? []) compIds.add(c);
    }
    let title: string;
    let persistenceMs: number;
    let thresholdText: string | null = first?.thresholdText ?? null;
    switch (rule.kind) {
      case 'threshold': {
        const info = sensorInfo.get(rule.sensorId);
        title = `${rule.abnormalDirection === 'high' ? 'High' : 'Low'} ${(info?.typeLabel ?? rule.sensorId).toLowerCase()} — ${rule.sensorId}`;
        persistenceMs = isAbnormal(sev) ? config.persistence[sev] : 0;
        thresholdText = isAbnormal(sev) ? entryLimitText(rule, sev) : thresholdText;
        break;
      }
      case 'trend':
        title = `${rule.name} — ${rule.sensorId}`;
        persistenceMs = rule.persistenceMs;
        break;
      case 'composite':
        title = rule.name;
        persistenceMs = rule.persistenceMs;
        thresholdText = rule.conditions.map((c) => `${c.sensorId} ≥ ${SEVERITY_LABEL[c.minSeverity]}`).join(' AND ');
        break;
      default:
        title = rule.scope === 'sensor' ? `Sensor data unavailable — ${ev.scope}` : rule.name;
        persistenceMs = rule.persistenceMs;
        thresholdText = rule.scope === 'sensor' ? rule.triggerAvailability.join(' / ') : `≥ ${rule.minUnavailable} sensors unavailable`;
    }
    return {
      title,
      sensorIds,
      componentIds: [...compIds],
      triggerValue: first?.ratePerMinute !== undefined ? (first.ratePerMinute ?? null) : (first?.value ?? null),
      triggerUnit: first ? (first.ratePerMinute !== undefined ? `${first.unit}/min` : first.unit) : null,
      thresholdText,
      persistenceMs,
      explanation: explainEvaluation(rule, ev, sev, explainCtx),
    };
  };

  // ---------------------------------------------------------------- aggregation

  const buildSensorConditions = (t: number, evals: ReadonlyArray<RuleEvaluation>): Map<string, SensorCondition> => {
    const out = new Map<string, SensorCondition>();
    for (const s of sensors) {
      const rule = thresholdRuleFor(s.id);
      const snap = telemetry.getSnapshot(s.id);
      const availability = snap?.availability ?? 'unknown';
      const ev = rule && rule.enabled ? evals.find((e) => e.ruleId === rule.id) : undefined;
      const st = rule ? thresholdStates.get(rule.id) : undefined;
      const status: EvaluationStatus = !rule ? 'NO_RULE' : !rule.enabled ? 'RULE_DISABLED' : (ev?.status ?? 'NOT_STARTED');
      const confirmed = st?.confirmed ?? 'NORMAL';
      const trends = evals.filter((e) => e.ruleKind === 'trend' && e.scope === s.id);
      let trendSeverity: MechanicalSeverity = 'NORMAL';
      for (const tr of trends) trendSeverity = maxSeverity(trendSeverity, tr.confirmedSeverity);
      const tr0 = trends[0];
      out.set(s.id, {
        sensorId: s.id,
        assetId,
        componentId: s.componentId,
        unit: s.unit,
        severity: status === 'EVALUATED' ? confirmed : 'CANNOT_EVALUATE',
        status,
        availability,
        rawSeverity: ev?.rawSeverity ?? null,
        confirmedSeverity: confirmed,
        pendingSeverity: (ev?.pendingSeverity as MechanicalSeverity | null | undefined) ?? null,
        pendingSinceMs: ev?.pendingSinceMs ?? null,
        pendingRequiredMs: ev?.pendingRequiredMs ?? null,
        recoveringSinceMs: ev?.recoveringSinceMs ?? null,
        unverified: status !== 'EVALUATED' && isAbnormal(confirmed),
        value: snap?.currentValue ?? null,
        valueTimestampMs: snap?.latest?.sourceTimestampMs ?? null,
        thresholdRuleId: rule?.id ?? null,
        thresholdText: ev?.evidence[0]?.thresholdText ?? null,
        trendSeverity,
        trendStatus: tr0?.status ?? null,
        trendRatePerMinute: tr0?.evidence[0]?.ratePerMinute ?? null,
        evaluatedAtMs: t,
        configVersion: config.version.version,
      });
    }
    return out;
  };

  const buildComponentConditions = (sensorConds: ReadonlyMap<string, SensorCondition>): Map<string, ComponentCondition> => {
    const open = alerts.openAlerts().filter((a) => a.runKey === runKey() && a.state !== 'PENDING');
    const areaById = new Map(config.inspectionAreas.map((a) => [a.id, a]));
    const out = new Map<string, ComponentCondition>();
    const maxOf = (ids: string[]): ConditionSeverity => {
      let best: MechanicalSeverity | null = null;
      for (const id of ids) {
        const c = sensorConds.get(id);
        if (c && c.status === 'EVALUATED') best = best ? maxSeverity(best, c.confirmedSeverity) : c.confirmedSeverity;
      }
      return best ?? 'CANNOT_EVALUATE';
    };
    for (const comp of components) {
      const measured = sensors.filter((s) => s.componentId === comp.id).map((s) => s.id);
      const associated = config.sensors.filter((p) => p.associatedComponentIds.includes(comp.id)).map((p) => p.sensorId);
      const alertIds = open.filter((a) => a.componentIds.includes(comp.id)).map((a) => a.id);
      const areaIds = [...new Set(open.flatMap((a) => a.inspectionAreaIds).filter((id) => areaById.get(id)?.componentIds.includes(comp.id)))];
      let cond: ComponentCondition;
      if (measured.length > 0) {
        cond = { componentId: comp.id, relation: 'directly_measured', severity: maxOf(measured), sensorIds: measured, alertIds, inspectionAreaIds: areaIds, note: `Measured by ${measured.join(', ')}` };
      } else if (associated.length > 0) {
        cond = { componentId: comp.id, relation: 'associated', severity: maxOf(associated), sensorIds: associated, alertIds, inspectionAreaIds: areaIds, note: `Not directly measured; associated with ${associated.join(', ')}` };
      } else if (areaIds.length > 0) {
        cond = { componentId: comp.id, relation: 'potential_inspection_area', severity: null, sensorIds: [], alertIds, inspectionAreaIds: areaIds, note: 'Not monitored; referenced as a potential inspection area by an open alert' };
      } else {
        cond = { componentId: comp.id, relation: 'not_monitored', severity: null, sensorIds: [], alertIds, inspectionAreaIds: [], note: 'Not monitored by the configured rules' };
      }
      out.set(comp.id, cond);
    }
    return out;
  };

  const buildAssetCondition = (t: number, sensorConds: ReadonlyMap<string, SensorCondition>, evals: ReadonlyArray<RuleEvaluation>): AssetCondition => {
    const runOpen = alerts.openAlerts().filter((a) => a.runKey === runKey());
    const active = runOpen.filter((a) => a.state === 'ACTIVE' || a.state === 'ACKNOWLEDGED');
    const mech = active.filter((a) => a.category === 'mechanical');
    let evaluated: MechanicalSeverity | null = null;
    let evaluatedCount = 0;
    let unavailable = 0;
    let outside = 0;
    for (const c of sensorConds.values()) {
      if (c.status === 'EVALUATED') {
        evaluatedCount++;
        evaluated = evaluated ? maxSeverity(evaluated, c.confirmedSeverity) : c.confirmedSeverity;
      } else if (c.status === 'OUTSIDE_CONFIGURED_RANGE') outside++;
      else if (c.status !== 'RULE_DISABLED' && c.status !== 'NO_RULE') unavailable++;
    }
    for (const e of evals) {
      if ((e.ruleKind === 'trend' || e.ruleKind === 'composite') && e.evidenceAvailable && evaluated) evaluated = maxSeverity(evaluated, e.confirmedSeverity);
    }
    let highestAlert: MechanicalSeverity | null = null;
    for (const a of mech) if (isAbnormal(a.severity)) highestAlert = highestAlert ? maxSeverity(highestAlert, a.severity) : a.severity;
    const mechanicalSeverity: ConditionSeverity = evaluated ?? 'CANNOT_EVALUATE';
    const overall: ConditionSeverity = evaluated === null ? 'CANNOT_EVALUATE' : highestAlert ? maxSeverity(evaluated, highestAlert) : evaluated;
    const configured = sensors.filter((s) => thresholdRuleFor(s.id)?.enabled).length;
    const unverified = mech.filter((a) => !a.evidenceAvailable).length;
    const limited = unavailable + outside > 0;
    let summary: string;
    if (overall === 'CANNOT_EVALUATE') summary = configured === 0 ? 'No enabled threshold rules' : 'Cannot evaluate — no usable telemetry for the configured rules';
    else if (overall === 'NORMAL') summary = limited ? `No abnormal condition found for ${evaluatedCount} of ${configured} evaluated sensors — limited coverage` : 'No abnormal condition found by the configured rules';
    else summary = `${SEVERITY_LABEL[overall]} — ${mech.length} open mechanical alert${mech.length === 1 ? '' : 's'}${limited ? ' · limited coverage' : ''}`;
    return {
      assetId,
      mechanicalSeverity,
      overallSeverity: overall,
      highestActiveAlertSeverity: highestAlert,
      coverage: { configuredSensors: configured, evaluatedSensors: evaluatedCount, unavailableSensors: unavailable, outsideRangeSensors: outside },
      limitedCoverage: limited,
      activeAlertCount: active.length,
      unacknowledgedAlertCount: active.filter((a) => a.state === 'ACTIVE').length,
      pendingAlertCount: runOpen.filter((a) => a.state === 'PENDING').length,
      unverifiedAlertCount: unverified,
      dataAlertCount: active.filter((a) => a.category === 'data_availability').length,
      lastEvaluationMs: t,
      configVersion: config.version.version,
      configModified: config.version.modified,
      summary,
    };
  };

  // ---------------------------------------------------------------- cycle

  const publish = (t: number, evals: RuleEvaluation[]) => {
    const sensorConds = buildSensorConditions(t, evals);
    store.update({
      status: 'running',
      configVersion: config.version.version,
      configModified: config.version.modified,
      configIssues,
      runKey: runKey(),
      evaluatedAtMs: t,
      sensors: sensorConds,
      components: buildComponentConditions(sensorConds),
      asset: buildAssetCondition(t, sensorConds, evals),
      evaluations: evals,
    });
  };

  const reconcileAndPublish = (t: number) => {
    const evals = buildEvaluations(t);
    alerts.reconcile(evals, {
      tMs: t,
      runKey: runKey(),
      runLabel: `R${runSeq}`,
      configVersion: config.version.version,
      dataSource: dataSource(),
      getRule: (id) => config.rules.find((r) => r.id === id) ?? null,
      describe,
    });
    publish(t, evals);
  };

  const startRun = (reason: 'telemetry_run_reset' | 'provider_replaced' | null, t: number) => {
    if (reason) alerts.resolveWhere((a) => a.assetId === assetId && a.runKey === runKey(), reason, t);
    resetAllState();
    runSeq++;
  };

  const cycle = () => {
    if (disposed) return;
    const st = telemetry.getState();
    if (st.status !== 'ready' || st.snapshots.size === 0) {
      if (store.getState().status !== 'waiting_for_telemetry' && store.getState().status !== 'configuration_error') {
        store.update({ status: configValid ? 'waiting_for_telemetry' : 'configuration_error', configIssues });
      }
      return;
    }
    if (!configValid) {
      if (store.getState().status !== 'configuration_error') store.update({ status: 'configuration_error', configIssues });
      return;
    }
    const t0 = nowPerf();
    if (historyGeneration !== st.historyGeneration) {
      startRun(historyGeneration === null ? null : 'telemetry_run_reset', store.getState().evaluatedAtMs || st.referenceTimeMs);
      historyGeneration = st.historyGeneration;
    }
    stats.cycles++;
    stats.maxQueued = Math.max(stats.maxQueued, queue.length);
    const pendingReadings = queue;
    queue = [];
    for (const ar of pendingReadings) processReading(ar);
    for (const s of sensors) {
      const snap = telemetry.getSnapshot(s.id);
      if (!snap) continue;
      if (snap.latest && snap.latest.sourceTimestampMs > (lastProcessed.get(s.id) ?? Number.NEGATIVE_INFINITY)) {
        processReading({ reading: snap.latest, usable: snapshotUsable(snap), invalidReason: snap.invalidReason });
      }
      if (snap.availability !== 'available') {
        const rule = thresholdRuleFor(s.id);
        if (rule?.enabled) interruptThreshold(thState(rule.id));
      }
    }
    const t = st.referenceTimeMs;
    if (lastTickMs === null || t > lastTickMs) {
      tickRules(t);
      lastTickMs = t;
      stats.ticks++;
    }
    reconcileAndPublish(t);
    const cost = nowPerf() - t0;
    stats.lastCost = cost;
    stats.totalCost += cost;
    stats.maxCost = Math.max(stats.maxCost, cost);
  };

  const unsubAccepted = telemetry.subscribeAccepted((batch) => {
    for (const ar of batch) queue.push(ar);
  });
  const unsubTelemetry = telemetry.subscribe(() => cycle());

  const engine: ConditionMonitoringEngine = {
    store,
    alerts,
    getState: () => store.getState(),
    subscribe: (l) => store.subscribe(l),
    getConfiguration: () => config,

    setConfiguration(next) {
      const issues = validateMonitoringConfig(next, validationCtx);
      if (issues.length > 0) {
        configIssues = issues;
        store.update({ configIssues: issues });
        return { ok: false, issues };
      }
      const prev = config;
      const t = store.getState().evaluatedAtMs;
      const policiesChanged = JSON.stringify(prev.persistence) !== JSON.stringify(next.persistence) || JSON.stringify(prev.sensors) !== JSON.stringify(next.sensors);
      const affected = new Map<string, 'rule_disabled' | 'configuration_changed' | null>();
      for (const r of prev.rules) {
        const n = next.rules.find((x) => x.id === r.id);
        if (!n) affected.set(r.id, 'configuration_changed');
        else if (r.enabled && !n.enabled) affected.set(r.id, 'rule_disabled');
        else if (!r.enabled && n.enabled) affected.set(r.id, null);
        else if (JSON.stringify(r) !== JSON.stringify(n) || (policiesChanged && n.kind !== 'data_availability')) affected.set(r.id, 'configuration_changed');
      }
      for (const n of next.rules) if (!prev.rules.some((r) => r.id === n.id)) affected.set(n.id, null);
      for (const [ruleId, reason] of affected) {
        if (reason) alerts.resolveWhere((a) => a.ruleId === ruleId && a.assetId === assetId, reason, t);
        resetRuleState(ruleId);
      }
      config = next;
      configIssues = [];
      configValid = true;
      rebuildExplainCtx();
      if (telemetry.getState().status === 'ready' && historyGeneration !== null) {
        // Re-seed threshold evidence from current readings so re-enabled rules start from data, not defaults.
        for (const [ruleId] of affected) {
          const r = config.rules.find((x) => x.id === ruleId);
          if (r?.kind === 'threshold') lastProcessed.delete(r.sensorId);
        }
        cycle();
      } else {
        store.update({ configVersion: config.version.version, configModified: config.version.modified, configIssues });
      }
      return { ok: true, issues: [] };
    },

    getThresholdRule: (sensorId) => thresholdRuleFor(sensorId),

    acknowledge(alertId, by) {
      return alerts.acknowledge(alertId, store.getState().evaluatedAtMs || telemetry.getState().referenceTimeMs, by);
    },

    resetRun(reason) {
      startRun(reason, store.getState().evaluatedAtMs);
      historyGeneration = telemetry.getState().historyGeneration;
      cycle();
    },

    evaluateNow: () => cycle(),

    getDiagnostics() {
      return {
        status: store.getState().status,
        configVersion: config.version.version,
        runKey: runKey(),
        cycles: stats.cycles,
        ticks: stats.ticks,
        samplesProcessed: stats.samplesProcessed,
        samplesIgnored: stats.samplesIgnored,
        maxQueuedReadings: stats.maxQueued,
        lastCycleCostMs: +stats.lastCost.toFixed(3),
        meanCycleCostMs: stats.cycles ? +(stats.totalCost / stats.cycles).toFixed(3) : 0,
        maxCycleCostMs: +stats.maxCost.toFixed(3),
        evaluations: store.getState().evaluations.length,
        queuedReadings: queue.length,
        conditionListeners: store.listenerCount(),
        alertListeners: alerts.store.listenerCount(),
      };
    },

    dispose() {
      disposed = true;
      unsubAccepted();
      unsubTelemetry();
      queue = [];
      store.update({ status: 'disposed' });
    },
  };

  if (!configValid) store.update({ status: 'configuration_error', configIssues });
  cycle();
  return engine;
}
