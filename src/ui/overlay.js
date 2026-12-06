import { BRAND, fullTitle } from '../config/branding.js';

/**
 * Presentation overlay: brand card (top-left), one compact control bar (bottom
 * centre) and a help card. Diagnostics stay available behind the Stats button.
 * Everything is plain DOM so the 3D view keeps every pixel it can.
 */

const CSS = `
.eo-ui { position: fixed; z-index: 15; font: 13px/1.3 system-ui, -apple-system, "Segoe UI", sans-serif; color: #eef2f5; }
.eo-glass { background: rgba(10, 16, 22, 0.58); backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px);
  border: 1px solid rgba(255, 255, 255, 0.14); border-radius: 12px; box-shadow: 0 6px 24px rgba(0, 0, 0, 0.25); }
.eo-brand { top: 14px; left: 14px; display: flex; align-items: center; gap: 10px; padding: 8px 14px 8px 10px; pointer-events: none; }
.eo-brand svg { flex: none; }
.eo-brand .t1 { font-weight: 700; font-size: 17px; letter-spacing: 0.2px; }
.eo-brand .t2 { font-size: 12px; opacity: 0.85; }
.eo-brand .t3 { font-size: 10.5px; opacity: 0.6; margin-top: 1px; }
.eo-bar { left: 50%; bottom: 14px; transform: translateX(-50%); display: flex; align-items: center; gap: 4px; padding: 5px;
  width: max-content; max-width: calc(100vw - 24px); box-sizing: border-box; flex-wrap: wrap; justify-content: center; }
.eo-bar button, .eo-help button { appearance: none; border: 0; background: transparent; color: inherit; font: inherit; cursor: pointer;
  padding: 7px 10px; border-radius: 8px; display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; }
.eo-bar button:hover { background: rgba(255, 255, 255, 0.1); }
.eo-bar button:focus-visible, .eo-help button:focus-visible { outline: 2px solid ${BRAND.colors.accent}; outline-offset: 1px; }
.eo-bar button[aria-pressed="true"] { background: rgba(255, 255, 255, 0.16); }
.eo-bar .sep { width: 1px; height: 22px; background: rgba(255, 255, 255, 0.16); margin: 0 3px; }
.eo-bar .eo-vr { background: ${BRAND.colors.primary}; font-weight: 650; padding: 7px 14px; }
.eo-bar .eo-vr:hover { background: ${BRAND.colors.primaryDark}; }
.eo-bar .eo-note { font-size: 12px; opacity: 0.75; padding: 0 10px; white-space: nowrap; cursor: help; }
.eo-month { display: inline-flex; align-items: center; }
.eo-month .lbl { min-width: 74px; text-align: center; font-variant-numeric: tabular-nums; }
.eo-month .dot { display: inline-block; width: 7px; height: 7px; border-radius: 50%; margin-right: 6px; vertical-align: 1px; }
.eo-sound { display: inline-flex; align-items: center; gap: 2px; padding-right: 6px; }
.eo-sound #sound-toggle { padding: 7px 8px; }
.eo-sound input[type=range] { width: 78px; accent-color: ${BRAND.colors.accent}; }
.eo-help { right: 14px; bottom: 70px; width: 300px; padding: 12px 14px; display: none; }
.eo-help.open { display: block; }
.eo-help h3 { margin: 0 0 6px; font-size: 13px; }
.eo-help ul { margin: 0 0 10px; padding-left: 16px; }
.eo-help li { margin: 2px 0; opacity: 0.9; }
.eo-help .close { position: absolute; top: 6px; right: 6px; padding: 4px 8px; }
.eo-help .foot { font-size: 11px; opacity: 0.6; }
.eo-toast { left: 50%; bottom: 74px; transform: translateX(-50%); padding: 7px 14px; pointer-events: none; transition: opacity 0.8s; }
#diagnostics { display: none; }
#diagnostics.show { display: block; }
@media (max-width: 980px) { .eo-bar .lbl-text { display: none; } .eo-sound input[type=range] { width: 64px; } }
@media (max-width: 640px) { .eo-brand .t3 { display: none; } }
`;

const ICON = {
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

function button(icon, text, title, onClick) {
  const b = el('button', '', `${icon}<span class="lbl-text">${text}</span>`);
  b.title = title;
  b.setAttribute('aria-label', title);
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    onClick();
  });
  return b;
}

/**
 * Enter VR button with the same session options as three's VRButton
 * (local-floor, bounded-floor, layers) and Quest's offerSession. Unsupported
 * devices get a quiet note instead of a disabled button.
 */
function vrEntry(renderer, slot) {
  const sessionInit = { optionalFeatures: ['local-floor', 'bounded-floor', 'layers'] };
  let current = null;
  const note = (text, title) => {
    const n = el('span', 'eo-note', text);
    n.title = title;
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
  btn.title = 'Enter immersive VR';
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (current) current.end();
    else navigator.xr.requestSession('immersive-vr', sessionInit).then(started).catch((err) => console.warn('XR session failed', err));
  });

  if (!('xr' in navigator)) {
    if (!window.isSecureContext) note('VR needs a secure (HTTPS) link', 'Open the HTTPS tunnel URL in the Meta Quest Browser to enter VR.');
    else note('VR on Meta Quest', 'This browser has no WebXR. Explore with the mouse here, or open the same link in the Meta Quest Browser for VR.');
    return;
  }
  navigator.xr.isSessionSupported('immersive-vr').then((ok) => {
    if (!ok) {
      note('VR on Meta Quest', 'No VR headset detected. Explore with the mouse here, or open the same link in the Meta Quest Browser for VR.');
      return;
    }
    slot.replaceChildren(btn);
    offer();
  }).catch(() => note('VR not available here', 'WebXR is blocked in this context.'));
}

