/**
 * Pure helpers for threshold bands: classification with exact boundary inclusivity, hysteresis
 * shifted classification, human-readable limit text and band-chain integrity checks.
 */

import type { MechanicalSeverity } from './condition';
import { severityRank } from './condition';
import type { ThresholdBand, ThresholdBound, ThresholdRule } from './monitoringRules';

export function inBand(value: number, band: ThresholdBand): boolean {
  if (band.lower) {
    if (band.lower.inclusive ? value < band.lower.value : value <= band.lower.value) return false;
  }
  if (band.upper) {
    if (band.upper.inclusive ? value > band.upper.value : value >= band.upper.value) return false;
  }
  return true;
}

/** Severity band containing `value`, or null when the value is outside every configured band. */
export function classifyValue(value: number, bands: ReadonlyArray<ThresholdBand>): MechanicalSeverity | null {
  if (!Number.isFinite(value)) return null;
  for (const b of bands) if (inBand(value, b)) return b.severity;
  return null;
}

/**
 * Classification used for de-escalation: the value is moved by `hysteresis` towards the abnormal
 * direction, so a reading must clear a boundary by the hysteresis margin before a lower band counts.
 * A shifted value that falls outside every band keeps the unshifted classification.
 */
export function classifyWithHysteresis(value: number, rule: Pick<ThresholdRule, 'bands' | 'hysteresis' | 'abnormalDirection'>): MechanicalSeverity | null {
  const raw = classifyValue(value, rule.bands);
  if (raw === null || rule.hysteresis <= 0) return raw;
  const shifted = rule.abnormalDirection === 'high' ? value + rule.hysteresis : value - rule.hysteresis;
  const sh = classifyValue(shifted, rule.bands);
  if (sh === null) return raw;
  return severityRank(sh) > severityRank(raw) ? sh : raw;
}

const fmt = (v: number): string => (Number.isInteger(v) ? String(v) : String(+v.toFixed(3)));

function boundText(b: ThresholdBound, side: 'lower' | 'upper', unit: string): string {
  const op = side === 'lower' ? (b.inclusive ? '≥' : '>') : b.inclusive ? '≤' : '<';
  return `${op} ${fmt(b.value)} ${unit}`;
}

/** e.g. "(72, 77] °C", "≥ 83 °C", "< 1.3 bar(g)". */
export function bandText(band: ThresholdBand, unit: string): string {
  if (band.lower && band.upper) {
    return `${band.lower.inclusive ? '[' : '('}${fmt(band.lower.value)}, ${fmt(band.upper.value)}${band.upper.inclusive ? ']' : ')'} ${unit}`;
  }
  if (band.lower) return boundText(band.lower, 'lower', unit);
  if (band.upper) return boundText(band.upper, 'upper', unit);
  return `any ${unit}`;
}

/** Limit that is exceeded when entering `severity`, e.g. "> 4.5 mm/s RMS" or "< 8.0 bar(g)". */
export function entryLimitText(rule: Pick<ThresholdRule, 'bands' | 'abnormalDirection' | 'unit'>, severity: MechanicalSeverity): string | null {
  const band = rule.bands.find((b) => b.severity === severity);
  if (!band) return null;
  if (rule.abnormalDirection === 'high') return band.lower ? boundText(band.lower, 'lower', rule.unit) : null;
  return band.upper ? boundText(band.upper, 'upper', rule.unit) : null;
}

export interface BandChainIssue {
  readonly index: number;
  readonly message: string;
}

/**
 * Bands must be ordered NORMAL → … in severity order towards the abnormal direction, each band's
 * inner boundary meeting the previous band's outer boundary with complementary inclusivity
 * (no gap, no overlap). The most severe band must be open-ended in the abnormal direction.
 */
export function checkBandChain(rule: Pick<ThresholdRule, 'bands' | 'abnormalDirection'>): BandChainIssue[] {
  const issues: BandChainIssue[] = [];
  const bands = rule.bands;
  if (bands.length === 0) return [{ index: -1, message: 'no bands configured' }];
  if (bands[0]!.severity !== 'NORMAL') issues.push({ index: 0, message: 'first band must be NORMAL' });
  const high = rule.abnormalDirection === 'high';
  const seen = new Set<MechanicalSeverity>();
  bands.forEach((b, i) => {
    if (seen.has(b.severity)) issues.push({ index: i, message: `duplicate ${b.severity} band` });
    seen.add(b.severity);
    for (const bound of [b.lower, b.upper]) {
      if (bound && !Number.isFinite(bound.value)) issues.push({ index: i, message: 'bound must be finite' });
    }
    if (b.lower && b.upper) {
      if (b.lower.value > b.upper.value || (b.lower.value === b.upper.value && !(b.lower.inclusive && b.upper.inclusive))) {
        issues.push({ index: i, message: `contradictory band: lower ${b.lower.value} is not below upper ${b.upper.value}` });
      }
    }
    if (i > 0) {
      const prev = bands[i - 1]!;
      if (severityRank(b.severity) <= severityRank(prev.severity)) {
        issues.push({ index: i, message: 'bands must increase in severity' });
      }
      const prevOuter = high ? prev.upper : prev.lower;
      const inner = high ? b.lower : b.upper;
      if (!prevOuter || !inner) {
        issues.push({ index: i, message: 'adjacent bands must share a boundary' });
      } else if (prevOuter.value !== inner.value) {
        issues.push({
          index: i,
          message: (high ? inner.value > prevOuter.value : inner.value < prevOuter.value)
            ? `gap between ${prev.severity} and ${b.severity} bands`
            : `overlap between ${prev.severity} and ${b.severity} bands`,
        });
      } else if (prevOuter.inclusive === inner.inclusive) {
        issues.push({
          index: i,
          message: prevOuter.inclusive
            ? `overlap at ${inner.value} between ${prev.severity} and ${b.severity}`
            : `gap at ${inner.value} between ${prev.severity} and ${b.severity}`,
        });
      }
    }
  });
  const last = bands[bands.length - 1]!;
  if (bands.length > 1 && (high ? last.upper : last.lower)) {
    issues.push({ index: bands.length - 1, message: 'most severe band must be open-ended in the abnormal direction' });
  }
  const normal = bands[0]!;
  if (bands.length > 1 && !(high ? normal.lower : normal.upper)) {
    // A NORMAL band unbounded on the non-abnormal side would silently classify unspecified values as NORMAL.
    issues.push({ index: 0, message: 'NORMAL band must be bounded on the non-abnormal side' });
  }
  return issues;
}

/** Narrowest finite band width, used to bound hysteresis. */
export function narrowestBandWidth(bands: ReadonlyArray<ThresholdBand>): number {
  let w = Number.POSITIVE_INFINITY;
  for (const b of bands) if (b.lower && b.upper) w = Math.min(w, b.upper.value - b.lower.value);
  return w;
}
