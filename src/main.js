import * as THREE from 'three';
import { VRButton } from 'three/examples/jsm/webxr/VRButton.js';
import { XRControllerModelFactory } from 'three/examples/jsm/webxr/XRControllerModelFactory.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { months } from './data.js';
import { createSky } from './environment/sky.js';
import { createTerrain, heightAt } from './environment/terrain.js';
import { createVegetation } from './environment/vegetation.js';
import { createClouds } from './environment/clouds.js';
import { updateWind } from './environment/wind.js';
import {
  DESKTOP_START, SPAWN, SPAWN_LOOK_AT, STATION_POSITION, SUN_DIRECTION, WALK_CENTER, WALK_RADIUS,
} from './environment/layout.js';
import { loadKit } from './oilfield/kit.js';
import { buildOilfield } from './oilfield/index.js';
import { createFlare } from './effects/flare.js';
import { createAmbience } from './audio/ambience.js';
import { createWalkBlockers } from './core/walk.js';
import { DEVICE, PROFILES, createAdaptiveQuality, createSun, framebufferScale, pickProfile } from './core/quality.js';
import { createDiagnostics } from './diagnostics.js';
import { createLoadingStatus } from './loadingStatus.js';

const params = new URLSearchParams(location.search);
const profile = pickProfile();
const FRAMEBUFFER_SCALE = framebufferScale(profile);

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, profile.pixelRatioCap));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.5; // the Preetham sky is HDR; this matches its radiance scale
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.xr.enabled = true;
renderer.xr.setFramebufferScaleFactor(FRAMEBUFFER_SCALE);
document.body.appendChild(renderer.domElement);
document.body.appendChild(VRButton.createButton(renderer));

const scene = new THREE.Scene();
// dusty horizon haze: fog colour matches the low sky so distant dunes dissolve into it
scene.fog = new THREE.Fog(0xd3c3aa, 150, 1450);

const groundAt = (x, z) => heightAt(x, z);
const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.05, 2500);
// ?view=spawn previews the VR starting viewpoint (standing eye height); ?view=overview shows the whole site.
const view = params.get('view');
const VIEWS = {
  default: DESKTOP_START,
  spawn: { pos: [SPAWN.x, 1.65, SPAWN.z], target: [SPAWN_LOOK_AT.x, 1.65, SPAWN_LOOK_AT.z] },
  wellpad: { pos: [10.5, 2.4, 1.5], target: [0.5, 3, -12] },
  overview: { pos: [150, 95, 95], target: [30, 0, -80] },
  gc: { pos: [92, 14, -52], target: [45, 2, -105] },
  flare: { pos: [-22, 6, -140], target: [-62, 14, -178] },
};
const startView = VIEWS[view] ?? VIEWS.default;
const relY = (x, y, z) => groundAt(x, z) + y;
const DESKTOP_CAMERA = new THREE.Vector3(startView.pos[0], relY(...startView.pos), startView.pos[2]);
camera.position.copy(DESKTOP_CAMERA);

const rig = new THREE.Group();
rig.add(camera);
scene.add(rig);

const orbit = new OrbitControls(camera, renderer.domElement);
orbit.target.set(startView.target[0], relY(...startView.target), startView.target[2]);
orbit.maxPolarAngle = Math.PI * 0.495;
orbit.minDistance = 1;
orbit.maxDistance = 420;
orbit.enableDamping = true;
orbit.update();

const diagnostics = createDiagnostics(renderer);
diagnostics.info.framebufferScale = FRAMEBUFFER_SCALE;
diagnostics.info.extra.profile = `${profile.name} (${DEVICE})`;

// ------------------------------------------------------------------ lighting & environment
createSky(renderer, scene, SUN_DIRECTION, { cloudCoverage: 0 });
scene.add(new THREE.HemisphereLight(0xcfe0ff, 0xc49a68, 0.2));
const sun = createSun(scene, SUN_DIRECTION, profile);
sun.setExtent(profile.shadowExtent);

