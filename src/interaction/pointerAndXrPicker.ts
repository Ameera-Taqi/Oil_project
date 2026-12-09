/**
 * Unified Desktop Pointer + WebXR Controller Raycast Picker.
 *
 * Resolves both desktop mouse/touch clicks and Meta Quest controller trigger rays
 * into canonical Digital Twin Asset, Component, Sensor, or Spatial UI actions.
 *
 * Priority order:
 *   1. Interactive Spatial UI (VR Spatial Panel + optional Entrance Flaring Station panel)
 *   2. Spatial Sensor Markers & Equipment Locator Badge
 *   3. Visible active P-101 Component Meshes (closest non-occluded hit)
 */

import * as THREE from 'three';
import type { TwinStore } from '../services/twinStore';
import type { InteractiveAssetRig, PickTargetMetadata } from './interactiveAssetRig';
import type { SpatialMarkers } from './spatialMarkers';
import type { AnnotationMarkers } from './annotationMarkers';
import type { VrSpatialPanel } from './vrSpatialPanel';

export interface ControllerEntry {
  readonly controller: THREE.XRTargetRaySpace;
  readonly rayLine: THREE.Line;
}

export interface PointerAndXrPickerOptions {
  readonly renderer: THREE.WebGLRenderer;
  readonly camera: THREE.PerspectiveCamera;
  readonly domElement: HTMLElement;
  readonly store: TwinStore;
  readonly rig: InteractiveAssetRig;
  readonly markers: SpatialMarkers;
  readonly vrPanel: VrSpatialPanel;
  readonly controllers: ReadonlyArray<ControllerEntry>;
  readonly onFocusP101?: () => void;
  readonly stationPanelMesh?: THREE.Mesh;
  readonly onCycleStationMonth?: (delta: number) => void;
  readonly annotationMarkers?: AnnotationMarkers;
  readonly placingAnnotation?: () => boolean;
  readonly onPlaceAnnotation?: (componentId: string, worldHit: THREE.Vector3) => void;
  readonly onSelectAnnotation?: (id: string) => void;
}

interface ResolvedHit {
  readonly distance: number;
  readonly meta: PickTargetMetadata;
  readonly uv?: THREE.Vector2;
  readonly worldHit?: THREE.Vector3;
}

const DRAG_THRESHOLD_PX = 5;
const MAX_PICK_DISTANCE = 140;

export class PointerAndXrPicker {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly domElement: HTMLElement;
  private readonly store: TwinStore;
  private readonly rig: InteractiveAssetRig;
  private readonly markers: SpatialMarkers;
  private readonly vrPanel: VrSpatialPanel;
  private readonly controllers: ReadonlyArray<ControllerEntry>;
  private readonly onFocusP101?: () => void;
  private readonly stationPanelMesh?: THREE.Mesh;
  private readonly onCycleStationMonth?: (delta: number) => void;

  private readonly raycaster = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly tempMatrix = new THREE.Matrix4();

  private downX = 0;
  private downY = 0;
  private isPointerDown = false;
  private dragged = false;
  private lastHoverTime = 0;
  private lastRightAButton = false;

  private readonly boundPointerDown: (e: PointerEvent) => void;
  private readonly boundPointerMove: (e: PointerEvent) => void;
  private readonly boundPointerUp: (e: PointerEvent) => void;
  private readonly boundPointerLeave: () => void;
  private readonly controllerListeners: Array<{ ctrl: THREE.XRTargetRaySpace; fn: () => void }> = [];

  constructor(private readonly options: PointerAndXrPickerOptions) {
    this.renderer = options.renderer;
    this.camera = options.camera;
    this.domElement = options.domElement;
    this.store = options.store;
    this.rig = options.rig;
    this.markers = options.markers;
    this.vrPanel = options.vrPanel;
    this.controllers = options.controllers;
    this.onFocusP101 = options.onFocusP101;
    this.stationPanelMesh = options.stationPanelMesh;
    this.onCycleStationMonth = options.onCycleStationMonth;

    this.raycaster.near = 0.05;
    this.raycaster.far = MAX_PICK_DISTANCE;

    this.boundPointerDown = (e) => this.onPointerDown(e);
    this.boundPointerMove = (e) => this.onPointerMove(e);
    this.boundPointerUp = (e) => this.onPointerUp(e);
    this.boundPointerLeave = () => {
      this.isPointerDown = false;
      this.store.setHoveredComponent(null);
      this.store.setHoveredSensor(null);
      this.domElement.style.cursor = '';
    };

    this.domElement.addEventListener('pointerdown', this.boundPointerDown);
    this.domElement.addEventListener('pointermove', this.boundPointerMove);
    this.domElement.addEventListener('pointerup', this.boundPointerUp);
    this.domElement.addEventListener('pointerleave', this.boundPointerLeave);

    for (const entry of this.controllers) {
      const fn = () => this.onControllerSelect(entry.controller);
      entry.controller.addEventListener('selectstart', fn);
      this.controllerListeners.push({ ctrl: entry.controller, fn });
    }
  }

