/**
 * Sensor definition and spatial anchor domain types for Phase 3.
 *
 * Phase 3 defines sensor metadata and spatial mounting anchors ONLY.
 * Active or simulated telemetry values and alert thresholds are deferred to Phase 4/5.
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

export type DataProviderKind =
  | 'simulation'
  | 'iot_gateway'
  | 'mqtt'
  | 'opc_ua'
  | 'scada'
  | 'historian'
  | 'cmms'
  | 'eam'
  | 'rest';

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
  readonly label: string;
  readonly unit: string;
  readonly measurementPurpose: string;
  readonly phaseStatusNote: 'Telemetry available in Phase 4';
  readonly isIllustrativePlacement: true;
  readonly location: SensorLocation;
}
