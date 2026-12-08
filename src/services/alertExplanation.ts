/**
 * Builds explainable, evidence-based alert text. Inputs are the rule, its evaluation evidence, the
 * monitoring configuration and catalog metadata only: no scenario identity is available here, so
 * explanations can never be derived from scenario names.
 */

import type { AlertExplanation } from '../domain/alerts';
import { ILLUSTRATIVE_LIMITS_NOTICE, PHYSICAL_INSPECTION_NOTICE, RULE_BASED_INDICATION_NOTICE } from '../domain/alerts';
import type { ConditionSeverity, PotentialInspectionArea, RuleEvaluation, RuleEvidence } from '../domain/condition';
import { SEVERITY_LABEL } from '../domain/condition';
import type { MonitoringConfiguration, MonitoringRule } from '../domain/monitoringRules';
import { entryLimitText } from '../domain/thresholdBands';

export interface ExplainSensorInfo {
  readonly id: string;
  readonly label: string;
  readonly typeLabel: string;
  readonly unit: string;
  readonly displayDecimals: number;
  readonly componentId: string;
}

export interface ExplainContext {
  readonly config: MonitoringConfiguration;
  readonly assetLabel: string;
  readonly sensors: ReadonlyMap<string, ExplainSensorInfo>;
  readonly componentNames: ReadonlyMap<string, string>;
  readonly isSimulated: boolean;
}

const pad = (n: number) => String(n).padStart(2, '0');
/** Provider time as HH:MM:SS (UTC base). */
export function formatProviderTime(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms) || ms <= 0) return '—';
  const d = new Date(ms);
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}

export function formatDuration(ms: number): string {
  if (ms < 60_000) return `${Math.round(ms / 1000)} s`;
  const m = ms / 60_000;
  return Number.isInteger(m) ? `${m} min` : `${m.toFixed(1)} min`;
}

const fmtVal = (v: number | null | undefined, decimals: number) => (v === null || v === undefined || !Number.isFinite(v) ? '—' : v.toFixed(decimals));

function evidenceLine(e: RuleEvidence, ctx: ExplainContext): string {
  const s = ctx.sensors.get(e.sensorId);
  const dec = s?.displayDecimals ?? 2;
  if (e.ratePerMinute !== undefined) {
    const rate = e.ratePerMinute === null ? 'rate unavailable' : `${e.ratePerMinute >= 0 ? '+' : '−'}${Math.abs(e.ratePerMinute).toFixed(Math.max(dec, 2))} ${e.unit}/min`;
    return `${e.sensorId}: ${rate} over ${formatDuration(e.windowMs ?? 0)} (${e.validSampleCount ?? 0} valid samples)`;
  }
  if (e.availability !== 'available' || e.value === null) {
    return `${e.sensorId}: ${e.availability.toUpperCase()}${e.timestampMs ? ` (last reading ${formatProviderTime(e.timestampMs)})` : ''} — no current value`;
  }
  const band = e.band ? ` — ${SEVERITY_LABEL[e.band]} band` : ' — outside configured range';
  return `${e.sensorId}: ${fmtVal(e.value, dec)} ${e.unit} at ${formatProviderTime(e.timestampMs)}${band}${e.thresholdText ? ` (${e.thresholdText})` : ''}`;
}

function areaLabels(rule: MonitoringRule, ctx: ExplainContext): string[] {
  const byId = new Map<string, PotentialInspectionArea>(ctx.config.inspectionAreas.map((a) => [a.id, a]));
  return rule.inspectionAreaIds.map((id) => {
    const a = byId.get(id);
    if (!a) return id;
    const comps = a.componentIds.map((c) => ctx.componentNames.get(c) ?? c);
    return comps.length > 0 ? `${a.label} (${comps.join(', ')})` : a.label;
  });
}

