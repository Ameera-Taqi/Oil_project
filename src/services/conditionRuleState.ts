/**
 * Pure, deterministic rule state machines used by the ConditionMonitoringEngine.
 *
 * All timers use source / provider timestamps (simulated time for the simulation provider), never
 * wall-clock time. A sample or tick whose timestamp is not newer than the last one processed is
 * ignored, so re-evaluating the same data can never advance persistence or recovery.
 */

import type { MechanicalSeverity } from '../domain/condition';
import { severityRank } from '../domain/condition';
import type { PersistencePolicy, ThresholdRule, TrendRule } from '../domain/monitoringRules';
import type { SensorSample } from '../domain/telemetry';
import { classifyValue, classifyWithHysteresis } from '../domain/thresholdBands';

const ABNORMAL: ReadonlyArray<Exclude<MechanicalSeverity, 'NORMAL'>> = ['MONITOR', 'INSPECTION_REQUIRED', 'CRITICAL'];

// ------------------------------------------------------------------ threshold rules (per sample)

export interface ThresholdState {
  confirmed: MechanicalSeverity;
  /** Start of continuous exceedance per abnormal level (sample time). */
  exceedSince: Partial<Record<MechanicalSeverity, number>>;
  /** Start of continuous recovery below the confirmed level (sample time, hysteresis applied). */
  recoverSince: number | null;
  lastSampleMs: number | null;
  /** Classification of the most recent usable sample (null = outside configured range). */
  lastRaw: MechanicalSeverity | null;
  lastValue: number | null;
  /** True after an interruption (gap, invalid or unavailable data) until the next usable sample. */
  interrupted: boolean;
  samplesProcessed: number;
  samplesIgnored: number;
}

export function createThresholdState(): ThresholdState {
  return {
    confirmed: 'NORMAL',
    exceedSince: {},
    recoverSince: null,
    lastSampleMs: null,
    lastRaw: null,
    lastValue: null,
    interrupted: false,
    samplesProcessed: 0,
    samplesIgnored: 0,
  };
}

/** Interrupt timers without changing the confirmed condition (missing data is not recovery). */
export function interruptThreshold(s: ThresholdState): void {
  s.exceedSince = {};
  s.recoverSince = null;
  s.interrupted = true;
}

/**
 * Process one usable sample. Returns false when the sample was ignored (not newer than the last).
 * - Escalation: level L is confirmed once raw severity ≥ L has held for persistence[L].
 * - A raw dip inside the hysteresis margin keeps the exceedance timer running.
 * - De-escalation: the hysteresis-shifted classification must stay below the confirmed level for
 *   rule.recoveryMs; the new level is the highest level that is itself still persisted.
 * - A value outside every configured band is neither evidence of the condition nor of recovery.
 */
export function stepThreshold(
  s: ThresholdState,
  tMs: number,
  value: number,
  rule: Pick<ThresholdRule, 'bands' | 'hysteresis' | 'abnormalDirection' | 'recoveryMs'>,
  persistence: PersistencePolicy,
  maxGapMs: number
): boolean {
  if (s.lastSampleMs !== null && tMs <= s.lastSampleMs) {
    s.samplesIgnored++;
    return false;
  }
  if (s.lastSampleMs !== null && tMs - s.lastSampleMs > maxGapMs) interruptThreshold(s);
  s.lastSampleMs = tMs;
  s.samplesProcessed++;
  s.interrupted = false;
  s.lastValue = value;

  const raw = classifyValue(value, rule.bands);
  s.lastRaw = raw;
  if (raw === null) {
    s.exceedSince = {};
    s.recoverSince = null;
    return true;
  }
  const hyst = classifyWithHysteresis(value, rule) ?? raw;

  for (const lvl of ABNORMAL) {
    if (severityRank(raw) >= severityRank(lvl)) s.exceedSince[lvl] ??= tMs;
    else if (severityRank(hyst) < severityRank(lvl)) delete s.exceedSince[lvl];
  }

  let persisted: MechanicalSeverity = 'NORMAL';
  for (const lvl of ABNORMAL) {
    const since = s.exceedSince[lvl];
    if (since !== undefined && tMs - since >= persistence[lvl]) persisted = lvl;
  }

  if (severityRank(persisted) > severityRank(s.confirmed)) {
    s.confirmed = persisted;
    s.recoverSince = null;
  } else if (severityRank(hyst) < severityRank(s.confirmed)) {
    s.recoverSince ??= tMs;
    if (tMs - s.recoverSince >= rule.recoveryMs) {
      s.confirmed = severityRank(persisted) > severityRank(hyst) ? persisted : hyst;
      s.recoverSince = null;
    }
  } else {
    s.recoverSince = null;
  }
  return true;
}

