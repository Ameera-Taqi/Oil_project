/**
 * Immediate hover / focus labels for controls.
 * Prefer data-tip, then title, then aria-label. Suppresses the slow native title tooltip
 * while the custom tip is visible.
 */

const TIP_ATTR = 'data-tip';
const SAVED_TITLE = 'data-tip-title';

function tipText(el: Element): string {
  if (!(el instanceof HTMLElement)) return '';
  const explicit = el.getAttribute(TIP_ATTR)?.trim();
  if (explicit) return explicit;
  const title = el.getAttribute('title')?.trim() || el.getAttribute(SAVED_TITLE)?.trim();
  if (title) return title;
  const labelled = el.getAttribute('aria-label')?.trim();
  if (labelled && labelled.length > 2) return labelled;
  // Fall back to the visible control label when no richer tip is provided.
  if (el.matches('button, [role="button"]')) {
    const visible = el.innerText.replace(/\s+/g, ' ').trim();
    if (visible.length >= 2 && visible.length <= 80) return visible;
  }
  return '';
}

function isTipTarget(el: Element | null): el is HTMLElement {
  if (!(el instanceof HTMLElement)) return false;
  if (el.closest('[data-no-tip]')) return false;
  if (el.matches('button, [role="button"], [data-tip], .eo-insp-btn, .eo-insp-tab, .eo-insp-iconbtn, .eo-bar .eo-note, input[type="range"]')) {
    return tipText(el).length > 0;
  }
  return false;
}

export function installHoverTips(root: ParentNode = document): () => void {
  if (typeof document === 'undefined') return () => {};
  const tip = document.createElement('div');
  tip.className = 'eo-hover-tip';
  tip.setAttribute('role', 'tooltip');
  tip.hidden = true;
  document.body.append(tip);

  let active: HTMLElement | null = null;
  let hideTimer = 0;

  const place = (el: HTMLElement) => {
    const text = tipText(el);
    if (!text) { hide(); return; }
    tip.textContent = text;
    tip.hidden = false;
    const rect = el.getBoundingClientRect();
    const pad = 10;
    const tipRect = tip.getBoundingClientRect();
    let left = rect.left + rect.width / 2 - tipRect.width / 2;
    let top = rect.top - tipRect.height - 8;
    // Prefer above; if clipped, show below.
    if (top < pad) top = rect.bottom + 8;
    left = Math.min(Math.max(pad, left), window.innerWidth - tipRect.width - pad);
    tip.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
    tip.dataset.place = top < rect.top ? 'above' : 'below';
  };

  const show = (el: HTMLElement) => {
    window.clearTimeout(hideTimer);
    if (active && active !== el && active.hasAttribute(SAVED_TITLE)) {
      active.setAttribute('title', active.getAttribute(SAVED_TITLE)!);
      active.removeAttribute(SAVED_TITLE);
    }
    active = el;
    // Avoid the delayed native browser tooltip competing with the custom tip.
    if (el.hasAttribute('title')) {
      el.setAttribute(SAVED_TITLE, el.getAttribute('title')!);
      el.removeAttribute('title');
    }
    place(el);
  };

  const hide = () => {
    if (active?.hasAttribute(SAVED_TITLE)) {
      active.setAttribute('title', active.getAttribute(SAVED_TITLE)!);
      active.removeAttribute(SAVED_TITLE);
    }
    active = null;
    tip.hidden = true;
    tip.textContent = '';
  };

  const onOver = (event: Event) => {
    const raw = (event.target as Element | null)?.closest?.(
      'button, [role="button"], [data-tip], .eo-insp-btn, .eo-insp-tab, .eo-insp-iconbtn, .eo-bar .eo-note, input[type="range"]',
    ) ?? null;
    if (!isTipTarget(raw)) return;
    show(raw);
  };

  const onOut = (event: Event) => {
    const next = (event as PointerEvent).relatedTarget as Node | null;
    if (active && next && active.contains(next)) return;
    if (tip.contains(next)) return;
    hideTimer = window.setTimeout(hide, 40);
  };

  const onFocusIn = (event: Event) => {
    const target = event.target;
    if (!(target instanceof Element) || !isTipTarget(target)) return;
    show(target);
  };

  const onFocusOut = () => { hideTimer = window.setTimeout(hide, 40); };
  const onScroll = () => { if (active) hide(); };

  root.addEventListener('pointerover', onOver);
  root.addEventListener('pointerout', onOut);
  root.addEventListener('focusin', onFocusIn);
  root.addEventListener('focusout', onFocusOut);
  window.addEventListener('scroll', onScroll, true);
  window.addEventListener('resize', onScroll);

  if (!document.getElementById('eo-hover-tip-style')) {
    const style = document.createElement('style');
    style.id = 'eo-hover-tip-style';
    style.textContent = `
.eo-hover-tip {
  position: fixed; top: 0; left: 0; z-index: 10050; max-width: min(320px, calc(100vw - 24px));
  padding: 7px 10px; border-radius: 8px; pointer-events: none;
  background: rgba(12, 18, 26, 0.96); color: #f3f7fb;
  border: 1px solid rgba(217, 164, 65, 0.55);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
  font: 600 12px/1.35 system-ui, -apple-system, "Segoe UI", sans-serif;
  letter-spacing: 0.01em; white-space: normal; text-wrap: pretty;
}
.eo-hover-tip[hidden] { display: none !important; }
`;
    document.head.append(style);
  }

  return () => {
    window.clearTimeout(hideTimer);
    hide();
    tip.remove();
    root.removeEventListener('pointerover', onOver);
    root.removeEventListener('pointerout', onOut as EventListener);
    root.removeEventListener('focusin', onFocusIn);
    root.removeEventListener('focusout', onFocusOut);
    window.removeEventListener('scroll', onScroll, true);
    window.removeEventListener('resize', onScroll);
  };
}

/** Ensure a control has a hover tip source without relying only on visible label text. */
export function setControlTip(el: HTMLElement, text: string): void {
  const value = text.trim();
  if (!value) return;
  el.setAttribute(TIP_ATTR, value);
  if (!el.getAttribute('aria-label')) el.setAttribute('aria-label', value);
  el.title = value;
}
