/**
 * Desktop P-101 telemetry dashboard (mounted in the inspection workspace "Telemetry" tab).
 *
 * Reads derived telemetry from TelemetryService and selection from TwinStore; owns no telemetry
 * state of its own. DOM updates are throttled and only run while the dashboard is visible.
 */

import type { SensorDefinition, SimulationClockState } from '../domain/telemetry';
import type { ISimulationControlPort } from '../providers/contracts';
import type { ConditionMonitoringEngine } from '../services/conditionMonitoringEngine';
import { TELEMETRY_UI_REFRESH } from '../services/telemetryConfig';
import type { TelemetryService } from '../services/telemetryService';
import type { TwinStore } from '../services/twinStore';
import { ILLUSTRATIVE_LIMITS_NOTICE, SEVERITY_STYLE, severityBadgeText } from './conditionFormat';
import { alertMarkersFor, thresholdLinesFor } from './monitoringChartSupport';
import { drawTelemetryChart, nearestPoint, type ChartLayout } from './telemetryChartRenderer';
import {
  AVAILABILITY_DESCRIPTION,
  AVAILABILITY_STYLE,
  SIMULATED_TELEMETRY_NOTICE,
  SIMULATION_CONTROLS_TITLE,
  describeReading,
  formatClock,
  formatRate,
  formatValue,
  formatWindow,
} from './telemetryFormat';

export interface TelemetryDashboardOptions {
  readonly container: HTMLElement;
  readonly service: TelemetryService;
  readonly control: ISimulationControlPort | null;
  readonly store: TwinStore;
  readonly monitoring?: ConditionMonitoringEngine | null;
}

export interface TelemetryDashboardController {
  setActive(active: boolean): void;
  /** Sensor currently charted (selection from TwinStore, else the dashboard default). */
  getChartSensorId(): string;
  dispose(): void;
}