export interface ThresholdPending {
  readonly severity: MechanicalSeverity;
  readonly sinceMs: number;
  readonly requiredMs: number;
}

/** Highest level above the confirmed level that is accruing persistence. */
export function thresholdPending(s: ThresholdState, persistence: PersistencePolicy): ThresholdPending | null {
  for (let i = ABNORMAL.length - 1; i >= 0; i--) {
    const lvl = ABNORMAL[i]!;
    const since = s.exceedSince[lvl];
    if (since !== undefined && severityRank(lvl) > severityRank(s.confirmed)) {
      return { severity: lvl, sinceMs: since, requiredMs: persistence[lvl] };
    }
  }
  return null;
}

// ------------------------------------------------------------------ single-level rules (per tick)

export interface LevelState {
  confirmed: boolean;
  activeSince: number | null;
  recoverSince: number | null;
  lastTickMs: number | null;
}

export function createLevelState(): LevelState {
  return { confirmed: false, activeSince: null, recoverSince: null, lastTickMs: null };
}

/**
 * Advance a single-level persistence machine at provider time `tMs`.
 * `active`: true = condition present, false = condition absent (recovery evidence),
 * null = cannot evaluate (timers interrupted, confirmed state kept).
 */
export function stepLevel(s: LevelState, tMs: number, active: boolean | null, persistenceMs: number, recoveryMs: number): boolean {
  if (s.lastTickMs !== null && tMs <= s.lastTickMs) return false;
  s.lastTickMs = tMs;
  if (active === null) {
    s.activeSince = null;
    s.recoverSince = null;
    return true;
  }
  if (active) {
    s.recoverSince = null;
    s.activeSince ??= tMs;
    if (!s.confirmed && tMs - s.activeSince >= persistenceMs) s.confirmed = true;
  } else {
    s.activeSince = null;
    if (s.confirmed) {
      s.recoverSince ??= tMs;
      if (tMs - s.recoverSince >= recoveryMs) {
        s.confirmed = false;
        s.recoverSince = null;
      }
    }
  }
  return true;
}

// ------------------------------------------------------------------ trend evidence

export interface TrendEvidence {
  readonly sufficient: boolean;
  readonly reason: string | null;
  readonly ratePerMinute: number | null;
  readonly validSampleCount: number;
  readonly expectedSampleCount: number;
  readonly firstValue: number | null;
  readonly lastValue: number | null;
}

/** Least-squares rate over valid samples in (tMs - windowMs, tMs]. Never fills or bridges gaps. */
export function computeTrendEvidence(
  samples: ReadonlyArray<SensorSample>,
  tMs: number,
  rule: Pick<TrendRule, 'windowMs' | 'minValidSamples' | 'minCoverage'>,
  resolutionMs: number
): TrendEvidence {
  const from = tMs - rule.windowMs;
  let n = 0;
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let sxy = 0;
  let first: number | null = null;
  let last: number | null = null;
  for (const p of samples) {
    if (p.timestampMs <= from || p.timestampMs > tMs) continue;
    if (p.value === null || !Number.isFinite(p.value) || p.connection === 'disconnected') continue;
    const x = (p.timestampMs - from) / 60_000;
    n++;
    sx += x;
    sy += p.value;
    sxx += x * x;
    sxy += x * p.value;
    first ??= p.value;
    last = p.value;
  }
  const expected = Math.max(1, Math.floor(rule.windowMs / resolutionMs));
  const base = { validSampleCount: n, expectedSampleCount: expected, firstValue: first, lastValue: last };
  if (n < rule.minValidSamples) {
    return { ...base, sufficient: false, reason: `${n} of ${rule.minValidSamples} required valid samples in window`, ratePerMinute: null };
  }
  if (n / expected < rule.minCoverage) {
    return { ...base, sufficient: false, reason: `window coverage ${Math.round((100 * n) / expected)}% below ${Math.round(rule.minCoverage * 100)}%`, ratePerMinute: null };
  }
  const den = n * sxx - sx * sx;
  if (den <= 0) return { ...base, sufficient: false, reason: 'degenerate sample spacing', ratePerMinute: null };
  return { ...base, sufficient: true, reason: null, ratePerMinute: (n * sxy - sx * sy) / den };
}

export function trendActive(ev: TrendEvidence, rule: Pick<TrendRule, 'direction' | 'minRatePerMinute'>): boolean | null {
  if (!ev.sufficient || ev.ratePerMinute === null) return null;
  return rule.direction === 'rising' ? ev.ratePerMinute >= rule.minRatePerMinute : ev.ratePerMinute <= -rule.minRatePerMinute;
}
