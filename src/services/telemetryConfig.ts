/**
 * Provider-independent telemetry service configuration: freshness policy defaults, trend analysis
 * parameters, history windows and presentation refresh budgets.
 */

const SECOND = 1000;
const MINUTE = 60 * SECOND;

export interface TrendPolicy {
  /** Change across the window below which the trend is 'stable' (sensor unit). */
  readonly stableDelta: number;
  /** Residual standard deviation above which the trend is 'erratic' (sensor unit). */
  readonly erraticResidual: number;
}

export interface SensorTelemetryPolicy {
  readonly freshnessTimeoutMs: number;
  readonly trend: TrendPolicy;
}

export interface TelemetryServiceConfig {
  readonly historyResolutionMs: number;
  readonly historyRetentionMs: number;
  readonly trendWindowMs: number;
  readonly trendMinValidSamples: number;
  /** Minimum fraction of expected samples that must be valid for a trend direction. */
  readonly trendMinCoverage: number;
  /** Readings dated further than this into the future (provider time) are rejected. */
  readonly futureToleranceMs: number;
  /** Wall-clock period for re-evaluating freshness between data batches. */
  readonly freshnessEvaluationIntervalMs: number;
  readonly chartWindowsMs: ReadonlyArray<number>;
  readonly defaultChartWindowMs: number;
  readonly defaultPolicy: SensorTelemetryPolicy;
  readonly sensorPolicies: Readonly<Record<string, SensorTelemetryPolicy>>;
}

export const DEFAULT_TELEMETRY_SERVICE_CONFIG: TelemetryServiceConfig = {
  historyResolutionMs: 30 * SECOND,
  historyRetentionMs: 60 * MINUTE,
  trendWindowMs: 15 * MINUTE,
  trendMinValidSamples: 8,
  trendMinCoverage: 0.5,
  futureToleranceMs: 5 * SECOND,
  freshnessEvaluationIntervalMs: 1000,
  chartWindowsMs: [5 * MINUTE, 15 * MINUTE, 30 * MINUTE, 60 * MINUTE],
  defaultChartWindowMs: 60 * MINUTE,
  defaultPolicy: { freshnessTimeoutMs: 30 * SECOND, trend: { stableDelta: 0, erraticResidual: Number.POSITIVE_INFINITY } },
  sensorPolicies: {
    'TT-101A-BDE': { freshnessTimeoutMs: 20 * SECOND, trend: { stableDelta: 1.0, erraticResidual: 1.5 } },
    'VT-101A-BDE': { freshnessTimeoutMs: 8 * SECOND, trend: { stableDelta: 0.25, erraticResidual: 0.6 } },
    'PT-101A-SUC': { freshnessTimeoutMs: 8 * SECOND, trend: { stableDelta: 0.08, erraticResidual: 0.25 } },
    'PT-101A-DIS': { freshnessTimeoutMs: 8 * SECOND, trend: { stableDelta: 0.2, erraticResidual: 0.6 } },
    'FT-101A-DIS': { freshnessTimeoutMs: 8 * SECOND, trend: { stableDelta: 3.0, erraticResidual: 8.0 } },
  },
};

/** Presentation refresh budgets: canvas textures are redrawn only on change and never faster than these. */
export const TELEMETRY_UI_REFRESH = {
  markerBadgeMinIntervalMs: 500,
  vrPanelMinIntervalMs: 500,
  desktopDashboardMinIntervalMs: 250,
} as const;

export function policyFor(config: TelemetryServiceConfig, sensorId: string): SensorTelemetryPolicy {
  return config.sensorPolicies[sensorId] ?? config.defaultPolicy;
}
