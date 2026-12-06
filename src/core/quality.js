import * as THREE from 'three';

const params = new URLSearchParams(location.search);
const ua = navigator.userAgent;

/** Best guess of the headset from the browser UA (Meta Quest Browser includes the model). */
export const DEVICE = /Quest 3/i.test(ua) ? 'quest3' : /Quest/i.test(ua) || /OculusBrowser/i.test(ua) ? 'quest2' : 'desktop';

/**
 * Quality profiles. Desktop renders one view at 60+ Hz; VR renders two views
 * at 72-90 Hz on a mobile GPU, so it gets a smaller shadow map, shorter detail
 * distance and less ground clutter. Counts are fixed at load (no rebuilds);
 * the adaptive controller only toggles cheap runtime settings.
 */
export const PROFILES = {
  desktop: {
    name: 'desktop', pixelRatioCap: 2, shadowMapSize: 2048, shadowExtent: 55, detailDistance: 340, pumpjackLod: 120,
    pebbles: 2600, outcrops: 46, rockDetail: 2, shrubs: 1500, shrubShadows: true, framebufferScale: 1,
  },
  low: {
    name: 'low', pixelRatioCap: 1.25, shadowMapSize: 1024, shadowExtent: 40, detailDistance: 180, pumpjackLod: 60,
    pebbles: 1200, outcrops: 30, rockDetail: 1, shrubs: 700, shrubShadows: false, framebufferScale: 1,
  },
  vr: {
    name: 'vr', pixelRatioCap: 1, shadowMapSize: 1024, shadowExtent: 38, detailDistance: 150, pumpjackLod: 70,
    pebbles: 1500, outcrops: 34, rockDetail: 1, shrubs: 800, shrubShadows: false,
    framebufferScale: DEVICE === 'quest3' ? 1.2 : 1.0,
  },
};

export function pickProfile() {
  const forced = params.get('quality');
  if (forced && PROFILES[forced]) return PROFILES[forced];
  // headset browsers load the scene for VR from the start (counts are fixed at load)
  return DEVICE === 'desktop' ? PROFILES.desktop : PROFILES.vr;
}

export function framebufferScale(profile) {
  const fb = parseFloat(params.get('fb'));
  return Number.isFinite(fb) && fb > 0.4 && fb < 2 ? fb : profile.framebufferScale;
}

/**
 * Directional sun whose shadow frustum follows the viewer, snapped to shadow
 * texels so static shadows do not shimmer while walking.
 *
 * The shadow map is cached: the frustum only recentres once the viewer has
 * drifted RECENTRE x extent from its centre, and `dirty` reports when the map
 * must be redrawn (moved, resized or explicitly invalidated). The caller adds
 * a reduced refresh rate for animated casters.
 */