const CSS = `
.eo-tel { display: flex; flex-direction: column; gap: 10px; }
.eo-tel-notice {
  padding: 6px 9px; border-radius: 6px; text-align: center;
  font: 700 10.5px/1.25 ui-monospace, Menlo, monospace; letter-spacing: 0.4px;
  color: #f3dfb2; background: rgba(120, 90, 30, 0.28); border: 1px solid rgba(230, 200, 140, 0.45);
}
.eo-tel-clock {
  display: grid; grid-template-columns: 1fr auto; gap: 2px 8px; align-items: center;
  padding: 7px 9px; border-radius: 7px; background: rgba(15, 23, 42, 0.8); border: 1px solid rgba(148,163,184,0.16);
  font-size: 11px; color: #cbd5e1;
}
.eo-tel-clock b { font: 700 13px/1.1 ui-monospace, Menlo, monospace; color: #f8fafc; }
.eo-tel-clock .muted { color: #94a3b8; }
.eo-tel-cards { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
.eo-tel-card {
  appearance: none; text-align: left; cursor: pointer; color: #e2e8f0; min-width: 0;
  background: rgba(15, 23, 36, 0.8); border: 1px solid rgba(148,163,184,0.18); border-radius: 8px;
  padding: 7px 8px; display: flex; flex-direction: column; gap: 2px; font: 11px/1.3 system-ui, sans-serif;
  border-left-width: 3px;
}
.eo-tel-card:last-child:nth-child(odd) { grid-column: span 2; }
.eo-tel-card:hover { background: rgba(30, 46, 68, 0.9); }
.eo-tel-card.selected { outline: 1px solid #38bdf8; background: rgba(14, 116, 144, 0.22); }
.eo-tel-card .row { display: flex; justify-content: space-between; align-items: baseline; gap: 6px; }
.eo-tel-card .id { font: 700 10px/1.2 ui-monospace, Menlo, monospace; color: #94a3b8; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; flex: 1; }
.eo-tel-card .val { font: 700 18px/1.1 ui-monospace, Menlo, monospace; color: #f8fafc; }
.eo-tel-card .unit { font-size: 10.5px; color: #94a3b8; margin-left: 3px; }
.eo-tel-card .state { font: 700 9.5px/1 ui-monospace, Menlo, monospace; padding: 2px 5px; border-radius: 4px; border: 1px solid; white-space: nowrap; }
.eo-tel-card .state.dashed { border-style: dashed; }
.eo-tel-card .cond { font: 700 9.5px/1 ui-monospace, Menlo, monospace; padding: 2px 5px; border-radius: 4px; border: 1px solid; white-space: nowrap; }
.eo-tel-card .detail { color: #94a3b8; font-size: 10.5px; min-height: 2.6em; overflow-wrap: anywhere; }
.eo-tel-card .trend { color: #cbd5e1; font-size: 10.5px; }
.eo-tel-card.na .val { color: #8a96a3; }
.eo-tel-limits { font-size: 10px; color: #e8d3a3; margin-top: 4px; }
.eo-tel-chartcard { background: rgba(17, 27, 40, 0.86); border: 1px solid rgba(148,163,184,0.18); border-radius: 8px; padding: 8px 9px; }
.eo-tel-chartcard canvas { width: 100%; height: 200px; display: block; border-radius: 5px; cursor: crosshair; }
.eo-tel-windows { display: flex; gap: 4px; }
.eo-tel-windows button, .eo-tel-sim button, .eo-tel-sim select {
  appearance: none; border: 1px solid rgba(148,163,184,0.25); background: rgba(22,34,50,0.9); color: #cbd5e1;
  border-radius: 5px; padding: 3px 7px; font: 600 11px/1.2 system-ui, sans-serif; cursor: pointer;
}
.eo-tel-windows button[aria-pressed="true"], .eo-tel-sim button[aria-pressed="true"] { background: #164e63; border-color: #38bdf8; color: #fff; }
.eo-tel-stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 3px 8px; margin-top: 7px; font-size: 10.5px; }
.eo-tel-stats dt { color: #94a3b8; }
.eo-tel-stats dd { margin: 0 0 3px; color: #f1f5f9; font: 600 11px/1.2 ui-monospace, Menlo, monospace; }
.eo-tel-legend { margin-top: 6px; font-size: 10px; color: #94a3b8; }
.eo-tel-sim { background: rgba(28, 22, 12, 0.6); border: 1px dashed rgba(230, 200, 140, 0.45); border-radius: 8px; padding: 8px 9px; display: flex; flex-direction: column; gap: 7px; }
.eo-tel-sim .ttl { font: 700 10.5px/1.2 ui-monospace, Menlo, monospace; letter-spacing: 0.4px; color: #f3dfb2; text-transform: uppercase; }
.eo-tel-sim .row { display: flex; gap: 5px; align-items: center; flex-wrap: wrap; }
.eo-tel-sim select { flex: 1; min-width: 0; }
.eo-tel-sim .desc { font-size: 10.5px; color: #cbd5e1; }
.eo-tel-sim .note { font-size: 10px; color: #a8a29e; }
.eo-tel-status { font-size: 11px; color: #cbd5e1; padding: 6px 8px; border-radius: 6px; background: rgba(30,41,59,0.8); }
`;
export function createTelemetryDashboard(o: TelemetryDashboardOptions): TelemetryDashboardController {
  const { container, service, control, store } = o;
  const monitoring = o.monitoring ?? null;
  const sensors = service.sensors;
  const sensorIds = new Set(sensors.map((s) => s.id));
  let fallbackSensorId = sensors.find((s) => s.type === 'vibration')?.id ?? sensors[0]?.id ?? '';

  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  const root = document.createElement('div');
  root.className = 'eo-tel';
  root.innerHTML = `
    <div class="eo-tel-notice" data-slot="notice">${SIMULATED_TELEMETRY_NOTICE}</div>
    <div class="eo-tel-status" data-slot="status" hidden></div>
    <div class="eo-tel-clock">
      <div><span class="muted">Simulated time</span> <b data-slot="clock">--:--:--</b></div>
      <div data-slot="playstate" class="muted"></div>
      <div data-slot="scenario" class="muted" style="grid-column: span 2"></div>
      <div data-slot="source" class="muted" style="grid-column: span 2"></div>
    </div>
    <div class="eo-tel-cards" data-slot="cards"></div>
    <div class="eo-tel-chartcard">
      <div class="eo-insp-sec-hdr"><span data-slot="chart-title"></span><span class="eo-tel-windows" data-slot="windows"></span></div>
      <canvas data-slot="chart" aria-label="Sensor history chart"></canvas>
      <dl class="eo-tel-stats" data-slot="stats"></dl>
      <div class="eo-tel-legend">Line: simulated measurement · Shaded: no data / disconnected (never bridged) · Band: illustrative reference range · Dashed coloured lines: illustrative monitoring limits (not engineering approved) · Markers: alert activation / recovery / evidence. Min / max / mean / rate use the last 15 min of valid 30 s history samples; the current reading may be newer.</div>
      <div class="eo-tel-limits" data-slot="limits-note" hidden></div>
    </div>
    ${
      control
        ? `<div class="eo-tel-sim" data-slot="sim">
      <div class="ttl">${SIMULATION_CONTROLS_TITLE}</div>
      <div class="row">
        <select data-slot="scenario-select" aria-label="Simulation scenario"></select>
      </div>
      <div class="row">
        <button type="button" data-sim="play">▶ Play</button>
        <button type="button" data-sim="pause">❚❚ Pause</button>
        <button type="button" data-sim="speed1">1×</button>
        <button type="button" data-sim="speed5">5×</button>
        <button type="button" data-sim="reset">↺ Reset</button>
      </div>
      <div class="desc" data-slot="scenario-desc"></div>
      <div class="note">Changes simulated data only. Read-only demonstration with no connection to any physical equipment. ${SIMULATED_TELEMETRY_NOTICE}</div>
    </div>`
        : ''
    }
  `;
  container.appendChild(root);

  const $ = <T extends HTMLElement>(slot: string) => root.querySelector<T>(`[data-slot="${slot}"]`)!;
  const clockEl = $('clock');
  const playEl = $('playstate');
  const scenarioEl = $('scenario');
  const sourceEl = $('source');
  const statusEl = $('status');
  const cardsEl = $('cards');
  const chartTitle = $('chart-title');
  const windowsEl = $('windows');
  const canvas = $<HTMLCanvasElement>('chart');
  const statsEl = $('stats');
  const ctx = canvas.getContext('2d');

  // ---- sensor cards (built once, updated in place)
  interface CardRefs {
    root: HTMLButtonElement;
    id: HTMLElement;
    val: HTMLElement;
    state: HTMLElement;
    cond: HTMLElement;
    detail: HTMLElement;
    trend: HTMLElement;
  }
  const cards = new Map<string, CardRefs>();
  for (const s of sensors) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'eo-tel-card';
    b.dataset.sensor = s.id;
    b.title = `${s.id} — ${s.label}`;
    b.innerHTML = `
      <div class="row"><span class="id" title="${s.id}">${s.shortLabel} · ${s.id}</span><span class="cond" data-r="cond" hidden></span></div>
      <div class="row"><span><span class="val" data-r="val">—</span><span class="unit">${s.unit}</span></span><span class="state" data-r="state"></span></div>
      <div class="detail" data-r="detail"></div>
      <div class="trend" data-r="trend"></div>`;
    b.addEventListener('click', () => store.selectSensor(s.id));
    cardsEl.appendChild(b);
    cards.set(s.id, {
      root: b,
      id: b.querySelector('.id')!,
      val: b.querySelector('[data-r="val"]')!,
      state: b.querySelector('[data-r="state"]')!,
      cond: b.querySelector('[data-r="cond"]')!,
      detail: b.querySelector('[data-r="detail"]')!,
      trend: b.querySelector('[data-r="trend"]')!,
    });
  }
  const limitsNote = $('limits-note');

  for (const w of service.getChartWindows()) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = formatWindow(w);
    b.dataset.window = String(w);
    b.addEventListener('click', () => service.setChartWindowMs(w));
    windowsEl.appendChild(b);
  }

  // ---- simulation controls
  const unsubs: Array<() => void> = [];
  if (control) {
    const sel = $<HTMLSelectElement>('scenario-select');
    for (const sc of control.listScenarios()) {
      const opt = document.createElement('option');
      opt.value = sc.id;
      opt.textContent = `${sc.code} — ${sc.name}`;
      sel.appendChild(opt);
    }
    sel.addEventListener('change', () => control.selectScenario(sel.value));
    root.querySelector('[data-sim="play"]')!.addEventListener('click', () => control.play());
    root.querySelector('[data-sim="pause"]')!.addEventListener('click', () => control.pause());
    root.querySelector('[data-sim="speed1"]')!.addEventListener('click', () => control.setSpeed(1));
    root.querySelector('[data-sim="speed5"]')!.addEventListener('click', () => control.setSpeed(5));
    root.querySelector('[data-sim="reset"]')!.addEventListener('click', () => control.reset());
    unsubs.push(control.subscribeClock(() => scheduleRender()));
  }

  const setText = (el: HTMLElement, text: string) => {
    if (el.textContent !== text) el.textContent = text;
  };

  const chartSensorId = (): string => {
    const sel = store.getState().selection.sensorId;
    if (sel && sensorIds.has(sel)) {
      fallbackSensorId = sel;
      return sel;
    }
    return fallbackSensorId;
  };

  let active = false;
  let renderTimer: ReturnType<typeof setTimeout> | null = null;
  let clockTimer: ReturnType<typeof setInterval> | null = null;
  let lastRenderAt = 0;
  let hoverX: number | null = null;
  let layout: ChartLayout | null = null;

  function renderClock(): void {
    const clock: SimulationClockState | null = control?.getClockState() ?? null;
    const st = service.getState();
    setText(clockEl, formatClock(clock?.simTimeMs ?? st.referenceTimeMs));
    if (clock && control) {
      setText(playEl, `${clock.playing ? '▶ Playing' : '❚❚ Paused'} · ${clock.speed}×`);
      const sc = control.getScenario();
      setText(scenarioEl, `Scenario ${sc.code} — ${sc.name} (illustrative) · run ${clock.runId}`);
    } else {
      setText(playEl, st.connection.status);
      setText(scenarioEl, '');
    }
  }

  function renderChart(): void {
    if (!ctx) return;
    const sensorId = chartSensorId();
    const sensor = sensors.find((s) => s.id === sensorId);
    const series = service.getHistorySeries(sensorId);
    const snap = service.getSnapshot(sensorId);
    const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    const w = Math.max(200, Math.round(canvas.clientWidth * dpr));
    const h = Math.round(200 * dpr);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    ctx.clearRect(0, 0, w, h);
    if (!series || !sensor) {
      layout = null;
      return;
    }
    const thRule = monitoring?.getThresholdRule(sensorId) ?? null;
    const thresholds = thresholdLinesFor(thRule);
    const markers = monitoring
      ? alertMarkersFor(sensorId, monitoring.alerts.store.list(), series.windowStartMs, series.windowEndMs)
      : [];
    layout = drawTelemetryChart(ctx, { x: 0, y: 0, w, h }, series, {
      decimals: sensor.displayDecimals,
      range: service.getOperatingRange(sensorId),
      availability: snap?.availability ?? 'unknown',
      fontPx: Math.round(10.5 * dpr),
      notice: SIMULATED_TELEMETRY_NOTICE,
      hoverX,
      thresholds,
      markers,
      configVersion: thresholds.length > 0 ? (monitoring?.getConfiguration().version.version ?? null) : null,
    });
    canvas.title = hoverX !== null && layout ? describeHover(series, layout, hoverX, sensor) : '';
    if (thresholds.length > 0) {
      limitsNote.hidden = false;
      setText(limitsNote, `${ILLUSTRATIVE_LIMITS_NOTICE} · ${monitoring?.getConfiguration().version.version ?? ''}`);
    } else {
      limitsNote.hidden = true;
    }
  }

  function describeHover(series: NonNullable<ReturnType<TelemetryService['getHistorySeries']>>, l: ChartLayout, x: number, sensor: SensorDefinition): string {
    const p = nearestPoint(series, l, x);
    if (!p) return '';
    return p.status === 'valid' ? `${formatClock(p.t)} ${formatValue(p.value, sensor.displayDecimals)} ${sensor.unit}` : `${formatClock(p.t)} ${p.status}`;
  }

  function render(): void {
    renderTimer = null;
    lastRenderAt = performance.now();
    const st = service.getState();
    statusEl.hidden = st.status === 'ready';
    if (st.status !== 'ready') {
      setText(
        statusEl,
        st.status === 'error' ? `Telemetry unavailable: ${st.error ?? 'provider error'}` : st.status === 'loading' ? 'Loading telemetry…' : `Telemetry ${st.status}`
      );
    }
    setText(sourceEl, st.source ? `Source: ${st.source.label} (${st.source.kind}) · provider ${st.connection.status}` : '');
    renderClock();

    const selected = chartSensorId();
    for (const s of sensors) {
      const refs = cards.get(s.id)!;
      const d = describeReading(s, service.getSnapshot(s.id));
      const style = AVAILABILITY_STYLE[d.availability];
      setText(refs.val, d.primary);
      setText(refs.state, `${style.glyph} ${d.stateLabel}`);
      refs.state.style.color = style.color;
      refs.state.style.borderColor = style.color;
      refs.state.style.background = style.fill;
      refs.state.classList.toggle('dashed', style.dashed);
      refs.state.title = AVAILABILITY_DESCRIPTION[d.availability];
      refs.root.style.borderLeftColor = style.color;
      refs.root.classList.toggle('na', d.availability !== 'available');
      refs.root.classList.toggle('selected', s.id === selected);
      setText(refs.detail, d.detail);
      setText(refs.trend, d.trendText);
      const cond = monitoring?.getState().sensors.get(s.id) ?? null;
      if (cond) {
        const cs = SEVERITY_STYLE[cond.severity];
        refs.cond.hidden = false;
        setText(refs.cond, severityBadgeText(cond.severity));
        refs.cond.style.color = cs.color;
        refs.cond.style.borderColor = cs.color;
        refs.cond.style.background = cs.fill;
        refs.cond.title = `${cond.status}${cond.unverified ? ' · unverified' : ''}`;
        refs.root.style.boxShadow = cond.severity !== 'NORMAL' && cond.severity !== 'CANNOT_EVALUATE' ? `inset 0 0 0 1px ${cs.border}` : '';
      } else {
        refs.cond.hidden = true;
        refs.root.style.boxShadow = '';
      }
    }

    const sensor = sensors.find((s) => s.id === selected);
    const snap = service.getSnapshot(selected);
    if (sensor) {
      setText(chartTitle, `${sensor.id} · ${sensor.typeLabel} (${sensor.unit})`);
      const t = snap?.trend;
      const dec = sensor.displayDecimals;
      const stats: Array<[string, string]> = [
        ['Current', snap?.availability === 'available' ? `${formatValue(snap.currentValue, dec)}` : '—'],
        ['Min (15 min)', formatValue(t?.min, dec)],
        ['Max (15 min)', formatValue(t?.max, dec)],
        ['Mean (15 min)', formatValue(t?.mean, dec)],
        ['Rate', formatRate(t?.ratePerMinute ?? null, sensor.unit, dec)],
        ['Last valid', snap?.lastValid ? formatClock(snap.lastValid.sourceTimestampMs) : '—'],
      ];
      const html = stats.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
      const trendLine = t?.direction === 'unknown' && t.reason ? `<div style="grid-column: span 3"><dt>Trend</dt><dd>Unknown — ${t.reason}</dd></div>` : '';
      if (statsEl.innerHTML !== html + trendLine) statsEl.innerHTML = html + trendLine;
    }
    for (const b of windowsEl.querySelectorAll<HTMLButtonElement>('button')) {
      b.setAttribute('aria-pressed', String(Number(b.dataset.window) === st.chartWindowMs));
    }

    if (control) {
      const clock = control.getClockState();
      const sel = $<HTMLSelectElement>('scenario-select');
      if (sel.value !== clock.scenarioId) sel.value = clock.scenarioId;
      const press = (k: string, on: boolean) => root.querySelector(`[data-sim="${k}"]`)!.setAttribute('aria-pressed', String(on));
      press('play', clock.playing);
      press('pause', !clock.playing);
      press('speed1', clock.speed === 1);
      press('speed5', clock.speed === 5);
      setText($('scenario-desc'), control.getScenario().description);
    }
    renderChart();
  }

  function scheduleRender(): void {
    if (!active || renderTimer !== null) return;
    const wait = Math.max(0, TELEMETRY_UI_REFRESH.desktopDashboardMinIntervalMs - (performance.now() - lastRenderAt));
    renderTimer = setTimeout(render, wait);
  }

  unsubs.push(service.subscribe(() => scheduleRender()));
  if (monitoring) unsubs.push(monitoring.subscribe(() => scheduleRender()));
  unsubs.push(
    store.subscribe((s, prev) => {
      if (s.selection.sensorId !== prev.selection.sensorId) scheduleRender();
    })
  );

  const onMove = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    hoverX = (e.clientX - r.left) * (canvas.width / Math.max(1, r.width));
    renderChart();
  };
  const onLeave = () => {
    hoverX = null;
    renderChart();
  };
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerleave', onLeave);

  return {
    setActive(next) {
      if (next === active) return;
      active = next;
      if (active) {
        render();
        clockTimer = setInterval(renderClock, 500);
      } else {
        if (renderTimer !== null) clearTimeout(renderTimer);
        renderTimer = null;
        if (clockTimer !== null) clearInterval(clockTimer);
        clockTimer = null;
      }
    },
    getChartSensorId: chartSensorId,
    dispose() {
      this.setActive(false);
      for (const u of unsubs) u();
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerleave', onLeave);
      root.remove();
      style.remove();
    },
  };
}