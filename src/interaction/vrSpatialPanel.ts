/**
 * Native Three.js CanvasTexture Spatial Inspection Panel for Meta Quest WebXR
 * (also usable in 3D space when desired, without relying on HTML DOM in VR).
 *
 * Supports:
 * - Equipment & selected component / sensor inspection details.
 * - Component cycling (Prev / Next / Clear).
 * - Mode switching (Assembled / Internal / Cutaway / Exploded).
 * - Exploded View factor quick presets (0% / 35% / 70% / 100%).
 * - Sensor Locations toggle.
 * - Comfortable relocation to P-101, Reset Inspection, and Close Panel.
 */

import * as THREE from 'three';
import type { EquipmentInspectionState, InspectionMode } from '../domain/twin';
import type { IAssetCatalogProvider } from '../providers/contracts';
import type { TwinStore } from '../services/twinStore';
import type { PickTargetMetadata } from './interactiveAssetRig';

interface PanelButtonRect {
  readonly id: string;
  readonly label: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly active?: (s: EquipmentInspectionState) => boolean;
  readonly onTrigger: () => void;
}

export interface VrSpatialPanelOptions {
  readonly scene: THREE.Scene;
  readonly renderer: THREE.WebGLRenderer;
  readonly catalog: IAssetCatalogProvider;
  readonly store: TwinStore;
  readonly defaultPosition: THREE.Vector3;
  readonly defaultLookAt: THREE.Vector3;
  readonly onGoToP101: () => void;
  readonly groundAt: (x: number, z: number) => number;
}

const W = 1024;
const H = 768;

export class VrSpatialPanel {
  public readonly group = new THREE.Group();
  public readonly panelMesh: THREE.Mesh;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly catalog: IAssetCatalogProvider;
  private readonly store: TwinStore;
  private readonly onGoToP101: () => void;
  private readonly groundAt: (x: number, z: number) => number;

  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly texture: THREE.CanvasTexture;
  private readonly buttons: PanelButtonRect[];
  private hoveredButtonId: string | null = null;
  private unsubscribeStore: (() => void) | null = null;

