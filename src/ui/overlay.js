import { BRAND, fullTitle } from '../config/branding.js';
import { installHoverTips } from './hoverTip.ts';

/**
 * Primary application overlay (Phase 3):
 * - Top-left EcoOil identity card ("Virtual Maintenance Pre-Job Planning & Assessment").
 * - Bottom-centre Mechanical Maintenance toolbar:
 *     Enter VR | Locate P-101 · Inspect Equipment · Exploded View · Sensors · Telemetry | Walk · Explore Site | Site Env · Sound · Help · Stats
 * - Secondary Site Environment popover preserving the monthly flaring simulation context.
 * - Help dialog documenting Desktop and Meta Quest controller bindings.
 */

const CSS = `
.eo-ui { position: fixed; z-index: 15; font: 13px/1.3 system-ui, -apple-system, "Segoe UI", sans-serif; color: #eef2f5; }
.eo-glass { background: rgba(10, 16, 22, 0.72); backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px);
  border: 1px solid rgba(255, 255, 255, 0.15); border-radius: 12px; box-shadow: 0 6px 24px rgba(0, 0, 0, 0.3); }
.eo-brand { top: 14px; left: 14px; display: flex; align-items: center; gap: 10px; padding: 8px 14px 8px 10px; pointer-events: none; max-width: min(520px, calc(100vw - 28px)); }
.eo-brand svg { flex: none; }
.eo-brand .t1 { font-weight: 700; font-size: 16.5px; letter-spacing: 0.2px; }
.eo-brand .t2 { font-size: 12px; color: #dbe7f0; font-weight: 500; }
.eo-brand .t3 { font-size: 10.5px; opacity: 0.68; margin-top: 1px; }
.eo-bar { left: 50%; bottom: 14px; transform: translateX(-50%); display: flex; align-items: center; gap: 4px; padding: 5px 6px;
  width: max-content; max-width: calc(100vw - 24px); box-sizing: border-box; flex-wrap: wrap; justify-content: center; }
.eo-bar button, .eo-help button, .eo-env-pop button { appearance: none; border: 0; background: transparent; color: inherit; font: inherit; cursor: pointer;
  padding: 7px 10px; border-radius: 8px; display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; }
.eo-bar button:hover, .eo-env-pop button:hover { background: rgba(255, 255, 255, 0.11); }
.eo-bar button:focus-visible, .eo-help button:focus-visible, .eo-env-pop button:focus-visible { outline: 2px solid ${BRAND.colors.accent}; outline-offset: 1px; }
.eo-bar button[aria-pressed="true"] { background: rgba(15, 107, 76, 0.72); box-shadow: inset 0 0 0 1px rgba(52, 211, 153, 0.55); }
.eo-bar .eo-cta { background: rgba(217, 164, 65, 0.18); border: 1px solid rgba(217, 164, 65, 0.45); font-weight: 600; }
.eo-bar .eo-cta:hover { background: rgba(217, 164, 65, 0.28); }
.eo-bar .sep { width: 1px; height: 22px; background: rgba(255, 255, 255, 0.16); margin: 0 3px; }
.eo-bar .eo-vr { background: ${BRAND.colors.primary}; font-weight: 650; padding: 7px 14px; }
.eo-bar .eo-vr:hover { background: ${BRAND.colors.primaryDark}; }
.eo-bar .eo-note { font-size: 12px; opacity: 0.75; padding: 0 10px; white-space: nowrap; cursor: help; }
.eo-month { display: inline-flex; align-items: center; gap: 2px; }
.eo-month .lbl { min-width: 82px; text-align: center; font-variant-numeric: tabular-nums; }
.eo-month .dot { display: inline-block; width: 7px; height: 7px; border-radius: 50%; margin-right: 6px; vertical-align: 1px; }
.eo-sound { display: inline-flex; align-items: center; gap: 2px; padding-right: 4px; }
.eo-sound #sound-toggle { padding: 7px 8px; }
.eo-sound input[type=range] { width: 70px; accent-color: ${BRAND.colors.accent}; }
.eo-env-pop { left: 50%; bottom: 70px; transform: translateX(-50%); padding: 10px 14px; display: none; min-width: 260px; }
.eo-env-pop.open { display: block; }
.eo-env-pop .hdr { font-size: 11px; text-transform: uppercase; letter-spacing: 0.4px; color: #94a3b8; margin-bottom: 6px; font-weight: 700; }
.eo-env-pop .row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.eo-env-pop .sub { font-size: 11px; color: #94a3b8; margin-top: 6px; }
.eo-help { right: 14px; bottom: 70px; width: 332px; padding: 12px 14px; display: none; z-index: 20; }
.eo-help.open { display: block; }
.eo-help h3 { margin: 0 0 5px; font-size: 12.5px; color: #fbbf24; text-transform: uppercase; letter-spacing: 0.3px; }
.eo-help ul { margin: 0 0 10px; padding-left: 16px; font-size: 12px; }
.eo-help li { margin: 3px 0; opacity: 0.92; }
.eo-help .close { position: absolute; top: 6px; right: 6px; padding: 4px 8px; }
.eo-help .foot { font-size: 11px; opacity: 0.65; }
.eo-toast { left: 50%; bottom: 74px; transform: translateX(-50%); padding: 7px 14px; pointer-events: none; transition: opacity 0.8s; text-align: center; }
.eo-badge {
  display: inline-flex; align-items: center; justify-content: center; min-width: 16px; height: 16px; margin-left: 4px;
  padding: 0 4px; border-radius: 8px; font: 700 10px/1 ui-monospace, Menlo, monospace;
  background: #b45309; color: #fff7ed; border: 1px solid #fbbf24;
}
#diagnostics { display: none; z-index: 19; }
#diagnostics.show { display: block; }
@media (max-width: 1120px) { .eo-bar .lbl-text { display: none; } .eo-sound input[type=range] { width: 58px; } }
@media (max-width: 640px) { .eo-brand .t3 { display: none; } }
`;