const terrain = createTerrain(renderer);
scene.add(terrain.group);
const vegetation = createVegetation(profile);
scene.add(vegetation.group);
const clouds = createClouds(SUN_DIRECTION);
scene.add(clouds.mesh);

const shrubs = vegetation.group.getObjectByName('Shrubs');
const detailMeshes = [];
const quality = createAdaptiveQuality({ renderer, profile, sun, shrubs, detail: detailMeshes });

// ------------------------------------------------------------------ oilfield (Blender kit, batched + instanced)
let oilfield = null;
let flare = null;
let walk = createWalkBlockers([]);
let ambience = null;
const timer = new THREE.Timer();
timer.connect(document);
const t0 = performance.now();
diagnostics.info.extra.status = 'loading oilfield kit…';

const spawnForward = SPAWN_LOOK_AT.clone().sub(SPAWN).setY(0).normalize();
const statusPos = SPAWN.clone().addScaledVector(spawnForward, 3.5);
statusPos.y = groundAt(statusPos.x, statusPos.z) + 1.7;
const loading = createLoadingStatus(scene, { position: statusPos, lookAt: new THREE.Vector3(SPAWN.x, statusPos.y, SPAWN.z) });

loadKit(renderer, (e) => {
  loading.progress(e.loaded, e.lengthComputable ? e.total : 0);
  diagnostics.info.extra.status = `loading oilfield kit… ${(e.loaded / 1048576).toFixed(1)} MB`;
})
  .then((kit) => {
    loading.building();
    oilfield = buildOilfield(kit, { renderer, lodDistance: profile.pumpjackLod });
    scene.add(oilfield.group);
    detailMeshes.push(...oilfield.detail);
    const sy = station.rotation.y;
    walk = createWalkBlockers([...oilfield.blockers, {
      cx: station.position.x, cz: station.position.z, c: Math.cos(sy), s: Math.sin(sy), x0: -1.75, x1: 1.95, z0: -0.2, z1: 0.2,
    }]);
    // the arrival point must be clear of every blocker (checked with a standing-person radius)
    for (const [dx, dz] of [[0, 0], [0.6, 0], [-0.6, 0], [0, 0.6], [0, -0.6]]) {
      if (walk.resolve(SPAWN.x + dx, SPAWN.z + dz)) console.warn('VR spawn overlaps a walk blocker', SPAWN, dx, dz);
    }
    flare = createFlare(oilfield.flareTip);
    scene.add(flare.group);
    setMonth(current);
    ambience = createAmbience({
      camera, renderer, scene, emitters: oilfield.audio, clip: kit.pumpjack.clip,
      flare: { position: oilfield.flareTip.clone().setY(oilfield.flareTip.y + 4), get length() { return flare.length; } },
      getTime: () => timer.getElapsed(),
    });
    const s = oilfield.stats;
    loading.done();
    diagnostics.info.extra.status = `ready in ${((performance.now() - t0) / 1000).toFixed(1)} s`;
    diagnostics.info.extra.kit = `${kit.stats.props} props  ${kit.stats.materials} mats  ${kit.stats.textures} tex (KTX2)`;
    diagnostics.info.extra.site = `${oilfield.registry.length} equipment  ${s.batches} batches  ${s.pumpjacks.units} pumpjacks (${s.pumpjacks.drawCalls} inst. draws)`;
    diagnostics.info.extra.infra = `${(s.pipelines.metres / 1000).toFixed(2)} km pipe  ${s.pipelines.supports} supports  ${s.poles} poles  ${s.fenceMetres} m fence`;
    diagnostics.info.extra.lod = `pumpjack ${(s.pumpjacks.trianglesPerUnit / 1000).toFixed(1)}k / ${(s.pumpjacks.trianglesPerUnitLod / 1000).toFixed(1)}k tris (LOD1 > ${profile.pumpjackLod} m)`;
    // Phase 3 hook: equipment metadata registry (placeholder status, no live data)
    window.ecoOil = {
      registry: oilfield.registry, site: oilfield.site, scene, profile: profileScene,
      /** Walk-collision probe: push-out vector for a head position, or null if walkable. */
      probeWalk: (x, z) => (walk.resolve(x, z) ? { ...walk.resolve(x, z) } : null),
    };
  })
  .catch((err) => {
    console.error('Oilfield failed to build', err);
    diagnostics.info.extra.error = `oilfield failed: ${err.message}`;
    loading.error(err.message || String(err));
  });