  constructor(options: VrSpatialPanelOptions) {
    this.renderer = options.renderer;
    this.catalog = options.catalog;
    this.store = options.store;
    this.onGoToP101 = options.onGoToP101;
    this.groundAt = options.groundAt;

    this.group.name = 'P101_VrSpatialPanel';
    this.group.position.copy(options.defaultPosition);
    this.group.lookAt(options.defaultLookAt.x, options.defaultPosition.y, options.defaultLookAt.z);
    this.group.visible = false;

    this.canvas = document.createElement('canvas');
    this.canvas.width = W;
    this.canvas.height = H;
    this.ctx = this.canvas.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;

    const frameMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1.30, 0.98, 0.025),
      new THREE.MeshStandardMaterial({ color: 0x18222d, roughness: 0.55, metalness: 0.4 })
    );
    frameMesh.position.z = -0.016;
    this.group.add(frameMesh);

    const mat = new THREE.MeshBasicMaterial({
      map: this.texture,
      transparent: true,
      toneMapped: false,
    });
    this.panelMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.26, 0.945), mat);
    const meta: PickTargetMetadata = { kind: 'ui-panel', assetId: 'P-101' };
    this.panelMesh.userData.pickTarget = meta;
    this.group.add(this.panelMesh);

    options.scene.add(this.group);

    this.buttons = this.buildButtons();
    this.unsubscribeStore = this.store.subscribe(() => {
      this.syncVisibility();
      if (this.group.visible) this.redraw();
    });
    this.redraw();
  }

  public syncVisibility(): void {
    const state = this.store.getState();
    const shouldShow = this.renderer.xr.isPresenting && state.workspaceOpen;
    if (shouldShow && !this.group.visible) {
      this.placeComfortablyNearViewer();
    }
    this.group.visible = shouldShow;
    if (shouldShow) this.redraw();
  }

  /** Places the spatial panel ~1.45 m forward-left of the VR viewer at eye-chest height (never head-locked). */
  public placeComfortablyNearViewer(): void {
    if (!this.renderer.xr.isPresenting) return;
    const xrCam = this.renderer.xr.getCamera();
    const eyePos = xrCam.getWorldPosition(new THREE.Vector3());
    const fwd = xrCam.getWorldDirection(new THREE.Vector3()).setY(0);
    if (fwd.lengthSq() < 1e-4) fwd.set(0, 0, -1);
    fwd.normalize();
    const side = new THREE.Vector3(-fwd.z, 0, fwd.x); // left of gaze so center pump view stays clear!
    const pos = eyePos.clone().addScaledVector(fwd, 1.45).addScaledVector(side, -0.35);
    const floorY = this.groundAt(pos.x, pos.z);
    pos.y = Math.max(floorY + 1.32, eyePos.y - 0.14);
    this.group.position.copy(pos);
    this.group.lookAt(eyePos.x, pos.y, eyePos.z);
  }

  public handleHoverUv(uv: THREE.Vector2 | null): void {
    if (!uv || !this.group.visible) {
      if (this.hoveredButtonId !== null) {
        this.hoveredButtonId = null;
        this.redraw();
      }
      return;
    }
    const hit = this.hitButton(uv);
    const nextId = hit?.id ?? null;
    if (nextId !== this.hoveredButtonId) {
      this.hoveredButtonId = nextId;
      this.redraw();
    }
  }

  public handleClickUv(uv: THREE.Vector2): boolean {
    if (!this.group.visible) return false;
    const hit = this.hitButton(uv);
    if (!hit) return false;
    hit.onTrigger();
    this.redraw();
    return true;
  }

  public dispose(): void {
    this.unsubscribeStore?.();
    this.group.removeFromParent();
    this.texture.dispose();
    (this.panelMesh.geometry as THREE.BufferGeometry).dispose();
    (this.panelMesh.material as THREE.Material).dispose();
  }

  // ------------------------------------------------------------------ private helpers

  private hitButton(uv: THREE.Vector2): PanelButtonRect | undefined {
    const px = uv.x * W;
    const py = (1 - uv.y) * H;
    return this.buttons.find(
      (b) => px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h
    );
  }

  private cycleComponent(delta: number): void {
    const comps = this.catalog.getComponentsForAsset('P-101');
    if (comps.length === 0) return;
    const curId = this.store.getState().selection.componentId;
    const idx = comps.findIndex((c) => c.id === curId);
    const nextIdx = idx < 0 ? 0 : (idx + delta + comps.length) % comps.length;
    this.store.selectComponent(comps[nextIdx].id);
  }

  private buildButtons(): PanelButtonRect[] {
    const modeBtn = (
      id: string,
      label: string,
      mode: InspectionMode,
      x: number
    ): PanelButtonRect => ({
      id,
      label,
      x,
      y: 112,
      w: 228,
      h: 58,
      active: (s) =>
        s.mode === mode || (mode === 'assembled' && s.mode === 'component'),
      onTrigger: () => this.store.setMode(mode),
    });

    const expBtn = (label: string, factor: number, x: number): PanelButtonRect => ({
      id: `exp_${factor}`,
      label,
      x,
      y: 184,
      w: 138,
      h: 50,
      active: (s) =>
        factor === 0
          ? s.mode !== 'exploded'
          : s.mode === 'exploded' && Math.abs(s.explodeFactor - factor) < 0.12,
      onTrigger: () => this.store.setExplodeFactor(factor),
    });

    return [
      {
        id: 'go_p101',
        label: 'Locate P-101',
        x: 640,
        y: 22,
        w: 190,
        h: 54,
        onTrigger: () => {
          this.onGoToP101();
          this.placeComfortablyNearViewer();
        },
      },
      {
        id: 'close',
        label: '✕ Close',
        x: 846,
        y: 22,
        w: 150,
        h: 54,
        onTrigger: () => this.store.closeInspection(),
      },
      modeBtn('m_assembled', 'Assembled', 'assembled', 28),
      modeBtn('m_internal', 'Internals', 'internal', 274),
      modeBtn('m_cutaway', 'Cutaway', 'cutaway', 520),
      modeBtn('m_exploded', 'Exploded', 'exploded', 766),
      expBtn('Explode 0%', 0, 28),
      expBtn('35%', 0.35, 178),
      expBtn('70%', 0.7, 328),
      expBtn('100%', 1.0, 478),
      {
        id: 'sensors',
        label: 'Sensor Anchors (5)',
        x: 636,
        y: 184,
        w: 358,
        h: 50,
        active: (s) => s.showSensorLocations,
        onTrigger: () => this.store.toggleSensorLocations(),
      },
      {
        id: 'prev_part',
        label: '◀ Prev Component',
        x: 28,
        y: 690,
        w: 250,
        h: 56,
        onTrigger: () => this.cycleComponent(-1),
      },
      {
        id: 'next_part',
        label: 'Next Component ▶',
        x: 294,
        y: 690,
        w: 250,
        h: 56,
        onTrigger: () => this.cycleComponent(1),
      },
      {
        id: 'asset_overview',
        label: 'Asset Overview',
        x: 560,
        y: 690,
        w: 210,
        h: 56,
        active: (s) => !s.selection.componentId && !s.selection.sensorId,
        onTrigger: () => this.store.selectAsset('P-101'),
      },
      {
        id: 'reset',
        label: 'Reset View',
        x: 786,
        y: 690,
        w: 208,
        h: 56,
        onTrigger: () => this.store.resetInspection(),
      },
    ];
  }

  private redraw(): void {
    const ctx = this.ctx;
    const state = this.store.getState();
    const asset = this.catalog.getAssetById('P-101');
    const comp = this.store.getSelectedComponent();
    const sensor = this.store.getSelectedSensor();

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(9, 17, 27, 0.96)';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, W - 6, H - 6);

    // Header
    ctx.fillStyle = '#0f6b4c';
    ctx.fillRect(28, 22, 16, 66);
    ctx.fillStyle = '#d9a441';
    ctx.font = 'bold 22px ui-monospace, Menlo, monospace';
    ctx.fillText('P-101 / TAG P-101A · GC-1 / PS-101 · MECHANICAL TWIN', 58, 46);
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 31px system-ui, sans-serif';
    ctx.fillText(asset?.name ?? 'Crude Oil Transfer Centrifugal Pump', 58, 82);

    // Buttons
    for (const b of this.buttons) {
      const isAct = Boolean(b.active?.(state));
      const isHov = this.hoveredButtonId === b.id;
      ctx.fillStyle = isAct ? '#0f6b4c' : isHov ? '#1e3a5f' : '#162435';
      ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.strokeStyle = isHov ? '#7dd3fc' : isAct ? '#34d399' : '#334155';
      ctx.lineWidth = isHov ? 4 : 2;
      ctx.strokeRect(b.x, b.y, b.w, b.h);
      ctx.fillStyle = '#f1f5f9';
      ctx.font = 'bold 22px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(b.label, b.x + b.w / 2, b.y + b.h / 2 + 8);
    }
    ctx.textAlign = 'left';

    // Content card (y = 252 .. 672)
    ctx.fillStyle = 'rgba(17, 29, 44, 0.92)';
    ctx.fillRect(28, 252, W - 56, 420);
    ctx.strokeStyle = '#293b50';
    ctx.lineWidth = 2;
    ctx.strokeRect(28, 252, W - 56, 420);

    if (sensor) {
      ctx.fillStyle = '#38bdf8';
      ctx.font = 'bold 24px ui-monospace, Menlo, monospace';
      ctx.fillText(
        `SENSOR ANCHOR · ${sensor.id} · UNIT: ${sensor.unit} · ANCHOR: ${sensor.location.anchorId}`,
        50,
        294
      );
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 32px system-ui, sans-serif';
      ctx.fillText(sensor.label, 50, 338);

      ctx.fillStyle = '#cbd5e1';
      ctx.font = '24px system-ui, sans-serif';
      const yEnd = this.wrapText(ctx, `Purpose: ${sensor.measurementPurpose}`, 50, 382, 920, 32);
      this.wrapText(ctx, `Mounting: ${sensor.location.mountingDescription}`, 50, yEnd + 16, 920, 32);

      // Phase 4 notice pill
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(50, 588, 924, 58);
      ctx.strokeStyle = '#38bdf8';
      ctx.strokeRect(50, 588, 924, 58);
      ctx.fillStyle = '#7dd3fc';
      ctx.font = 'bold 25px system-ui, sans-serif';
      ctx.fillText(
        `${sensor.phaseStatusNote}  ·  Illustrative prototype sensor placement (no live readings)`,
        72,
        625
      );
    } else if (comp) {
      ctx.fillStyle = '#fbbf24';
      ctx.font = 'bold 23px ui-monospace, Menlo, monospace';
      ctx.fillText(
        `SELECTED COMPONENT · ${comp.id} · TIER: ${comp.tier.toUpperCase()}`,
        50,
        294
      );
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 32px system-ui, sans-serif';
      ctx.fillText(comp.name, 50, 338);

      ctx.fillStyle = '#dbeafe';
      ctx.font = '23px system-ui, sans-serif';
      let y = this.wrapText(ctx, `Function: ${comp.mechanicalPurpose}`, 50, 380, 920, 30);
      ctx.fillStyle = '#cbd5e1';
      y = this.wrapText(ctx, comp.functionalDescription, 50, y + 10, 920, 29);

      ctx.fillStyle = '#d9a441';
      ctx.font = 'bold 22px system-ui, sans-serif';
      ctx.fillText('Pre-Job Mechanical Inspection Considerations:', 50, Math.min(y + 22, 540));
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '21px system-ui, sans-serif';
      let cy = Math.min(y + 52, 570);
      for (const item of comp.inspectionConsiderations.slice(0, 2)) {
        cy = this.wrapText(ctx, `• ${item}`, 54, cy, 910, 27) + 4;
      }
    } else if (asset) {
      ctx.fillStyle = '#94a3b8';
      ctx.font = 'bold 22px ui-monospace, Menlo, monospace';
      ctx.fillText(
        `ILLUSTRATIVE TECHNICAL SPECIFICATIONS  ·  INTERNALS: ${state.internalsLoadState.toUpperCase()}`,
        50,
        294
      );
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '23px system-ui, sans-serif';
      const yEnd = this.wrapText(ctx, asset.technicalDescription, 50, 336, 920, 30);

      let sy = yEnd + 22;
      const specs = asset.specifications.slice(0, 6);
      specs.forEach((sp, idx) => {
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        const sx = 50 + col * 470;
        const rY = sy + row * 68;
        ctx.fillStyle = '#94a3b8';
        ctx.font = '20px system-ui, sans-serif';
        ctx.fillText(sp.label, sx, rY);
        ctx.fillStyle = '#f8fafc';
        ctx.font = 'bold 23px system-ui, sans-serif';
        ctx.fillText(sp.value, sx, rY + 28);
      });

      ctx.fillStyle = '#7dd3fc';
      ctx.font = '21px system-ui, sans-serif';
      ctx.fillText(
        'Tip: Aim controller ray & pull Trigger on any pump component or sensor marker (Right A toggles panel).',
        50,
        650
      );
    }

    this.texture.needsUpdate = true;
  }

  private wrapText(
    ctx: CanvasRenderingContext2D,
    text: string,
    x: number,
    y: number,
    maxWidth: number,
    lineHeight: number
  ): number {
    const words = text.split(' ');
    let line = '';
    let curY = y;
    for (const w of words) {
      const test = line ? `${line} ${w}` : w;
      if (ctx.measureText(test).width > maxWidth && line) {
        ctx.fillText(line, x, curY);
        line = w;
        curY += lineHeight;
      } else {
        line = test;
      }
    }
    if (line) ctx.fillText(line, x, curY);
    return curY + lineHeight;
  }
}
