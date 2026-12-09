/**
 * Hash-based router for EcoOil portal.
 * Hash routing keeps direct file / preview / tunnel hosts working without server rewrite rules.
 */
export type PortalRoute =
  | { name: 'dashboard' }
  | { name: 'assets' }
  | { name: 'asset'; assetId: string }
  | { name: 'monitoring' }
  | { name: 'alerts' }
  | { name: 'assessments' }
  | { name: 'assessment'; id: string }
  | { name: 'planning' }
  | { name: 'plan'; id: string }
  | { name: 'tools' }
  | { name: 'spare-parts' }
  | { name: 'reports' }
  | { name: 'report'; id: string }
  | { name: 'oilfield' }
  | { name: 'settings' }
  | { name: 'about' }
  | { name: 'not-found'; path: string };

export type RouteListener = (route: PortalRoute, previous: PortalRoute | null) => void;

export function parseHash(hash = typeof location !== 'undefined' ? location.hash : ''): PortalRoute {
  const raw = (hash.startsWith('#') ? hash.slice(1) : hash).trim();
  const path = (raw.startsWith('/') ? raw : `/${raw}`).replace(/\/+$/, '') || '/';
  const parts = path.split('/').filter(Boolean);
  if (parts.length === 0 || parts[0] === 'dashboard') return { name: 'dashboard' };
  if (parts[0] === 'assets' && parts.length === 1) return { name: 'assets' };
  if (parts[0] === 'assets' && parts[1]) return { name: 'asset', assetId: parts[1] };
  if (parts[0] === 'monitoring') return { name: 'monitoring' };
  if (parts[0] === 'alerts') return { name: 'alerts' };
  if (parts[0] === 'assessments' && parts.length === 1) return { name: 'assessments' };
  if (parts[0] === 'assessments' && parts[1]) return { name: 'assessment', id: parts[1] };
  if (parts[0] === 'planning' && parts.length === 1) return { name: 'planning' };
  if (parts[0] === 'planning' && parts[1]) return { name: 'plan', id: parts[1] };
  if (parts[0] === 'resources' && parts[1] === 'tools') return { name: 'tools' };
  if (parts[0] === 'resources' && (parts[1] === 'spare-parts' || parts[1] === 'spares')) return { name: 'spare-parts' };
  if (parts[0] === 'reports' && parts.length === 1) return { name: 'reports' };
  if (parts[0] === 'reports' && parts[1]) return { name: 'report', id: parts[1] };
  if (parts[0] === 'oilfield' || parts[0] === 'twin') return { name: 'oilfield' };
  if (parts[0] === 'settings') return { name: 'settings' };
  if (parts[0] === 'about') return { name: 'about' };
  return { name: 'not-found', path };
}

export function routeToHash(route: PortalRoute): string {
  switch (route.name) {
    case 'dashboard': return '#/dashboard';
    case 'assets': return '#/assets';
    case 'asset': return `#/assets/${encodeURIComponent(route.assetId)}`;
    case 'monitoring': return '#/monitoring';
    case 'alerts': return '#/alerts';
    case 'assessments': return '#/assessments';
    case 'assessment': return `#/assessments/${encodeURIComponent(route.id)}`;
    case 'planning': return '#/planning';
    case 'plan': return `#/planning/${encodeURIComponent(route.id)}`;
    case 'tools': return '#/resources/tools';
    case 'spare-parts': return '#/resources/spare-parts';
    case 'reports': return '#/reports';
    case 'report': return `#/reports/${encodeURIComponent(route.id)}`;
    case 'oilfield': return '#/oilfield';
    case 'settings': return '#/settings';
    case 'about': return '#/about';
    case 'not-found': return '#/dashboard';
  }
}

export function createRouter(onChange: RouteListener) {
  let current: PortalRoute | null = null;
  const emit = () => {
    const next = parseHash();
    const prev = current;
    current = next;
    onChange(next, prev);
  };
  const navigate = (route: PortalRoute | string, replace = false) => {
    const hash = typeof route === 'string'
      ? (route.startsWith('#') ? route : `#/${route.replace(/^#?\/?/, '')}`)
      : routeToHash(route);
    if (replace) location.replace(hash);
    else if (location.hash !== hash) location.hash = hash;
    else emit();
  };
  window.addEventListener('hashchange', emit);
  if (!location.hash || location.hash === '#' || location.hash === '#/') {
    location.replace('#/dashboard');
  } else {
    emit();
  }
  return {
    getRoute: () => current ?? parseHash(),
    navigate,
    dispose: () => window.removeEventListener('hashchange', emit),
  };
}