// ------------------------------------------------------------------ info station: panel + monthly bar chart
const station = new THREE.Group();
station.position.set(STATION_POSITION.x, groundAt(STATION_POSITION.x, STATION_POSITION.z), STATION_POSITION.z);
station.lookAt(SPAWN.x, station.position.y, SPAWN.z);
scene.add(station);

const standMat = new THREE.MeshStandardMaterial({ color: 0x3b3f44, roughness: 0.6, metalness: 0.5 });
for (const x of [-1.5, -0.3]) {
  const post = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.05, 0.06), standMat);
  post.position.set(x, 0.52, -0.03);
  post.castShadow = true;
  station.add(post);
}

const panelCanvas = document.createElement('canvas');
panelCanvas.width = 1024;
panelCanvas.height = 640;
const ctx = panelCanvas.getContext('2d');
const panelTex = new THREE.CanvasTexture(panelCanvas);
panelTex.colorSpace = THREE.SRGBColorSpace;
const panel = new THREE.Mesh(
  new THREE.PlaneGeometry(1.6, 1.0),
  new THREE.MeshBasicMaterial({ map: panelTex, transparent: true, toneMapped: false })
);
panel.position.set(-0.9, 1.5, 0);
station.add(panel);

// one instanced draw for the twelve monthly bars (unit box scaled per month)
const maxTotal = Math.max(...months.map((m) => m.total));
const minTotal = Math.min(...months.map((m) => m.total));
const bars = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0xffffff }), months.length);
bars.castShadow = true;
const barColor = new THREE.Color();
months.forEach((m, i) => bars.setColorAt(i, barColor.set(m.total > m.target ? 0xd9534f : 0x5cb85c)));
station.add(bars);
const barMatrix = new THREE.Matrix4();
function layoutBars() {
  months.forEach((m, i) => {
    const h = (m.total / maxTotal) * 1.2;
    const w = i === current ? 0.16 : 0.1;
    barMatrix.makeScale(w, h, w).setPosition(0.25 + i * 0.14, 0.8 + h / 2, 0);
    bars.setMatrixAt(i, barMatrix);
  });
  bars.instanceMatrix.needsUpdate = true;
  bars.computeBoundingSphere();
}
const chartBase = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.04, 0.3), standMat);
chartBase.position.set(0.25 + 11 * 0.07, 0.78, 0);
station.add(chartBase);
const chartLeg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.78, 0.08), standMat);
chartLeg.position.set(0.25 + 11 * 0.07, 0.39, 0);
chartLeg.castShadow = true;
station.add(chartLeg);

let current = 0;

function drawPanel() {
  const m = months[current];
  const over = m.total > m.target;
  ctx.clearRect(0, 0, 1024, 640);
  ctx.fillStyle = 'rgba(10,18,34,0.9)';
  ctx.fillRect(0, 0, 1024, 640);
  ctx.strokeStyle = over ? '#d9534f' : '#5cb85c';
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 5, 1014, 630);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 64px sans-serif';
  ctx.fillText(`Flaring — ${m.month}`, 50, 100);
  ctx.font = '44px sans-serif';
  const lines = [
    `Total flared: ${m.total} MMSCF (target ${m.target})`,
    `Routine ${m.routine} · Non-routine ${m.nonRoutine} · Safety ${m.safety}`,
    `Combustion efficiency: ${m.efficiency}%`,
    `Emissions (workbook ref): ${m.co2e.toLocaleString()} tCO₂e`,
  ];
  lines.forEach((l, i) => ctx.fillText(l, 50, 200 + i * 75));
  ctx.fillStyle = over ? '#ff8a80' : '#a5d6a7';
  ctx.font = 'bold 48px sans-serif';
  ctx.fillText(over ? 'ABOVE TARGET' : 'WITHIN TARGET', 50, 540);
  ctx.fillStyle = '#8899aa';
  ctx.font = '30px sans-serif';
  ctx.fillText('Fictional simulation data · Trigger = next month', 50, 600);
  panelTex.needsUpdate = true;
  layoutBars();
}

