/**
 * Spatial 3D markers for P-101:
 * 1. Equipment overhead locator badge (`P-101 · Crude Transfer Pump`).
 * 2. Five spatial sensor anchor markers + leader lines (`TT-101A-BDE`, `VT-101A-BDE`,
 *    `PT-101A-SUC`, `PT-101A-DIS`, `FT-101A-DIS`) showing the simulated value, unit, data
 *    availability and trend. Neutral styling: availability describes the data, never the
 *    equipment condition. Badge textures are redrawn only when their content changes and at most
 *    every TELEMETRY_UI_REFRESH.markerBadgeMinIntervalMs.
 * 3. Floating 3D component name tag above the currently hovered or selected part.
 */

import * as THREE from 'three';
import type { SensorDefinition } from '../domain/telemetry';
import type { EquipmentInspectionState } from '../domain/twin';
import type { IAssetCatalogProvider } from '../providers/contracts';
import { TELEMETRY_UI_REFRESH } from '../services/telemetryConfig';
import type { TelemetryService } from '../services/telemetryService';
import type { TwinStore } from '../services/twinStore';
import { AVAILABILITY_STYLE, describeReading, type ReadingDisplay } from '../ui/telemetryFormat';
import type { InteractiveAssetRig, PickTargetMetadata } from './interactiveAssetRig';

interface SensorVisualNode {
  readonly sensor: SensorDefinition;
  readonly root: THREE.Group;
  readonly mountSphere: THREE.Mesh;
  readonly stemLine: THREE.Line;
  readonly stemPositions: Float32Array;
  readonly badgeMesh: THREE.Mesh;
  readonly badgeCanvas: HTMLCanvasElement;
  readonly badgeTexture: THREE.CanvasTexture;
  lastStateKey: string;
  reading: ReadingDisplay | null;
}

export interface SpatialMarkersOptions {
  readonly scene: THREE.Scene;
  readonly catalog: IAssetCatalogProvider;
  readonly store: TwinStore;
  readonly rig: InteractiveAssetRig;
  readonly p101WorldPos: THREE.Vector3;
  readonly telemetry?: TelemetryService | null;
}

export class SpatialMarkers {
  public readonly group = new THREE.Group();

  private readonly catalog: IAssetCatalogProvider;
  private readonly store: TwinStore;
  private readonly rig: InteractiveAssetRig;
  private readonly telemetry: TelemetryService | null;
  private readonly unsubTelemetry: () => void;
  private telemetryDirty = true;
  private lastTelemetryRefreshMs = Number.NEGATIVE_INFINITY;
  /** Number of badge texture uploads (diagnostics: verifies textures are not redrawn every frame). */
  public badgeRedraws = 0;

  private readonly locatorMesh: THREE.Mesh;
  private readonly componentLabelMesh: THREE.Mesh;
  private readonly componentLabelCanvas: HTMLCanvasElement;
  private readonly componentLabelTex: THREE.CanvasTexture;
  private lastComponentLabelText = '';

  private readonly sensorNodes: SensorVisualNode[] = [];
  private readonly sphereGeo = new THREE.SphereGeometry(0.032, 12, 8);
  private readonly mountMatNormal = new THREE.MeshBasicMaterial({ color: 0x38bdf8, toneMapped: false });
  private readonly mountMatHover = new THREE.MeshBasicMaterial({ color: 0x7dd3fc, toneMapped: false });
  private readonly mountMatSelected = new THREE.MeshBasicMaterial({ color: 0xf59e0b, toneMapped: false });
  private readonly stemMat = new THREE.LineBasicMaterial({ color: 0x93c5fd, transparent: true, opacity: 0.9 });

