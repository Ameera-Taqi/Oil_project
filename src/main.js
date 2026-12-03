import * as THREE from 'three';
import { VRButton } from 'three/examples/jsm/webxr/VRButton.js';
import { XRControllerModelFactory } from 'three/examples/jsm/webxr/XRControllerModelFactory.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { months } from './data.js';
import { createSky } from './environment/sky.js';
import { createTerrain, heightAt } from './environment/terrain.js';
import {
  BLOCKERS, FLARE_POSITION, PAD, PUMPJACK_POSITION, SPAWN, SPAWN_LOOK_AT, SUN_DIRECTION, WALK_RADIUS,
} from './environment/layout.js';
import { loadAsset } from './assets/loader.js';
import { createDiagnostics } from './diagnostics.js';

const FRAMEBUFFER_SCALE = 1.3;

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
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
scene.fog = new THREE.Fog(0xcfc3ae, 180, 1500);

const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.05, 2500);
// ?view=spawn previews the VR starting viewpoint (standing eye height) on desktop.
const spawnPreview = new URLSearchParams(location.search).get('view') === 'spawn';
const DESKTOP_CAMERA = spawnPreview ? SPAWN.clone().setY(1.65) : new THREE.Vector3(10.5, 2.4, 1.5);
camera.position.copy(DESKTOP_CAMERA);

const rig = new THREE.Group();
rig.add(camera);
scene.add(rig);

const orbit = new OrbitControls(camera, renderer.domElement);
orbit.target.set(SPAWN_LOOK_AT.x, spawnPreview ? 1.65 : 3, SPAWN_LOOK_AT.z);
orbit.maxPolarAngle = Math.PI * 0.495;
orbit.minDistance = 1;
orbit.maxDistance = 150;
orbit.enableDamping = true;
orbit.update();

const diagnostics = createDiagnostics(renderer);
diagnostics.info.framebufferScale = FRAMEBUFFER_SCALE;

// ------------------------------------------------------------------ lighting & environment
createSky(renderer, scene, SUN_DIRECTION);
scene.add(new THREE.HemisphereLight(0xcfe0ff, 0xc49a68, 0.2));

const sun = new THREE.DirectionalLight(0xffcf9e, 7.5);
const shadowCenter = PUMPJACK_POSITION.clone().add(new THREE.Vector3(6, 0, -4));
sun.target.position.copy(shadowCenter);
sun.position.copy(shadowCenter).addScaledVector(SUN_DIRECTION, 80);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -21, right: 21, top: 21, bottom: -21, near: 20, far: 140 });
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.04;
scene.add(sun, sun.target);

scene.add(createTerrain(renderer));

// ------------------------------------------------------------------ pumpjack (Blender-generated GLB)
let pumpjackMixer = null;
loadAsset('pumpjack', renderer)
  .then(({ object, mixer, stats }) => {
    object.position.copy(PUMPJACK_POSITION);
    scene.add(object);
    pumpjackMixer = mixer;
    diagnostics.info.asset = stats;
  })
  .catch((err) => {
    console.error('Pumpjack failed to load', err);
    diagnostics.info.extra.error = 'pumpjack.glb failed to load';
  });

// ------------------------------------------------------------------ distant flare stack (driven by monthly data)
const steel = new THREE.MeshStandardMaterial({ color: 0x8a8f99, metalness: 0.7, roughness: 0.4 });
const stack = new THREE.Group();
stack.position.set(FLARE_POSITION.x, heightAt(FLARE_POSITION.x, FLARE_POSITION.z) - 0.5, FLARE_POSITION.z);
stack.scale.setScalar(3);
const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.35, 10, 24), steel);
pipe.position.y = 5;
stack.add(pipe);
for (let i = 0; i < 4; i++) {
  const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 7, 8), steel);
  const a = (i / 4) * Math.PI * 2;
  leg.position.set(Math.cos(a) * 1.2, 3.4, Math.sin(a) * 1.2);
  leg.lookAt(0, 7, 0);
  leg.rotateX(Math.PI / 2);
  stack.add(leg);
}
scene.add(stack);

const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false };
const flameMat = new THREE.MeshBasicMaterial({ color: 0xff6a10, opacity: 0.55, ...additive });
const flameCoreMat = new THREE.MeshBasicMaterial({ color: 0xffd27a, opacity: 0.8, ...additive });
const flame = new THREE.Mesh(new THREE.ConeGeometry(0.6, 2, 24, 1, true), flameMat);
const flameCore = new THREE.Mesh(new THREE.ConeGeometry(0.3, 1.2, 16, 1, true), flameCoreMat);
const glowCanvas = document.createElement('canvas');
glowCanvas.width = glowCanvas.height = 128;
const g2d = glowCanvas.getContext('2d');
const grad = g2d.createRadialGradient(64, 64, 0, 64, 64, 64);
grad.addColorStop(0, 'rgba(255,170,80,0.9)');
grad.addColorStop(0.3, 'rgba(255,110,30,0.35)');
grad.addColorStop(1, 'rgba(255,80,10,0)');
g2d.fillStyle = grad;
g2d.fillRect(0, 0, 128, 128);
const glowTex = new THREE.CanvasTexture(glowCanvas);
glowTex.colorSpace = THREE.SRGBColorSpace;
const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xffffff, opacity: 0.7, ...additive }));
glow.scale.setScalar(2.6);
glow.position.y = 0.1;
const flameGroup = new THREE.Group();
flameGroup.add(glow, flame, flameCore);
flameGroup.position.set(0, 10, 0);
stack.add(flameGroup);