function setMonth(i) {
  current = (i + months.length) % months.length;
  drawPanel();
  // flare FL-101 burns harder in months with more gas flared
  flare?.setSize(0.15 + 0.85 * ((months[current].total - minTotal) / (maxTotal - minTotal)));
}
setMonth(0);

window.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowRight' || e.key === ' ') setMonth(current + 1);
  if (e.key === 'ArrowLeft') setMonth(current - 1);
});

// ------------------------------------------------------------------ controllers
const modelFactory = new XRControllerModelFactory();
for (let i = 0; i < 2; i++) {
  const controller = renderer.xr.getController(i);
  controller.addEventListener('selectstart', () => setMonth(current + 1));
  controller.addEventListener('squeezestart', () => setMonth(current - 1));
  const ray = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]),
    new THREE.LineBasicMaterial({ color: 0xffffff })
  );
  ray.scale.z = 3;
  controller.add(ray);
  rig.add(controller);

  const grip = renderer.xr.getControllerGrip(i);
  grip.add(modelFactory.createControllerModel(grip));
  rig.add(grip);
  grip.addEventListener('connected', (e) => {
    if (e.data.handedness === 'left') diagnostics.attachTo(grip);
  });
}

// ------------------------------------------------------------------ locomotion
const MOVE_SPEED = 2.5; // m/s, comfortable walking pace
const BOOST_SPEED = 5; // m/s while the left stick is pressed in (user-held only)
const TURN_SPEED = Math.PI / 2; // rad/s at full stick
const SNAP_ANGLE = Math.PI / 6; // 30° per flick in snap-turn mode
const SNAP_THRESHOLD = 0.7;
const SMOOTHING = 8; // higher = snappier response
const DEADZONE = 0.15;
// Turning comfort option: smooth (default) or snap. ?turn=snap starts in snap mode;
// clicking the right thumbstick toggles it in the headset.
let snapTurn = params.get('turn') === 'snap';
let snapArmed = true;
let lastRightStickClick = false;
const velocity = new THREE.Vector3();
const targetVelocity = new THREE.Vector3();
let turnRate = 0;
const forward = new THREE.Vector3();
const right = new THREE.Vector3();
const headWorld = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

function spawnYaw() {
  return Math.atan2(-(SPAWN_LOOK_AT.x - SPAWN.x), -(SPAWN_LOOK_AT.z - SPAWN.z));
}

// In VR the headset pose replaces the camera's local position, so place the rig at the spawn point.
renderer.xr.addEventListener('sessionstart', () => {
  velocity.set(0, 0, 0);
  turnRate = 0;
  rig.position.copy(SPAWN).setY(groundAt(SPAWN.x, SPAWN.z));
  rig.rotation.set(0, spawnYaw(), 0);
  sun.setExtent(PROFILES.vr.shadowExtent);
  quality.reset();
});
renderer.xr.addEventListener('sessionend', () => {
  rig.position.set(0, 0, 0);
  rig.rotation.set(0, 0, 0);
  camera.position.copy(DESKTOP_CAMERA);
  orbit.update();
  quality.reset();
});

function stickAxes(source) {
  const axes = source.gamepad?.axes ?? [];
  // Quest exposes thumbsticks on axes 2/3; some runtimes use 0/1.
  return axes.length >= 4 ? [axes[2], axes[3]] : [axes[0] ?? 0, axes[1] ?? 0];
}

function applyDeadzone(v) {
  const a = Math.abs(v);
  return a < DEADZONE ? 0 : Math.sign(v) * ((a - DEADZONE) / (1 - DEADZONE));
}

