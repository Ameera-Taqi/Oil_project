/**
 * Replaceable data-provider contracts separating EcoOil's Digital Twin domain
 * from underlying catalog, telemetry, reference-range and CMMS/EAM sources.
 *
 * Phase 3: static asset catalog provider.
 * Phase 4: read-only telemetry stream port (implemented by the deterministic simulation provider),
 *          a separate simulation-control port, and a reference-range provider.
 * Future read-only adapters (MQTT, OPC UA, SCADA gateway, historian, REST, recorded replay)
 * implement ITelemetryStreamPort only. They are never required to implement simulation control.
 */

import type { Asset, AssetComponent, Oilfield } from '../domain/twin';
import type {
  DataProviderKind,
  OperatingRange,
  RawTelemetryReading,
  SensorDefinition,
  SensorSample,
  SimulationClockState,
  SimulationScenario,
  SimulationSpeed,
  TelemetryProviderCapabilities,
} from '../domain/telemetry';

export interface ReadOnlyProviderMetadata {
  readonly providerId: string;
  readonly providerKind: DataProviderKind | 'static_catalog';
  readonly isReadOnly: true;
  readonly isFictionalPrototype: boolean;
}

export interface IAssetCatalogProvider {
  readonly metadata: ReadOnlyProviderMetadata;
  getOilfield(): Oilfield;
  listAssets(): ReadonlyArray<Asset>;
  getAssetById(assetId: string): Asset | null;
  getComponentsForAsset(assetId: string): ReadonlyArray<AssetComponent>;
  getComponentById(componentId: string): AssetComponent | null;
  getSensorsForAsset(assetId: string): ReadonlyArray<SensorDefinition>;
  getSensorsForComponent(componentId: string): ReadonlyArray<SensorDefinition>;
  getSensorById(sensorId: string): SensorDefinition | null;
}

export type ProviderConnectionStatus = 'initializing' | 'online' | 'offline' | 'error' | 'disposed';

export interface ProviderConnectionState {
  readonly status: ProviderConnectionStatus;
  readonly message: string | null;
}

/**
 * Events delivered to telemetry subscribers.
 * - 'readings': new raw readings (any order, any sensor of the subscribed asset).
 * - 'history_invalidated': previously delivered history is no longer valid (reconnect with backfill,
 *   or a simulation run restart). Consumers should discard cached history and re-query.
 */
export type TelemetryStreamEvent =
  | { readonly kind: 'readings'; readonly readings: ReadonlyArray<RawTelemetryReading> }
  | { readonly kind: 'history_invalidated'; readonly reason: string };

/** Read-only telemetry contract shared by simulation and future industrial providers. */
export interface ITelemetryStreamPort {
  readonly metadata: ReadOnlyProviderMetadata;
  readonly capabilities: TelemetryProviderCapabilities;
  initialize(): Promise<void>;
  dispose(): void;
  getConnectionState(): ProviderConnectionState;
  /**
   * Reference time (epoch ms) against which reading freshness must be evaluated.
   * Real providers return wall-clock time; the simulation returns simulated time.
   */
  now(): number;
  getSensorDefinitions(assetId: string): ReadonlyArray<SensorDefinition>;
  getLatestReadings(assetId: string): ReadonlyArray<RawTelemetryReading>;
  /** Samples actually received in [fromMs, toMs]. Periods without data return no samples. */
  getHistory(sensorId: string, fromMs: number, toMs: number): ReadonlyArray<SensorSample>;
  subscribe(assetId: string, onEvent: (event: TelemetryStreamEvent) => void): () => void;
}

export type SimulationScenarioSummary = Pick<
  SimulationScenario,
  'id' | 'code' | 'name' | 'description' | 'isIllustrative'
>;

/** Demonstration-only controls. Modifies simulated telemetry; has no path to physical equipment. */
export interface ISimulationControlPort {
  getClockState(): SimulationClockState;
  listScenarios(): ReadonlyArray<SimulationScenarioSummary>;
  getScenario(): SimulationScenarioSummary;
  selectScenario(scenarioId: string): boolean;
  play(): void;
  pause(): void;
  /** Restart the current scenario from its start state with identical readings. */
  reset(): void;
  setSpeed(speed: SimulationSpeed): void;
  subscribeClock(listener: (state: SimulationClockState) => void): () => void;
}

/** Display reference ranges, supplied separately from telemetry so approved limits can replace them. */
export interface IOperatingRangeProvider {
  readonly metadata: ReadOnlyProviderMetadata;
  getRange(sensorId: string): OperatingRange | null;
}

/**
 * Reserved read-only contract for future CMMS / EAM maintenance context providers.
 */
export interface IMaintenanceContextPort<TRecord = unknown> {
  readonly metadata: ReadOnlyProviderMetadata;
  getAssetMaintenanceRecords?(assetId: string): Promise<ReadonlyArray<TRecord>>;
}
