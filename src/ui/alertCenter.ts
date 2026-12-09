/**
 * Desktop Alert Center: filtered, sortable list of rule-based inspection indications with evidence,
 * inspection areas, Acknowledge and Locate. Locate only navigates on an explicit click.
 */

import type { Alert, AlertCategory, AlertFilter, AlertLifecycleState, AlertSortKey } from '../domain/alerts';
import type { ConditionSeverity } from '../domain/condition';
import { CONDITION_SEVERITIES } from '../domain/condition';
import type { ConditionMonitoringEngine } from '../services/conditionMonitoringEngine';
import { TELEMETRY_UI_REFRESH } from '../services/telemetryConfig';
import {
  ALERT_CATEGORY_LABEL,
  ALERT_STATE_LABEL,
  ILLUSTRATIVE_LIMITS_NOTICE,
  RULE_BASED_INDICATION_NOTICE,
  SEVERITY_STYLE,
  alertStateBadge,
} from './conditionFormat';
import { formatClock } from './telemetryFormat';

export interface AlertCenterOptions {
  readonly container: HTMLElement;
  readonly engine: ConditionMonitoringEngine;
  readonly onLocate: (alert: Alert) => void;
  readonly onStartAssessment?: (alert: Alert) => void;
  readonly onSelectAlert?: (alert: Alert | null) => void;
}

export interface AlertCenterController {
  setActive(active: boolean): void;
  selectAlert(id: string | null): void;
  getSelectedAlertId(): string | null;
  dispose(): void;
}

const CSS = `
.eo-alr { display: flex; flex-direction: column; gap: 8px; min-height: 0; flex: 1; }
.eo-alr-notice {
  padding: 6px 9px; border-radius: 6px; text-align: center;
  font: 700 10px/1.25 ui-monospace, Menlo, monospace; letter-spacing: 0.3px;
  color: #f3dfb2; background: rgba(120, 90, 30, 0.28); border: 1px solid rgba(230, 200, 140, 0.45);
}
.eo-alr-filters { display: flex; flex-wrap: wrap; gap: 4px; }
.eo-alr-filters select, .eo-alr-filters button {
  appearance: none; border: 1px solid rgba(148,163,184,0.25); background: rgba(22,34,50,0.9); color: #cbd5e1;
  border-radius: 5px; padding: 3px 7px; font: 600 10.5px/1.2 system-ui, sans-serif; cursor: pointer;
}
.eo-alr-filters button[aria-pressed="true"] { background: #164e63; border-color: #38bdf8; color: #fff; }
.eo-alr-list { display: flex; flex-direction: column; gap: 4px; overflow-y: auto; max-height: 220px; }
.eo-alr-item {
  appearance: none; text-align: left; cursor: pointer; color: #e2e8f0; width: 100%;
  background: rgba(15, 23, 36, 0.8); border: 1px solid rgba(148,163,184,0.18); border-radius: 7px;
  padding: 7px 8px; display: flex; flex-direction: column; gap: 3px; font: 11px/1.3 system-ui, sans-serif;
  border-left-width: 3px;
}
.eo-alr-item:hover { background: rgba(30, 46, 68, 0.9); }
.eo-alr-item.selected { outline: 1px solid #38bdf8; background: rgba(14, 116, 144, 0.22); }
.eo-alr-item .row { display: flex; justify-content: space-between; align-items: baseline; gap: 6px; }
.eo-alr-item .ttl { font: 700 12px/1.25 system-ui, sans-serif; color: #f8fafc; }
.eo-alr-item .meta { color: #94a3b8; font-size: 10.5px; }
.eo-alr-item .badge { font: 700 9.5px/1 ui-monospace, Menlo, monospace; padding: 2px 5px; border-radius: 4px; border: 1px solid; white-space: nowrap; }
.eo-alr-empty { padding: 14px 10px; color: #94a3b8; text-align: center; font-size: 12px; }
.eo-alr-detail {
  background: rgba(17, 27, 40, 0.9); border: 1px solid rgba(148,163,184,0.2); border-radius: 8px; padding: 9px 10px;
  display: flex; flex-direction: column; gap: 6px; font-size: 11.5px; color: #cbd5e1;
}
.eo-alr-detail h3 { margin: 0; font-size: 13.5px; color: #f8fafc; }
.eo-alr-detail .k { color: #94a3b8; font: 700 10px/1.2 ui-monospace, Menlo, monospace; letter-spacing: 0.3px; text-transform: uppercase; }
.eo-alr-detail ul { margin: 2px 0 0; padding-left: 16px; }
.eo-alr-detail li { margin: 2px 0; }
.eo-alr-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 5px; }
.eo-alr-actions button {
  appearance: none; border: 1px solid rgba(148,163,184,0.28); background: rgba(22,34,50,0.95); color: #e2e8f0;
  border-radius: 6px; padding: 7px 8px; font: 700 11.5px/1.2 system-ui, sans-serif; cursor: pointer;
}
.eo-alr-actions button:hover { background: rgba(36,54,77,0.95); }
.eo-alr-actions button:disabled { opacity: 0.45; cursor: default; }
.eo-alr-actions .ack { border-color: rgba(52,211,153,0.45); color: #a7f3d0; }
.eo-alr-actions .loc { border-color: rgba(56,189,248,0.45); color: #bae6fd; }
`;

