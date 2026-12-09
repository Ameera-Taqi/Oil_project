/**
 * Native Three.js CanvasTexture Spatial Inspection Panel for Meta Quest WebXR
 * (also usable in 3D space when desired, without relying on HTML DOM in VR).
 *
 * Pages:
 * - Inspection: equipment & selected component / sensor details (with the sensor's simulated
 *   reading), mode switching, exploded presets, sensor locations, component cycling.
 * - Telemetry: five sensor rows (value, unit, availability, trend), one compact history chart for the
 *   selected sensor, chart window, simulated clock and demonstration-only simulation controls.
 *
 * Texture policy: the canvas is redrawn only when its content changes (store change, hover change,
 * or telemetry change while visible) and telemetry-driven redraws are limited to
 * TELEMETRY_UI_REFRESH.vrPanelMinIntervalMs. Nothing is redrawn from the render loop.
 */

import * as THREE from 'three';
import type { Alert } from '../domain/alerts';
import type { EquipmentInspectionState, InspectionMode } from '../domain/twin';
import type { IAssetCatalogProvider, ISimulationControlPort } from '../providers/contracts';
import type { ConditionMonitoringEngine } from '../services/conditionMonitoringEngine';
import { TELEMETRY_UI_REFRESH } from '../services/telemetryConfig';
import type { TelemetryService } from '../services/telemetryService';
import type { TwinStore } from '../services/twinStore';
import { ILLUSTRATIVE_LIMITS_NOTICE, RULE_BASED_INDICATION_NOTICE, SEVERITY_STYLE, alertStateBadge, severityBadgeText } from '../ui/conditionFormat';
import { alertMarkersFor, thresholdLinesFor } from '../ui/monitoringChartSupport';
import { drawTelemetryChart } from '../ui/telemetryChartRenderer';
import {
  AVAILABILITY_STYLE,
  SIMULATED_TELEMETRY_NOTICE,
  SIMULATION_CONTROLS_TITLE,
  describeReading,
  formatClock,
  formatWindow,
} from '../ui/telemetryFormat';
import type { PickTargetMetadata } from './interactiveAssetRig';
import type { AssessmentService } from '../services/assessmentService';
import type { AssessmentStorageStatus } from '../domain/assessment';
import type { StartAlertAssessment } from '../ui/assessmentPresentation';
import { VIRTUAL_PRELIMINARY_ASSESSMENT_NOTICE } from '../config/assessment/disclaimers';
import { VrAssessmentPages, type VrAssessmentPage } from './vrAssessmentPages';
import { PRE_JOB_PREPARATION_NOTICE } from '../domain/preJobPlan';
import type { PreJobPlanningService } from '../services/preJobPlanningService';
import type { PlanningStorageStatus } from '../ui/planningWorkspace';
import { VrPlanningPages, type VrPlanningPage } from './vrPlanningPages';

type PanelPage = 'inspection' | 'telemetry' | 'alerts' | 'alert_detail' | VrAssessmentPage | VrPlanningPage;

interface PanelButtonRect {
  readonly id: string;
  readonly label: string | (() => string);
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  /** Page on which the button exists; omitted = both pages. */
  readonly page?: PanelPage;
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
  readonly telemetry?: {
    readonly service: TelemetryService;
    readonly control: ISimulationControlPort | null;
  } | null;
  readonly monitoring?: ConditionMonitoringEngine | null;
  readonly onLocateAlert?: (alert: Alert) => void;
  readonly assessment?: AssessmentService | null;
  readonly assessmentStorage?: AssessmentStorageStatus;
  readonly startAlertAssessment?: StartAlertAssessment;
  readonly planning?: PreJobPlanningService | null;
  readonly planningStorage?: PlanningStorageStatus;
}

const W = 1024;
const H = 896;
const PANEL_W = 1.26;
const PANEL_H = (PANEL_W * H) / W;
/** Vertical offset of the inspection page content below the page tabs. */
const DY = 60;

export class VrSpatialPanel {
  public readonly group = new THREE.Group();
  public readonly panelMesh: THREE.Mesh;
  /** Texture uploads since creation (diagnostics). */
  public redraws = 0;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly catalog: IAssetCatalogProvider;
  private readonly store: TwinStore;
  private readonly onGoToP101: () => void;
  private readonly groundAt: (x: number, z: number) => number;
  private readonly telemetry: VrSpatialPanelOptions['telemetry'];
  private readonly monitoring: ConditionMonitoringEngine | null;
  private readonly onLocateAlert: ((alert: Alert) => void) | null;
  private readonly assessment: AssessmentService | null;
  private readonly startAlertAssessment?: StartAlertAssessment;
  private readonly assessmentPages?: VrAssessmentPages;
  private readonly planning: PreJobPlanningService | null;
  private readonly planningPages?: VrPlanningPages;

  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly texture: THREE.CanvasTexture;
  private buttons: PanelButtonRect[];
  private hoveredButtonId: string | null = null;
  private page: PanelPage = 'inspection';
  private selectedAlertId: string | null = null;
  private fallbackSensorId: string;
  private readonly unsubs: Array<() => void> = [];
  private telemetryTimer: ReturnType<typeof setTimeout> | null = null;
  private lastRedrawMs = Number.NEGATIVE_INFINITY;

