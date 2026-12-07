/**
 * Framework-agnostic Digital Twin application state store for Phase 3.
 *
 * Manages equipment selection, component & sensor selection, hover state,
 * inspection mode transitions (Assembled / Component / Internal / Exploded / Cutaway),
 * controlled explosion factor [0..1], sensor-location visibility, and lazy-loading
 * lifecycle for internal mechanical components.
 *
 * Pure TypeScript: zero Three.js, WebXR, or DOM dependencies.
 */

import type {
  Asset,
  AssetComponent,
  EquipmentInspectionState,
  InspectionMode,
  InternalsLoadState,
} from '../domain/twin';
import type { SensorDefinition } from '../domain/telemetry';
import type { IAssetCatalogProvider } from '../providers/contracts';

export type TwinStateListener = (state: EquipmentInspectionState, prev: EquipmentInspectionState) => void;

const clamp01 = (v: number): number => {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, +v.toFixed(4)));
};

export function createInitialInspectionState(): EquipmentInspectionState {
  return {
    activeAssetId: null,
    workspaceOpen: false,
    mode: 'assembled',
    explodeFactor: 0,
    showSensorLocations: false,
    internalsLoadState: 'unloaded',
    internalsLoadError: null,
    selection: {
      assetId: null,
      componentId: null,
      sensorId: null,
      hoveredComponentId: null,
      hoveredSensorId: null,
    },
  };
}

export interface TwinStore {
  readonly catalog: IAssetCatalogProvider;
  getState(): EquipmentInspectionState;
  subscribe(listener: TwinStateListener): () => void;

  // Queries
  getActiveAsset(): Asset | null;
  getSelectedComponent(): AssetComponent | null;
  getSelectedSensor(): SensorDefinition | null;
  requiresInternals(state?: EquipmentInspectionState): boolean;

  // Actions
  selectAsset(assetId: string | null, opts?: { openWorkspace?: boolean }): boolean;
  selectComponent(componentId: string | null): boolean;
  selectSensor(sensorId: string | null): boolean;
  setHoveredComponent(componentId: string | null): void;
  setHoveredSensor(sensorId: string | null): void;
  setWorkspaceOpen(open: boolean): void;
  toggleWorkspace(defaultAssetId?: string): void;
  setMode(mode: InspectionMode): void;
  setExplodeFactor(factor: number): void;
  setShowSensorLocations(visible: boolean): void;
  toggleSensorLocations(): void;
  setInternalsLoadState(status: InternalsLoadState, errorMessage?: string | null): void;
  resetInspection(): void;
  closeInspection(): void;
}

