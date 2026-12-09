/**
 * Desktop Mechanical Equipment Inspection Workspace (Modular TypeScript UI).
 *
 * Displays P-101 equipment identification, illustrative specifications, inspection mode
 * controls (Assembled / Internals / Cutaway / Exploded), continuous 0.0–1.0 Exploded View
 * separation slider, Sensor Locations toggle, component & sensor detail cards, and
 * interactive component/sensor manifests.
 */

import type { Alert } from '../domain/alerts';
import type { AssessmentStorageStatus } from '../domain/assessment';
import type { PreJobPlan } from '../domain/preJobPlan';
import type { AssessmentService } from '../services/assessmentService';
import type { PreJobPlanningService } from '../services/preJobPlanningService';
import { createAssessmentWorkspace } from './assessmentWorkspace';
import type { StartAlertAssessment } from './assessmentPresentation';
import { createPlanningWorkspace, type PlanningStorageStatus } from './planningWorkspace';
import type { EquipmentInspectionState, InspectionMode } from '../domain/twin';
import type { IAssetCatalogProvider, ISimulationControlPort } from '../providers/contracts';
import type { ConditionMonitoringEngine } from '../services/conditionMonitoringEngine';
import { TELEMETRY_UI_REFRESH } from '../services/telemetryConfig';
import type { TelemetryService } from '../services/telemetryService';
import type { TwinStore } from '../services/twinStore';
import { createAlertCenter, type AlertCenterController } from './alertCenter';
import { ILLUSTRATIVE_LIMITS_NOTICE, RULE_BASED_INDICATION_NOTICE, SEVERITY_STYLE, severityBadgeText } from './conditionFormat';
import { createRuleConfigPanel, type RuleConfigPanelController } from './ruleConfigPanel';
import { createTelemetryDashboard, type TelemetryDashboardController } from './telemetryDashboard';
import { AVAILABILITY_STYLE, SIMULATED_TELEMETRY_NOTICE, describeReading } from './telemetryFormat';

export type WorkspaceTab = 'equipment' | 'telemetry' | 'alerts' | 'rules' | 'assessment' | 'planning';

export interface InspectionWorkspaceOptions {
  readonly catalog: IAssetCatalogProvider;
  readonly store: TwinStore;
  readonly onFocusEquipment: (mode?: InspectionMode) => void;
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
  readonly onOpenAssessment?: (assessmentId: string) => void;
  readonly onCreatePreJobPlan?: (assessmentId: string) => Promise<unknown>;
  readonly onPreviewPlanningReport?: (plan: PreJobPlan) => void | Promise<void>;
  readonly onMarkerFilter?: (componentId: string | null) => void;
  readonly onCaptureEvidence?: (id: string) => Promise<unknown>;
  readonly onStartAssessmentFromEquipment?: () => void;
  readonly onTabChange?: (tab: WorkspaceTab) => void;
}

export interface InspectionWorkspaceController {
  readonly element: HTMLElement;
  getTab(): WorkspaceTab;
  setTab(tab: WorkspaceTab): void;
  readonly assessmentPane: ReturnType<typeof createAssessmentWorkspace> | null;
  readonly planningPane: ReturnType<typeof createPlanningWorkspace> | null;
  dispose(): void;
}

