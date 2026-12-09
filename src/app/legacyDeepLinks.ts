/**
 * Preserve Phase 4–7 query-parameter demonstration links.
 * When search params indicate oilfield/workspace intent and no portal hash is set,
 * route to #/oilfield while keeping the original query string intact.
 */
export function shouldOpenOilfieldFromSearch(search = location.search, hash = location.hash): boolean {
  if (hash && hash !== '#' && hash !== '#/' && !hash.startsWith('#/oilfield')) {
    // Explicit portal hash wins unless it is oilfield.
    if (parsePortalOnly(hash)) return false;
  }
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  if (params.has('panel') || params.has('assessment') || params.has('plan')) return true;
  if (params.get('asset')?.toUpperCase() === 'P-101' && (params.has('sensors') || params.has('scenario') || params.has('view'))) {
    // Competition entry often uses asset+scenario without panel — open oilfield.
    if (!hash || hash === '#' || hash === '#/' || hash.startsWith('#/oilfield')) return true;
  }
  if (params.has('vr') || params.get('view')) return true;
  return false;
}

function parsePortalOnly(hash: string): boolean {
  const path = hash.replace(/^#/, '');
  if (!path || path === '/') return false;
  return !path.startsWith('/oilfield');
}

/** Apply legacy → oilfield hash without dropping query parameters. */
export function applyLegacyDeepLinkCompatibility(): { redirected: boolean; reason: string } {
  if (shouldOpenOilfieldFromSearch()) {
    if (!location.hash.startsWith('#/oilfield')) {
      location.replace(`#/oilfield${location.search ? '' : ''}`);
      // location.replace with hash only — search already present on URL
      if (location.hash !== '#/oilfield') location.hash = '#/oilfield';
      return { redirected: true, reason: 'Mapped legacy query deep link to #/oilfield (search params preserved).' };
    }
  }
  return { redirected: false, reason: 'No legacy oilfield redirect required.' };
}