/** Push the rig out of equipment footprints, measured at the head (room-scale safe). */
function resolveBlockers() {
  renderer.xr.getCamera().getWorldPosition(headWorld);
  const push = walk.resolve(headWorld.x, headWorld.z);
  if (!push) return;
  rig.position.x += push.x;
  rig.position.z += push.z;
  // cancel the velocity component into the obstacle so the push does not fight the stick
  const len = Math.hypot(push.x, push.z);
  if (len > 1e-5) {
    const nx = push.x / len;
    const nz = push.z / len;
    const into = velocity.x * nx + velocity.z * nz;
    if (into < 0) {
      velocity.x -= into * nx;
      velocity.z -= into * nz;
    }
  }
}

function updateLocomotion(dt) {
  const session = renderer.xr.getSession();
  if (!session) return;

  targetVelocity.set(0, 0, 0);
  let targetTurn = 0;
  let snapStep = 0;

  for (const source of session.inputSources) {
    if (!source.gamepad) continue;
    const [rawX, rawY] = stickAxes(source);
    const x = applyDeadzone(rawX);
    const y = applyDeadzone(rawY);

    if (source.handedness === 'left') {
      const speed = source.gamepad.buttons[3]?.pressed ? BOOST_SPEED : MOVE_SPEED;
      renderer.xr.getCamera().getWorldDirection(forward);
      forward.y = 0;
      forward.normalize();
      right.crossVectors(forward, UP).normalize();
      targetVelocity.addScaledVector(forward, -y * speed);
      targetVelocity.addScaledVector(right, x * speed);
    } else if (source.handedness === 'right') {
      const click = !!source.gamepad.buttons[3]?.pressed;
      if (click && !lastRightStickClick) {
        snapTurn = !snapTurn;
        turnRate = 0;
      }
      lastRightStickClick = click;
      if (snapTurn) {
        // one step per flick: the stick must return toward centre before the next step
        if (snapArmed && Math.abs(rawX) > SNAP_THRESHOLD) {
          snapStep = -Math.sign(rawX) * SNAP_ANGLE;
          snapArmed = false;
        } else if (Math.abs(rawX) < 0.3) {
          snapArmed = true;
        }
      } else {
        targetTurn = -x * TURN_SPEED;
      }
    }
  }

  // Frame-rate independent easing toward the stick input.
  const k = 1 - Math.exp(-SMOOTHING * dt);
  velocity.lerp(targetVelocity, k);
  turnRate += (targetTurn - turnRate) * k;

  rig.position.addScaledVector(velocity, dt);
  const dx = rig.position.x - WALK_CENTER.x;
  const dz = rig.position.z - WALK_CENTER.y;
  const r = Math.hypot(dx, dz);
  if (r > WALK_RADIUS) {
    rig.position.x = WALK_CENTER.x + (dx * WALK_RADIUS) / r;
    rig.position.z = WALK_CENTER.y + (dz * WALK_RADIUS) / r;
  }

  const angle = snapTurn ? snapStep : turnRate * dt;
  if (Math.abs(angle) > 1e-6) {
    // Rotate around the head, not the rig origin, so the view doesn't swing sideways.
    renderer.xr.getCamera().getWorldPosition(headWorld);
    headWorld.y = rig.position.y;
    rig.position.sub(headWorld).applyAxisAngle(UP, angle).add(headWorld);
    rig.rotateY(angle);
  }

  resolveBlockers();

  // Follow the ground under the head; eased so slopes feel smooth.
  renderer.xr.getCamera().getWorldPosition(headWorld);
  const groundY = groundAt(headWorld.x, headWorld.z);
  rig.position.y += (groundY - rig.position.y) * (1 - Math.exp(-10 * dt));
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ------------------------------------------------------------------ profiling
let passFrame = 0;
const passes = { main: { calls: 0, tris: 0 }, total: { calls: 0, tris: 0 } };

/**
 * Console helper (window.ecoOil.profile()): triangles and draw calls per top-level
 * scene group, split into what is drawn in the main pass and what casts shadows.
 * Instanced meshes count every active instance; frustum culling is not applied.
 */
function profileScene() {
  const rows = new Map();
  for (const top of scene.children) {
    const row = { group: top.name || top.type, meshes: 0, tris: 0, shadowTris: 0 };
    top.traverse((o) => {
      if (!o.isMesh || !o.visible) return;
      const g = o.geometry;
      const tris = ((g.index ? g.index.count : g.attributes.position.count) / 3) * (o.isInstancedMesh ? o.count : 1);
      row.meshes++;
      row.tris += tris;
      if (o.castShadow) row.shadowTris += tris;
    });
    if (row.meshes) rows.set(row.group, row);
  }
  const out = [...rows.values()].sort((a, b) => b.tris - a.tris)
    .map((r) => ({ ...r, tris: Math.round(r.tris), shadowTris: Math.round(r.shadowTris) }));
  console.table(out);
  return { groups: out, lastFrame: passes };
}

// ------------------------------------------------------------------ frame loop
const viewer = new THREE.Vector3();
const viewDir = new THREE.Vector3();
renderer.setAnimationLoop((timestamp) => {
  timer.update(timestamp);
  const dt = Math.min(timer.getDelta(), 0.1);
  const t = timer.getElapsed();
  updateWind(t);
  updateLocomotion(dt);
  const xr = renderer.xr.isPresenting;
  if (!xr) orbit.update();

  const eye = xr ? renderer.xr.getCamera() : camera;
  eye.getWorldPosition(viewer);
  eye.getWorldDirection(viewDir);
  viewDir.y = 0;
  viewDir.normalize();

  // near pumpjacks cast shadows; far ones skip the shadow pass and switch to the LOD mesh
  if (oilfield) {
    oilfield.pumpjacks.setLodDistance(profile.pumpjackLod * (quality.state.detailDistance / profile.detailDistance));
    oilfield.update(t, dt, sun.centre, sun.extent + 28, viewer);
  }
  flare?.update(dt);
  clouds.update(dt, viewer);
  if (xr) {
    sun.follow(viewer, viewDir);
  } else {
    // desktop: shadow the area being looked at; widen it when orbiting far out
    const dist = camera.position.distanceTo(orbit.target);
    sun.setExtent(THREE.MathUtils.clamp(Math.round(dist * 0.9 / 5) * 5, profile.shadowExtent, 170));
    sun.follow(orbit.target, viewDir.set(0, 0, 0));
  }
  quality.update(dt, viewer);
  ambience?.update();

  diagnostics.info.extra.quality = `level ${quality.state.level}  target ${quality.state.target} fps  detail ${Math.round(quality.state.detailDistance)} m`;
  diagnostics.info.extra.audio = ambience ? ambience.status : '-';
  if (oilfield) {
    const c = oilfield.pumpjacks.classes;
    diagnostics.info.extra.pumpjacks = `near ${c.near}  mid ${c.mid}  LOD ${c.far}  turn ${snapTurn ? 'snap 30°' : 'smooth'}`;
  }
  // every ~2 s skip one shadow-map refresh to measure the main pass alone (shadow = total - main)
  passFrame = (passFrame + 1) % 120;
  const measureMain = passFrame === 0 && renderer.shadowMap.autoUpdate;
  if (measureMain) renderer.shadowMap.autoUpdate = false;
  diagnostics.update(dt);
  renderer.render(scene, camera);
  const r = renderer.info.render;
  if (measureMain) {
    renderer.shadowMap.autoUpdate = true;
    passes.main = { calls: r.calls, tris: r.triangles };
  } else if (passFrame === 1) {
    passes.total = { calls: r.calls, tris: r.triangles };
    diagnostics.info.extra.passes = `main ${passes.main.calls} calls ${(passes.main.tris / 1000).toFixed(0)}k  shadow ${passes.total.calls - passes.main.calls} calls ${((passes.total.tris - passes.main.tris) / 1000).toFixed(0)}k`;
  }
});
