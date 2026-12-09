/** Portal ↔ oilfield navigation helpers that preserve hash routing. */

export function navigateToOilfield(query: Record<string, string | undefined> = {}): void {
  const url = new URL(window.location.href);
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === '') url.searchParams.delete(key);
    else url.searchParams.set(key, value);
  }
  url.hash = '#/oilfield';
  const next = `${url.pathname}${url.search}${url.hash}`;
  if (`${location.pathname}${location.search}${location.hash}` === next) {
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    return;
  }
  location.assign(next);
}

export function navigateToPortal(route = '#/dashboard'): void {
  const hash = route.startsWith('#') ? route : `#${route.startsWith('/') ? route : `/${route}`}`;
  // Keep search for compatibility demos unless clearing oilfield-only panels is desired —
  // preserve search so reload of portal pages with scenario still works.
  if (location.hash === hash) {
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    return;
  }
  location.hash = hash;
}