export function createOverlay({ renderer, months, onPrevMonth, onNextMonth, onReset, onToggleWalk, onToggleStats, statsVisible }) {
  document.title = `${fullTitle()} — WebXR`;
  const style = document.createElement('style');
  // ?ui=0 hides the overlay (clean captures of the 3D view)
  const hidden = new URLSearchParams(location.search).get('ui') === '0';
  style.textContent = CSS + (hidden ? '.eo-ui { display: none !important; }' : '');
  document.head.appendChild(style);

  const brand = el('div', 'eo-ui eo-glass eo-brand', `${logo(34)}<div><div class="t1">${BRAND.name}</div>
    <div class="t2">${BRAND.product} · ${BRAND.facility}</div><div class="t3">${BRAND.disclaimer}</div></div>`);

  const bar = el('div', 'eo-ui eo-glass eo-bar');
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', 'Viewer controls');
  const vrSlot = el('span');
  vrEntry(renderer, vrSlot);

  const month = el('span', 'eo-month');
  const prev = button('‹', '', 'Previous month (←)', onPrevMonth);
  const next = button('›', '', 'Next month (→)', onNextMonth);
  const label = el('span', 'lbl');
  label.title = 'Simulation month (illustrative flaring data)';
  month.append(prev, label, next);

  const walk = button(ICON.walk, 'Walk', 'First-person walk mode (F): drag to look, W A S D to move', onToggleWalk);
  walk.setAttribute('aria-pressed', 'false');
  const reset = button(ICON.reset, 'Reset view', 'Return to the entrance view (R)', onReset);
  const sound = el('span', 'eo-sound');
  const help = button(ICON.help, '', 'Controls and help (H)', () => toggleHelp());
  const stats = button(ICON.stats, '', 'Performance diagnostics (`)', () => {
    const v = onToggleStats();
    stats.setAttribute('aria-pressed', String(v));
  });
  stats.setAttribute('aria-pressed', String(!!statsVisible));
  const sep = () => el('span', 'sep');
  bar.append(vrSlot, sep(), month, sep(), walk, reset, sep(), sound, help, stats);

  const helpCard = el('div', 'eo-ui eo-glass eo-help', `
    <button class="close" aria-label="Close help">✕</button>
    <h3>Desktop</h3>
    <ul><li>Drag to orbit · scroll to zoom</li><li><b>Walk</b> (F): drag to look, W A S D / ↑ ↓ to move, Shift to hurry</li>
    <li>← → change month · R reset view · M sound</li></ul>
    <h3>Meta Quest</h3>
    <ul><li>Left stick: walk (click to hurry)</li><li>Right stick: turn (click: smooth / 30° snap)</li>
    <li>Trigger / grip: next / previous month</li><li>B: back to entrance · Y: sound · X: diagnostics</li></ul>
    <div class="foot">${BRAND.disclaimer}</div>`);
  helpCard.setAttribute('role', 'dialog');
  helpCard.setAttribute('aria-label', 'Controls');
  helpCard.hidden = true;
  const toggleHelp = (open = !helpCard.classList.contains('open')) => {
    helpCard.classList.toggle('open', open);
    helpCard.hidden = !open;
    help.setAttribute('aria-pressed', String(open));
  };
  helpCard.querySelector('.close').addEventListener('click', () => toggleHelp(false));

  for (const node of [bar, helpCard]) {
    // keep orbit controls / walk look from reacting to clicks and wheel on the UI
    for (const ev of ['pointerdown', 'wheel']) node.addEventListener(ev, (e) => e.stopPropagation());
  }
  document.body.append(brand, bar, helpCard);

  const toast = el('div', 'eo-ui eo-glass eo-toast', 'Drag to look around · scroll to zoom · <b>Walk</b> to explore on foot');
  document.body.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = '0';
  }, 6500);
  setTimeout(() => toast.remove(), 7500);

  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement) return;
    if (e.key === 'h' || e.key === 'H') toggleHelp();
    if (e.key === 'Escape') toggleHelp(false);
  });

  return {
    soundSlot: sound,
    setMonth(i) {
      const m = months[i];
      const over = m.total > m.target;
      const [y, mo] = String(m.month).split('-').map(Number);
      const name = mo ? new Date(y, mo - 1, 1).toLocaleString('en', { month: 'short', year: 'numeric' }) : m.month;
      label.innerHTML = `<span class="dot" style="background:${over ? '#e57373' : '#81c784'}"></span>${name}`;
      label.title = `${name}: ${m.total} MMSCF flared (target ${m.target}), ${over ? 'above' : 'within'} target · illustrative data`;
    },
    setWalk(active) {
      walk.setAttribute('aria-pressed', String(active));
    },
    setStats(v) {
      stats.setAttribute('aria-pressed', String(v));
    },
  };
}
