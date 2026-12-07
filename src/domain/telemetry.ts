/**
 * Sensor, telemetry and simulation domain types.
 *
 * Layering:
 * - Sensor metadata and spatial anchors (Phase 3) describe WHERE a measurement is taken.
 * - Raw telemetry (Phase 4) is exactly what a provider delivered: value, unit, timestamps,
 *   source, quality and connection state. Nothing derived.
 * - Derived telemetry (Phase 4) is computed by application services from raw readings:
 *   availability, freshness, last valid reading, historical series and descriptive trends.
 * - Condition assessment (Phase 5) is NOT represented here. No severity, alarm or health field
 *   exists on any type in this module.
 *
 * Must not import Three.js, WebXR, or DOM APIs.
 */

import type { Vec3 } from './twin';

export type SensorType =
  | 'temperature'
  | 'vibration'
  | 'suction_pressure'
  | 'discharge_pressure'
  | 'flow_rate'
  | 'rpm'
  | 'lubrication_pressure'
  | 'acoustic'
  | 'power_consumption';

export type MeasurementUnit = '°C' | 'mm/s RMS' | 'bar(g)' | 'm³/h';

export type DataProviderKind =
  | 'simulation'
  | 'iot_gateway'
  | 'mqtt'
  | 'opc_ua'
  | 'scada'
  | 'historian'
  | 'cmms'
  | 'eam'
  | 'rest'
  | 'replay'
  | 'fixture';

// ------------------------------------------------------------------ sensor metadata (Phase 3)

export interface SensorLocation {
  /** Stable spatial anchor identifier matching the GLB anchor key (e.g. 'SNS_temp_bearing_de'). */
  readonly anchorId: string;
  /** Physical mounting coordinates in the asset's assembled local frame (Three.js metres). */
  readonly localPosition: Vec3;
  /** Outward surface normal for orienting spatial callouts and stems. */
  readonly outwardNormal: Vec3;
  /** Offset from the physical mounting point to the spatial marker badge (metres). */
  readonly markerOffset: Vec3;
  readonly mountingDescription: string;
}

export interface SensorDefinition {
  readonly id: string;
  readonly assetId: string;
  readonly componentId: string;
  readonly type: SensorType;
  readonly typeLabel: string;
  /** Compact marker label for spatial badges (e.g. 'TEMP', 'VIB'). */
  readonly shortLabel: string;
  readonly label: string;
  readonly unit: MeasurementUnit;
  /** Number of decimals used when presenting values of this measurement. */
  readonly displayDecimals: number;
  readonly measurementPurpose: string;
  readonly isIllustrativePlacement: true;
  readonly location: SensorLocation;
}

// ------------------------------------------------------------------ raw telemetry (provider output)

export interface DataSource {
  readonly providerId: string;
  readonly kind: DataProviderKind;
  readonly isSimulated: boolean;
  readonly label: string;
}

/** OPC UA-style quality: good / uncertain / bad. Missing samples are represented by absence or 'missing'. */
export type DataQuality = 'good' | 'uncertain' | 'bad' | 'missing';

export type ConnectionStatus = 'connected' | 'disconnected' | 'unknown';

/** Provenance of a simulated reading. Informational only: never an input to condition assessment. */
export interface SimulationProvenance {
  readonly scenarioId: string;
  readonly seed: number;
  readonly runId: number;
}

export interface RawTelemetryReading {
  readonly sensorId: string;
  readonly assetId: string;
  /** Measured value, or null when the source reports no usable value (e.g. disconnected). */
  readonly value: number | null;
  readonly unit: string;
  /** Timestamp assigned by the source (epoch ms, in the provider's time base). */
  readonly sourceTimestampMs: number;
  /** Transport receive timestamp, when the transport supplies one. Null for in-process simulation. */
  readonly receivedTimestampMs: number | null;
  readonly source: DataSource;
  readonly quality: DataQuality;
  readonly connection: ConnectionStatus;
  readonly simulation?: SimulationProvenance;
}

/** One historical sample. `value: null` is an explicit missing / unusable data point. */
export interface SensorSample {
  readonly timestampMs: number;
  readonly value: number | null;
  readonly quality: DataQuality;
  readonly connection: ConnectionStatus;
  readonly sourceId: string;
}

export interface SensorHistory {
  readonly sensorId: string;
  readonly unit: string;
  readonly resolutionMs: number;
  readonly retentionMs: number;
  readonly samples: ReadonlyArray<SensorSample>;
}