const ICON = {
  locate: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>',
  inspect: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16M13 9h5M13 13h5"/></svg>',
  explode: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 12h4M16 12h4M9 7l-3-3M15 7l3-3M9 17l-3 3M15 17l3 3"/><rect x="9" y="9" width="6" height="6" rx="1"/></svg>',
  telemetry: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 17l5-6 4 4 5-8 4 5"/><path d="M3 21h18"/></svg>',
  alerts: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3l9 16H3L12 3z"/><path d="M12 10v4M12 17h.01"/></svg>',
  planning: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M7 3h10v4H7z"/><path d="M5 5H3v16h18V5h-2M7 12h10M7 16h7"/></svg>',
  sensor: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M6.3 6.3a8 8 0 0 0 0 11.4M17.7 6.3a8 8 0 0 1 0 11.4"/></svg>',
  env: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3c2.5 3.5 4 6.2 4 8.5a4 4 0 1 1-8 0C8 9.2 9.5 6.5 12 3z"/><path d="M5 20h14"/></svg>',
  reset: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 3v6h6"/></svg>',
  walk: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="13" cy="4" r="2"/><path d="M9 21l2-6 3 3v3M7 12l3-4 4 1 3 3M11 15l1-4"/></svg>',
  help: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14"/><circle cx="12" cy="17.5" r=".6" fill="currentColor"/></svg>',
  stats: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
  vr: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 8h18v8h-6l-2-3h-2l-2 3H3z"/></svg>',
};

function logo(size) {
  const c = BRAND.colors;
  return `<svg width="${size}" height="${size}" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="19" fill="${c.primary}"/>
  <path d="M20 8c5 6.5 7.5 10.5 7.5 14a7.5 7.5 0 0 1-15 0C12.5 18.5 15 14.5 20 8z" fill="#fff"/><rect x="11" y="31" width="18" height="2" fill="${c.accent}"/></svg>`;
}

function el(tag, cls, html) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  return e;
}

function button(icon, text, title, onClick, extraCls = '') {
  const b = el('button', extraCls, text ? `${icon}<span class="lbl-text">${text}</span>` : icon);
  b.title = title;
  b.setAttribute('data-tip', title);
  b.setAttribute('aria-label', title);
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    onClick();
  });
  return b;
}

