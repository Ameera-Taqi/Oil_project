/**
 * Chart overlays derived from the monitoring configuration and open / recent alerts.
 */

import type { Alert } from '../domain/alerts';
import type { ThresholdRule } from '../domain/monitoringRules';
import { entryLimitText } from '../domain/thresholdBands';
import type { ChartAlertMarker, ChartThresholdLine } from './telemetryChartRenderer';

/** Entry boundaries of abnormal bands for a threshold rule (drawn as horizontal lines). */
export function thresholdLinesFor(rule: ThresholdRule | null | undefined): ChartThresholdLine[] {
  if (!rule) return [];
  const out: ChartThresholdLine[] = [];
  for (const sev of ['MONITOR', 'INSPECTION_REQUIRED', 'CRITICAL'] as const) {
    const band = rule.bands.find((b) => b.severity === sev);
    if (!band) continue;
    const bound = rule.abnormalDirection === 'high' ? band.lower : band.upper;
    if (!bound) continue;
    out.push({
      value: bound.value,
      severity: sev,
      label: entryLimitText(rule, sev) ?? `${sev}`,
    });
  }
  return out;
}

/** Activation, resolution and evidence timestamps for alerts involving a sensor. */
export function alertMarkersFor(sensorId: string, alerts: ReadonlyArray<Alert>, windowStartMs: number, windowEndMs: number): ChartAlertMarker[] {
  const out: ChartAlertMarker[] = [];
  for (const a of alerts) {
    if (!a.sensorIds.includes(sensorId)) continue;
    if (a.activatedMs !== null && a.activatedMs >= windowStartMs && a.activatedMs <= windowEndMs) {
      out.push({ atMs: a.activatedMs, kind: 'activated', severity: a.severity, label: `Activated ${a.title}` });
    }
    if (a.resolvedMs !== null && a.resolvedMs >= windowStartMs && a.resolvedMs <= windowEndMs) {
      out.push({ atMs: a.resolvedMs, kind: 'resolved', severity: a.peakSeverity, label: `Resolved ${a.title}` });
    }
    for (const e of a.triggerEvidence) {
      if (e.sensorId === sensorId && e.timestampMs !== null && e.timestampMs >= windowStartMs && e.timestampMs <= windowEndMs) {
        out.push({ atMs: e.timestampMs, kind: 'evidence', severity: a.severity, label: `Evidence ${e.sensorId}` });
      }
    }
  }
  return out;
}