export function createTwinStore(catalog: IAssetCatalogProvider): TwinStore {
  let state: EquipmentInspectionState = createInitialInspectionState();
  const listeners = new Set<TwinStateListener>();

  const update = (next: EquipmentInspectionState): void => {
    if (next === state) return;
    const prev = state;
    state = next;
    for (const listener of listeners) listener(state, prev);
  };

  const ensureValidAsset = (assetId: string | null): Asset | null => {
    if (!assetId) return null;
    return catalog.getAssetById(assetId);
  };

  const requiresInternals = (s: EquipmentInspectionState = state): boolean => {
    if (s.mode === 'internal' || s.mode === 'exploded' || s.mode === 'cutaway') return true;
    if (s.explodeFactor > 0) return true;
    if (s.selection.componentId) {
      const comp = catalog.getComponentById(s.selection.componentId);
      if (comp?.tier === 'internal') return true;
    }
    return false;
  };

  return {
    catalog,
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    getActiveAsset: () => (state.activeAssetId ? catalog.getAssetById(state.activeAssetId) : null),
    getSelectedComponent: () =>
      state.selection.componentId ? catalog.getComponentById(state.selection.componentId) : null,
    getSelectedSensor: () =>
      state.selection.sensorId ? catalog.getSensorById(state.selection.sensorId) : null,
    requiresInternals,

    selectAsset(assetId, opts = {}) {
      if (assetId === null) {
        update({
          ...state,
          activeAssetId: null,
          workspaceOpen: false,
          mode: 'assembled',
          explodeFactor: 0,
          selection: {
            ...state.selection,
            assetId: null,
            componentId: null,
            sensorId: null,
          },
        });
        return true;
      }
      const asset = ensureValidAsset(assetId);
      if (!asset) return false;
      const openWorkspace = opts.openWorkspace ?? true;
      const keepComp =
        state.selection.componentId &&
        catalog.getComponentById(state.selection.componentId)?.assetId === asset.id
          ? state.selection.componentId
          : null;
      const keepSensor =
        state.selection.sensorId &&
        catalog.getSensorById(state.selection.sensorId)?.assetId === asset.id
          ? state.selection.sensorId
          : null;
      update({
        ...state,
        activeAssetId: asset.id,
        workspaceOpen: openWorkspace ? true : state.workspaceOpen,
        selection: {
          ...state.selection,
          assetId: asset.id,
          componentId: keepComp,
          sensorId: keepSensor,
        },
      });
      return true;
    },

    selectComponent(componentId) {
      if (componentId === null) {
        update({
          ...state,
          mode: state.mode === 'component' ? 'assembled' : state.mode,
          selection: { ...state.selection, componentId: null, sensorId: null },
        });
        return true;
      }
      const comp = catalog.getComponentById(componentId);
      if (!comp) return false;
      let nextMode = state.mode;
      if (comp.tier === 'internal' && (nextMode === 'assembled' || nextMode === 'component')) {
        nextMode = 'internal';
      } else if (nextMode === 'assembled') {
        nextMode = 'component';
      }
      update({
        ...state,
        activeAssetId: comp.assetId,
        workspaceOpen: true,
        mode: nextMode,
        selection: {
          ...state.selection,
          assetId: comp.assetId,
          componentId: comp.id,
          sensorId: null,
        },
      });
      return true;
    },

    selectSensor(sensorId) {
      if (sensorId === null) {
        update({
          ...state,
          selection: { ...state.selection, sensorId: null },
        });
        return true;
      }
      const sensor = catalog.getSensorById(sensorId);
      if (!sensor) return false;
      update({
        ...state,
        activeAssetId: sensor.assetId,
        workspaceOpen: true,
        showSensorLocations: true,
        mode: state.mode === 'assembled' ? 'component' : state.mode,
        selection: {
          ...state.selection,
          assetId: sensor.assetId,
          componentId: sensor.componentId,
          sensorId: sensor.id,
        },
      });
      return true;
    },

    setHoveredComponent(componentId) {
      const valid = componentId && catalog.getComponentById(componentId) ? componentId : null;
      if (state.selection.hoveredComponentId === valid) return;
      update({
        ...state,
        selection: { ...state.selection, hoveredComponentId: valid },
      });
    },

    setHoveredSensor(sensorId) {
      const valid = sensorId && catalog.getSensorById(sensorId) ? sensorId : null;
      if (state.selection.hoveredSensorId === valid) return;
      update({
        ...state,
        selection: { ...state.selection, hoveredSensorId: valid },
      });
    },

    setWorkspaceOpen(open) {
      const activeAssetId = open && !state.activeAssetId ? 'P-101' : state.activeAssetId;
      update({
        ...state,
        activeAssetId,
        workspaceOpen: open,
        selection: {
          ...state.selection,
          assetId: activeAssetId,
        },
      });
    },

    toggleWorkspace(defaultAssetId = 'P-101') {
      if (state.workspaceOpen) {
        update({ ...state, workspaceOpen: false });
      } else {
        const targetId = state.activeAssetId ?? defaultAssetId;
        const valid = ensureValidAsset(targetId)?.id ?? null;
        update({
          ...state,
          activeAssetId: valid,
          workspaceOpen: valid !== null,
          selection: { ...state.selection, assetId: valid },
        });
      }
    },

    setMode(mode) {
      const activeAssetId = state.activeAssetId ?? 'P-101';
      let explodeFactor = state.explodeFactor;
      if (mode === 'exploded' && explodeFactor === 0) {
        explodeFactor = 1;
      } else if (mode !== 'exploded') {
        explodeFactor = 0;
      }
      // If returning to assembled/component while an internal component was selected, clear internal selection
      let componentId = state.selection.componentId;
      if ((mode === 'assembled' || mode === 'component') && componentId) {
        const comp = catalog.getComponentById(componentId);
        if (comp?.tier === 'internal') componentId = null;
      }
      if (mode === 'assembled') {
        componentId = null;
      }
      update({
        ...state,
        activeAssetId,
        workspaceOpen: true,
        mode,
        explodeFactor,
        selection: {
          ...state.selection,
          assetId: activeAssetId,
          componentId,
          sensorId: mode === 'assembled' ? null : state.selection.sensorId,
        },
      });
    },

    setExplodeFactor(factor) {
      const f = clamp01(factor);
      const activeAssetId = state.activeAssetId ?? 'P-101';
      let mode: InspectionMode = state.mode;
      if (f > 0) {
        mode = 'exploded';
      } else if (state.mode === 'exploded') {
        const comp = state.selection.componentId ? catalog.getComponentById(state.selection.componentId) : null;
        mode = comp?.tier === 'internal' ? 'internal' : comp ? 'component' : 'assembled';
      }
      update({
        ...state,
        activeAssetId,
        workspaceOpen: true,
        mode,
        explodeFactor: f,
        selection: {
          ...state.selection,
          assetId: activeAssetId,
        },
      });
    },

    setShowSensorLocations(visible) {
      const activeAssetId = visible && !state.activeAssetId ? 'P-101' : state.activeAssetId;
      update({
        ...state,
        activeAssetId,
        showSensorLocations: visible,
        selection: {
          ...state.selection,
          assetId: activeAssetId,
          sensorId: visible ? state.selection.sensorId : null,
        },
      });
    },

    toggleSensorLocations() {
      const next = !state.showSensorLocations;
      const activeAssetId = next && !state.activeAssetId ? 'P-101' : state.activeAssetId;
      update({
        ...state,
        activeAssetId,
        showSensorLocations: next,
        selection: {
          ...state.selection,
          assetId: activeAssetId,
          sensorId: next ? state.selection.sensorId : null,
        },
      });
    },

    setInternalsLoadState(status, errorMessage = null) {
      if (state.internalsLoadState === status && state.internalsLoadError === errorMessage) return;
      update({
        ...state,
        internalsLoadState: status,
        internalsLoadError: errorMessage,
      });
    },

    resetInspection() {
      const activeAssetId = state.activeAssetId ?? 'P-101';
      update({
        ...state,
        activeAssetId,
        mode: 'assembled',
        explodeFactor: 0,
        showSensorLocations: false,
        selection: {
          assetId: activeAssetId,
          componentId: null,
          sensorId: null,
          hoveredComponentId: null,
          hoveredSensorId: null,
        },
      });
    },

    closeInspection() {
      update({
        ...state,
        workspaceOpen: false,
        mode: 'assembled',
        explodeFactor: 0,
        showSensorLocations: false,
        selection: {
          assetId: null,
          componentId: null,
          sensorId: null,
          hoveredComponentId: null,
          hoveredSensorId: null,
        },
      });
    },
  };
}
