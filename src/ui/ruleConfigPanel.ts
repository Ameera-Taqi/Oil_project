/**
 * Desktop monitoring rule configuration panel.
 *
 * Reviews rules, thresholds, persistence and hysteresis; enables / disables rules; restores the
 * packaged DEMO-P101-v1 defaults. Local edits produce a new configuration version so every alert
 * records which configuration produced it.
 */

import { DEMO_P101_V1, withRuleEnabled } from '../config/monitoring';
import type { MonitoringRule, ThresholdRule } from '../domain/monitoringRules';
import { bandText, entryLimitText } from '../domain/thresholdBands';
import type { ConditionMonitoringEngine } from '../services/conditionMonitoringEngine';
import { ILLUSTRATIVE_LIMITS_NOTICE } from './conditionFormat';

export interface RuleConfigPanelOptions {
  readonly container: HTMLElement;
  readonly engine: ConditionMonitoringEngine;
}

export interface RuleConfigPanelController {
  setActive(active: boolean): void;
  dispose(): void;
}

const CSS = `
.eo-cfg { display: flex; flex-direction: column; gap: 8px; }
.eo-cfg-notice {
  padding: 6px 9px; border-radius: 6px; text-align: center;
  font: 700 10px/1.25 ui-monospace, Menlo, monospace; letter-spacing: 0.3px;
  color: #f3dfb2; background: rgba(120, 90, 30, 0.28); border: 1px solid rgba(230, 200, 140, 0.45);
}
.eo-cfg-hdr { display: flex; justify-content: space-between; align-items: center; gap: 6px; font-size: 11px; color: #cbd5e1; }
.eo-cfg-hdr b { color: #f8fafc; font: 700 12px/1.2 ui-monospace, Menlo, monospace; }
.eo-cfg-hdr button {
  appearance: none; border: 1px solid rgba(148,163,184,0.3); background: rgba(22,34,50,0.9); color: #e2e8f0;
  border-radius: 5px; padding: 4px 8px; font: 700 11px/1.2 system-ui, sans-serif; cursor: pointer;
}
.eo-cfg-hdr button:hover { background: rgba(36,54,77,0.95); }
.eo-cfg-err { padding: 6px 8px; border-radius: 6px; background: rgba(127,29,29,0.35); border: 1px solid rgba(248,113,113,0.45); color: #fecaca; font-size: 11px; }
.eo-cfg-list { display: flex; flex-direction: column; gap: 5px; max-height: 420px; overflow-y: auto; }
.eo-cfg-card {
  background: rgba(15, 23, 36, 0.85); border: 1px solid rgba(148,163,184,0.18); border-radius: 7px; padding: 8px 9px;
  display: flex; flex-direction: column; gap: 4px; font-size: 11px; color: #cbd5e1;
}
.eo-cfg-card .ttl { display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; }
.eo-cfg-card .name { font: 700 12px/1.25 system-ui, sans-serif; color: #f8fafc; }
.eo-cfg-card .id { font: 600 10px/1 ui-monospace, Menlo, monospace; color: #94a3b8; }
.eo-cfg-card .meta { color: #94a3b8; font-size: 10.5px; }
.eo-cfg-card .bands { margin: 2px 0 0; padding-left: 14px; color: #dbeafe; }
.eo-cfg-card label.toggle { display: inline-flex; align-items: center; gap: 5px; cursor: pointer; font: 700 10.5px/1 system-ui, sans-serif; color: #e2e8f0; white-space: nowrap; }
.eo-cfg-card input[type="checkbox"] { accent-color: #38bdf8; }
`;

function persistenceText(cfg: ReturnType<ConditionMonitoringEngine['getConfiguration']>): string {
  const p = cfg.persistence;
  return `Persistence: Monitor ${p.MONITOR / 1000}s · Inspection ${p.INSPECTION_REQUIRED / 1000}s · Critical ${p.CRITICAL / 1000}s`;
}