export function explainEvaluation(rule: MonitoringRule, ev: RuleEvaluation, severity: ConditionSeverity, ctx: ExplainContext): AlertExplanation {
  const version = ctx.config.version.version;
  const unknowns: string[] = [
    'The cause has not been determined. This is a rule-based indication, not a fault diagnosis or root-cause conclusion.',
    `Limits come from ${version}: ${ILLUSTRATIVE_LIMITS_NOTICE.toLowerCase()}.`,
  ];
  if (ctx.isSimulated) unknowns.push('Measurements are simulated demonstration telemetry, not live industrial data.');
  if (!ev.evidenceAvailable) unknowns.push('Current evidence is unavailable: the condition cannot be verified until valid data returns. Missing data is not treated as recovery.');

  const sevLabel = SEVERITY_LABEL[severity];
  const first = ev.evidence[0];
  const sensor = first ? ctx.sensors.get(first.sensorId) : undefined;
  const dec = sensor?.displayDecimals ?? 2;
  let what = '';
  let measurement = '';
  let value = '';
  let threshold = '';
  let persistence = '';

  switch (rule.kind) {
    case 'threshold': {
      const s = ctx.sensors.get(rule.sensorId);
      const level = severity === 'CANNOT_EVALUATE' ? null : severity;
      const limit = level ? entryLimitText(rule, level) : null;
      const verb = rule.abnormalDirection === 'high' ? 'is above' : 'is below';
      what = `${s?.typeLabel ?? rule.sensorId} ${verb} the configured ${sevLabel} limit${limit ? ` (${limit})` : ''}.`;
      measurement = `${rule.sensorId} — ${s?.label ?? ''} (${rule.unit})`;
      value = first ? `${fmtVal(first.value, dec)} ${rule.unit} at ${formatProviderTime(first.timestampMs)}` : '—';
      threshold = limit ? `${sevLabel}: ${limit} (${version})` : `Configured bands in ${version}`;
      const p = level && level !== 'NORMAL' ? ctx.config.persistence[level] : 0;
      persistence = `${sevLabel} must hold for ${formatDuration(p)} before confirmation; recovery needs ${formatDuration(rule.recoveryMs)} back inside the lower band with ${rule.hysteresis} ${rule.unit} hysteresis.`;
      const assoc = ctx.config.sensors.find((x) => x.sensorId === rule.sensorId)?.associatedComponentIds ?? [];
      if (assoc.length > 0) {
        unknowns.push(`${assoc.map((c) => ctx.componentNames.get(c) ?? c).join(', ')} ${assoc.length > 1 ? 'are' : 'is'} associated with this measurement but not directly measured.`);
      }
      break;
    }
    case 'trend': {
      const s = ctx.sensors.get(rule.sensorId);
      const rate = first?.ratePerMinute ?? null;
      what = `Sustained ${rule.direction} trend in ${s?.typeLabel ?? rule.sensorId} over ${formatDuration(rule.windowMs)}.`;
      measurement = `${rule.sensorId} — ${s?.label ?? ''} (${rule.unit})`;
      value = rate === null ? 'Rate unavailable' : `${rate >= 0 ? '+' : '−'}${Math.abs(rate).toFixed(Math.max(dec, 2))} ${rule.unit}/min`;
      threshold = `${rule.direction === 'rising' ? '≥ +' : '≤ −'}${rule.minRatePerMinute} ${rule.unit}/min with ≥ ${rule.minValidSamples} valid samples (${version})`;
      persistence = `Trend must hold for ${formatDuration(rule.persistenceMs)}; recovery needs ${formatDuration(rule.recoveryMs)} without the trend.`;
      unknowns.push('A trend describes recent change only; it is not a prediction of future values or remaining useful life.');
      break;
    }
    case 'composite': {
      const names = rule.conditions.map((c) => ctx.sensors.get(c.sensorId)?.typeLabel ?? c.sensorId);
      what = `${names.join(' and ')} are both at ${SEVERITY_LABEL[rule.conditions[0]!.minSeverity]} or above at the same time.`;
      measurement = rule.conditions.map((c) => c.sensorId).join(' + ') + (rule.contextSensorIds.length ? ` (context: ${rule.contextSensorIds.join(', ')})` : '');
      value = ev.evidence.filter((e) => rule.conditions.some((c) => c.sensorId === e.sensorId)).map((e) => `${e.sensorId} ${fmtVal(e.value, ctx.sensors.get(e.sensorId)?.displayDecimals ?? 2)} ${e.unit}`).join(' · ');
      threshold = rule.conditions.map((c) => `${c.sensorId} ≥ ${SEVERITY_LABEL[c.minSeverity]}`).join(' AND ') + ` (${version})`;
      persistence = `Combination must hold for ${formatDuration(rule.persistenceMs)}; recovery needs ${formatDuration(rule.recoveryMs)} without it.`;
      unknowns.push('Contributing sensor alerts remain separate; the equipment condition uses the highest severity, not a sum of alerts.');
      break;
    }
    case 'data_availability': {
      if (rule.scope === 'sensor') {
        const s = ctx.sensors.get(ev.scope);
        what = `${ev.scope} data is unavailable (${first?.availability ?? 'unknown'}); rules using this sensor cannot be evaluated.`;
        measurement = `${ev.scope} — ${s?.label ?? ''}`;
        value = first?.timestampMs ? `Last reading ${formatProviderTime(first.timestampMs)}` : 'No reading received';
      } else {
        const n = ev.evidence.filter((e) => e.availability !== 'available').length;
        what = `${n} of ${rule.sensorIds.length} ${ctx.assetLabel} sensors are unavailable; monitoring coverage is reduced.`;
        measurement = rule.sensorIds.join(', ');
        value = ev.evidence.filter((e) => e.availability !== 'available').map((e) => `${e.sensorId} ${e.availability.toUpperCase()}`).join(' · ');
      }
      threshold = rule.scope === 'sensor' ? `Availability: ${rule.triggerAvailability.join(' / ')}` : `≥ ${rule.minUnavailable} sensors unavailable`;
      persistence = `Must persist for ${formatDuration(rule.persistenceMs)}; resolves after ${formatDuration(rule.recoveryMs)} of restored data.`;
      unknowns.push('Data unavailability says nothing about the mechanical condition; it is never treated as normal.');
      break;
    }
  }

  return {
    what,
    asset: ctx.assetLabel,
    measurement,
    value,
    threshold,
    persistence,
    rule: `${rule.id} — ${rule.name} (${version})`,
    evidence: ev.evidence.map((e) => evidenceLine(e, ctx)),
    inspectionAreas: areaLabels(rule, ctx),
    unknowns,
    disclaimer: `${RULE_BASED_INDICATION_NOTICE}. ${PHYSICAL_INSPECTION_NOTICE}`,
  };
}