const RECENTRE = 0.15;
export function createSun(scene, sunDirection, profile) {
  const sun = new THREE.DirectionalLight(0xffcf9e, 7.5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(profile.shadowMapSize, profile.shadowMapSize);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.05;
  const cam = sun.shadow.camera;
  cam.near = 1;
  cam.far = 320;
  scene.add(sun, sun.target);

  const lightRot = new THREE.Matrix4().lookAt(new THREE.Vector3(), sunDirection.clone().negate(), new THREE.Vector3(0, 1, 0));
  const inv = lightRot.clone().invert();
  const p = new THREE.Vector3();
  const aim = new THREE.Vector3(Infinity, 0, 0);
  let extent = 0;
  let dirty = true;

  return {
    light: sun,
    /** Ground point the shadow frustum is centred on. */
    centre: sun.target.position,
    get extent() {
      return extent;
    },
    /** True once after the shadow map needs a redraw. */
    takeDirty() {
      const d = dirty;
      dirty = false;
      return d;
    },
    invalidate() {
      dirty = true;
    },
    setExtent(e) {
      if (e === extent) return;
      extent = e;
      Object.assign(cam, { left: -e, right: e, top: e, bottom: -e });
      cam.updateProjectionMatrix();
      aim.set(Infinity, 0, 0);
      dirty = true;
    },
    setMapSize(size) {
      if (sun.shadow.mapSize.x === size) return;
      sun.shadow.mapSize.set(size, size);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
      dirty = true;
    },
    follow(viewer, forward) {
      // centre the frustum a little ahead of the viewer, where shadows are looked at
      p.copy(viewer).addScaledVector(forward, extent * 0.35);
      if (p.distanceToSquared(aim) < (extent * RECENTRE) ** 2) return;
      aim.copy(p);
      dirty = true;
      p.applyMatrix4(inv);
      const texel = (extent * 2) / sun.shadow.mapSize.x;
      p.x = Math.round(p.x / texel) * texel;
      p.y = Math.round(p.y / texel) * texel;
      p.applyMatrix4(lightRot);
      sun.target.position.copy(p);
      sun.position.copy(p).addScaledVector(sunDirection, 160);
      sun.target.updateMatrixWorld();
    },
  };
}

/**
 * Adaptive quality: measures average frame time over 2 s windows and steps
 * between levels with hysteresis. Every step is a runtime toggle with no
 * shader recompiles: shadow casters, detail distance, shadow resolution,
 * pixel ratio (desktop) or fixed foveation (VR).
 */
export function createAdaptiveQuality({ renderer, profile, sun, shrubs, detail, enabled = params.get('adaptive') !== '0' }) {
  const levels = [
    { detail: 1, shadowScale: 1, shrubShadows: profile.shrubShadows, pixel: 1, foveation: 0.6 },
    { detail: 0.8, shadowScale: 1, shrubShadows: false, pixel: 0.9, foveation: 0.8 },
    { detail: 0.6, shadowScale: 0.5, shrubShadows: false, pixel: 0.8, foveation: 1 },
    { detail: 0.45, shadowScale: 0.5, shrubShadows: false, pixel: 0.7, foveation: 1 },
  ];
  let level = 0;
  let acc = 0;
  let frames = 0;
  let goodTime = 0;
  let lastChange = 0;
  let clock = 0;
  let floor = 0;
  let stepUpAt = 0;
  const state = { level, target: 60, fps: 0, detailDistance: profile.detailDistance };

  function apply() {
    const L = levels[level];
    state.level = level;
    state.detailDistance = profile.detailDistance * L.detail;
    if (shrubs) shrubs.castShadow = L.shrubShadows;
    sun.setMapSize(Math.round(profile.shadowMapSize * L.shadowScale));
    sun.invalidate();
    if (renderer.xr.isPresenting) renderer.xr.setFoveation(L.foveation);
    else renderer.setPixelRatio(Math.min(window.devicePixelRatio, profile.pixelRatioCap) * L.pixel);
  }
  apply();

  const tmp = new THREE.Vector3();
  return {
    state,
    apply,
    reset() {
      level = 0;
      floor = 0;
      stepUpAt = 0;
      apply();
    },
    update(dt, viewer) {
      clock += dt;
      // distance culling of small hardware batches
      for (const m of detail) {
        tmp.copy(m.geometry.boundingSphere.center);
        m.visible = tmp.distanceTo(viewer) - m.geometry.boundingSphere.radius < state.detailDistance;
      }
      acc += dt;
      frames++;
      if (acc < 2) return;
      const fps = frames / acc;
      acc = 0;
      frames = 0;
      state.fps = fps;
      const session = renderer.xr.getSession();
      state.target = session ? session.frameRate ?? 72 : 60;
      if (!enabled || clock - lastChange < 4) return;
      if (fps < state.target * 0.9 && level < levels.length - 1) {
        // a level that just failed after stepping up is not retried (prevents oscillation)
        if (stepUpAt && clock - stepUpAt < 12) floor = level + 1;
        stepUpAt = 0;
        level++;
        lastChange = clock;
        goodTime = 0;
        apply();
      } else if (fps > state.target * 0.97) {
        goodTime += 2;
        if (goodTime >= 12 && level > floor) {
          stepUpAt = clock;
          level--;
          lastChange = clock;
          goodTime = 0;
          apply();
        }
      } else {
        goodTime = 0;
      }
    },
  };
}