function ruleBody(r: MonitoringRule, cfg: ReturnType<ConditionMonitoringEngine['getConfiguration']>): string {
  if (r.kind === 'threshold') {
    const th = r as ThresholdRule;
    const bands = th.bands.map((b) => `<li><b>${b.severity}</b>: ${bandText(b, th.unit)}</li>`).join('');
    return `<div class="meta">${th.abnormalDirection === 'high' ? 'High' : 'Low'} direction · hysteresis ${th.hysteresis} ${th.unit} · recovery ${th.recoveryMs / 1000}s</div>
      <ul class="bands">${bands}</ul>
      <div class="meta">Entry limits: ${(['MONITOR', 'INSPECTION_REQUIRED', 'CRITICAL'] as const).map((s) => entryLimitText(th, s)).filter(Boolean).join(' · ')}</div>
      <div class="meta">${persistenceText(cfg)}</div>`;
  }
  if (r.kind === 'trend') {
    return `<div class="meta">${r.direction} ≥ ${r.minRatePerMinute} ${r.unit}/min over ${r.windowMs / 60000} min · ≥ ${r.minValidSamples} samples · persistence ${r.persistenceMs / 1000}s · recovery ${r.recoveryMs / 1000}s</div>`;
  }
  if (r.kind === 'composite') {
    return `<div class="meta">${r.conditions.map((c) => `${c.sensorId} ≥ ${c.minSeverity}`).join(' AND ')}${r.contextSensorIds.length ? ` · context ${r.contextSensorIds.join(', ')}` : ''} · → ${r.severity} · persistence ${r.persistenceMs / 1000}s</div>`;
  }
  return `<div class="meta">${r.scope} scope · ${r.triggerAvailability.join('/')}${r.scope === 'coverage' ? ` · ≥ ${r.minUnavailable} sensors` : ''} · persistence ${r.persistenceMs / 1000}s</div>`;
}

export function createRuleConfigPanel(o: RuleConfigPanelOptions): RuleConfigPanelController {
  const { container, engine } = o;
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  const root = document.createElement('div');
  root.className = 'eo-cfg';
  root.innerHTML = `
    <div class="eo-cfg-notice">${ILLUSTRATIVE_LIMITS_NOTICE}</div>
    <div class="eo-cfg-hdr">
      <div>Active configuration <b data-slot="ver"></b><div class="meta" data-slot="mod" style="color:#94a3b8;font-size:10.5px"></div></div>
      <button type="button" data-act="restore">Restore defaults</button>
    </div>
    <div class="eo-cfg-err" data-slot="err" hidden></div>
    <div class="eo-cfg-list" data-slot="list"></div>
  `;
  container.appendChild(root);

  const verEl = root.querySelector<HTMLElement>('[data-slot="ver"]')!;
  const modEl = root.querySelector<HTMLElement>('[data-slot="mod"]')!;
  const errEl = root.querySelector<HTMLElement>('[data-slot="err"]')!;
  const listEl = root.querySelector<HTMLElement>('[data-slot="list"]')!;
  let active = false;

  const render = () => {
    const cfg = engine.getConfiguration();
    const st = engine.getState();
    verEl.textContent = cfg.version.version;
    modEl.textContent = cfg.version.modified ? 'Locally modified — alerts record this version' : cfg.version.description;
    if (st.configIssues.length > 0) {
      errEl.hidden = false;
      errEl.textContent = `Rejected configuration: ${st.configIssues.map((i) => i.message).join('; ')}`;
    } else {
      errEl.hidden = true;
      errEl.textContent = '';
    }
    listEl.innerHTML = cfg.rules
      .map(
        (r) => `<div class="eo-cfg-card" data-rule="${r.id}">
        <div class="ttl">
          <div><div class="name">${r.name}</div><div class="id">${r.id} · ${r.kind} · ${r.category}</div></div>
          <label class="toggle"><input type="checkbox" data-en="${r.id}" ${r.enabled ? 'checked' : ''}/> ${r.enabled ? 'Enabled' : 'Disabled'}</label>
        </div>
        <div class="meta">${r.description}</div>
        ${ruleBody(r, cfg)}
        <div class="meta">Inspection areas: ${r.inspectionAreaIds.join(', ') || '—'}</div>
      </div>`
      )
      .join('');
    for (const input of listEl.querySelectorAll<HTMLInputElement>('[data-en]')) {
      input.addEventListener('change', () => {
        const next = withRuleEnabled(engine.getConfiguration(), input.dataset.en!, input.checked);
        const res = engine.setConfiguration(next);
        if (!res.ok) {
          errEl.hidden = false;
          errEl.textContent = `Could not apply edit: ${res.issues.map((i) => i.message).join('; ')}`;
          input.checked = !input.checked;
        }
        render();
      });
    }
  };

  root.querySelector('[data-act="restore"]')!.addEventListener('click', () => {
    engine.setConfiguration(DEMO_P101_V1);
    render();
  });

  const unsub = engine.subscribe(() => {
    if (active) render();
  });

  return {
    setActive(next) {
      if (next === active) return;
      active = next;
      if (active) render();
    },
    dispose() {
      unsub();
      root.remove();
      style.remove();
    },
  };
}
