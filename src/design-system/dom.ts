export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K, className = '', text = '',
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

export function clear(node: HTMLElement): void {
  node.replaceChildren();
}

export function badge(text: string, tone: 'neutral' | 'ok' | 'warn' | 'danger' | 'info' = 'neutral'): HTMLSpanElement {
  return el('span', `eo-badge eo-badge-${tone}`, text);
}

export function emptyState(title: string, detail: string, action?: HTMLElement): HTMLElement {
  const box = el('div', 'eo-empty');
  box.append(el('h3', '', title), el('p', '', detail));
  if (action) box.append(action);
  return box;
}

export function pageHeader(title: string, subtitle: string, actions?: HTMLElement[]): HTMLElement {
  const head = el('header', 'eo-page-header');
  const copy = el('div');
  copy.append(el('h1', '', title), el('p', 'eo-muted', subtitle));
  head.append(copy);
  if (actions?.length) {
    const row = el('div', 'eo-page-actions');
    for (const a of actions) row.append(a);
    head.append(row);
  }
  return head;
}

export function metricCard(label: string, value: string | number, hint = ''): HTMLElement {
  const card = el('article', 'eo-metric');
  card.append(el('div', 'eo-metric-label', label), el('div', 'eo-metric-value', String(value)));
  if (hint) card.append(el('div', 'eo-metric-hint', hint));
  return card;
}

export function button(label: string, onClick: () => void, opts: { primary?: boolean; tip?: string } = {}): HTMLButtonElement {
  const b = el('button', opts.primary ? 'eo-btn eo-btn-primary' : 'eo-btn', label);
  b.type = 'button';
  const tip = opts.tip ?? label;
  b.title = tip;
  b.setAttribute('data-tip', tip);
  b.setAttribute('aria-label', tip);
  b.addEventListener('click', onClick);
  return b;
}