  constructor(options: SpatialMarkersOptions) {
    this.catalog = options.catalog;
    this.store = options.store;
    this.rig = options.rig;
    this.telemetry = options.telemetry ?? null;
    this.unsubTelemetry = this.telemetry
      ? this.telemetry.subscribe(() => {
          this.telemetryDirty = true;
        })
      : () => {};

    this.group.name = 'P101_SpatialMarkers';
    options.scene.add(this.group);

    // 1. Contextual equipment locator badge above PS-101 / P-101
    this.locatorMesh = this.createLocatorBadge(options.p101WorldPos);
    this.group.add(this.locatorMesh);

    // 2. Floating component callout label (hover / selected)
    this.componentLabelCanvas = document.createElement('canvas');
    this.componentLabelCanvas.width = 640;
    this.componentLabelCanvas.height = 112;
    this.componentLabelTex = new THREE.CanvasTexture(this.componentLabelCanvas);
    this.componentLabelTex.colorSpace = THREE.SRGBColorSpace;
    const lblMat = new THREE.MeshBasicMaterial({
      map: this.componentLabelTex,
      transparent: true,
      depthTest: false,
      toneMapped: false,
    });
    this.componentLabelMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.165), lblMat);
    this.componentLabelMesh.renderOrder = 920;
    this.componentLabelMesh.visible = false;
    this.group.add(this.componentLabelMesh);

    // 3. Five spatial sensor markers
    for (const sensor of this.catalog.getSensorsForAsset('P-101')) {
      const node = this.createSensorNode(sensor);
      this.sensorNodes.push(node);
      this.group.add(node.root);
    }
  }

  public getPickableObjects(): THREE.Object3D[] {
    const out: THREE.Object3D[] = [];
    if (this.locatorMesh.visible) out.push(this.locatorMesh);
    const state = this.store.getState();
    if (state.showSensorLocations) {
      for (const s of this.sensorNodes) {
        if (s.root.visible) {
          out.push(s.badgeMesh, s.mountSphere);
        }
      }
    }
    return out;
  }

  public update(viewerWorldPos: THREE.Vector3): void {
    const state = this.store.getState();

    // Equipment locator badge: faces viewer horizontally, gently scales at long range so it stays readable
    const distToPump = viewerWorldPos.distanceTo(this.locatorMesh.position);
    this.locatorMesh.visible = state.mode !== 'exploded' && distToPump > 2.4;
    if (this.locatorMesh.visible) {
      this.faceHorizontally(this.locatorMesh, viewerWorldPos);
      const scale = THREE.MathUtils.clamp(distToPump * 0.055, 0.72, 2.3);
      this.locatorMesh.scale.setScalar(scale);
    }

    // Sensor markers
    this.updateSensorMarkers(state, viewerWorldPos);

    // Floating hovered/selected component name label
    this.updateComponentLabel(state, viewerWorldPos);
  }

  public dispose(): void {
    this.unsubTelemetry();
    this.group.removeFromParent();
    this.sphereGeo.dispose();
    this.mountMatNormal.dispose();
    this.mountMatHover.dispose();
    this.mountMatSelected.dispose();
    this.stemMat.dispose();
    this.componentLabelTex.dispose();
    (this.componentLabelMesh.geometry as THREE.BufferGeometry).dispose();
    (this.componentLabelMesh.material as THREE.Material).dispose();
    (this.locatorMesh.geometry as THREE.BufferGeometry).dispose();
    const locMat = this.locatorMesh.material as THREE.MeshBasicMaterial;
    locMat.map?.dispose();
    locMat.dispose();
    for (const n of this.sensorNodes) {
      n.badgeTexture.dispose();
      (n.badgeMesh.geometry as THREE.BufferGeometry).dispose();
      (n.badgeMesh.material as THREE.Material).dispose();
      n.stemLine.geometry.dispose();
    }
  }

  // ------------------------------------------------------------------ private helpers

  private createLocatorBadge(p101Pos: THREE.Vector3): THREE.Mesh {
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 176;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = 'rgba(10, 20, 32, 0.92)';
    ctx.fillRect(0, 0, 640, 148);
    ctx.strokeStyle = '#d9a441';
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, 634, 142);

    // Downward pointer chevron
    ctx.fillStyle = '#d9a441';
    ctx.beginPath();
    ctx.moveTo(298, 148);
    ctx.lineTo(342, 148);
    ctx.lineTo(320, 174);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#d9a441';
    ctx.font = 'bold 28px system-ui, sans-serif';
    ctx.fillText('DIGITAL TWIN · GC-1 / PS-101', 26, 46);
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 40px system-ui, sans-serif';
    ctx.fillText('P-101  Crude Transfer Pump', 26, 96);
    ctx.fillStyle = '#94a3b8';
    ctx.font = '24px system-ui, sans-serif';
    ctx.fillText('Click or Trigger to open Mechanical Inspection', 26, 130);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.75, 0.48), mat);
    mesh.position.set(p101Pos.x + 0.1, p101Pos.y + 2.65, p101Pos.z);
    const meta: PickTargetMetadata = { kind: 'locator', assetId: 'P-101' };
    mesh.userData.pickTarget = meta;
    return mesh;
  }

  private createSensorNode(sensor: SensorDefinition): SensorVisualNode {
    const root = new THREE.Group();
    root.name = `Marker_${sensor.id}`;
    root.visible = false;

    const pickMeta: PickTargetMetadata = {
      kind: 'sensor',
      assetId: sensor.assetId,
      sensorId: sensor.id,
      componentId: sensor.componentId,
    };

    const mountSphere = new THREE.Mesh(this.sphereGeo, this.mountMatNormal);
    mountSphere.userData.pickTarget = pickMeta;
    root.add(mountSphere);

    const stemPositions = new Float32Array(6);
    const stemGeo = new THREE.BufferGeometry();
    stemGeo.setAttribute('position', new THREE.BufferAttribute(stemPositions, 3));
    const stemLine = new THREE.Line(stemGeo, this.stemMat);
    root.add(stemLine);

    const badgeCanvas = document.createElement('canvas');
    badgeCanvas.width = 448;
    badgeCanvas.height = 144;
    const badgeTexture = new THREE.CanvasTexture(badgeCanvas);
    badgeTexture.colorSpace = THREE.SRGBColorSpace;

    const badgeMat = new THREE.MeshBasicMaterial({
      map: badgeTexture,
      transparent: true,
      side: THREE.DoubleSide,
      depthTest: false,
      toneMapped: false,
    });
    const badgeMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.148), badgeMat);
    badgeMesh.renderOrder = 910;
    badgeMesh.userData.pickTarget = pickMeta;
    root.add(badgeMesh);

    const node: SensorVisualNode = {
      sensor,
      root,
      mountSphere,
      stemLine,
      stemPositions,
      badgeMesh,
      badgeCanvas,
      badgeTexture,
      lastStateKey: '',
      reading: null,
    };
    this.drawSensorBadge(node, false, false);
    return node;
  }

  private drawSensorBadge(node: SensorVisualNode, isSelected: boolean, isHovered: boolean): void {
    const r = node.reading;
    const key = `${isSelected ? 'S' : ''}:${isHovered ? 'H' : ''}:${r ? `${r.primary}|${r.availability}|${r.trend}|${isSelected ? r.detail : ''}` : '-'}`;
    if (node.lastStateKey === key) return;
    node.lastStateKey = key;
    this.badgeRedraws++;

    const W = 448;
    const H = 144;
    const ctx = node.badgeCanvas.getContext('2d')!;
    const avail = r ? AVAILABILITY_STYLE[r.availability] : null;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = isSelected ? 'rgba(28, 22, 10, 0.95)' : 'rgba(11, 20, 32, 0.93)';
    ctx.fillRect(0, 0, W, H);

    ctx.strokeStyle = isSelected ? '#f59e0b' : isHovered ? '#7dd3fc' : (avail?.color ?? '#38bdf8');
    ctx.lineWidth = isSelected ? 7 : 5;
    ctx.setLineDash(!isSelected && avail?.dashed ? [14, 9] : []);
    ctx.strokeRect(3, 3, W - 6, H - 6);
    ctx.setLineDash([]);

    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = isSelected ? '#f59e0b' : '#7dd3fc';
    ctx.font = 'bold 22px ui-monospace, Menlo, monospace';
    ctx.fillText(`${node.sensor.shortLabel} · ${node.sensor.id}`, 18, 36);

    if (!r) {
      ctx.fillStyle = '#f1f5f9';
      ctx.font = 'bold 26px system-ui, sans-serif';
      ctx.fillText(node.sensor.typeLabel, 18, 82);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '20px system-ui, sans-serif';
      ctx.fillText(`Unit ${node.sensor.unit} · illustrative placement`, 18, 120);
    } else {
      const available = r.availability === 'available';
      ctx.fillStyle = available ? '#f8fafc' : '#8a96a3';
      ctx.font = 'bold 44px ui-monospace, Menlo, monospace';
      ctx.fillText(r.primary, 18, 88);
      const vw = ctx.measureText(r.primary).width;
      ctx.fillStyle = '#94a3b8';
      ctx.font = '22px system-ui, sans-serif';
      ctx.fillText(node.sensor.unit, 18 + vw + 10, 88);
      ctx.font = 'bold 24px system-ui, sans-serif';
      ctx.fillStyle = '#cbd5e1';
      ctx.textAlign = 'right';
      ctx.fillText(r.trendText, W - 18, 88);
      ctx.textAlign = 'left';

      ctx.font = 'bold 19px ui-monospace, Menlo, monospace';
      ctx.fillStyle = avail!.color;
      const stateText = `${avail!.glyph} ${r.stateLabel}`;
      ctx.fillText(stateText, 18, 124);
      ctx.fillStyle = '#e8d3a3';
      ctx.textAlign = 'right';
      ctx.fillText('SIMULATED', W - 18, 124);
      ctx.textAlign = 'left';
    }

    node.badgeTexture.needsUpdate = true;
  }

  /** Refresh cached display text from telemetry; throttled and only when telemetry changed. */
  private refreshTelemetryText(): void {
    if (!this.telemetry || !this.telemetryDirty) return;
    const now = performance.now();
    if (now - this.lastTelemetryRefreshMs < TELEMETRY_UI_REFRESH.markerBadgeMinIntervalMs) return;
    this.lastTelemetryRefreshMs = now;
    this.telemetryDirty = false;
    for (const n of this.sensorNodes) n.reading = describeReading(n.sensor, this.telemetry.getSnapshot(n.sensor.id));
  }

  private updateSensorMarkers(state: EquipmentInspectionState, viewerPos: THREE.Vector3): void {
    const visible = state.showSensorLocations;
    if (!visible) {
      for (const n of this.sensorNodes) n.root.visible = false;
      return;
    }

    this.refreshTelemetryText();
    const poses = new Map(this.rig.getSensorWorldPoses().map((p) => [p.sensorId, p]));
    for (const n of this.sensorNodes) {
      const pose = poses.get(n.sensor.id);
      if (!pose) {
        n.root.visible = false;
        continue;
      }
      n.root.visible = true;
      n.mountSphere.position.copy(pose.mountWorldPos);
      n.badgeMesh.position.copy(pose.markerWorldPos);
      this.faceHorizontally(n.badgeMesh, viewerPos);

      n.stemPositions[0] = pose.mountWorldPos.x;
      n.stemPositions[1] = pose.mountWorldPos.y;
      n.stemPositions[2] = pose.mountWorldPos.z;
      n.stemPositions[3] = pose.markerWorldPos.x;
      n.stemPositions[4] = pose.markerWorldPos.y - 0.06;
      n.stemPositions[5] = pose.markerWorldPos.z;
      n.stemLine.geometry.attributes.position.needsUpdate = true;
      n.stemLine.geometry.computeBoundingSphere();

      const isSelected = state.selection.sensorId === n.sensor.id;
      const isHovered = !isSelected && state.selection.hoveredSensorId === n.sensor.id;
      n.mountSphere.material = isSelected
        ? this.mountMatSelected
        : isHovered
          ? this.mountMatHover
          : this.mountMatNormal;
      this.drawSensorBadge(n, isSelected, isHovered);
    }
  }

  private updateComponentLabel(state: EquipmentInspectionState, viewerPos: THREE.Vector3): void {
    const targetCompId = state.selection.hoveredComponentId ?? state.selection.componentId;
    if (!targetCompId) {
      this.componentLabelMesh.visible = false;
      return;
    }
    const comp = this.catalog.getComponentById(targetCompId);
    const center = this.rig.getComponentWorldCenter(targetCompId);
    if (!comp || !center) {
      this.componentLabelMesh.visible = false;
      return;
    }

    const isSelected = state.selection.componentId === comp.id;
    const textKey = `${comp.id}:${isSelected ? 'S' : 'H'}`;
    if (this.lastComponentLabelText !== textKey) {
      this.lastComponentLabelText = textKey;
      const ctx = this.componentLabelCanvas.getContext('2d')!;
      ctx.clearRect(0, 0, 640, 112);
      ctx.fillStyle = 'rgba(10, 18, 28, 0.92)';
      ctx.fillRect(0, 0, 640, 112);
      ctx.strokeStyle = isSelected ? '#f59e0b' : '#38bdf8';
      ctx.lineWidth = 5;
      ctx.strokeRect(3, 3, 634, 106);

      ctx.fillStyle = isSelected ? '#fbbf24' : '#7dd3fc';
      ctx.font = 'bold 22px ui-monospace, Menlo, monospace';
      ctx.fillText(`${comp.id} · ${comp.tier.toUpperCase()}`, 18, 38);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 30px system-ui, sans-serif';
      ctx.fillText(comp.name, 18, 82);
      this.componentLabelTex.needsUpdate = true;
    }

    this.componentLabelMesh.visible = true;
    this.componentLabelMesh.position.set(center.x, center.y + 0.44, center.z);
    this.faceHorizontally(this.componentLabelMesh, viewerPos);
  }

  private faceHorizontally(obj: THREE.Object3D, viewerPos: THREE.Vector3): void {
    const dx = viewerPos.x - obj.position.x;
    const dz = viewerPos.z - obj.position.z;
    obj.rotation.set(0, Math.atan2(dx, dz), 0);
  }
}