  constructor(options: VrSpatialPanelOptions) {
    this.renderer = options.renderer;
    this.catalog = options.catalog;
    this.store = options.store;
    this.onGoToP101 = options.onGoToP101;
    this.groundAt = options.groundAt;
    this.telemetry = options.telemetry ?? null;
    this.monitoring = options.monitoring ?? null;
    this.onLocateAlert = options.onLocateAlert ?? null;
    this.assessment = options.assessment ?? null;
    this.startAlertAssessment = options.startAlertAssessment;
    this.planning = options.planning ?? null;
    const sensors = this.catalog.getSensorsForAsset('P-101');
    this.fallbackSensorId = sensors.find((s) => s.type === 'vibration')?.id ?? sensors[0]?.id ?? '';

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
      new THREE.BoxGeometry(PANEL_W + 0.04, PANEL_H + 0.035, 0.025),
      new THREE.MeshStandardMaterial({ color: 0x18222d, roughness: 0.55, metalness: 0.4 })
    );
    frameMesh.position.z = -0.016;
    this.group.add(frameMesh);

    const mat = new THREE.MeshBasicMaterial({
      map: this.texture,
      transparent: true,
      toneMapped: false,
    });
    this.panelMesh = new THREE.Mesh(new THREE.PlaneGeometry(PANEL_W, PANEL_H), mat);
    const meta: PickTargetMetadata = { kind: 'ui-panel', assetId: 'P-101' };
    this.panelMesh.userData.pickTarget = meta;
    this.group.add(this.panelMesh);

    options.scene.add(this.group);