function vrEntry(renderer, slot) {
  const sessionInit = { optionalFeatures: ['local-floor', 'bounded-floor', 'layers'] };
  let current = null;
  const note = (text, title) => {
    const n = el('span', 'eo-note', text);
    n.title = title;
    n.setAttribute('data-tip', title);
    slot.replaceChildren(n);
  };
  const started = async (session) => {
    session.addEventListener('end', ended);
    await renderer.xr.setSession(session);
    current = session;
    btn.lastChild.textContent = 'Exit VR';
  };
  const ended = () => {
    current?.removeEventListener('end', ended);
    current = null;
    btn.lastChild.textContent = 'Enter VR';
    offer();
  };
  const offer = () => {
    if (navigator.xr?.offerSession) navigator.xr.offerSession('immersive-vr', sessionInit).then(started).catch(() => {});
  };
  const btn = el('button', 'eo-vr', `${ICON.vr}<span>Enter VR</span>`);
  btn.id = 'VRButton';
  btn.title = 'Enter immersive VR on a supported headset (Meta Quest Browser over HTTPS)';
  btn.setAttribute('data-tip', btn.title);
  btn.setAttribute('aria-label', btn.title);
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (current) current.end();
    else navigator.xr.requestSession('immersive-vr', sessionInit).then(started).catch((err) => console.warn('XR session failed', err));
  });

  if (!('xr' in navigator)) {
    if (!window.isSecureContext) note('VR needs HTTPS link', 'Open the HTTPS tunnel URL in the Meta Quest Browser to enter VR.');
    else note('VR on Meta Quest', 'Explore with desktop controls here, or open the HTTPS link in Meta Quest Browser for VR.');
    return;
  }
  navigator.xr.isSessionSupported('immersive-vr').then((ok) => {
    if (!ok) {
      note('VR on Meta Quest', 'No VR headset detected. Explore here or open the HTTPS link on Meta Quest.');
      return;
    }
    slot.replaceChildren(btn);
    offer();
  }).catch(() => note('VR not available', 'WebXR is blocked in this context.'));
}