const SEVERITIES = CONDITION_SEVERITIES;
const STATES: AlertLifecycleState[] = ['PENDING', 'ACTIVE', 'ACKNOWLEDGED', 'RESOLVED'];
const CATEGORIES: AlertCategory[] = ['mechanical', 'data_availability'];

export function createAlertCenter(o: AlertCenterOptions): AlertCenterController {
  const { container, engine, onLocate, onSelectAlert } = o;
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  const root = document.createElement('div');
  root.className = 'eo-alr';
  root.innerHTML = `
    <div class="eo-alr-notice">${RULE_BASED_INDICATION_NOTICE}<br/>${ILLUSTRATIVE_LIMITS_NOTICE}</div>
    <div class="eo-alr-filters">
      <select data-f="severity" aria-label="Filter by severity"><option value="">All severities</option>${SEVERITIES.map((s) => `<option value="${s}">${SEVERITY_STYLE[s].label}</option>`).join('')}</select>
      <select data-f="state" aria-label="Filter by state"><option value="">Open + resolved</option>${STATES.map((s) => `<option value="${s}">${ALERT_STATE_LABEL[s]}</option>`).join('')}</select>
      <select data-f="category" aria-label="Filter by category"><option value="">All categories</option>${CATEGORIES.map((c) => `<option value="${c}">${ALERT_CATEGORY_LABEL[c]}</option>`).join('')}</select>
      <select data-f="sort" aria-label="Sort"><option value="severity">Sort: severity</option><option value="time">Sort: time</option><option value="state">Sort: state</option></select>
      <button type="button" data-f="openOnly" aria-pressed="true">Open only</button>
    </div>
    <div class="eo-alr-list" data-slot="list"></div>
    <div class="eo-alr-detail" data-slot="detail" hidden></div>
  `;
  container.appendChild(root);

  const listEl = root.querySelector<HTMLElement>('[data-slot="list"]')!;
  const detailEl = root.querySelector<HTMLElement>('[data-slot="detail"]')!;
  const severitySel = root.querySelector<HTMLSelectElement>('[data-f="severity"]')!;
  const stateSel = root.querySelector<HTMLSelectElement>('[data-f="state"]')!;
  const categorySel = root.querySelector<HTMLSelectElement>('[data-f="category"]')!;
  const sortSel = root.querySelector<HTMLSelectElement>('[data-f="sort"]')!;
  const openOnlyBtn = root.querySelector<HTMLButtonElement>('[data-f="openOnly"]')!;

  let active = false;
  let selectedId: string | null = null;
  let openOnly = true;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastRender = 0;

  const currentFilter = (): AlertFilter => ({
    assetId: engine.getState().asset?.assetId,
    ...(severitySel.value ? { severities: [severitySel.value as ConditionSeverity] } : {}),
    ...(stateSel.value
      ? { states: [stateSel.value as AlertLifecycleState] }
      : openOnly
        ? { states: ['PENDING', 'ACTIVE', 'ACKNOWLEDGED'] as AlertLifecycleState[] }
        : {}),
    ...(categorySel.value ? { categories: [categorySel.value as AlertCategory] } : {}),
  });

  const renderDetail = (a: Alert | null) => {
    if (!a) {
      detailEl.hidden = true;
      detailEl.innerHTML = '';
      return;
    }
    detailEl.hidden = false;
    const st = SEVERITY_STYLE[a.severity];
    const x = a.explanation;
    const canAck = a.state === 'ACTIVE';
    detailEl.innerHTML = `
      <div class="row" style="display:flex;justify-content:space-between;gap:6px;align-items:flex-start">
        <h3>${a.title}</h3>
        <span class="badge" style="color:${st.color};border-color:${st.color};background:${st.fill}">${st.icon} ${st.label}</span>
      </div>
      <div class="meta" style="color:#94a3b8;font-size:10.5px">${a.id} · ${ALERT_CATEGORY_LABEL[a.category]} · ${alertStateBadge(a)} · ${a.configVersion}</div>
      <div><span class="k">What</span><div>${x.what}</div></div>
      <div><span class="k">Measurement</span><div>${x.measurement}</div></div>
      <div><span class="k">Value</span><div>${x.value}</div></div>
      <div><span class="k">Threshold</span><div>${x.threshold}</div></div>
      <div><span class="k">Persistence</span><div>${x.persistence}</div></div>
      <div><span class="k">Rule</span><div>${x.rule}</div></div>
      <div><span class="k">Evidence</span><ul>${x.evidence.map((e) => `<li>${e}</li>`).join('')}</ul></div>
      <div><span class="k">Potential inspection areas</span><ul>${x.inspectionAreas.map((e) => `<li>${e}</li>`).join('')}</ul></div>
      <div><span class="k">Unknowns</span><ul>${x.unknowns.map((e) => `<li>${e}</li>`).join('')}</ul></div>
      <div style="font-size:10px;color:#a8a29e">${x.disclaimer}</div>
      <div class="eo-alr-actions">
        <button type="button" class="ack" data-act="ack" ${canAck ? '' : 'disabled'}>Acknowledge</button>
        <button type="button" class="loc" data-act="locate">Locate</button>
        ${o.onStartAssessment ? '<button type="button" data-act="assessment">Start Virtual Assessment</button>' : ''}
      </div>
    `;
    detailEl.querySelector('[data-act="ack"]')?.addEventListener('click', () => {
      engine.acknowledge(a.id);
      schedule();
    });
    detailEl.querySelector('[data-act="locate"]')?.addEventListener('click', () => onLocate(a));
    detailEl.querySelector('[data-act="assessment"]')?.addEventListener('click', () => o.onStartAssessment?.(a));
  };

  const render = () => {
    timer = null;
    lastRender = performance.now();
    const list = engine.alerts.store.list(currentFilter(), sortSel.value as AlertSortKey);
    if (list.length === 0) {
      listEl.innerHTML = `<div class="eo-alr-empty">No alerts match the current filters.<br/><span style="font-size:10.5px">Rule-based indications appear here when configured limits persist.</span></div>`;
    } else {
      const html = list
        .map((a) => {
          const st = SEVERITY_STYLE[a.severity];
          const sel = a.id === selectedId ? ' selected' : '';
          return `<button type="button" class="eo-alr-item${sel}" data-id="${a.id}" style="border-left-color:${st.color}">
            <div class="row"><span class="ttl">${a.title}</span><span class="badge" style="color:${st.color};border-color:${st.color};background:${st.fill}">${st.icon} ${st.label}</span></div>
            <div class="meta">${alertStateBadge(a)} · ${a.scope} · ${formatClock(a.lastUpdatedMs)}${a.evidenceAvailable ? '' : ' · unverified'}</div>
          </button>`;
        })
        .join('');
      if (listEl.innerHTML !== html) listEl.innerHTML = html;
      for (const b of listEl.querySelectorAll<HTMLButtonElement>('[data-id]')) {
        b.onclick = () => {
          selectedId = b.dataset.id ?? null;
          const a = selectedId ? engine.alerts.store.getAlert(selectedId) : null;
          onSelectAlert?.(a);
          render();
        };
      }
    }
    const selected = selectedId ? engine.alerts.store.getAlert(selectedId) : null;
    if (selectedId && !selected) {
      selectedId = null;
      onSelectAlert?.(null);
    }
    renderDetail(selected);
  };

  const schedule = () => {
    if (!active || timer !== null) return;
    const wait = Math.max(0, TELEMETRY_UI_REFRESH.desktopDashboardMinIntervalMs - (performance.now() - lastRender));
    timer = setTimeout(render, wait);
  };

  for (const el of [severitySel, stateSel, categorySel, sortSel]) el.addEventListener('change', () => schedule());
  openOnlyBtn.addEventListener('click', () => {
    openOnly = !openOnly;
    openOnlyBtn.setAttribute('aria-pressed', String(openOnly));
    if (openOnly) stateSel.value = '';
    schedule();
  });

  const unsub = engine.subscribe(() => schedule());
  const unsubAlerts = engine.alerts.store.subscribe(() => schedule());

  return {
    setActive(next) {
      if (next === active) return;
      active = next;
      if (active) render();
      else if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    },
    selectAlert(id) {
      selectedId = id;
      if (active) render();
      onSelectAlert?.(id ? engine.alerts.store.getAlert(id) : null);
    },
    getSelectedAlertId: () => selectedId,
    dispose() {
      this.setActive(false);
      unsub();
      unsubAlerts();
      root.remove();
      style.remove();
    },
  };
}
