/**
 * Pure Digital Twin domain model for Phase 3.
 *
 * Architectural boundary: this module MUST NOT import Three.js, WebXR, or browser DOM APIs.
 * All equipment, specifications, and identifiers represent a fictional prototype site.
 */

export type Discipline =
  | 'mechanical'
  | 'electrical'
  | 'instrumentation'
  | 'operations'
  | 'hse'
  | 'environmental';

export type AssetCategory =
  | 'centrifugal-pump'
  | 'pump-skid'
  | 'beam-pump'
  | 'wellhead'
  | 'manifold'
  | 'separator'
  | 'storage-tank'
  | 'flare-stack'
  | 'electrical'
  | 'building'
  | 'shelter'
  | 'vehicle';

export type ComponentTier = 'exterior' | 'internal';

export type InspectionMode = 'assembled' | 'component' | 'internal' | 'exploded' | 'cutaway';

export type InternalsLoadState = 'unloaded' | 'loading' | 'loaded' | 'error';

export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface WorldPlacement {
  readonly position: Vec3;
  readonly yawRad: number;
}

export interface TechnicalSpecItem {
  readonly key: string;
  readonly label: string;
  readonly value: string;
  readonly unit?: string;
}

export interface AssetVisualBinding {
  readonly exteriorAssetKey: string;
  readonly internalsAssetKey?: string;
  readonly parentSkidProp?: string;
  /** Offset from parent skid origin in Three.js metres (+X east, +Y up, +Z south). */
  readonly skidLocalOffset: Vec3;
  /** Clear inspection presentation stage offset relative to parent skid when exploded. */
  readonly inspectionStageOffset: Vec3;
}

export interface ComponentVisualBinding {
  /** Exact GLB node name in p101_exterior.glb or p101_internals.glb (e.g. 'CMP_impeller'). */
  readonly glbNodeName: string;
  readonly tier: ComponentTier;
  /** Translation offset in asset-local metres when explodeFactor = 1.0. */
  readonly explodeVector: Vec3;
  /** Whether longitudinal cutaway plane slices this shell in Cutaway / Internal mode. */
  readonly cutawayShell?: boolean;
}

export interface OilfieldZone {
  readonly id: string;
  readonly name: string;
  readonly kind: string;
}

export interface Oilfield {
  readonly id: string;
  readonly name: string;
  readonly subtitle: string;
  readonly isFictional: true;
  readonly disclaimer: string;
  readonly zones: ReadonlyArray<OilfieldZone>;
  readonly assetIds: ReadonlyArray<string>;
}

export interface Asset {
  readonly id: string;
  readonly tag: string;
  readonly name: string;
  readonly category: AssetCategory;
  readonly parentSkidId: string;
  readonly parentSkidName: string;
  readonly zoneId: string;
  readonly zoneName: string;
  readonly primaryDiscipline: Discipline;
  readonly worldPlacement: WorldPlacement;
  readonly technicalDescription: string;
  readonly isFictionalIllustrative: true;
  readonly specifications: ReadonlyArray<TechnicalSpecItem>;
  readonly componentIds: ReadonlyArray<string>;
  readonly sensorIds: ReadonlyArray<string>;
  readonly visualBinding: AssetVisualBinding;
}

export interface AssetComponent {
  readonly id: string;
  readonly assetId: string;
  readonly code: string;
  readonly name: string;
  readonly discipline: Discipline;
  readonly tier: ComponentTier;
  readonly functionalDescription: string;
  readonly mechanicalPurpose: string;
  readonly visualBinding: ComponentVisualBinding;
  readonly inspectionConsiderations: ReadonlyArray<string>;
  readonly sensorIds: ReadonlyArray<string>;
}

export interface InspectionSelection {
  readonly assetId: string | null;
  readonly componentId: string | null;
  readonly sensorId: string | null;
  readonly hoveredComponentId: string | null;
  readonly hoveredSensorId: string | null;
}

export interface EquipmentInspectionState {
  readonly activeAssetId: string | null;
  readonly workspaceOpen: boolean;
  readonly mode: InspectionMode;
  /** Controlled explosion factor in [0.0, 1.0]: 0.0 = assembled, 1.0 = fully exploded. */
  readonly explodeFactor: number;
  readonly showSensorLocations: boolean;
  readonly internalsLoadState: InternalsLoadState;
  readonly internalsLoadError: string | null;
  readonly selection: InspectionSelection;
}

/** Compute exact local translation for a component at a given explosion factor in [0, 1]. */
export function computeExplodedOffset(binding: ComponentVisualBinding, explodeFactor: number): Vec3 {
  const f = Math.max(0, Math.min(1, Number.isFinite(explodeFactor) ? explodeFactor : 0));
  return {
    x: +(binding.explodeVector.x * f).toFixed(6),
    y: +(binding.explodeVector.y * f).toFixed(6),
    z: +(binding.explodeVector.z * f).toFixed(6),
  };
}