    this.buttons = this.buildButtons();
    if (this.assessment) this.assessmentPages = new VrAssessmentPages({
      service: this.assessment, catalog: this.catalog, startAlert: this.startAlertAssessment,
      sessionOnly: options.assessmentStorage?.persistent === false,
      selectedComponent: () => this.store.getState().selection.componentId,
      navigate: page => this.setPage(page),
      change: () => {
        if (this.page === 'assessment_list' || this.page === 'assessment') {
          this.rebuildDynamicButtons();
          if (this.group.visible) this.redraw();
        }
      },
    });
    if (this.planning) this.planningPages = new VrPlanningPages({
      service: this.planning,
      sessionOnly: options.planningStorage?.persistent === false,
      navigate: page => this.setPage(page),
      change: () => {
        if (this.page === 'planning_list' || this.page === 'planning') {
          this.rebuildDynamicButtons();
          if (this.group.visible) this.redraw();
        }
      },
    });
    this.unsubs.push(
      this.store.subscribe(() => {
        this.syncVisibility();
      })
    );
    if (this.telemetry) {
      this.unsubs.push(this.telemetry.service.subscribe(() => this.scheduleTelemetryRedraw()));
      if (this.telemetry.control) this.unsubs.push(this.telemetry.control.subscribeClock(() => this.scheduleTelemetryRedraw()));
    }
    if (this.monitoring) {
      this.unsubs.push(this.monitoring.subscribe(() => this.scheduleTelemetryRedraw()));
      this.unsubs.push(this.monitoring.alerts.store.subscribe(() => this.scheduleTelemetryRedraw()));
    }
    this.redraw();
  }

  public syncVisibility(): void {
    const state = this.store.getState();
    const shouldShow = this.renderer.xr.isPresenting && state.workspaceOpen;
    if (shouldShow && !this.group.visible) {
      this.placeComfortablyNearViewer();
      if (this.page === 'assessment_list') this.assessmentPages?.enterList();
      if (this.page === 'planning_list') this.planningPages?.enterList();
    }
    this.group.visible = shouldShow;
    if (shouldShow) this.redraw();
  }

  public getPage(): PanelPage {
    return this.page;
  }

  public setPage(page: PanelPage): void {
    if ((page === 'assessment' || page === 'assessment_list') && !this.assessmentPages) return;
    if ((page === 'planning' || page === 'planning_list') && !this.planningPages) return;
    if (page === 'telemetry' && !this.telemetry) return;
    if ((page === 'alerts' || page === 'alert_detail') && !this.monitoring) return;
    if (page === 'assessment_list') this.assessmentPages?.enterList();
    if (page === 'planning_list') this.planningPages?.enterList();
    if (this.page === page) { this.rebuildDynamicButtons(); return; }
    if (this.page === 'assessment' && this.assessment?.store.getState().mode === 'place_annotation')
      this.assessment.store.setMode('review');
    this.page = page;
    this.rebuildDynamicButtons();
    this.redraw();
  }

  public showAssessmentError(error: unknown) { this.assessmentPages?.showError(error); }
  public showPlanningError(error: unknown) { this.planningPages?.showError(error); }

  public selectAlert(alertId: string | null): void {
    this.selectedAlertId = alertId;
    if (alertId) this.setPage('alert_detail');
    else if (this.page === 'alert_detail') this.setPage('alerts');
    else this.redraw();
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
    pos.y = Math.max(floorY + 1.4, eyePos.y - 0.1);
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

  /** Render the panel canvas regardless of visibility (desktop previews / screenshots). */
  public forceRedraw(): HTMLCanvasElement {
    this.rebuildDynamicButtons();
    this.redraw();
    return this.canvas;
  }

  public dispose(): void {
    this.assessmentPages?.dispose();
    this.planningPages?.dispose();
    for (const u of this.unsubs) u();
    this.unsubs.length = 0;
    if (this.telemetryTimer !== null) clearTimeout(this.telemetryTimer);
    this.telemetryTimer = null;
    this.group.removeFromParent();
    this.texture.dispose();
    (this.panelMesh.geometry as THREE.BufferGeometry).dispose();
    (this.panelMesh.material as THREE.Material).dispose();
  }

  // ------------------------------------------------------------------ private helpers

  private scheduleTelemetryRedraw(): void {
    if (!this.group.visible || this.telemetryTimer !== null) return;
    if (this.page === 'assessment' || this.page === 'assessment_list' || this.page === 'planning' || this.page === 'planning_list') return;
    if (this.page !== 'telemetry' && this.page !== 'alerts' && this.page !== 'alert_detail' && !this.store.getState().selection.sensorId) return;
    const wait = Math.max(0, TELEMETRY_UI_REFRESH.vrPanelMinIntervalMs - (performance.now() - this.lastRedrawMs));
    this.telemetryTimer = setTimeout(() => {
      this.telemetryTimer = null;
      if (!this.group.visible) return;
      if (this.page === 'alerts' || this.page === 'alert_detail') this.rebuildDynamicButtons();
      this.redraw();
    }, wait);
  }

  private chartSensorId(): string {
    const sel = this.store.getState().selection.sensorId;
    if (sel && this.catalog.getSensorById(sel)?.assetId === 'P-101') {
      this.fallbackSensorId = sel;
      return sel;
    }
    return this.fallbackSensorId;
  }

  private hitButton(uv: THREE.Vector2): PanelButtonRect | undefined {
    const px = uv.x * W;
    const py = (1 - uv.y) * H;
    return this.buttons.find(
      (b) =>
        (b.page === undefined || b.page === this.page) &&
        px >= b.x &&
        px <= b.x + b.w &&
        py >= b.y &&
        py <= b.y + b.h
    );
  }

  private cycleComponent(delta: number): void {
    const comps = this.catalog.getComponentsForAsset('P-101');
    if (comps.length === 0) return;
    const curId = this.store.getState().selection.componentId;
    const idx = comps.findIndex((c) => c.id === curId);
    const nextIdx = idx < 0 ? 0 : (idx + delta + comps.length) % comps.length;
    this.store.selectComponent(comps[nextIdx]!.id);
  }

  private cycleScenario(delta: number): void {
    const control = this.telemetry?.control;
    if (!control) return;
    const list = control.listScenarios();
    const idx = list.findIndex((s) => s.id === control.getScenario().id);
    const next = list[(idx + delta + list.length) % list.length];
    if (next) control.selectScenario(next.id);
  }

  private buildButtons(): PanelButtonRect[] {
    const modeBtn = (id: string, label: string, mode: InspectionMode, x: number): PanelButtonRect => ({
      id,
      label,
      x,
      y: 112 + DY,
      w: 228,
      h: 58,
      page: 'inspection',
      active: (s) => s.mode === mode || (mode === 'assembled' && s.mode === 'component'),
      onTrigger: () => this.store.setMode(mode),
    });

    const expBtn = (label: string, factor: number, x: number): PanelButtonRect => ({
      id: `exp_${factor}`,
      label,
      x,
      y: 184 + DY,
      w: 138,
      h: 50,
      page: 'inspection',
      active: (s) =>
        factor === 0 ? s.mode !== 'exploded' : s.mode === 'exploded' && Math.abs(s.explodeFactor - factor) < 0.12,
      onTrigger: () => this.store.setExplodeFactor(factor),
    });

    const buttons: PanelButtonRect[] = [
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
        y: 184 + DY,
        w: 358,
        h: 50,
        page: 'inspection',
        active: (s) => s.showSensorLocations,
        onTrigger: () => this.store.toggleSensorLocations(),
      },
      { id: 'prev_part', label: '◀ Prev Component', x: 28, y: 690 + DY, w: 250, h: 56, page: 'inspection', onTrigger: () => this.cycleComponent(-1) },
      { id: 'next_part', label: 'Next Component ▶', x: 294, y: 690 + DY, w: 250, h: 56, page: 'inspection', onTrigger: () => this.cycleComponent(1) },
      {
        id: 'asset_overview',
        label: 'Asset Overview',
        x: 560,
        y: 690 + DY,
        w: 210,
        h: 56,
        page: 'inspection',
        active: (s) => !s.selection.componentId && !s.selection.sensorId,
        onTrigger: () => this.store.selectAsset('P-101'),
      },
      { id: 'reset', label: 'Reset View', x: 786, y: 690 + DY, w: 208, h: 56, page: 'inspection', onTrigger: () => this.store.resetInspection() },
    ];

    if (!this.telemetry && !this.monitoring && !this.assessment && !this.planning) return buttons;
    const optionalTabs = Number(!!this.telemetry) + Number(!!this.monitoring)
      + Number(!!this.assessment) + Number(!!this.planning);
    const tabW = Math.floor((968 - optionalTabs * 12) / (optionalTabs + 1));
    let tabIndex = 0;
    const tabX = () => 28 + tabIndex++ * (tabW + 12);
    buttons.push(
      { id: 'page_inspection', label: 'Inspection', x: tabX(), y: 104, w: tabW, h: 50, onTrigger: () => this.setPage('inspection') }
    );
    if (this.telemetry) {
      buttons.push({ id: 'page_telemetry', label: 'Telemetry', x: tabX(), y: 104, w: tabW, h: 50, onTrigger: () => this.setPage('telemetry') });
    }
    if (this.monitoring) {
      buttons.push({ id: 'page_alerts', label: 'Alerts', x: tabX(), y: 104, w: tabW, h: 50, onTrigger: () => this.setPage('alerts') });
    }
    if (this.assessment) buttons.push({
      id: 'page_assessment', label: 'Assessment', x: tabX(),
      y: 104, w: tabW, h: 50, onTrigger: () => this.setPage(this.assessment!.store.getState().activeAssessmentId ? 'assessment' : 'assessment_list'),
    });
    if (this.planning) buttons.push({
      id: 'page_planning', label: 'Planning', x: tabX(),
      y: 104, w: tabW, h: 50, onTrigger: () => this.setPage(this.planning!.store.getState().activePlanId ? 'planning' : 'planning_list'),
    });
    if (!this.telemetry) return buttons;
    const { service, control } = this.telemetry;

    service.sensors.forEach((s, i) => {
      buttons.push({
        id: `row_${s.id}`,
        label: '',
        x: 28,
        y: 170 + i * 62,
        w: W - 56,
        h: 56,
        page: 'telemetry',
        onTrigger: () => this.store.selectSensor(s.id),
      });
    });

    service.getChartWindows().forEach((w, i) => {
      buttons.push({
        id: `win_${w}`,
        label: formatWindow(w),
        x: 640 + i * 90,
        y: 486,
        w: 84,
        h: 40,
        page: 'telemetry',
        onTrigger: () => service.setChartWindowMs(w),
      });
    });

    if (control) {
      const y = 750;
      buttons.push(
        { id: 'scn_prev', label: '◀', x: 28, y, w: 70, h: 56, page: 'telemetry', onTrigger: () => this.cycleScenario(-1) },
        { id: 'scn_next', label: '▶', x: 514, y, w: 70, h: 56, page: 'telemetry', onTrigger: () => this.cycleScenario(1) },
        {
          id: 'play',
          label: () => (control.getClockState().playing ? '❚❚ Pause' : '▶ Play'),
          x: 594,
          y,
          w: 150,
          h: 56,
          page: 'telemetry',
          onTrigger: () => (control.getClockState().playing ? control.pause() : control.play()),
        },
        {
          id: 'speed',
          label: () => (control.getClockState().speed === 5 ? 'Speed 5×' : 'Speed 1×'),
          x: 752,
          y,
          w: 124,
          h: 56,
          page: 'telemetry',
          active: () => control.getClockState().speed === 5,
          onTrigger: () => control.setSpeed(control.getClockState().speed === 5 ? 1 : 5),
        },
        { id: 'sim_reset', label: '↺ Reset', x: 884, y, w: 112, h: 56, page: 'telemetry', onTrigger: () => control.reset() }
      );
    }
    return buttons;
  }

  /** Rebuild alert-list / detail action buttons for the current page (static buttons stay). */
  private rebuildDynamicButtons(): void {
    this.buttons = this.buttons.filter((b) => !b.id.startsWith('alr_') && !b.id.startsWith('adet_')
      && !b.id.startsWith('asm_') && !b.id.startsWith('pln_'));
    if (this.page === 'assessment' || this.page === 'assessment_list') {
      for (const b of this.assessmentPages?.actions(this.page) ?? []) this.buttons.push({ ...b, page: this.page });
      return;
    }
    if (this.page === 'planning' || this.page === 'planning_list') {
      for (const b of this.planningPages?.actions(this.page) ?? []) this.buttons.push({ ...b, page: this.page });
      return;
    }
    if (!this.monitoring) return;
    if (this.page === 'alerts') {
      const open = this.monitoring.alerts.store.list({ states: ['PENDING', 'ACTIVE', 'ACKNOWLEDGED'] }, 'severity').slice(0, 6);
      open.forEach((a, i) => {
        this.buttons.push({
          id: `alr_${a.id}`,
          label: '',
          x: 28,
          y: 180 + i * 90,
          w: W - 56,
          h: 82,
          page: 'alerts',
          onTrigger: () => this.selectAlert(a.id),
        });
      });
    } else if (this.page === 'alert_detail' && this.selectedAlertId) {
      const a = this.monitoring.alerts.store.getAlert(this.selectedAlertId);
      if (a && this.assessmentPages && this.startAlertAssessment) this.buttons.push({
        id: 'adet_assess', label: 'Start Virtual Assessment', x: 28, y: 750, w: 236, h: 56,
        page: 'alert_detail', onTrigger: () => this.assessmentPages?.startFromAlert(a),
      });
      this.buttons.push(
        { id: 'adet_back', label: '◀ Alert list', x: 28, y: 170, w: 220, h: 50, page: 'alert_detail', onTrigger: () => this.selectAlert(null) },
        {
          id: 'adet_ack',
          label: 'Acknowledge',
          x: 270,
          y: 750,
          w: 240,
          h: 56,
          page: 'alert_detail',
          onTrigger: () => {
            if (this.selectedAlertId) this.monitoring?.acknowledge(this.selectedAlertId);
            this.redraw();
          },
        },
        {
          id: 'adet_locate',
          label: 'Locate',
          x: 530,
          y: 750,
          w: 200,
          h: 56,
          page: 'alert_detail',
          onTrigger: () => {
            if (a) this.onLocateAlert?.(a);
          },
        },
        {
          id: 'adet_return',
          label: 'Return',
          x: 750,
          y: 750,
          w: 220,
          h: 56,
          page: 'alert_detail',
          onTrigger: () => this.selectAlert(null),
        }
      );
    }
  }

  private redraw(): void {
    this.redraws++;
    this.lastRedrawMs = performance.now();
    const ctx = this.ctx;
    const state = this.store.getState();
    const asset = this.catalog.getAssetById('P-101');

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(9, 17, 27, 0.96)';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, W - 6, H - 6);
    ctx.textBaseline = 'alphabetic';

    // Header
    ctx.fillStyle = '#0f6b4c';
    ctx.fillRect(28, 22, 16, 66);
    ctx.fillStyle = '#d9a441';
    ctx.font = 'bold 22px ui-monospace, Menlo, monospace';
    ctx.fillText('P-101 / TAG P-101A · GC-1 / PS-101 · MECHANICAL TWIN', 58, 46);
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 31px system-ui, sans-serif';
    ctx.fillText(asset?.name ?? 'Crude Oil Transfer Centrifugal Pump', 58, 82);

    if (this.telemetry || this.monitoring || this.assessment || this.planning) {
      for (const b of this.buttons) {
        if (!b.id.startsWith('page_')) continue;
        const active =
          (b.id === 'page_inspection' && this.page === 'inspection') ||
          (b.id === 'page_telemetry' && this.page === 'telemetry') ||
          (b.id === 'page_alerts' && (this.page === 'alerts' || this.page === 'alert_detail')) ||
          (b.id === 'page_assessment' && (this.page === 'assessment' || this.page === 'assessment_list')) ||
          (b.id === 'page_planning' && (this.page === 'planning' || this.page === 'planning_list'));
        this.drawButton(b, active);
      }
      ctx.strokeStyle = '#293b50';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(28, 158);
      ctx.lineTo(W - 28, 158);
      ctx.stroke();
    }

    if (this.page === 'telemetry' && this.telemetry) this.drawTelemetryPage(state);
    else if (this.page === 'alerts' && this.monitoring) this.drawAlertsPage();
    else if (this.page === 'alert_detail' && this.monitoring) this.drawAlertDetailPage();
    else if (this.page === 'assessment' || this.page === 'assessment_list') {
      this.assessmentPages?.draw(ctx, this.page);
      for (const b of this.buttons) if (b.page === this.page || b.id === 'go_p101' || b.id === 'close') this.drawButton(b, false);
    }
    else if (this.page === 'planning' || this.page === 'planning_list') {
      this.planningPages?.draw(ctx, this.page);
      for (const b of this.buttons) if (b.page === this.page || b.id === 'go_p101' || b.id === 'close') this.drawButton(b, false);
    }
    else this.drawInspectionPage(state);

    // Persistent notice footer
    ctx.fillStyle = 'rgba(120, 90, 30, 0.32)';
    ctx.fillRect(28, 826, W - 56, 46);
    ctx.strokeStyle = 'rgba(230, 200, 140, 0.6)';
    ctx.lineWidth = 2;
    ctx.strokeRect(28, 826, W - 56, 46);
    ctx.fillStyle = '#f3dfb2';
    ctx.font = 'bold 22px ui-monospace, Menlo, monospace';
    ctx.textAlign = 'center';
    if (this.page === 'assessment' || this.page === 'assessment_list') {
      ctx.font = 'bold 18px ui-monospace, Menlo, monospace';
      ctx.fillText(VIRTUAL_PRELIMINARY_ASSESSMENT_NOTICE, W / 2, 846, W - 76);
      ctx.font = 'bold 16px ui-monospace, Menlo, monospace';
      ctx.fillText(`${SIMULATED_TELEMETRY_NOTICE} · ${ILLUSTRATIVE_LIMITS_NOTICE}`, W / 2, 865, W - 76);
    } else if (this.page === 'planning' || this.page === 'planning_list') {
      ctx.font = 'bold 18px ui-monospace, Menlo, monospace';
      ctx.fillText(PRE_JOB_PREPARATION_NOTICE, W / 2, 853, W - 76);
      ctx.font = 'bold 14px ui-monospace, Menlo, monospace';
      ctx.fillText('VERIFY AVAILABILITY, COMPATIBILITY, SITE REQUIREMENTS AND PHYSICAL CONDITION', W / 2, 870, W - 76);
    } else ctx.fillText(this.telemetry ? SIMULATED_TELEMETRY_NOTICE : 'ILLUSTRATIVE PROTOTYPE — NO TELEMETRY PROVIDER', W / 2, 857);
    ctx.textAlign = 'left';

    this.texture.needsUpdate = true;
  }

  private drawButton(b: PanelButtonRect, isAct: boolean): void {
    const ctx = this.ctx;
    const isHov = this.hoveredButtonId === b.id;
    ctx.fillStyle = isAct ? '#0f6b4c' : isHov ? '#1e3a5f' : '#162435';
    ctx.fillRect(b.x, b.y, b.w, b.h);
    ctx.strokeStyle = isHov ? '#7dd3fc' : isAct ? '#34d399' : '#334155';
    ctx.lineWidth = isHov ? 4 : 2;
    ctx.strokeRect(b.x, b.y, b.w, b.h);
    const label = typeof b.label === 'function' ? b.label() : b.label;
    if (!label) return;
    ctx.fillStyle = '#f1f5f9';
    ctx.font = `bold ${b.h <= 42 ? 19 : 22}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(b.id.startsWith('asm_') || b.id.startsWith('pln_') ? this.fitText(label, b.w - 8) : label,
      b.x + b.w / 2, b.y + b.h / 2 + 8, b.w - 8);
    ctx.textAlign = 'left';
  }

  private drawInspectionPage(state: EquipmentInspectionState): void {
    const ctx = this.ctx;
    const asset = this.catalog.getAssetById('P-101');
    const comp = this.store.getSelectedComponent();
    const sensor = this.store.getSelectedSensor();

    for (const b of this.buttons) {
      if (b.page !== 'inspection' && b.page !== undefined) continue;
      if (b.id.startsWith('page_')) continue;
      this.drawButton(b, Boolean(b.active?.(state)));
    }

    // Content card
    const top = 252 + DY;
    ctx.fillStyle = 'rgba(17, 29, 44, 0.92)';
    ctx.fillRect(28, top, W - 56, 420);
    ctx.strokeStyle = '#293b50';
    ctx.lineWidth = 2;
    ctx.strokeRect(28, top, W - 56, 420);

    if (sensor) {
      ctx.fillStyle = '#38bdf8';
      ctx.font = 'bold 24px ui-monospace, Menlo, monospace';
      ctx.fillText(`SENSOR ANCHOR · ${sensor.id} · UNIT: ${sensor.unit} · ANCHOR: ${sensor.location.anchorId}`, 50, top + 42);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 32px system-ui, sans-serif';
      ctx.fillText(sensor.label, 50, top + 86);

      ctx.fillStyle = '#cbd5e1';
      ctx.font = '23px system-ui, sans-serif';
      const yEnd = this.wrapText(ctx, `Purpose: ${sensor.measurementPurpose}`, 50, top + 126, 920, 30);
      this.wrapText(ctx, `Mounting: ${sensor.location.mountingDescription}`, 50, yEnd + 8, 920, 30);

      const by = top + 300;
      if (this.telemetry) {
        const d = describeReading(sensor, this.telemetry.service.getSnapshot(sensor.id));
        const st = AVAILABILITY_STYLE[d.availability];
        ctx.fillStyle = '#101b28';
        ctx.fillRect(50, by, 924, 100);
        ctx.strokeStyle = st.color;
        ctx.lineWidth = 3;
        ctx.setLineDash(st.dashed ? [12, 8] : []);
        ctx.strokeRect(50, by, 924, 100);
        ctx.setLineDash([]);
        ctx.fillStyle = d.availability === 'available' ? '#f8fafc' : '#8a96a3';
        ctx.font = 'bold 44px ui-monospace, Menlo, monospace';
        ctx.fillText(d.primary, 72, by + 56);
        const vw = ctx.measureText(d.primary).width;
        ctx.fillStyle = '#94a3b8';
        ctx.font = '24px system-ui, sans-serif';
        ctx.fillText(sensor.unit, 72 + vw + 12, by + 56);
        ctx.fillStyle = st.color;
        ctx.font = 'bold 24px ui-monospace, Menlo, monospace';
        ctx.fillText(`${st.glyph} ${d.stateLabel}`, 440, by + 40);
        ctx.fillStyle = '#cbd5e1';
        ctx.font = 'bold 24px system-ui, sans-serif';
        ctx.fillText(`Trend ${d.trendText}`, 720, by + 40);
        ctx.fillStyle = '#94a3b8';
        ctx.font = '20px system-ui, sans-serif';
        ctx.fillText(this.fitText(d.detail, 520), 440, by + 76);
      } else {
        ctx.fillStyle = '#7dd3fc';
        ctx.font = 'bold 25px system-ui, sans-serif';
        ctx.fillText('Illustrative prototype sensor placement', 72, by + 56);
      }
    } else if (comp) {
      ctx.fillStyle = '#fbbf24';
      ctx.font = 'bold 23px ui-monospace, Menlo, monospace';
      ctx.fillText(`SELECTED COMPONENT · ${comp.id} · TIER: ${comp.tier.toUpperCase()}`, 50, top + 42);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 32px system-ui, sans-serif';
      ctx.fillText(comp.name, 50, top + 86);

      ctx.fillStyle = '#dbeafe';
      ctx.font = '23px system-ui, sans-serif';
      let y = this.wrapText(ctx, `Function: ${comp.mechanicalPurpose}`, 50, top + 128, 920, 30);
      ctx.fillStyle = '#cbd5e1';
      y = this.wrapText(ctx, comp.functionalDescription, 50, y + 10, 920, 29);

      ctx.fillStyle = '#d9a441';
      ctx.font = 'bold 22px system-ui, sans-serif';
      ctx.fillText('Pre-Job Mechanical Inspection Considerations:', 50, Math.min(y + 22, top + 288));
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '21px system-ui, sans-serif';
      let cy = Math.min(y + 52, top + 318);
      for (const item of comp.inspectionConsiderations.slice(0, 2)) {
        cy = this.wrapText(ctx, `• ${item}`, 54, cy, 910, 27) + 4;
      }
    } else if (asset) {
      ctx.fillStyle = '#94a3b8';
      ctx.font = 'bold 22px ui-monospace, Menlo, monospace';
      ctx.fillText(`ILLUSTRATIVE TECHNICAL SPECIFICATIONS  ·  INTERNALS: ${state.internalsLoadState.toUpperCase()}`, 50, top + 42);
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '23px system-ui, sans-serif';
      const yEnd = this.wrapText(ctx, asset.technicalDescription, 50, top + 84, 920, 30);

      const sy = yEnd + 22;
      asset.specifications.slice(0, 6).forEach((sp, idx) => {
        const sx = 50 + (idx % 2) * 470;
        const rY = sy + Math.floor(idx / 2) * 68;
        ctx.fillStyle = '#94a3b8';
        ctx.font = '20px system-ui, sans-serif';
        ctx.fillText(sp.label, sx, rY);
        ctx.fillStyle = '#f8fafc';
        ctx.font = 'bold 23px system-ui, sans-serif';
        ctx.fillText(sp.value, sx, rY + 28);
      });

      ctx.fillStyle = '#7dd3fc';
      ctx.font = '21px system-ui, sans-serif';
      ctx.fillText('Tip: Aim controller ray & pull Trigger on any pump component or sensor marker (Right A toggles panel).', 50, top + 398);
    }
  }

  private drawTelemetryPage(state: EquipmentInspectionState): void {
    const ctx = this.ctx;
    const { service, control } = this.telemetry!;
    const tstate = service.getState();
    const selected = this.chartSensorId();

    // Clock / scenario line (right of the page tabs)
    const clock = control?.getClockState() ?? null;
    ctx.fillStyle = '#cbd5e1';
    ctx.font = 'bold 22px ui-monospace, Menlo, monospace';
    ctx.textAlign = 'right';
    ctx.fillText(`SIM ${formatClock(clock?.simTimeMs ?? tstate.referenceTimeMs)}`, W - 30, 124);
    ctx.font = '18px system-ui, sans-serif';
    ctx.fillStyle = '#94a3b8';
    ctx.fillText(clock ? `${clock.playing ? 'Playing' : 'Paused'} · ${clock.speed}×` : tstate.connection.status, W - 30, 148);
    ctx.textAlign = 'left';

    if (tstate.status !== 'ready') {
      ctx.fillStyle = '#cbd5e1';
      ctx.font = 'bold 26px system-ui, sans-serif';
      ctx.fillText(tstate.status === 'error' ? `Telemetry unavailable: ${tstate.error ?? ''}` : 'Loading telemetry…', 50, 240);
      return;
    }

    // Sensor rows
    service.sensors.forEach((s) => {
      const b = this.buttons.find((x) => x.id === `row_${s.id}`)!;
      const d = describeReading(s, service.getSnapshot(s.id));
      const st = AVAILABILITY_STYLE[d.availability];
      const isSel = s.id === selected;
      const isHov = this.hoveredButtonId === b.id;
      ctx.fillStyle = isSel ? 'rgba(14, 116, 144, 0.30)' : isHov ? '#1e3a5f' : '#132131';
      ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.fillStyle = st.color;
      ctx.fillRect(b.x, b.y, 8, b.h);
      ctx.strokeStyle = isSel ? '#38bdf8' : isHov ? '#7dd3fc' : '#293b50';
      ctx.lineWidth = isSel || isHov ? 3 : 2;
      ctx.strokeRect(b.x, b.y, b.w, b.h);
      const cy = b.y + b.h / 2 + 8;
      ctx.fillStyle = '#7dd3fc';
      ctx.font = 'bold 21px ui-monospace, Menlo, monospace';
      ctx.fillText(`${s.shortLabel}`, b.x + 22, cy);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '18px ui-monospace, Menlo, monospace';
      ctx.fillText(s.id, b.x + 110, cy);
      ctx.fillStyle = d.availability === 'available' ? '#f8fafc' : '#8a96a3';
      ctx.font = 'bold 32px ui-monospace, Menlo, monospace';
      ctx.textAlign = 'right';
      ctx.fillText(d.primary, b.x + 470, cy + 2);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#94a3b8';
      ctx.font = '19px system-ui, sans-serif';
      ctx.fillText(s.unit, b.x + 480, cy);
      ctx.fillStyle = st.color;
      ctx.font = 'bold 19px ui-monospace, Menlo, monospace';
      ctx.fillText(`${st.glyph} ${d.stateLabel}`, b.x + 590, cy);
      ctx.fillStyle = '#cbd5e1';
      ctx.font = 'bold 21px system-ui, sans-serif';
      ctx.fillText(d.trendText, b.x + 800, cy);
    });

    // Chart header + window buttons
    const sensor = service.sensors.find((s) => s.id === selected);
    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 22px system-ui, sans-serif';
    ctx.fillText(sensor ? `${sensor.id} · ${sensor.typeLabel} (${sensor.unit})` : 'Select a sensor', 30, 514);
    for (const b of this.buttons) {
      if (!b.id.startsWith('win_')) continue;
      this.drawButton(b, Number(b.id.slice(4)) === tstate.chartWindowMs);
    }

    const series = sensor ? service.getHistorySeries(sensor.id) : null;
    if (sensor && series) {
      const th = this.monitoring?.getThresholdRule(sensor.id) ?? null;
      const thresholds = thresholdLinesFor(th);
      const markers = this.monitoring
        ? alertMarkersFor(sensor.id, this.monitoring.alerts.store.list(), series.windowStartMs, series.windowEndMs)
        : [];
      drawTelemetryChart(ctx, { x: 28, y: 534, w: W - 56, h: 206 }, series, {
        decimals: sensor.displayDecimals,
        range: service.getOperatingRange(sensor.id),
        availability: service.getSnapshot(sensor.id)?.availability ?? 'unknown',
        fontPx: 17,
        notice: null,
        background: 'rgba(12, 22, 33, 0.95)',
        thresholds,
        markers,
        configVersion: thresholds.length ? this.monitoring?.getConfiguration().version.version ?? null : null,
      });
    }

    // Simulation controls
    if (control) {
      const sc = control.getScenario();
      for (const b of this.buttons) {
        if (!['scn_prev', 'scn_next', 'play', 'speed', 'sim_reset'].includes(b.id)) continue;
        this.drawButton(b, Boolean(b.active?.(state)));
      }
      ctx.fillStyle = '#1c160c';
      ctx.fillRect(106, 750, 400, 56);
      ctx.strokeStyle = 'rgba(230, 200, 140, 0.55)';
      ctx.setLineDash([8, 6]);
      ctx.strokeRect(106, 750, 400, 56);
      ctx.setLineDash([]);
      ctx.fillStyle = '#f3dfb2';
      ctx.font = 'bold 21px system-ui, sans-serif';
      ctx.fillText(this.fitText(`${sc.code} — ${sc.name}`, 380), 116, 776);
      ctx.font = 'bold 14px system-ui, sans-serif';
      ctx.fillStyle = '#d6c7a6';
      ctx.fillText(this.fitText(SIMULATION_CONTROLS_TITLE, 380), 116, 798);
    }
  }

  private drawAlertsPage(): void {
    const ctx = this.ctx;
    const asset = this.monitoring!.getState().asset;
    const open = this.monitoring!.alerts.store.list({ states: ['PENDING', 'ACTIVE', 'ACKNOWLEDGED'] }, 'severity').slice(0, 6);
    if (asset) {
      const st = SEVERITY_STYLE[asset.overallSeverity];
      ctx.fillStyle = st.color;
      ctx.font = 'bold 26px system-ui, sans-serif';
      ctx.fillText(`${severityBadgeText(asset.overallSeverity)} · ${asset.activeAlertCount} open`, 30, 150);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '18px system-ui, sans-serif';
      ctx.fillText(this.fitText(asset.summary, 700), 320, 150);
    }
    if (open.length === 0) {
      ctx.fillStyle = '#94a3b8';
      ctx.font = 'bold 26px system-ui, sans-serif';
      ctx.fillText('No open rule-based indications.', 50, 280);
      ctx.font = '22px system-ui, sans-serif';
      ctx.fillText(RULE_BASED_INDICATION_NOTICE, 50, 330);
      ctx.fillText(ILLUSTRATIVE_LIMITS_NOTICE, 50, 370);
      return;
    }
    for (const a of open) {
      const b = this.buttons.find((x) => x.id === `alr_${a.id}`);
      if (!b) continue;
      const st = SEVERITY_STYLE[a.severity];
      const isHov = this.hoveredButtonId === b.id;
      ctx.fillStyle = isHov ? '#1e3a5f' : '#132131';
      ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.fillStyle = st.color;
      ctx.fillRect(b.x, b.y, 10, b.h);
      ctx.strokeStyle = isHov ? '#7dd3fc' : '#293b50';
      ctx.lineWidth = isHov ? 3 : 2;
      ctx.strokeRect(b.x, b.y, b.w, b.h);
      ctx.fillStyle = '#f8fafc';
      ctx.font = 'bold 24px system-ui, sans-serif';
      ctx.fillText(this.fitText(a.title, 700), b.x + 24, b.y + 34);
      ctx.fillStyle = st.color;
      ctx.font = 'bold 20px ui-monospace, Menlo, monospace';
      ctx.fillText(severityBadgeText(a.severity), b.x + 24, b.y + 66);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '18px system-ui, sans-serif';
      ctx.fillText(`${alertStateBadge(a)} · ${a.scope}`, b.x + 280, b.y + 66);
    }
    ctx.fillStyle = '#e8d3a3';
    ctx.font = 'bold 16px ui-monospace, Menlo, monospace';
    ctx.fillText(`${RULE_BASED_INDICATION_NOTICE} · ${ILLUSTRATIVE_LIMITS_NOTICE}`, 30, 800);
  }

  private drawAlertDetailPage(): void {
    const ctx = this.ctx;
    const a = this.selectedAlertId ? this.monitoring!.alerts.store.getAlert(this.selectedAlertId) : null;
    for (const b of this.buttons) if (b.page === 'alert_detail') this.drawButton(b, false);
    if (!a) {
      ctx.fillStyle = '#94a3b8';
      ctx.font = 'bold 26px system-ui, sans-serif';
      ctx.fillText('Alert not found.', 50, 280);
      return;
    }
    const st = SEVERITY_STYLE[a.severity];
    const x = a.explanation;
    ctx.fillStyle = st.color;
    ctx.font = 'bold 22px ui-monospace, Menlo, monospace';
    ctx.fillText(`${severityBadgeText(a.severity)} · ${alertStateBadge(a)}`, 270, 204);
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 30px system-ui, sans-serif';
    ctx.fillText(this.fitText(a.title, 900), 30, 250);
    ctx.fillStyle = '#94a3b8';
    ctx.font = '18px ui-monospace, Menlo, monospace';
    ctx.fillText(`${a.id} · ${a.configVersion}`, 30, 282);

    let y = 320;
    const block = (label: string, text: string) => {
      ctx.fillStyle = '#94a3b8';
      ctx.font = 'bold 16px ui-monospace, Menlo, monospace';
      ctx.fillText(label, 30, y);
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '22px system-ui, sans-serif';
      y = this.wrapText(ctx, text, 30, y + 28, 960, 28) + 10;
    };
    block('WHAT', x.what);
    block('MEASUREMENT', x.measurement);
    block('VALUE', x.value);
    block('THRESHOLD', x.threshold);
    block('RULE', x.rule);
    if (x.inspectionAreas.length) block('INSPECTION AREAS', x.inspectionAreas.slice(0, 4).join(' · '));
    ctx.fillStyle = '#e8d3a3';
    ctx.font = '16px system-ui, sans-serif';
    ctx.fillText(this.fitText(x.disclaimer, 960), 30, 730);
  }

  private fitText(text: string, maxWidth: number): string {
    if (this.ctx.measureText(text).width <= maxWidth) return text;
    let lo = 0, hi = text.length;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (this.ctx.measureText(`${text.slice(0, mid)}…`).width <= maxWidth) lo = mid;
      else hi = mid - 1;
    }
    return `${text.slice(0, lo)}…`;
  }

  private wrapText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, maxWidth: number, lineHeight: number): number {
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
