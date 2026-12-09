/**
 * EcoOil Phase 8 entry — Maintenance Web Portal first; Virtual Oilfield lazy-loaded.
 */
import { applyLegacyDeepLinkCompatibility } from './legacyDeepLinks';
import { getApplicationContext } from './applicationContext';
import { createPortalApp } from '../portal/portalApp';
import { createOilfieldHost } from './oilfieldHost';
import { BRAND, portalTitle } from '../config/branding.js';
import '../design-system/tokens.css';

async function boot() {
  document.title = portalTitle();
  document.documentElement.lang = 'en';
  document.documentElement.classList.add('eo-portal-mode');

  applyLegacyDeepLinkCompatibility();

  const ctx = await getApplicationContext(location.search);
  (window as Window & { __ecoOilAppContext?: typeof ctx }).__ecoOilAppContext = ctx;

  const portalHost = document.createElement('div');
  portalHost.id = 'eo-portal-host';
  document.body.append(portalHost);

  const portal = createPortalApp(ctx, portalHost);
  const oilfield = createOilfieldHost(ctx);

  const sync = async () => {
    const hash = location.hash || '#/dashboard';
    if (hash.startsWith('#/oilfield') || hash.startsWith('#/twin')) {
      document.documentElement.classList.add('eo-oilfield-mode');
      document.documentElement.classList.remove('eo-portal-mode');
      document.title = `${BRAND.name} — Virtual Oilfield`;
      await oilfield.show();
    } else {
      document.documentElement.classList.add('eo-portal-mode');
      document.documentElement.classList.remove('eo-oilfield-mode');
      oilfield.hide();
    }
  };

  window.addEventListener('hashchange', () => { void sync(); });
  await sync();

  (window as Window & { ecoOilPortal?: unknown }).ecoOilPortal = {
    context: ctx,
    portal,
    oilfield,
  };
}

boot().catch((error) => {
  console.error('[EcoOil] Bootstrap failed', error);
  const box = document.createElement('pre');
  box.style.cssText = 'padding:24px;font:14px/1.4 ui-monospace,monospace;white-space:pre-wrap;color:#b42318';
  box.textContent = `EcoOil failed to start:\n${error instanceof Error ? error.message : String(error)}`;
  document.body.replaceChildren(box);
});