// ------------------------------------------------------------------ derived telemetry (service output)

/** Availability of the DATA. Says nothing about the mechanical condition of the equipment. */
export type TelemetryAvailability = 'available' | 'stale' | 'disconnected' | 'invalid' | 'unknown';

export type FreshnessStatus = 'fresh' | 'stale' | 'no_data';

export type InvalidReadingReason =
  | 'non_finite_value'
  | 'unit_mismatch'
  | 'bad_quality'
  | 'invalid_timestamp';

export type TrendDirection = 'rising' | 'falling' | 'stable' | 'erratic' | 'unknown';

export interface TrendSummary {
  readonly sensorId: string;
  readonly unit: string;
  readonly windowMs: number;
  readonly direction: TrendDirection;
  /** Why the direction is 'unknown' (e.g. insufficient valid samples). */
  readonly reason: string | null;
  readonly validSampleCount: number;
  readonly expectedSampleCount: number;
  readonly current: number | null;
  readonly min: number | null;
  readonly max: number | null;
  readonly mean: number | null;
  /** Least-squares slope over the window, in unit per minute. */
  readonly ratePerMinute: number | null;
  readonly lastValidSampleTimeMs: number | null;
}

export interface TelemetrySnapshot {
  readonly sensorId: string;
  readonly assetId: string;
  readonly unit: string;
  readonly availability: TelemetryAvailability;
  readonly freshness: FreshnessStatus;
  readonly invalidReason: InvalidReadingReason | null;
  /** Most recent reading received, valid or not. */
  readonly latest: RawTelemetryReading | null;
  /** Most recent reading with a usable value. */
  readonly lastValid: RawTelemetryReading | null;
  /** Current value: only set while availability === 'available'. Never substituted. */
  readonly currentValue: number | null;
  /** Age of the latest reading relative to the provider reference time. */
  readonly ageMs: number | null;
  /** Provider reference time used to evaluate freshness. */
  readonly evaluatedAtMs: number;
  readonly trend: TrendSummary;
}

/** Illustrative reference band for display. Not an engineering limit and not an alarm threshold. */
export interface OperatingRange {
  readonly sensorId: string;
  readonly unit: string;
  readonly low: number;
  readonly high: number;
  readonly kind: 'illustrative_reference' | 'approved_engineering';
  readonly sourceNote: string;
}

// ------------------------------------------------------------------ simulation (declarative data only)

export interface SimulationLevelKnot {
  /** Simulated minutes since the scenario epoch. */
  readonly minute: number;
  readonly value: number;
}

export interface SensorScenarioResponse {
  /** Piecewise level timeline, eased between knots, held after the last knot. */
  readonly level: ReadonlyArray<SimulationLevelKnot>;
  /** Multiplier on the sensor's configured fluctuation amplitudes (default 1). */
  readonly fluctuationScale?: number;
}

export type DataAvailabilityEventKind = 'no_samples' | 'disconnected';

export interface DataAvailabilityEvent {
  readonly sensorId: string;
  readonly kind: DataAvailabilityEventKind;
  readonly startMinute: number;
  /** Exclusive end minute; omitted = until the end of the run. */
  readonly endMinute?: number;
  readonly description: string;
}

export interface SimulationScenario {
  readonly id: string;
  readonly code: 'A' | 'B' | 'C' | 'D' | 'E';
  readonly name: string;
  readonly description: string;
  readonly isIllustrative: true;
  readonly seed: number;
  /** Simulated minutes since epoch at which a run starts; history before it is pre-warmed. */
  readonly startMinute: number;
  /** Defined timeline length; after it every level holds its final value. */
  readonly timelineMinutes: number;
  readonly responses: Readonly<Record<string, SensorScenarioResponse>>;
  readonly availabilityEvents: ReadonlyArray<DataAvailabilityEvent>;
  readonly resetBehavior: string;
}

export type SimulationSpeed = 1 | 5;

export interface SimulationClockState {
  readonly scenarioId: string;
  readonly runId: number;
  readonly epochMs: number;
  readonly startMs: number;
  readonly simTimeMs: number;
  readonly playing: boolean;
  readonly speed: SimulationSpeed;
}

export interface TelemetryProviderCapabilities {
  readonly supportsHistory: boolean;
  readonly supportsSubscription: boolean;
  readonly maxHistoryMs: number;
  readonly historyResolutionMs: number;
  readonly isSimulated: boolean;
  /** True when a separate ISimulationControlPort is available for this provider. */
  readonly supportsSimulationControl: boolean;
}
