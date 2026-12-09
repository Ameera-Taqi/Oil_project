/**
 * Three.js presentation rig for P-101 (Crude Oil Transfer Centrifugal Pump).
 *
 * Implements:
 * - Installed P-101 on PS-101 at (64.0, skidY, -94.30) excluded from StaticBatcher.
 * - GPU texture deduplication against OilfieldKit's resident KTX2 materials.
 * - Lazy loading of Tier B (`p101_internals.glb`) on first internal/cutaway/exploded request.
 * - O(1) per-component hover/selected/ghost/cutaway material switching without post-processing
 *   or mutating shared facility materials.
 * - Dedicated Virtual Inspection Replica presentation on the clear gravel apron in front of PS-101
 *   when Exploded View (`explodeFactor > 0`) is active, keeping installed P-101 bolted to PS-101.
 */

import * as THREE from 'three';
import { loadGLTF } from '../assets/loader.js';
import {
  computeExplodedOffset,
  type AssetComponent,
  type EquipmentInspectionState,
} from '../domain/twin';
import type { IAssetCatalogProvider } from '../providers/contracts';
import {
  validateCatalogManifest,
  type ManifestValidationIssue,
} from '../providers/catalog/p101';
import type { TwinStore } from '../services/twinStore';

export interface PickTargetMetadata {
  readonly kind: 'component' | 'sensor' | 'locator' | 'ui-panel' | 'annotation';
  readonly assetId: string;
  readonly componentId?: string;
  readonly sensorId?: string;
  readonly annotationId?: string;
  readonly action?: string;
}

export interface SensorWorldPose {
  readonly sensorId: string;
  readonly anchorId: string;
  readonly componentId: string;
  readonly mountWorldPos: THREE.Vector3;
  readonly markerWorldPos: THREE.Vector3;
  readonly worldNormal: THREE.Vector3;
}

interface ComponentNodeEntry {
  readonly component: AssetComponent;
  readonly node: THREE.Object3D;
  readonly basePosition: THREE.Vector3;
  readonly meshes: THREE.Mesh[];
  readonly originalMaterials: Map<THREE.Mesh, THREE.Material | THREE.Material[]>;
}

interface MaterialVariants {
  readonly base: THREE.Material;
  readonly hover: THREE.MeshStandardMaterial;
  readonly selected: THREE.MeshStandardMaterial;
  readonly ghost: THREE.MeshStandardMaterial;
  readonly cutaway: THREE.MeshStandardMaterial;
  /** Potential inspection area indicated by an alert (below selection / hover). */
  readonly inspection: THREE.MeshStandardMaterial;
  /** Component that hosts the triggering sensor measurement. */
  readonly measured: THREE.MeshStandardMaterial;
}

export type InspectionHighlightRole = 'measured' | 'potential' | 'none';

const TEXTURE_SLOTS = [
  'map',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'aoMap',
  'emissiveMap',
] as const;

export interface InteractiveAssetRigOptions {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly catalog: IAssetCatalogProvider;
  readonly store: TwinStore;
  readonly kitMaterials: Map<string, THREE.Material>;
  readonly worldPosition: THREE.Vector3;
  readonly worldYaw?: number;
  readonly replicaGroundY: number;
  readonly onShadowInvalidate?: () => void;
}

export class InteractiveAssetRig {
  public readonly group = new THREE.Group();
  public readonly installedRoot = new THREE.Group();
  public readonly replicaRoot = new THREE.Group();

  private readonly renderer: THREE.WebGLRenderer;
  private readonly catalog: IAssetCatalogProvider;
  private readonly store: TwinStore;
  private readonly kitMaterials: Map<string, THREE.Material>;
  private readonly onShadowInvalidate?: () => void;

  private readonly installedComponents = new Map<string, ComponentNodeEntry>();
  private readonly replicaComponents = new Map<string, ComponentNodeEntry>();
  private readonly installedAnchors = new Map<string, THREE.Object3D>();
  private readonly replicaAnchors = new Map<string, THREE.Object3D>();
  private readonly variantCache = new Map<THREE.Material, MaterialVariants>();
  private readonly ownedMaterials: THREE.Material[] = [];
  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly ownedTextures: THREE.Texture[] = [];