export function createOverlay({
  renderer,
  months,
  onPrevMonth,
  onNextMonth,
  onLocateP101,
  onToggleInspect,
  onToggleExplode,
  onToggleSensors,
  onOpenTelemetry,
  onOpenAlerts,
  onOpenAssessment,
  onOpenPlanning,
  onReset,
  onToggleWalk,
  onToggleStats,
  statsVisible,
}) {
  document.title = `${BRAND.name} — ${BRAND.product}`;
  document.body.classList.toggle('eo-diag-open', !!statsVisible);
  const style = document.createElement('style');
  const hidden = new URLSearchParams(location.search).get('ui') === '0';
  style.textContent = CSS + (hidden ? '.eo-ui { display: none !important; }' : '');
  document.head.appendChild(style);

  const brand = el('div', 'eo-ui eo-glass eo-brand', `${logo(36)}<div><div class="t1">${BRAND.name}</div>
    <div class="t2">${BRAND.product}</div><div class="t3">${BRAND.facility} · ${BRAND.disclaimer}</div></div>`);

  const bar = el('div', 'eo-ui eo-glass eo-bar');
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', 'Mechanical maintenance & viewer controls');
  const vrSlot = el('span');
  vrEntry(renderer, vrSlot);

  // Primary Mechanical Maintenance actions
  const locateBtn = button(ICON.locate, 'Locate P-101', 'Go to P-101 Crude Transfer Pump in GC-1 (P)', onLocateP101, 'eo-cta');
  const inspectBtn = button(ICON.inspect, 'Inspect P-101', 'Open Mechanical Equipment Inspection Workspace (I)', onToggleInspect);
  inspectBtn.setAttribute('aria-pressed', 'false');
  const explodeBtn = button(ICON.explode, 'Exploded View', 'Toggle P-101 Exploded View (E)', onToggleExplode);
  explodeBtn.setAttribute('aria-pressed', 'false');
  const sensorsBtn = button(ICON.sensor, 'Sensors', 'Show/hide P-101 Spatial Sensor Locations (S)', onToggleSensors);
  sensorsBtn.setAttribute('aria-pressed', 'false');
  const telemetryBtn = button(ICON.telemetry, 'Telemetry', 'P-101 simulated telemetry dashboard (T) — not live data', onOpenTelemetry);
  telemetryBtn.setAttribute('aria-pressed', 'false');
  const alertsBtn = button(ICON.alerts, 'Alerts', 'P-101 rule-based Alert Center (A) — illustrative monitoring indications', onOpenAlerts ?? (() => {}));
  alertsBtn.setAttribute('aria-pressed', 'false');
  const alertsBadge = el('span', 'eo-badge');
  alertsBadge.hidden = true;
  alertsBtn.append(alertsBadge);
  const assessBtn = button(ICON.inspect, 'Assess', 'Open virtual assessment (V) — physical verification required', onOpenAssessment ?? (() => {}));
  assessBtn.setAttribute('aria-pressed', 'false');
  const planningBtn = button(ICON.planning, 'Plan', 'Open pre-job planning workspace — not maintenance authorization', onOpenPlanning ?? (() => {}));
  planningBtn.setAttribute('aria-pressed', 'false');

  // Exploration & navigation
  const walk = button(ICON.walk, 'Walk', 'First-person walk mode (F): drag to look, W A S D to move', onToggleWalk);
  walk.setAttribute('aria-pressed', 'false');
  const reset = button(ICON.reset, 'Explore Site', 'Return to main oilfield entrance view (R)', onReset);

  // Secondary Site Environment popover (flaring month context)
  const envPop = el('div', 'eo-ui eo-glass eo-env-pop');
  const envHdr = el('div', 'hdr', 'Site Environment Context (Secondary)');
  const envRow = el('div', 'row');
  const monthWrap = el('span', 'eo-month');
  const prev = button('‹', '', 'Previous flaring simulation month (←)', onPrevMonth);
  const next = button('›', '', 'Next flaring simulation month (→)', onNextMonth);
  const label = el('span', 'lbl');
  monthWrap.append(prev, label, next);
  envRow.append(el('span', '', 'Flaring Month:'), monthWrap);
  const envSub = el('div', 'sub', 'Adjusts FL-101 flare intensity & entrance station chart.');
  envPop.append(envHdr, envRow, envSub);

  const envBtn = button(ICON.env, 'Site Env', 'Secondary site environment & flaring month controls', () => {
    const open = !envPop.classList.contains('open');
    envPop.classList.toggle('open', open);
    envBtn.setAttribute('aria-pressed', String(open));
  });
  envBtn.setAttribute('aria-pressed', 'false');

  const sound = el('span', 'eo-sound');
  const help = button(ICON.help, '', 'Controls and help (H)', () => toggleHelp());
  const stats = button(ICON.stats, '', 'Performance diagnostics (`)', () => {
    const v = onToggleStats();
    stats.setAttribute('aria-pressed', String(v));
    document.body.classList.toggle('eo-diag-open', v);
  });
  stats.setAttribute('aria-pressed', String(!!statsVisible));

  const portalBtn = button(
    '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 6h16M4 12h16M4 18h10"/><path d="M14 18l6-6-6-6"/></svg>',
    'Portal',
    'Return to Maintenance Web Portal (preserves simulation and draft records)',
    () => {
      if (renderer.xr.isPresenting) {
        console.warn('[EcoOil] Exit immersive VR before returning to the portal.');
        return;
      }
      location.hash = '#/dashboard';
    },
    'eo-cta',
  );

  const sep = () => el('span', 'sep');
  bar.append(
    vrSlot,
    sep(),
    portalBtn,
    locateBtn,
    inspectBtn,
    explodeBtn,
    sensorsBtn,
    telemetryBtn,
    alertsBtn,
    assessBtn,
    planningBtn,
    sep(),
    walk,
    reset,
    sep(),
    envBtn,
    sound,
    help,
    stats
  );

  const helpCard = el('div', 'eo-ui eo-glass eo-help', `
    <button class="close" aria-label="Close help">✕</button>
    <h3>Desktop Controls</h3>
    <ul>
      <li><b>Click</b> P-101 component or sensor marker to inspect</li>
      <li><b>Drag</b> to orbit · <b>Scroll</b> to zoom · <b>Walk (F)</b>: WASD + mouse</li>
      <li><b>P</b> Locate P-101 · <b>I</b> Inspect · <b>E</b> Explode · <b>S</b> Sensors · <b>T</b> Telemetry · <b>A</b> Alerts · <b>R</b> Entrance</li>
      <li><b>Telemetry</b> is simulated demonstration data, not live industrial data</li>
      <li><b>Alerts</b> are rule-based inspection indications with illustrative limits — not confirmed diagnoses</li>
      <li><b>V · Assess</b>: create or resume a virtual assessment. Choose Place annotation, then click a component surface. Physical verification is required.</li>
      <li><b>Plan</b>: prepare tools, potential spare parts, checklist status and outstanding requirements. It is not maintenance authorization.</li>
      <li><b>Site Env</b> (or ← →): secondary flaring month simulation</li>
    </ul>
    <h3>Meta Quest WebXR Controls</h3>
    <ul>
      <li><b>Trigger</b>: select equipment, components, sensors & spatial UI</li>
      <li><b>Right A</b>: toggle spatial workspace (Inspection / Telemetry / Alerts / Assessment / Planning). Use Trigger for panel actions; enter free text on desktop.</li>
      <li><b>Right B</b>: return to main entrance</li>
      <li><b>Left Stick</b>: walk (click to boost) · <b>Right Stick</b>: turn (click: 30° snap)</li>
      <li><b>Left X</b>: diagnostics · <b>Left Y</b>: audio mute</li>
    </ul>
    <div class="foot">${fullTitle()} · ${BRAND.disclaimer}</div>`);
  helpCard.setAttribute('role', 'dialog');
  helpCard.setAttribute('aria-label', 'Controls');
  helpCard.hidden = true;
  const toggleHelp = (open = !helpCard.classList.contains('open')) => {
    helpCard.classList.toggle('open', open);
    helpCard.hidden = !open;
    help.setAttribute('aria-pressed', String(open));
  };
  helpCard.querySelector('.close').addEventListener('click', () => toggleHelp(false));

  for (const node of [bar, helpCard, envPop]) {
    for (const ev of ['pointerdown', 'pointermove', 'pointerup', 'wheel']) {
      node.addEventListener(ev, (e) => e.stopPropagation());
    }
  }
  document.body.append(brand, bar, envPop, helpCard);
  installHoverTips(document);

  const toast = el(
    'div',
    'eo-ui eo-glass eo-toast',
    'Click <b>Locate P-101</b> to inspect the Crude Transfer Pump Digital Twin, or explore the oilfield freely'
  );
  document.body.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = '0';
  }, 6500);
  setTimeout(() => toast.remove(), 7500);

  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement) return;
    if (e.key === 'h' || e.key === 'H') toggleHelp();
    if (e.key === 'Escape') {
      toggleHelp(false);
      envPop.classList.remove('open');
      envBtn.setAttribute('aria-pressed', 'false');
    }
  });

  return {
    soundSlot: sound,
    setMonth(i) {
      const m = months[i];
      const over = m.total > m.target;
      const [y, mo] = String(m.month).split('-').map(Number);
      const name = mo ? new Date(y, mo - 1, 1).toLocaleString('en', { month: 'short', year: 'numeric' }) : m.month;
      label.innerHTML = `<span class="dot" style="background:${over ? '#e57373' : '#81c784'}"></span>${name}`;
      label.title = `${name}: ${m.total} MMSCF flared (target ${m.target}), ${over ? 'above' : 'within'} target · illustrative site context`;
    },
    setWalk(active) {
      walk.setAttribute('aria-pressed', String(active));
    },
    setStats(v) {
      stats.setAttribute('aria-pressed', String(v));
      document.body.classList.toggle('eo-diag-open', v);
    },
    syncTwinState(twinState, telemetryOpen = false, alertsOpen = false, assessmentOpen = false, planningOpen = false) {
      inspectBtn.setAttribute('aria-pressed', String(twinState.workspaceOpen && !telemetryOpen && !alertsOpen && !assessmentOpen && !planningOpen));
      assessBtn.setAttribute('aria-pressed', String(assessmentOpen));
      planningBtn.setAttribute('aria-pressed', String(planningOpen));
      telemetryBtn.setAttribute('aria-pressed', String(telemetryOpen));
      alertsBtn.setAttribute('aria-pressed', String(alertsOpen));
      explodeBtn.setAttribute('aria-pressed', String(twinState.mode === 'exploded'));
      sensorsBtn.setAttribute('aria-pressed', String(twinState.showSensorLocations));
    },
    setAlertCount(n) {
      if (n > 0) {
        alertsBadge.hidden = false;
        alertsBadge.textContent = String(n);
        alertsBtn.title = `P-101 Alert Center (A) — ${n} open indication${n === 1 ? '' : 's'}`;
      } else {
        alertsBadge.hidden = true;
        alertsBadge.textContent = '';
        alertsBtn.title = 'P-101 rule-based Alert Center (A) — illustrative monitoring indications';
      }
    },
  };
}