// ------------------------------------------------------------------ info station: panel + monthly bar chart
const station = new THREE.Group();
station.position.set(7.2, 0, 2.6);
station.lookAt(SPAWN.x, 0, SPAWN.z);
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

const maxTotal = Math.max(...months.map((m) => m.total));
const bars = months.map((m, i) => {
  const h = (m.total / maxTotal) * 1.2;
  const bar = new THREE.Mesh(
    new THREE.BoxGeometry(0.1, h, 0.1),
    new THREE.MeshStandardMaterial({ color: m.total > m.target ? 0xd9534f : 0x5cb85c })
  );
  bar.position.set(0.25 + i * 0.14, 0.8 + h / 2, 0);
  station.add(bar);
  return bar;
});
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

  bars.forEach((b, i) => b.scale.set(i === current ? 1.6 : 1, 1, i === current ? 1.6 : 1));
}

function setMonth(i) {
  current = (i + months.length) % months.length;
  drawPanel();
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
const MOVE_SPEED = 2.5; // m/s
const TURN_SPEED = Math.PI / 2; // rad/s at full stick
const SMOOTHING = 8; // higher = snappier response
const DEADZONE = 0.15;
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
  rig.position.copy(SPAWN);
  rig.rotation.set(0, spawnYaw(), 0);
});
renderer.xr.addEventListener('sessionend', () => {
  rig.position.set(0, 0, 0);
  rig.rotation.set(0, 0, 0);
  camera.position.copy(DESKTOP_CAMERA);
  orbit.update();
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
  for (const b of BLOCKERS) {
    const { x, z } = headWorld;
    if (x <= b.minX || x >= b.maxX || z <= b.minZ || z >= b.maxZ) continue;
    const pushes = [b.minX - x, b.maxX - x, b.minZ - z, b.maxZ - z];
    const i = pushes.reduce((best, v, k) => (Math.abs(v) < Math.abs(pushes[best]) ? k : best), 0);
    if (i < 2) rig.position.x += pushes[i];
    else rig.position.z += pushes[i];
    if (i < 2) velocity.x = 0;
    else velocity.z = 0;
  }
}

function updateLocomotion(dt) {
  const session = renderer.xr.getSession();
  if (!session) return;

  targetVelocity.set(0, 0, 0);
  let targetTurn = 0;

  for (const source of session.inputSources) {
    if (!source.gamepad) continue;
    const [rawX, rawY] = stickAxes(source);
    const x = applyDeadzone(rawX);
    const y = applyDeadzone(rawY);

    if (source.handedness === 'left') {
      renderer.xr.getCamera().getWorldDirection(forward);
      forward.y = 0;
      forward.normalize();
      right.crossVectors(forward, UP).normalize();
      targetVelocity.addScaledVector(forward, -y * MOVE_SPEED);
      targetVelocity.addScaledVector(right, x * MOVE_SPEED);
    } else if (source.handedness === 'right') {
      targetTurn = -x * TURN_SPEED;
    }
  }

  // Frame-rate independent easing toward the stick input.
  const k = 1 - Math.exp(-SMOOTHING * dt);
  velocity.lerp(targetVelocity, k);
  turnRate += (targetTurn - turnRate) * k;

  rig.position.addScaledVector(velocity, dt);
  const dx = rig.position.x - PAD.cx;
  const dz = rig.position.z - PAD.cz;
  const r = Math.hypot(dx, dz);
  if (r > WALK_RADIUS) {
    rig.position.x = PAD.cx + (dx * WALK_RADIUS) / r;
    rig.position.z = PAD.cz + (dz * WALK_RADIUS) / r;
  }

  if (Math.abs(turnRate) > 1e-4) {
    // Rotate around the head, not the rig origin, so the view doesn't swing sideways.
    const angle = turnRate * dt;
    renderer.xr.getCamera().getWorldPosition(headWorld);
    headWorld.y = rig.position.y;
    rig.position.sub(headWorld).applyAxisAngle(UP, angle).add(headWorld);
    rig.rotateY(angle);
  }

  resolveBlockers();

  // Follow the ground under the head; eased so dune slopes feel smooth.
  renderer.xr.getCamera().getWorldPosition(headWorld);
  const groundY = heightAt(headWorld.x, headWorld.z);
  rig.position.y += (groundY - rig.position.y) * (1 - Math.exp(-10 * dt));
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.1);
  const t = clock.elapsedTime;
  updateLocomotion(dt);
  if (!renderer.xr.isPresenting) orbit.update();
  pumpjackMixer?.update(dt);

  const m = months[current];
  const size = 0.6 + (m.total / maxTotal) * 1.8;
  const flicker = 1 + Math.sin(t * 17) * 0.06 + Math.sin(t * 7.3) * 0.05;
  flameGroup.scale.set(size * flicker, size * (1.2 + Math.sin(t * 11) * 0.1), size * flicker);
  flameGroup.position.y = 10 + size;

  diagnostics.update(dt);
  renderer.render(scene, camera);
});