  private readonly cutawayPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0);
  private replicaStagePlinth: THREE.Group | null = null;

  private exteriorLoaded = false;
  private internalsPromise: Promise<void> | null = null;
  private displayedExplode = 0;
  private targetExplode = 0;
  private exteriorLoadMs = 0;
  private internalsLoadMs = 0;
  private validationIssues: ReadonlyArray<ManifestValidationIssue> = [];
  private unsubscribeStore: (() => void) | null = null;
  /** Component → inspection highlight role for the currently selected alert (selection still wins). */
  private inspectionRoles = new Map<string, InspectionHighlightRole>();

  constructor(options: InteractiveAssetRigOptions) {
    this.renderer = options.renderer;
    this.catalog = options.catalog;
    this.store = options.store;
    this.kitMaterials = options.kitMaterials;
    this.onShadowInvalidate = options.onShadowInvalidate;

    this.group.name = 'DigitalTwin_P101';
    this.installedRoot.name = 'P101_Installed';
    this.installedRoot.position.copy(options.worldPosition);
    this.installedRoot.rotation.y = options.worldYaw ?? 0;

    // Virtual Inspection Replica sits in the open 7 m gravel apron south of PS-101
    // at world (63.8, replicaGroundY + 0.48, -90.2) with full clearance on all sides.
    this.replicaRoot.name = 'P101_VirtualReplica';
    this.replicaRoot.position.set(
      options.worldPosition.x - 0.2,
      options.replicaGroundY + 0.48,
      options.worldPosition.z + 4.1
    );
    this.replicaRoot.rotation.y = options.worldYaw ?? 0;
    this.replicaRoot.visible = false;

    this.group.add(this.installedRoot, this.replicaRoot);
    options.scene.add(this.group);

    this.buildReplicaStageBanner(options.replicaGroundY);

    this.unsubscribeStore = this.store.subscribe((state) => {
      this.onStateChange(state);
    });
  }

  public async initExterior(): Promise<void> {
    if (this.exteriorLoaded) return;
    const t0 = performance.now();
    const { gltf } = await loadGLTF('p101_exterior', this.renderer);
    this.deduplicateGltfMaterials(gltf.scene);

    const installedScene = gltf.scene.clone(true);
    const replicaScene = gltf.scene.clone(true);
    this.bindTierNodes(installedScene, 'exterior', this.installedComponents, this.installedAnchors);
    this.bindTierNodes(replicaScene, 'exterior', this.replicaComponents, this.replicaAnchors);

    this.installedRoot.add(installedScene);
    this.replicaRoot.add(replicaScene);
    this.exteriorLoaded = true;
    this.exteriorLoadMs = +(performance.now() - t0).toFixed(1);

    // Validate exterior nodes + anchors right away
    this.runRuntimeValidation(false);
    this.applyVisualState(this.store.getState());
    this.onShadowInvalidate?.();
  }

  public ensureInternalsLoaded(): Promise<void> {
    if (this.internalsPromise) return this.internalsPromise;
    this.store.setInternalsLoadState('loading');
    const t0 = performance.now();
    this.internalsPromise = loadGLTF('p101_internals', this.renderer)
      .then(({ gltf }) => {
        this.deduplicateGltfMaterials(gltf.scene);
        const installedInternals = gltf.scene.clone(true);
        installedInternals.name = 'P101_Installed_Internals';
        const replicaInternals = gltf.scene.clone(true);
        replicaInternals.name = 'P101_Replica_Internals';

        this.bindTierNodes(
          installedInternals,
          'internal',
          this.installedComponents,
          this.installedAnchors
        );
        this.bindTierNodes(
          replicaInternals,
          'internal',
          this.replicaComponents,
          this.replicaAnchors
        );

        this.installedRoot.add(installedInternals);
        this.replicaRoot.add(replicaInternals);
        this.internalsLoadMs = +(performance.now() - t0).toFixed(1);

        this.runRuntimeValidation(true);
        this.store.setInternalsLoadState('loaded');
        this.applyVisualState(this.store.getState());
        this.onShadowInvalidate?.();
      })
      .catch((err: unknown) => {
        this.internalsPromise = null;
        const msg = err instanceof Error ? err.message : String(err);
        this.store.setInternalsLoadState('error', msg);
        throw err;
      });
    return this.internalsPromise;
  }

  public update(dt: number): void {
    if (!this.exteriorLoaded) return;
    const diff = this.targetExplode - this.displayedExplode;
    if (Math.abs(diff) > 0.0005) {
      const step = 1 - Math.exp(-10 * dt);
      this.displayedExplode += diff * step;
      if (Math.abs(this.targetExplode - this.displayedExplode) < 0.001) {
        this.displayedExplode = this.targetExplode;
      }
      this.applyReplicaExplodePositions(this.displayedExplode);
      this.onShadowInvalidate?.();
    }
  }

  /** Returns active visible component meshes eligible for pointer/VR raycast picking. */
  public getPickableMeshes(): THREE.Mesh[] {
    const state = this.store.getState();
    const useReplica = state.mode === 'exploded' && this.replicaRoot.visible;
    const map = useReplica ? this.replicaComponents : this.installedComponents;
    const out: THREE.Mesh[] = [];
    for (const entry of map.values()) {
      if (!entry.node.visible) continue;
      // In internal X-ray mode, let clicks pass through translucent shell housings directly to internals!
      if (state.mode === 'internal' && entry.component.visualBinding.cutawayShell) {
        continue;
      }
      for (const mesh of entry.meshes) {
        if (mesh.visible) out.push(mesh);
      }
    }
    return out;
  }

  /** Component frame for the displayed instance; a hidden/unloaded frame must never produce a pin. */
  public getVisibleComponentNode(componentId: string): THREE.Object3D | null {
    const node = (this.replicaRoot.visible ? this.replicaComponents : this.installedComponents).get(componentId)?.node;
    if (!node) return null;
    for (let ancestor: THREE.Object3D | null = node; ancestor; ancestor = ancestor.parent) {
      if (!ancestor.visible) return null;
    }
    node.updateWorldMatrix(true, false);
    return node;
  }

  /** World bounding centre of a component in the currently active presentation (installed or replica). */
  public getComponentWorldCenter(componentId: string): THREE.Vector3 | null {
    const state = this.store.getState();
    const useReplica = state.mode === 'exploded' && this.replicaRoot.visible;
    const entry = (useReplica ? this.replicaComponents : this.installedComponents).get(componentId);
    if (!entry) return null;
    const box = new THREE.Box3().setFromObject(entry.node);
    if (box.isEmpty()) return entry.node.getWorldPosition(new THREE.Vector3());
    return box.getCenter(new THREE.Vector3());
  }

  /** World mounting & offset marker positions for each of the 5 spatial sensors. */
  public getSensorWorldPoses(): SensorWorldPose[] {
    const state = this.store.getState();
    const useReplica = state.mode === 'exploded' && this.replicaRoot.visible;
    const anchors = useReplica ? this.replicaAnchors : this.installedAnchors;
    const activeRoot = useReplica ? this.replicaRoot : this.installedRoot;
    activeRoot.updateMatrixWorld(true);

    const sensors = this.catalog.getSensorsForAsset('P-101');
    const normalMatrix = new THREE.Matrix3().getNormalMatrix(activeRoot.matrixWorld);
    const out: SensorWorldPose[] = [];

    for (const s of sensors) {
      const anchorNode = anchors.get(s.location.anchorId);
      const mountWorldPos = new THREE.Vector3();
      if (anchorNode) {
        anchorNode.getWorldPosition(mountWorldPos);
      } else {
        mountWorldPos
          .set(s.location.localPosition.x, s.location.localPosition.y, s.location.localPosition.z)
          .applyMatrix4(activeRoot.matrixWorld);
      }
      const worldNormal = new THREE.Vector3(
        s.location.outwardNormal.x,
        s.location.outwardNormal.y,
        s.location.outwardNormal.z
      )
        .applyMatrix3(normalMatrix)
        .normalize();
      const offsetWorld = new THREE.Vector3(
        s.location.markerOffset.x,
        s.location.markerOffset.y,
        s.location.markerOffset.z
      ).applyMatrix3(normalMatrix);
      const markerWorldPos = mountWorldPos.clone().add(offsetWorld);

      out.push({
        sensorId: s.id,
        anchorId: s.location.anchorId,
        componentId: s.componentId,
        mountWorldPos,
        markerWorldPos,
        worldNormal,
      });
    }
    return out;
  }

  /**
   * Highlight components related to a selected alert.
   * Priority: selected > hover > measured > potential inspection area > mode materials.
   * Does not mutate shared kit materials.
   */
  public setInspectionHighlights(roles: ReadonlyMap<string, InspectionHighlightRole> | null): void {
    this.inspectionRoles = roles ? new Map(roles) : new Map();
    if (this.exteriorLoaded) this.applyVisualState(this.store.getState());
  }

  /** Verifies that zero component transforms have drifted when returned to 0.0. */
  public maxReplicaRestDrift(): number {
    let maxErr = 0;
    for (const entry of this.replicaComponents.values()) {
      if (this.displayedExplode === 0) {
        maxErr = Math.max(maxErr, entry.node.position.distanceTo(entry.basePosition));
      }
    }
    return maxErr;
  }

  public getDiagnosticsSummary() {
    return {
      exteriorLoaded: this.exteriorLoaded,
      internalsLoadState: this.store.getState().internalsLoadState,
      exteriorLoadMs: this.exteriorLoadMs,
      internalsLoadMs: this.internalsLoadMs,
      installedComponents: this.installedComponents.size,
       installedAnchors: this.installedAnchors.size,
      replicaVisible: this.replicaRoot.visible,
      explodeFactor: +this.displayedExplode.toFixed(3),
      validationIssues: this.validationIssues,
    };
  }

  public dispose(): void {
    this.unsubscribeStore?.();
    this.group.removeFromParent();
    for (const m of this.ownedMaterials) m.dispose();
    for (const g of this.ownedGeometries) g.dispose();
    for (const t of this.ownedTextures) t.dispose();
    this.variantCache.clear();
  }

  // ------------------------------------------------------------------ private helpers

  private deduplicateGltfMaterials(root: THREE.Object3D): void {
    const redundantTextures = new Set<THREE.Texture>();
    const canonicalByName = new Map<string, THREE.MeshStandardMaterial>();

    root.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh) return;
      const mesh = obj as THREE.Mesh;
      const replaceOne = (mat: THREE.Material): THREE.Material => {
        const kitMat = this.kitMaterials.get(mat.name) as THREE.MeshStandardMaterial | undefined;
        if (kitMat && (mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
          const std = mat as THREE.MeshStandardMaterial;
          for (const slot of TEXTURE_SLOTS) {
            if (std[slot] && std[slot] !== kitMat[slot]) {
              redundantTextures.add(std[slot]!);
            }
          }
          if (!canonicalByName.has(mat.name)) {
            const shared = kitMat.clone();
            shared.name = mat.name;
            shared.vertexColors = Boolean(mesh.geometry.attributes.color);
            this.ownedMaterials.push(shared);
            canonicalByName.set(mat.name, shared);
          }
          if (std !== kitMat) std.dispose();
          return canonicalByName.get(mat.name)!;
        }
        return mat;
      };

      if (Array.isArray(mesh.material)) {
        mesh.material = mesh.material.map(replaceOne);
      } else if (mesh.material) {
        mesh.material = replaceOne(mesh.material);
      }
    });

    for (const tex of redundantTextures) {
      tex.dispose();
    }
  }

  private bindTierNodes(
    tierScene: THREE.Object3D,
    tier: 'exterior' | 'internal',
    targetMap: Map<string, ComponentNodeEntry>,
    anchorMap: Map<string, THREE.Object3D>
  ): void {
    const components = this.catalog
      .getComponentsForAsset('P-101')
      .filter((c) => c.tier === tier);
    const byNodeName = new Map(components.map((c) => [c.visualBinding.glbNodeName, c]));

    tierScene.traverse((obj) => {
      if (obj.name.startsWith('SNS_')) {
        anchorMap.set(obj.name, obj);
      }
      const comp = byNodeName.get(obj.name);
      if (!comp) return;

      const meshes: THREE.Mesh[] = [];
      const originalMaterials = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
      obj.traverse((child) => {
        if (!(child as THREE.Mesh).isMesh) return;
        const m = child as THREE.Mesh;
        m.castShadow = tier === 'exterior' && comp.code !== 'seal_flush_piping';
        m.receiveShadow = true;
        const pickMeta: PickTargetMetadata = {
          kind: 'component',
          assetId: 'P-101',
          componentId: comp.id,
        };
        m.userData.pickTarget = pickMeta;
        meshes.push(m);
        originalMaterials.set(m, m.material);
      });

      targetMap.set(comp.id, {
        component: comp,
        node: obj,
        basePosition: obj.position.clone(),
        meshes,
        originalMaterials,
      });
    });
  }

  private getVariants(baseMat: THREE.Material): MaterialVariants {
    const cached = this.variantCache.get(baseMat);
    if (cached) return cached;

    const std = (baseMat as THREE.MeshStandardMaterial).isMeshStandardMaterial
      ? (baseMat as THREE.MeshStandardMaterial)
      : new THREE.MeshStandardMaterial({ color: 0x88929a });

    const hover = std.clone();
    hover.emissive = new THREE.Color(0x1e88c8);
    hover.emissiveIntensity = 0.32;

    const selected = std.clone();
    selected.emissive = new THREE.Color(0xd99b26);
    selected.emissiveIntensity = 0.46;

    const ghost = std.clone();
    ghost.transparent = true;
    ghost.opacity = 0.22;
    ghost.depthWrite = false;
    ghost.side = THREE.DoubleSide;

    const cutaway = std.clone();
    cutaway.side = THREE.DoubleSide;
    cutaway.clippingPlanes = [this.cutawayPlane];
    cutaway.clipShadows = true;

    const inspection = std.clone();
    inspection.emissive = new THREE.Color(0xc2410c);
    inspection.emissiveIntensity = 0.28;

    const measured = std.clone();
    measured.emissive = new THREE.Color(0x0ea5e9);
    measured.emissiveIntensity = 0.34;

    this.ownedMaterials.push(hover, selected, ghost, cutaway, inspection, measured);
    const pack: MaterialVariants = { base: baseMat, hover, selected, ghost, cutaway, inspection, measured };
    this.variantCache.set(baseMat, pack);
    return pack;
  }

  private updateCutawayPlane(): void {
    // Longitudinal vertical-angled plane through the P-101 shaft centreline (world z = -94.30, y = skidY + 0.72),
    // clipping the front-south half of cutawayShell housings to expose the impeller, seal, shaft & bearings in-situ!
    const shaftWorld = new THREE.Vector3(0, 0.72, 0.01).applyMatrix4(this.installedRoot.matrixWorld);
    const normal = new THREE.Vector3(0, -0.28, -0.96).normalize();
    this.cutawayPlane.setFromNormalAndCoplanarPoint(normal, shaftWorld);
  }

  private onStateChange(state: EquipmentInspectionState): void {
    if (this.store.requiresInternals() && state.internalsLoadState === 'unloaded') {
      void this.ensureInternalsLoaded();
    }
    this.applyVisualState(state);
  }

  private applyVisualState(state: EquipmentInspectionState): void {
    if (!this.exteriorLoaded) return;

    const internalsReady = state.internalsLoadState === 'loaded';
    const isExploded = state.mode === 'exploded';
    const isInternal = state.mode === 'internal';
    const isCutaway = state.mode === 'cutaway';

    this.renderer.localClippingEnabled = isCutaway;
    if (isCutaway) {
      this.installedRoot.updateMatrixWorld(true);
      this.updateCutawayPlane();
    }

    // Installed P-101 ALWAYS remains connected on PS-101.
    // During Exploded View, installed P-101 stays cleanly assembled while replicaRoot presents the explosion.
    for (const entry of this.installedComponents.values()) {
      if (entry.component.tier === 'internal') {
        entry.node.visible = internalsReady && (isInternal || isCutaway);
      } else {
        entry.node.visible = true;
      }

      const isSelected = !isExploded && state.selection.componentId === entry.component.id;
      const isHovered =
        !isExploded && !isSelected && state.selection.hoveredComponentId === entry.component.id;
      const isShell = Boolean(entry.component.visualBinding.cutawayShell);
      const inspRole = this.inspectionRoles.get(entry.component.id) ?? 'none';

      for (const mesh of entry.meshes) {
        const orig = entry.originalMaterials.get(mesh)!;
        mesh.material = this.mapMaterial(orig, (m) => {
          const v = this.getVariants(m);
          if (isSelected) return v.selected;
          if (isHovered) return v.hover;
          if (inspRole === 'measured') return v.measured;
          if (inspRole === 'potential') return v.inspection;
          if (isInternal && internalsReady && isShell) return v.ghost;
          if (isCutaway && internalsReady && isShell) return v.cutaway;
          return v.base;
        });
      }
    }

    // Virtual Inspection Replica: visible ONLY in Exploded View!
    const showReplica = isExploded;
    if (this.replicaRoot.visible !== showReplica) {
      this.replicaRoot.visible = showReplica;
      if (this.replicaStagePlinth) this.replicaStagePlinth.visible = showReplica;
      if (!showReplica) {
        this.displayedExplode = 0;
        this.targetExplode = 0;
        this.applyReplicaExplodePositions(0);
      }
      this.onShadowInvalidate?.();
    }

    if (showReplica) {
      this.targetExplode = state.explodeFactor;
      for (const entry of this.replicaComponents.values()) {
        entry.node.visible = entry.component.tier === 'exterior' || internalsReady;
        const isSelected = state.selection.componentId === entry.component.id;
        const isHovered = !isSelected && state.selection.hoveredComponentId === entry.component.id;
        const inspRole = this.inspectionRoles.get(entry.component.id) ?? 'none';
        for (const mesh of entry.meshes) {
          const orig = entry.originalMaterials.get(mesh)!;
          mesh.material = this.mapMaterial(orig, (m) => {
            const v = this.getVariants(m);
            if (isSelected) return v.selected;
            if (isHovered) return v.hover;
            if (inspRole === 'measured') return v.measured;
            if (inspRole === 'potential') return v.inspection;
            return v.base;
          });
        }
      }
      this.applyReplicaExplodePositions(this.displayedExplode);
    }
  }

  private applyReplicaExplodePositions(factor: number): void {
    for (const entry of this.replicaComponents.values()) {
      const off = computeExplodedOffset(entry.component.visualBinding, factor);
      entry.node.position.set(
        entry.basePosition.x + off.x,
        entry.basePosition.y + off.y,
        entry.basePosition.z + off.z
      );
    }
  }

  private mapMaterial(
    orig: THREE.Material | THREE.Material[],
    fn: (m: THREE.Material) => THREE.Material
  ): THREE.Material | THREE.Material[] {
    return Array.isArray(orig) ? orig.map(fn) : fn(orig);
  }

  private buildReplicaStageBanner(groundY: number): void {
    const g = new THREE.Group();
    g.name = 'P101_ReplicaStageContext';
    g.position.set(this.replicaRoot.position.x, groundY + 0.02, this.replicaRoot.position.z);
    g.visible = false;

    // Subtle virtual inspection boundary mat on gravel so the replica is unmistakably a virtual workspace
    const padGeo = new THREE.PlaneGeometry(8.2, 2.5);
    padGeo.rotateX(-Math.PI / 2);
    const padMat = new THREE.MeshBasicMaterial({
      color: 0x0d2233,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    const pad = new THREE.Mesh(padGeo, padMat);
    pad.position.set(0.2, 0.01, 0);
    g.add(pad);

    const borderGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(8.2, 0.02, 2.5));
    const borderMat = new THREE.LineBasicMaterial({ color: 0x38bdf8 });
    const border = new THREE.LineSegments(borderGeo, borderMat);
    border.position.set(0.2, 0.02, 0);
    g.add(border);

    // Floating label banner above the virtual inspection replica
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 160;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = 'rgba(11, 22, 34, 0.92)';
    ctx.fillRect(0, 0, 1024, 160);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 6;
    ctx.strokeRect(4, 4, 1016, 152);
    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 34px system-ui, sans-serif';
    ctx.fillText('P-101 · VIRTUAL INSPECTION REPLICA (EXPLODED VIEW)', 32, 66);
    ctx.fillStyle = '#dbe7f0';
    ctx.font = '26px system-ui, sans-serif';
    ctx.fillText(
      'Educational visualization only — Installed P-101 remains connected on PS-101 behind',
      32,
      118
    );

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const bannerGeo = new THREE.PlaneGeometry(3.2, 0.5);
    const bannerMat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const banner = new THREE.Mesh(bannerGeo, bannerMat);
    banner.position.set(0.2, 2.85, 0);
    g.add(banner);

    this.ownedGeometries.push(padGeo, borderGeo, bannerGeo);
    this.ownedMaterials.push(padMat, borderMat, bannerMat);
    this.ownedTextures.push(tex);
    this.replicaStagePlinth = g;
    this.group.add(g);
  }

  private runRuntimeValidation(includeInternals: boolean): void {
    const exteriorNodeNames = [...this.installedComponents.values()]
      .filter((e) => e.component.tier === 'exterior')
      .map((e) => e.component.visualBinding.glbNodeName);
    const internalNodeNames = includeInternals
      ? [...this.installedComponents.values()]
          .filter((e) => e.component.tier === 'internal')
          .map((e) => e.component.visualBinding.glbNodeName)
      : this.catalog
          .getComponentsForAsset('P-101')
          .filter((c) => c.tier === 'internal')
          .map((c) => c.visualBinding.glbNodeName);
    const anchorIds = [...this.installedAnchors.keys()];

    this.validationIssues = validateCatalogManifest(this.catalog, {
      assetId: 'P-101',
      exteriorNodeNames,
      internalNodeNames,
      anchorIds,
    });
    if (this.validationIssues.length > 0) {
      console.warn('[P-101 DigitalTwin] Manifest validation issues:', this.validationIssues);
    }
  }
}