const WORKSPACE_CSS = `
.eo-insp {
  position: fixed;
  top: 14px;
  right: 14px;
  bottom: 76px;
  width: 382px;
  max-width: calc(100vw - 28px);
  z-index: 18;
  display: none;
  flex-direction: column;
  background: rgba(10, 17, 26, 0.92);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
  border: 1px solid rgba(148, 163, 184, 0.24);
  border-radius: 12px;
  box-shadow: 0 12px 36px rgba(0, 0, 0, 0.45);
  color: #e2e8f0;
  font: 12.5px/1.42 system-ui, -apple-system, "Segoe UI", sans-serif;
  overflow: hidden;
}
.eo-insp.open { display: flex; }
.eo-insp.wide { width: 452px; }
.eo-insp.wide .eo-insp-controls { display: none; }
.eo-insp.assessing .eo-insp-condition { display: none; }
.eo-insp-tabs { display: grid; grid-auto-columns: minmax(0, 1fr); grid-auto-flow: column; gap: 0; border-bottom: 1px solid rgba(148, 163, 184, 0.16); flex: none; }
.eo-insp-condition {
  margin: 0 14px 0; padding: 8px 9px; border-radius: 7px; border: 1px solid rgba(148,163,184,0.22); border-left-width: 3px;
  background: rgba(15, 23, 42, 0.9); flex: none;
}
.eo-insp-condition .row { display: flex; justify-content: space-between; align-items: baseline; gap: 6px; }
.eo-insp-condition .sev { font: 700 13px/1.2 system-ui, sans-serif; }
.eo-insp-condition .meta { font-size: 10.5px; color: #94a3b8; margin-top: 3px; }
.eo-insp-condition .disc { font: 700 9.5px/1.2 ui-monospace, Menlo, monospace; color: #e8d3a3; margin-top: 4px; }
.eo-insp-tab {
  appearance: none; border: 0; border-bottom: 2px solid transparent; background: transparent; color: #94a3b8;
  padding: 8px 6px; font: 700 11.5px/1.2 system-ui, sans-serif; cursor: pointer; letter-spacing: 0.3px;
}
.eo-insp-tab[aria-selected="true"] { color: #f8fafc; border-bottom-color: #38bdf8; background: rgba(56, 189, 248, 0.08); }
.eo-insp-pane[hidden] { display: none !important; }
.eo-insp-live { margin-top: 8px; padding: 7px 9px; border-radius: 6px; background: rgba(15, 23, 42, 0.9); border: 1px solid rgba(148, 163, 184, 0.25); border-left-width: 3px; }
.eo-insp-live .v { font: 700 17px/1.1 ui-monospace, Menlo, monospace; color: #f8fafc; }
.eo-insp-live .s { font: 700 10px/1 ui-monospace, Menlo, monospace; margin-left: 6px; }
.eo-insp-live .d { font-size: 10.5px; color: #94a3b8; margin-top: 3px; }
.eo-insp-live .n { font: 700 9.5px/1.2 ui-monospace, Menlo, monospace; color: #e8d3a3; margin-top: 4px; }
body.eo-diag-open .eo-insp { top: 186px; }
.eo-insp * { box-sizing: border-box; }
.eo-insp-hdr {
  padding: 12px 14px 10px;
  background: linear-gradient(180deg, rgba(15, 107, 76, 0.28), rgba(10, 17, 26, 0));
  border-bottom: 1px solid rgba(148, 163, 184, 0.18);
  flex: none;
}
.eo-insp-toprow { display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; }
.eo-insp-kicker {
  font: 700 10.5px/1.2 ui-monospace, SFMono-Regular, Menlo, monospace;
  letter-spacing: 0.5px;
  color: #eab308;
  text-transform: uppercase;
}
.eo-insp-title { margin: 3px 0 2px; font-size: 15px; font-weight: 700; color: #f8fafc; }
.eo-insp-sub { font-size: 11.5px; color: #94a3b8; }
.eo-insp-pill {
  display: inline-block;
  margin-top: 6px;
  padding: 2px 7px;
  border-radius: 4px;
  font-size: 10.5px;
  font-weight: 600;
  background: rgba(56, 189, 248, 0.13);
  border: 1px solid rgba(56, 189, 248, 0.35);
  color: #bae6fd;
}
.eo-insp-iconbtn {
  appearance: none;
  border: 1px solid rgba(148, 163, 184, 0.25);
  background: rgba(30, 41, 59, 0.7);
  color: #e2e8f0;
  border-radius: 6px;
  padding: 4px 8px;
  font-size: 12px;
  cursor: pointer;
}
.eo-insp-iconbtn:hover { background: rgba(51, 65, 85, 0.9); }
.eo-insp-controls {
  padding: 10px 14px;
  border-bottom: 1px solid rgba(148, 163, 184, 0.16);
  display: flex;
  flex-direction: column;
  gap: 8px;
  flex: none;
}
.eo-insp-modes {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 5px;
}
.eo-insp-btn {
  appearance: none;
  border: 1px solid rgba(148, 163, 184, 0.22);
  background: rgba(22, 34, 50, 0.85);
  color: #cbd5e1;
  padding: 6px 6px;
  border-radius: 6px;
  font: 600 11.5px/1.2 system-ui, sans-serif;
  cursor: pointer;
  text-align: center;
  transition: background 0.12s, border-color 0.12s;
}
.eo-insp-btn:hover { background: rgba(36, 54, 77, 0.95); color: #ffffff; }
.eo-insp-btn[aria-pressed="true"] {
  background: #0f6b4c;
  border-color: #34d399;
  color: #ffffff;
}
.eo-insp-slider-row {
  display: flex;
  align-items: center;
  gap: 8px;
  background: rgba(15, 23, 42, 0.75);
  padding: 6px 9px;
  border-radius: 7px;
  border: 1px solid rgba(148, 163, 184, 0.14);
}
.eo-insp-slider-row label { font-size: 11px; font-weight: 600; color: #cbd5e1; white-space: nowrap; }
.eo-insp-slider-row input[type="range"] { flex: 1; accent-color: #d9a441; cursor: pointer; }
.eo-insp-slider-val {
  font: 700 11px/1 ui-monospace, Menlo, monospace;
  color: #fbbf24;
  min-width: 36px;
  text-align: right;
}
.eo-insp-actions { display: grid; grid-template-columns: 1.3fr 1fr 1fr; gap: 5px; }
.eo-insp-replica-note {
  display: none;
  padding: 6px 9px;
  border-radius: 6px;
  background: rgba(14, 116, 144, 0.22);
  border: 1px solid rgba(56, 189, 248, 0.4);
  color: #bae6fd;
  font-size: 11px;
}
.eo-insp-replica-note.show { display: block; }
.eo-insp-body {
  flex: 1;
  overflow-y: auto;
  padding: 12px 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.eo-insp-card {
  background: rgba(17, 27, 40, 0.86);
  border: 1px solid rgba(148, 163, 184, 0.18);
  border-radius: 8px;
  padding: 10px 11px;
}
.eo-insp-card.highlight-comp { border-color: rgba(245, 158, 11, 0.55); }
.eo-insp-card.highlight-sensor { border-color: rgba(56, 189, 248, 0.6); }
.eo-insp-sec-hdr {
  font: 700 10.5px/1.2 ui-monospace, Menlo, monospace;
  letter-spacing: 0.45px;
  text-transform: uppercase;
  color: #94a3b8;
  margin-bottom: 6px;
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.eo-insp-detail-title { font-size: 14px; font-weight: 700; color: #f8fafc; margin: 2px 0 5px; }
.eo-insp-detail-p { margin: 4px 0; color: #cbd5e1; font-size: 12px; }
.eo-insp-list { margin: 6px 0 0; padding-left: 16px; color: #dbeafe; font-size: 11.5px; }
.eo-insp-list li { margin: 3px 0; }
.eo-insp-phase4 {
  margin-top: 8px;
  padding: 6px 9px;
  border-radius: 6px;
  background: rgba(30, 41, 59, 0.95);
  border: 1px solid rgba(56, 189, 248, 0.45);
  color: #7dd3fc;
  font: 600 11.5px/1.3 system-ui, sans-serif;
}
.eo-insp-items { display: flex; flex-direction: column; gap: 3px; }
.eo-insp-item {
  appearance: none;
  width: 100%;
  text-align: left;
  border: 1px solid rgba(148, 163, 184, 0.14);
  background: rgba(15, 23, 36, 0.72);
  color: #e2e8f0;
  padding: 6px 8px;
  border-radius: 6px;
  cursor: pointer;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 6px;
  font: 12px/1.25 system-ui, sans-serif;
}
.eo-insp-item:hover { background: rgba(30, 46, 68, 0.9); border-color: rgba(125, 211, 252, 0.4); }
.eo-insp-item.active {
  background: rgba(217, 155, 38, 0.2);
  border-color: #f59e0b;
  color: #ffffff;
}
.eo-insp-item.active-sensor {
  background: rgba(14, 116, 144, 0.28);
  border-color: #38bdf8;
  color: #ffffff;
}
.eo-insp-tag {
  font: 600 10px/1 ui-monospace, Menlo, monospace;
  color: #94a3b8;
  padding: 2px 5px;
  border-radius: 4px;
  background: rgba(30, 41, 59, 0.85);
  white-space: nowrap;
}
.eo-insp-specs {
  display: grid;
  grid-template-columns: 1fr 1.15fr;
  gap: 5px 8px;
  margin-top: 6px;
  font-size: 11.5px;
}
.eo-insp-specs dt { color: #94a3b8; }
.eo-insp-specs dd { margin: 0; color: #f1f5f9; font-weight: 600; text-align: right; }
@media (max-width: 760px) {
  .eo-insp { width: calc(100vw - 20px); right: 10px; top: auto; max-height: 54vh; }
  .eo-insp.assessing { bottom: 96px; max-height: 64dvh; }
  .eo-insp.assessing .eo-insp-sub, .eo-insp.assessing .eo-insp-pill { display: none; }
}
`;

