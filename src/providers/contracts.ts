/**
 * Replaceable data-provider contracts separating EcoOil's Digital Twin domain
 * from underlying catalog, telemetry, and CMMS/EAM sources.
 *
 * Phase 3 implements the static Digital Twin Asset Catalog provider only.
 * Future providers (Simulation telemetry in Phase 4; read-only MQTT, OPC UA,
 * SCADA, Historian, CMMS, and EAM adapters in future phases) implement these
 * read-only interfaces without requiring changes to 3D scene or UI modules.
 */

import type { Asset, AssetComponent, Oilfield } from '../domain/twin';
import type { DataProviderKind, SensorDefinition } from '../domain/telemetry';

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

/**
 * Reserved read-only contract for Phase 4+ telemetry providers (Simulation,
 * Industrial IoT, MQTT, OPC UA, SCADA, Industrial Historian).
 * Declared here to guarantee forward-compatible provider injection; not active in Phase 3.
 */
export interface ITelemetryStreamPort<TReading = unknown> {
  readonly metadata: ReadOnlyProviderMetadata;
  getSensorDefinitions(assetId: string): ReadonlyArray<SensorDefinition>;
  subscribeAssetReadings?(assetId: string, onBatch: (readings: ReadonlyArray<TReading>) => void): () => void;
}

/**
 * Reserved read-only contract for future CMMS / EAM maintenance context providers.
 */
export interface IMaintenanceContextPort<TRecord = unknown> {
  readonly metadata: ReadOnlyProviderMetadata;
  getAssetMaintenanceRecords?(assetId: string): Promise<ReadonlyArray<TRecord>>;
}
