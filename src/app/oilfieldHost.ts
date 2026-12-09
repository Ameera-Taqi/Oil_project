/**
 * Lazy Virtual Oilfield lifecycle.
 * Scene is SUSPENDED (not disposed) when returning to the portal so WebGL, XR handlers,
 * and workspace state survive; animation loop skips work while suspended unless XR is presenting.
 */
import type { ApplicationContext } from './applicationContext';

export type OilfieldHost = {
  show(): Promise<void>;
  hide(): void;
  isVisible(): boolean;
  isMounted(): boolean;
};

type Lifecycle = {
  suspend?: () => void;
  resume?: () => void;
  isMounted?: boolean;
};

declare global {
  interface Window {
    __ecoOilAppContext?: ApplicationContext;
    __ecoOilOilfieldLifecycle?: Lifecycle;
    __ecoOilOilfieldMountPromise?: Promise<void>;
  }
}

export function createOilfieldHost(ctx: ApplicationContext): OilfieldHost {
  window.__ecoOilAppContext = ctx;
  let visible = false;
  const host = document.createElement('div');
  host.className = 'eo-oilfield-host';
  host.setAttribute('aria-hidden', 'true');
  document.body.append(host);

  async function ensureMounted(): Promise<void> {
    if (window.__ecoOilOilfieldLifecycle?.isMounted) return;
    if (!window.__ecoOilOilfieldMountPromise) {
      window.__ecoOilOilfieldMountPromise = import('../main.js').then(() => waitForLifecycle(15_000));
    }
    await window.__ecoOilOilfieldMountPromise;
  }

  function waitForLifecycle(timeoutMs: number): Promise<void> {
    const start = performance.now();
    return new Promise((resolve, reject) => {
      const tick = () => {
        if (window.__ecoOilOilfieldLifecycle?.isMounted) {
          resolve();
          return;
        }
        if (performance.now() - start > timeoutMs) {
          reject(new Error('Virtual oilfield failed to register lifecycle within timeout.'));
          return;
        }
        requestAnimationFrame(tick);
      };
      tick();
    });
  }

  return {
    async show() {
      visible = true;
      host.setAttribute('aria-hidden', 'false');
      await ensureMounted();
      window.__ecoOilOilfieldLifecycle?.resume?.();
    },
    hide() {
      visible = false;
      host.setAttribute('aria-hidden', 'true');
      window.__ecoOilOilfieldLifecycle?.suspend?.();
    },
    isVisible: () => visible,
    isMounted: () => !!window.__ecoOilOilfieldLifecycle?.isMounted,
  };
}