  public update(): void {
    const session = this.renderer.xr.getSession();
    if (!session) return;

    // Poll Right Controller 'A' button (gamepad buttons[4]) to toggle Inspection Workspace
    for (const source of session.inputSources) {
      if (source.handedness !== 'right' || !source.gamepad) continue;
      const aPressed = Boolean(source.gamepad.buttons[4]?.pressed);
      if (aPressed && !this.lastRightAButton) {
        this.store.toggleWorkspace('P-101');
        this.vrPanel.syncVisibility();
      }
      this.lastRightAButton = aPressed;
    }

    // Update VR controller ray lengths, colour feedback, and hover state
    let bestHit: ResolvedHit | null = null;
    for (const entry of this.controllers) {
      const hit = this.raycastFromController(entry.controller);
      const rayMat = entry.rayLine.material as THREE.LineBasicMaterial;
      if (hit) {
        entry.rayLine.scale.z = Math.max(0.2, Math.min(6, hit.distance));
        rayMat.color.setHex(0x38bdf8);
        if (!bestHit || hit.distance < bestHit.distance) {
          bestHit = hit;
        }
      } else {
        entry.rayLine.scale.z = 3.2;
        rayMat.color.setHex(0xffffff);
      }
    }
    this.applyHoverFromHit(bestHit);
  }

  public dispose(): void {
    this.domElement.removeEventListener('pointerdown', this.boundPointerDown);
    this.domElement.removeEventListener('pointermove', this.boundPointerMove);
    this.domElement.removeEventListener('pointerup', this.boundPointerUp);
    this.domElement.removeEventListener('pointerleave', this.boundPointerLeave);
    for (const { ctrl, fn } of this.controllerListeners) {
      ctrl.removeEventListener('selectstart', fn);
    }
  }

  // ------------------------------------------------------------------ desktop pointer handlers

  private onPointerDown(e: PointerEvent): void {
    if (e.button !== 0 || this.renderer.xr.isPresenting) return;
    this.isPointerDown = true;
    this.dragged = false;
    this.downX = e.clientX;
    this.downY = e.clientY;
  }

  private onPointerMove(e: PointerEvent): void {
    if (this.renderer.xr.isPresenting) return;
    if (this.isPointerDown) {
      const dist = Math.hypot(e.clientX - this.downX, e.clientY - this.downY);
      if (dist > DRAG_THRESHOLD_PX) {
        this.dragged = true;
        this.domElement.style.cursor = '';
      }
      return;
    }

    // Throttle desktop hover raycasts to ~45 Hz so mouse move stays featherlight
    const now = performance.now();
    if (now - this.lastHoverTime < 22) return;
    this.lastHoverTime = now;

    this.setRayFromPointer(e);
    const hit = this.resolveCurrentRay();
    this.applyHoverFromHit(hit);
    this.domElement.style.cursor = hit ? 'pointer' : '';
  }

  private onPointerUp(e: PointerEvent): void {
    if (e.button !== 0 || this.renderer.xr.isPresenting) return;
    const wasDragged =
      this.dragged || Math.hypot(e.clientX - this.downX, e.clientY - this.downY) > DRAG_THRESHOLD_PX;
    this.isPointerDown = false;
    this.dragged = false;
    if (wasDragged) return;

    this.setRayFromPointer(e);
    const hit = this.resolveCurrentRay();
    if (hit) {
      this.commitSelection(hit);
    }
  }

  // ------------------------------------------------------------------ XR controller handlers

  private onControllerSelect(controller: THREE.Group): void {
    const hit = this.raycastFromController(controller);
    if (hit) {
      this.commitSelection(hit);
      return;
    }
    // Secondary contextual check: allow clicking the Entrance Flaring Info Station panel in VR
    if (this.stationPanelMesh && this.onCycleStationMonth) {
      this.setRayFromController(controller);
      const stHits = this.raycaster.intersectObject(this.stationPanelMesh, false);
      if (stHits.length > 0 && stHits[0].distance < 12) {
        const uvX = stHits[0].uv?.x ?? 0.7;
        this.onCycleStationMonth(uvX < 0.35 ? -1 : 1);
      }
    }
  }

  private raycastFromController(controller: THREE.Group): ResolvedHit | null {
    this.setRayFromController(controller);
    return this.resolveCurrentRay();
  }