export function createInspectionWorkspace(
  options: InspectionWorkspaceOptions
): InspectionWorkspaceController {
  const { catalog, store, onFocusEquipment } = options;
  const asset = catalog.getAssetById('P-101')!;
  const components = catalog.getComponentsForAsset('P-101');
  const sensors = catalog.getSensorsForAsset('P-101');

  const styleEl = document.createElement('style');
  const hiddenByParam = new URLSearchParams(location.search).get('ui') === '0';
  styleEl.textContent =
    WORKSPACE_CSS + (hiddenByParam ? '.eo-insp { display: none !important; }' : '');
  document.head.appendChild(styleEl);

  const root = document.createElement('aside');
  root.className = 'eo-insp';
  root.setAttribute('aria-label', 'Equipment Inspection Workspace');

  // Stop pointer/wheel events from orbiting or zooming the 3D scene while using the workspace
  for (const ev of ['pointerdown', 'pointermove', 'pointerup', 'wheel', 'click']) {
    root.addEventListener(ev, (e) => e.stopPropagation());
  }

  root.innerHTML = `
    <div class="eo-insp-hdr">
      <div class="eo-insp-toprow">
        <div>
          <div class="eo-insp-kicker">${asset.id} · TAG ${asset.tag} · ${asset.zoneId} / ${asset.parentSkidId}</div>
          <div class="eo-insp-title">${asset.name}</div>
          <div class="eo-insp-sub">Discipline: Mechanical Maintenance · ${asset.parentSkidName}</div>
        </div>
        <button type="button" class="eo-insp-iconbtn" data-act="close" title="Close inspection workspace (Esc)" data-tip="Close inspection workspace (Esc)">✕</button>
      </div>
      <span class="eo-insp-pill">Illustrative Prototype · Simulated Telemetry — Not Live Data</span>
    </div>

    <div class="eo-insp-controls">
      <div class="eo-insp-modes" role="group" aria-label="Inspection visualization modes">
        <button type="button" class="eo-insp-btn" data-mode="assembled" data-tip="Show the assembled exterior pump model">Assembled</button>
        <button type="button" class="eo-insp-btn" data-mode="internal" data-tip="Show internal components for virtual inspection">Internals</button>
        <button type="button" class="eo-insp-btn" data-mode="cutaway" data-tip="Show a cutaway view through the pump casing">Cutaway</button>
        <button type="button" class="eo-insp-btn" data-mode="exploded" data-tip="Separate components in Exploded View for clearer inspection">Exploded</button>
      </div>

      <div class="eo-insp-slider-row">
        <label for="eo-explode-range">Explode View</label>
        <input id="eo-explode-range" type="range" min="0" max="100" step="1" value="0" title="Adjust Exploded View separation" data-tip="Adjust Exploded View separation between components" />
        <span class="eo-insp-slider-val" data-slot="explode-val">0%</span>
      </div>

      <div class="eo-insp-replica-note" data-slot="replica-note">
        <b>Virtual Inspection Replica:</b> Expanded in the clear GC-1 apron for safe component visualization. Installed P-101 remains connected on PS-101.
      </div>

      <div class="eo-insp-actions">
        <button type="button" class="eo-insp-btn" data-act="sensors" data-tip="Show or hide spatial sensor location markers on P-101">Sensor Locations (${sensors.length})</button>
        <button type="button" class="eo-insp-btn" data-act="focus" data-tip="Move the camera to focus on P-101">Focus Camera</button>
        <button type="button" class="eo-insp-btn" data-act="reset" data-tip="Reset inspection view and selection">Reset</button>
      </div>
    </div>

    <div class="eo-insp-condition" data-slot="condition" hidden></div>

    <div class="eo-insp-tabs" role="tablist" data-slot="tabs">
      <button type="button" class="eo-insp-tab" role="tab" data-tab="equipment" data-tip="Equipment identity, components and specifications">Equipment</button>
      <button type="button" class="eo-insp-tab" role="tab" data-tab="telemetry" data-tip="Simulated sensor telemetry and history — not live industrial data">Telemetry</button>
      <button type="button" class="eo-insp-tab" role="tab" data-tab="alerts" data-tip="Rule-based Alert Center — illustrative monitoring indications">Alerts</button>
      <button type="button" class="eo-insp-tab" role="tab" data-tab="rules" data-tip="Review illustrative monitoring rule configuration">Rules</button>
      <button type="button" class="eo-insp-tab" role="tab" data-tab="assessment" data-tip="Virtual maintenance assessment — physical verification required">Assessment</button>
      <button type="button" class="eo-insp-tab" role="tab" data-tab="planning" data-tip="Pre-job planning workspace — not maintenance authorization">Planning</button>
    </div>

    <div class="eo-insp-body eo-insp-pane" data-pane="telemetry" hidden></div>
    <div class="eo-insp-body eo-insp-pane" data-pane="alerts" hidden></div>
    <div class="eo-insp-body eo-insp-pane" data-pane="rules" hidden></div>
    <div class="eo-insp-body eo-insp-pane" data-pane="assessment" hidden></div>
    <div class="eo-insp-body eo-insp-pane" data-pane="planning" hidden></div>

    <div class="eo-insp-body eo-insp-pane" data-pane="equipment">
      ${options.onStartAssessmentFromEquipment ? '<button class="eo-insp-btn" data-act="assess-equipment" data-tip="Start a virtual equipment assessment for P-101 — physical verification still required">Start virtual equipment assessment</button>' : ''}
      <div class="eo-insp-card" data-slot="detail-card"></div>

      <div class="eo-insp-card">
        <div class="eo-insp-sec-hdr">
          <span>Mechanical Components (${components.length})</span>
          <span data-slot="internals-badge">Internals: unloaded</span>
        </div>
        <div class="eo-insp-items" data-slot="comp-list"></div>
      </div>

      <div class="eo-insp-card">
        <div class="eo-insp-sec-hdr">
          <span>Spatial Sensor Anchors (${sensors.length})</span>
          <span>Simulated values</span>
        </div>
        <div class="eo-insp-items" data-slot="sensor-list"></div>
      </div>

      <div class="eo-insp-card">
        <div class="eo-insp-sec-hdr">
          <span>Illustrative Technical Specifications</span>
          <span>Fictional Ref</span>
        </div>
        <div class="eo-insp-detail-p">${asset.technicalDescription}</div>
        <dl class="eo-insp-specs">
          ${asset.specifications.map((s) => `<dt>${s.label}</dt><dd>${s.value}</dd>`).join('')}
        </dl>
      </div>
    </div>
  `;

  document.body.appendChild(root);
  root.querySelector('[data-act="assess-equipment"]')?.addEventListener('click', () => options.onStartAssessmentFromEquipment?.());

  const detailCard = root.querySelector<HTMLElement>('[data-slot="detail-card"]')!;
  const compList = root.querySelector<HTMLElement>('[data-slot="comp-list"]')!;
  const sensorList = root.querySelector<HTMLElement>('[data-slot="sensor-list"]')!;
  const internalsBadge = root.querySelector<HTMLElement>('[data-slot="internals-badge"]')!;
  const explodeRange = root.querySelector<HTMLInputElement>('#eo-explode-range')!;
  const explodeVal = root.querySelector<HTMLElement>('[data-slot="explode-val"]')!;
  const replicaNote = root.querySelector<HTMLElement>('[data-slot="replica-note"]')!;
  const sensorBtn = root.querySelector<HTMLButtonElement>('[data-act="sensors"]')!;
  const modeButtons = [...root.querySelectorAll<HTMLButtonElement>('[data-mode]')];

  // Build component buttons
  const compBtnMap = new Map<string, HTMLButtonElement>();
  for (const comp of components) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'eo-insp-item';
    b.innerHTML = `<span>${comp.name}</span><span class="eo-insp-tag">${comp.tier === 'internal' ? 'INT' : 'EXT'} · ${comp.code}</span>`;
    b.addEventListener('click', () => store.selectComponent(comp.id));
    compList.appendChild(b);
    compBtnMap.set(comp.id, b);
  }

  // Build sensor buttons
  const sensorBtnMap = new Map<string, HTMLButtonElement>();
  for (const s of sensors) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'eo-insp-item';
    b.innerHTML = `<span><b>${s.id}</b> · ${s.typeLabel}</span><span class="eo-insp-tag" data-live="${s.id}">${s.unit}</span>`;
    b.addEventListener('click', () => store.selectSensor(s.id));
    sensorList.appendChild(b);
    sensorBtnMap.set(s.id, b);
  }

  // Wire controls
  for (const mb of modeButtons) {
    mb.addEventListener('click', () => {
      const m = mb.dataset.mode as InspectionMode;
      store.setMode(m);
      if (m === 'exploded') onFocusEquipment('exploded');
    });
  }

  explodeRange.addEventListener('input', () => {
    const wasExploded = store.getState().mode === 'exploded';
    const factor = Number(explodeRange.value) / 100;
    store.setExplodeFactor(factor);
    if (!wasExploded && factor > 0) {
      onFocusEquipment('exploded');
    }
  });

  sensorBtn.addEventListener('click', () => store.toggleSensorLocations());
  root.querySelector('[data-act="focus"]')?.addEventListener('click', () => {
    onFocusEquipment(store.getState().mode);
  });
  root.querySelector('[data-act="reset"]')?.addEventListener('click', () => {
    store.resetInspection();
    onFocusEquipment('assembled');
  });
  root.querySelector('[data-act="close"]')?.addEventListener('click', () => {
    store.closeInspection();
  });

  function renderDetailCard(state: EquipmentInspectionState): void {
    const selectedSensor = store.getSelectedSensor();
    const selectedComp = store.getSelectedComponent();

    detailCard.classList.remove('highlight-comp', 'highlight-sensor');

    if (selectedSensor) {
      detailCard.classList.add('highlight-sensor');
      const hostComp = catalog.getComponentById(selectedSensor.componentId);
      detailCard.innerHTML = `
        <div class="eo-insp-sec-hdr">
          <span>Selected Sensor Anchor</span>
          <span>${selectedSensor.location.anchorId}</span>
        </div>
        <div class="eo-insp-detail-title">${selectedSensor.id} — ${selectedSensor.label}</div>
        <div class="eo-insp-detail-p"><b>Type:</b> ${selectedSensor.typeLabel} &nbsp;·&nbsp; <b>Unit:</b> <code>${selectedSensor.unit}</code></div>
        <div class="eo-insp-detail-p"><b>Associated Component:</b> ${hostComp ? `${hostComp.name} (<code>${hostComp.id}</code>)` : selectedSensor.componentId}</div>
        <div class="eo-insp-detail-p"><b>Mounting:</b> ${selectedSensor.location.mountingDescription}</div>
        <div class="eo-insp-detail-p"><b>Measurement Purpose:</b> ${selectedSensor.measurementPurpose}</div>
        <div class="eo-insp-live" data-slot="sensor-live"></div>
        <button type="button" class="eo-insp-btn" data-act="open-telemetry" style="margin-top:7px;width:100%">Open telemetry history</button>
        <div class="eo-insp-phase4">Illustrative sensor location only</div>
      `;
      detailCard.querySelector('[data-act="open-telemetry"]')?.addEventListener('click', () => setTab('telemetry'));
      renderLiveTelemetry();
      return;
    }

    if (selectedComp) {
      detailCard.classList.add('highlight-comp');
      const linkedSensors = sensors.filter((s) => s.componentId === selectedComp.id);
      const sensorHtml =
        linkedSensors.length > 0
          ? `<div class="eo-insp-detail-p"><b>Sensor Anchors on Component:</b> ${linkedSensors
              .map((s) => `<code>${s.id}</code> (${s.unit})`)
              .join(', ')}</div>`
          : '';

      detailCard.innerHTML = `
        <div class="eo-insp-sec-hdr">
          <span>Selected Mechanical Component</span>
          <span>${selectedComp.tier.toUpperCase()} · ${selectedComp.visualBinding.glbNodeName}</span>
        </div>
        <div class="eo-insp-detail-title">${selectedComp.name}</div>
        <div class="eo-insp-detail-p"><b>Component ID:</b> <code>${selectedComp.id}</code></div>
        <div class="eo-insp-detail-p"><b>Mechanical Function:</b> ${selectedComp.mechanicalPurpose}</div>
        <div class="eo-insp-detail-p">${selectedComp.functionalDescription}</div>
        ${sensorHtml}
        <div class="eo-insp-sec-hdr" style="margin-top:8px;"><span>General Inspection Considerations</span></div>
        <ul class="eo-insp-list">
          ${selectedComp.inspectionConsiderations.map((item) => `<li>${item}</li>`).join('')}
        </ul>
      `;
      return;
    }

    detailCard.innerHTML = `
      <div class="eo-insp-sec-hdr">
        <span>Equipment Selection · ${asset.id}</span>
        <span> Mode: ${state.mode.toUpperCase()}</span>
      </div>
      <div class="eo-insp-detail-title">Click any pump component or sensor marker</div>
      <div class="eo-insp-detail-p">
        Select exterior or internal components directly on <b>P-101</b> in the 3D scene or from the manifest below to review mechanical function, sensor mounting points, and pre-job inspection considerations.
      </div>
    `;
  }

  function render(state: EquipmentInspectionState): void {
    root.classList.toggle('open', state.workspaceOpen);
    dashboard?.setActive(state.workspaceOpen && tab === 'telemetry');
    alertCenter?.setActive(state.workspaceOpen && tab === 'alerts');
    rulePanel?.setActive(state.workspaceOpen && tab === 'rules');
    assessmentPane?.setActive(state.workspaceOpen && tab === 'assessment');
    planningPane?.setActive(state.workspaceOpen && tab === 'planning');
    if (!state.workspaceOpen) return;

    for (const mb of modeButtons) {
      const m = mb.dataset.mode as InspectionMode;
      const active =
        state.mode === m || (m === 'assembled' && state.mode === 'component');
      mb.setAttribute('aria-pressed', String(active));
    }

    const pct = Math.round(state.explodeFactor * 100);
    explodeRange.value = String(pct);
    explodeVal.textContent = `${pct}%`;
    replicaNote.classList.toggle('show', state.mode === 'exploded');
    sensorBtn.setAttribute('aria-pressed', String(state.showSensorLocations));
    internalsBadge.textContent = `Internals: ${state.internalsLoadState}`;

    for (const [cid, btn] of compBtnMap) {
      btn.classList.toggle('active', state.selection.componentId === cid);
    }
    for (const [sid, btn] of sensorBtnMap) {
      btn.classList.toggle('active-sensor', state.selection.sensorId === sid);
    }

    renderDetailCard(state);
  }

  // ---- telemetry / monitoring tabs
  const telemetry = options.telemetry ?? null;
  const monitoring = options.monitoring ?? null;
  const conditionEl = root.querySelector<HTMLElement>('[data-slot="condition"]')!;
  const tabButtons = [...root.querySelectorAll<HTMLButtonElement>('[data-tab]')];
  const panes = [...root.querySelectorAll<HTMLElement>('[data-pane]')];
  let tab: WorkspaceTab = 'equipment';
  let initialized = false;
  const assessmentPane = options.assessment ? createAssessmentWorkspace({
    container: root.querySelector<HTMLElement>('[data-pane="assessment"]')!,
    catalog, service: options.assessment, telemetry: telemetry?.service,
    startAlert: options.startAlertAssessment, storage: options.assessmentStorage,
    onFocusComponent: id => store.selectComponent(id), onMarkerFilter: options.onMarkerFilter,
    onCaptureEvidence: options.onCaptureEvidence,
    onCreatePreJobPlan: options.onCreatePreJobPlan,
  }) : null;
  const planningPane = options.planning ? createPlanningWorkspace({
    container: root.querySelector<HTMLElement>('[data-pane="planning"]')!,
    service: options.planning,
    assessments: options.assessment,
    storage: options.planningStorage,
    onOpenAssessment: options.onOpenAssessment,
    onPreviewReport: options.onPreviewPlanningReport,
  }) : null;
  const dashboard: TelemetryDashboardController | null = telemetry
    ? createTelemetryDashboard({
        container: root.querySelector<HTMLElement>('[data-pane="telemetry"]')!,
        service: telemetry.service,
        control: telemetry.control,
        store,
        monitoring,
      })
    : null;
  const alertCenter: AlertCenterController | null = monitoring
    ? createAlertCenter({
        container: root.querySelector<HTMLElement>('[data-pane="alerts"]')!,
        engine: monitoring,
        onLocate: (alert) => options.onLocateAlert?.(alert),
        onStartAssessment: options.startAlertAssessment && assessmentPane ? alert => {
          setTab('assessment'); void assessmentPane.startFromAlert(alert);
        } : undefined,
      })
    : null;
  const rulePanel: RuleConfigPanelController | null = monitoring
    ? createRuleConfigPanel({
        container: root.querySelector<HTMLElement>('[data-pane="rules"]')!,
        engine: monitoring,
      })
    : null;
  for (const b of tabButtons) {
    if ((!telemetry && b.dataset.tab === 'telemetry') || (!monitoring && ['alerts', 'rules'].includes(b.dataset.tab!))
      || (!assessmentPane && b.dataset.tab === 'assessment')) b.hidden = true;
    if (!planningPane && b.dataset.tab === 'planning') b.hidden = true;
  }

  function setTab(next: WorkspaceTab): void {
    if (next === 'telemetry' && !dashboard) return;
    if (next === 'assessment' && !assessmentPane) return;
    if (next === 'planning' && !planningPane) return;
    if (tab === 'assessment' && next !== tab && options.assessment?.store.getState().mode === 'place_annotation')
      options.assessment.store.setMode('review');
    if ((next === 'alerts' || next === 'rules') && !monitoring) return;
    tab = next;
    for (const b of tabButtons) b.setAttribute('aria-selected', String(b.dataset.tab === tab));
    for (const p of panes) p.hidden = p.dataset.pane !== tab;
    root.classList.toggle('wide', tab !== 'equipment');
    root.classList.toggle('assessing', tab === 'assessment' || tab === 'planning');
    const open = store.getState().workspaceOpen;
    dashboard?.setActive(open && tab === 'telemetry');
    alertCenter?.setActive(open && tab === 'alerts');
    rulePanel?.setActive(open && tab === 'rules');
    assessmentPane?.setActive(open && tab === 'assessment');
    planningPane?.setActive(open && tab === 'planning');
    if (tab === 'equipment') renderLiveTelemetry();
    if (initialized) options.onTabChange?.(tab);
  }
  for (const b of tabButtons) b.addEventListener('click', () => setTab(b.dataset.tab as WorkspaceTab));

  function renderConditionOverview(): void {
    if (!monitoring) {
      conditionEl.hidden = true;
      return;
    }
    const asset = monitoring.getState().asset;
    if (!asset) {
      conditionEl.hidden = true;
      return;
    }
    conditionEl.hidden = false;
    const st = SEVERITY_STYLE[asset.overallSeverity];
    conditionEl.style.borderLeftColor = st.color;
    conditionEl.innerHTML = `
      <div class="row">
        <span class="sev" style="color:${st.color}">${severityBadgeText(asset.overallSeverity)}</span>
        <span style="font:700 10px/1 ui-monospace,Menlo,monospace;color:#94a3b8">${asset.configVersion}</span>
      </div>
      <div class="meta">${asset.summary}</div>
      <div class="meta">${asset.activeAlertCount} open · ${asset.unacknowledgedAlertCount} unacked · ${asset.pendingAlertCount} pending · coverage ${asset.coverage.evaluatedSensors}/${asset.coverage.configuredSensors}${asset.limitedCoverage ? ' · limited' : ''}</div>
      <div class="disc">${RULE_BASED_INDICATION_NOTICE}</div>
      <div class="disc">${ILLUSTRATIVE_LIMITS_NOTICE}</div>`;
  }

  function renderLiveTelemetry(): void {
    if (!telemetry) return;
    for (const s of sensors) {
      const tag = sensorList.querySelector<HTMLElement>(`[data-live="${s.id}"]`);
      if (!tag) continue;
      const d = describeReading(s, telemetry.service.getSnapshot(s.id));
      const cond = monitoring?.getState().sensors.get(s.id);
      const text =
        d.availability === 'available'
          ? `${d.primary} ${s.unit}${cond ? ` · ${SEVERITY_STYLE[cond.severity].icon}` : ''}`
          : d.stateLabel;
      if (tag.textContent !== text) tag.textContent = text;
      tag.style.color = cond ? SEVERITY_STYLE[cond.severity].color : AVAILABILITY_STYLE[d.availability].color;
      tag.title = `${s.id}${cond ? ` · ${cond.severity}` : ''}`;
    }
    const live = detailCard.querySelector<HTMLElement>('[data-slot="sensor-live"]');
    const sensor = store.getSelectedSensor();
    if (!live || !sensor) return;
    const d = describeReading(sensor, telemetry.service.getSnapshot(sensor.id));
    const style = AVAILABILITY_STYLE[d.availability];
    const cond = monitoring?.getState().sensors.get(sensor.id);
    const cs = cond ? SEVERITY_STYLE[cond.severity] : null;
    live.style.borderLeftColor = cs?.color ?? style.color;
    live.innerHTML = `<div><span class="v">${d.primary}</span> <span style="color:#94a3b8">${sensor.unit}</span><span class="s" style="color:${style.color}">${style.glyph} ${d.stateLabel}</span>${
      cs ? `<span class="s" style="color:${cs.color}">${severityBadgeText(cond!.severity)}</span>` : ''
    }</div>
      <div class="d">${d.detail}</div><div class="d">Trend (15 min): ${d.trendText}</div>
      ${cond ? `<div class="d">Condition: ${cond.status}${cond.unverified ? ' · unverified' : ''}${cond.thresholdText ? ` · ${cond.thresholdText}` : ''}</div>` : ''}
      <div class="n">${SIMULATED_TELEMETRY_NOTICE}</div>`;
  }

  let liveTimer: ReturnType<typeof setTimeout> | null = null;
  const scheduleLive = () => {
    if (liveTimer !== null || !store.getState().workspaceOpen) return;
    liveTimer = setTimeout(() => {
      liveTimer = null;
      renderConditionOverview();
      if (tab === 'equipment') renderLiveTelemetry();
    }, TELEMETRY_UI_REFRESH.desktopDashboardMinIntervalMs);
  };
  const unsubTelemetry = telemetry ? telemetry.service.subscribe(scheduleLive) : () => {};
  const unsubMonitoring = monitoring ? monitoring.subscribe(scheduleLive) : () => {};

  const unsub = store.subscribe((state) => {
    render(state);
    renderConditionOverview();
  });
  setTab('equipment');
  initialized = true;
  render(store.getState());
  renderConditionOverview();

  return {
    element: root,
    getTab: () => tab,
    assessmentPane,
    planningPane,
    setTab,
    dispose() {
      unsub();
      unsubTelemetry();
      unsubMonitoring();
      if (liveTimer !== null) clearTimeout(liveTimer);
      dashboard?.dispose();
      alertCenter?.dispose();
      rulePanel?.dispose();
      assessmentPane?.dispose();
      planningPane?.dispose();
      root.remove();
      styleEl.remove();
    },
  };
}