  private setRayFromPointer(e: PointerEvent): void {
    const rect = this.domElement.getBoundingClientRect();
    this.ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.ndc, this.camera);
  }

  private setRayFromController(controller: THREE.Group): void {
    this.tempMatrix.identity().extractRotation(controller.matrixWorld);
    this.raycaster.ray.origin.setFromMatrixPosition(controller.matrixWorld);
    this.raycaster.ray.direction.set(0, 0, -1).applyMatrix4(this.tempMatrix).normalize();
  }

  // ------------------------------------------------------------------ prioritized resolution

  private resolveCurrentRay(): ResolvedHit | null {
    // Priority 1: Spatial Inspection UI panel (when visible in VR)
    if (this.vrPanel.group.visible) {
      const uiHits = this.raycaster.intersectObject(this.vrPanel.panelMesh, false);
      if (uiHits.length > 0) {
        return {
          distance: uiHits[0].distance,
          meta: this.vrPanel.panelMesh.userData.pickTarget as PickTargetMetadata,
          uv: uiHits[0].uv,
        };
      }
    }

    // Priority 2: Spatial Sensor Markers & Equipment Locator Badge
    const placing = this.options.placingAnnotation?.() ?? false;
    const markerTargets = placing ? [] : [...(this.options.annotationMarkers?.getPickableObjects() ?? []), ...this.markers.getPickableObjects()];
    if (markerTargets.length > 0) {
      const mHits = this.raycaster.intersectObjects(markerTargets, false);
      if (mHits.length > 0) {
        const meta = this.extractMeta(mHits[0].object);
        if (meta) {
          return { distance: mHits[0].distance, meta, uv: mHits[0].uv };
        }
      }
    }

    // Priority 3: Active visible P-101 Component Meshes
    const compMeshes = this.rig.getPickableMeshes();
    if (compMeshes.length > 0) {
      const cHits = this.raycaster.intersectObjects(compMeshes, false);
      for (const hit of cHits) {
        if (placing && this.renderer.localClippingEnabled) {
          const mesh = hit.object as THREE.Mesh;
          const mat = Array.isArray(mesh.material) ? mesh.material[hit.face?.materialIndex ?? 0] : mesh.material;
          if (mat?.clippingPlanes?.some(plane => plane.distanceToPoint(hit.point) < 0)) continue;
        }
        const meta = this.extractMeta(hit.object);
        if (meta) {
          return { distance: hit.distance, meta, worldHit: hit.point };
        }
      }
    }

    return null;
  }

  private extractMeta(obj: THREE.Object3D | null): PickTargetMetadata | null {
    let cur: THREE.Object3D | null = obj;
    while (cur) {
      if (cur.userData?.pickTarget) {
        return cur.userData.pickTarget as PickTargetMetadata;
      }
      cur = cur.parent;
    }
    return null;
  }

  private applyHoverFromHit(hit: ResolvedHit | null): void {
    if (!hit) {
      this.vrPanel.handleHoverUv(null);
      this.store.setHoveredComponent(null);
      this.store.setHoveredSensor(null);
      return;
    }
    if (hit.meta.kind === 'ui-panel') {
      this.vrPanel.handleHoverUv(hit.uv ?? null);
      this.store.setHoveredComponent(null);
      this.store.setHoveredSensor(null);
      return;
    }
    this.vrPanel.handleHoverUv(null);
    if (hit.meta.kind === 'sensor' && hit.meta.sensorId) {
      this.store.setHoveredSensor(hit.meta.sensorId);
      this.store.setHoveredComponent(hit.meta.componentId ?? null);
    } else if ((hit.meta.kind === 'component' || hit.meta.kind === 'annotation') && hit.meta.componentId) {
      this.store.setHoveredSensor(null);
      this.store.setHoveredComponent(hit.meta.componentId);
    } else if (hit.meta.kind === 'locator') {
      this.store.setHoveredSensor(null);
      this.store.setHoveredComponent(null);
    }
  }

  private commitSelection(hit: ResolvedHit): void {
    if (hit.meta.kind === 'annotation' && hit.meta.annotationId) {
      this.options.onSelectAnnotation?.(hit.meta.annotationId);
      return;
    }
    if (hit.meta.kind === 'ui-panel') {
      if (hit.uv) this.vrPanel.handleClickUv(hit.uv);
      return;
    }
    if (hit.meta.kind === 'locator') {
      this.store.selectAsset(hit.meta.assetId);
      this.vrPanel.syncVisibility();
      this.onFocusP101?.();
      return;
    }
    if (hit.meta.kind === 'sensor' && hit.meta.sensorId) {
      this.store.selectSensor(hit.meta.sensorId);
      this.vrPanel.syncVisibility();
      return;
    }
    if (hit.meta.kind === 'component' && hit.meta.componentId) {
      if (this.options.placingAnnotation?.() && hit.worldHit) {
        this.options.onPlaceAnnotation?.(hit.meta.componentId, hit.worldHit);
        return;
      }
      this.store.selectComponent(hit.meta.componentId);
      this.vrPanel.syncVisibility();
    }
  }
}
