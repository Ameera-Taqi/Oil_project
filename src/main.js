import * as THREE from 'three';
import { VRButton } from 'three/examples/jsm/webxr/VRButton.js';
import { XRControllerModelFactory } from 'three/examples/jsm/webxr/XRControllerModelFactory.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { months } from './data.js';

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(window.devicePixelRatio);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.xr.enabled = true;
renderer.xr.setFramebufferScaleFactor(1.3);
document.body.appendChild(renderer.domElement);
document.body.appendChild(VRButton.createButton(renderer));

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b1020);
scene.fog = new THREE.Fog(0x0b1020, 20, 70);

const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.05, 200);
camera.position.set(0, 1.6, 6);

const rig = new THREE.Group();
rig.add(camera);
scene.add(rig);

const orbit = new OrbitControls(camera, renderer.domElement);
orbit.target.set(0, 3, -4);
orbit.update();

scene.add(new THREE.HemisphereLight(0x8899bb, 0x222211, 1.2));
const sun = new THREE.DirectionalLight(0xffffff, 1.2);
sun.position.set(5, 10, 5);
scene.add(sun);

const ground = new THREE.Mesh(
  new THREE.CircleGeometry(60, 48),
  new THREE.MeshStandardMaterial({ color: 0x3a3226, roughness: 1 })
);
ground.rotation.x = -Math.PI / 2;
scene.add(ground);

// Flare stack
const steel = new THREE.MeshStandardMaterial({ color: 0x8a8f99, metalness: 0.7, roughness: 0.4 });
const stack = new THREE.Group();
stack.position.set(0, 0, -6);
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

const flameMat = new THREE.MeshBasicMaterial({ color: 0xff8a1e, transparent: true, opacity: 0.85 });
const flameCoreMat = new THREE.MeshBasicMaterial({ color: 0xffe27a, transparent: true, opacity: 0.95 });
const flame = new THREE.Mesh(new THREE.ConeGeometry(0.6, 2, 24, 1, true), flameMat);
const flameCore = new THREE.Mesh(new THREE.ConeGeometry(0.3, 1.2, 16, 1, true), flameCoreMat);
const flameGroup = new THREE.Group();
flameGroup.add(flame, flameCore);
flameGroup.position.set(0, 10, 0);
stack.add(flameGroup);
const flameLight = new THREE.PointLight(0xff9a3c, 30, 25);
flameLight.position.set(0, 10.5, 0);
stack.add(flameLight);

// Info panel
const panelCanvas = document.createElement('canvas');
panelCanvas.width = 1024;
panelCanvas.height = 640;
const ctx = panelCanvas.getContext('2d');
const panelTex = new THREE.CanvasTexture(panelCanvas);
panelTex.colorSpace = THREE.SRGBColorSpace;
const panel = new THREE.Mesh(
  new THREE.PlaneGeometry(1.6, 1.0),
  new THREE.MeshBasicMaterial({ map: panelTex, transparent: true })
);
panel.position.set(-1.6, 1.5, -2.2);
panel.rotation.y = 0.35;
scene.add(panel);

// Monthly bar chart
const maxTotal = Math.max(...months.map((m) => m.total));
const bars = months.map((m, i) => {
  const h = (m.total / maxTotal) * 1.2;
  const bar = new THREE.Mesh(
    new THREE.BoxGeometry(0.1, h, 0.1),
    new THREE.MeshStandardMaterial({ color: m.total > m.target ? 0xd9534f : 0x5cb85c })
  );
  bar.position.set(0.6 + i * 0.14, 0.8 + h / 2, -2.2);
  scene.add(bar);
  return bar;
});
const chartBase = new THREE.Mesh(
  new THREE.BoxGeometry(1.8, 0.04, 0.3),
  new THREE.MeshStandardMaterial({ color: 0x333a44 })
);
chartBase.position.set(0.6 + 11 * 0.07, 0.78, -2.2);
scene.add(chartBase);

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

// Controllers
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
}

// In VR the headset pose replaces the camera's local position, so start the rig where the desktop camera stands.
renderer.xr.addEventListener('sessionstart', () => {
  velocity.set(0, 0, 0);
  turnRate = 0;
  rig.position.set(0, 0, 6);
  rig.rotation.set(0, 0, 0);
});
renderer.xr.addEventListener('sessionend', () => {
  rig.position.set(0, 0, 0);
  rig.rotation.set(0, 0, 0);
  camera.position.set(0, 1.6, 6);
  orbit.update();
});

const MOVE_SPEED = 2.5; // m/s
const TURN_SPEED = Math.PI / 2; // rad/s at full stick
const SMOOTHING = 8; // higher = snappier response
const DEADZONE = 0.15;
const WORLD_RADIUS = 55;
const velocity = new THREE.Vector3();
const targetVelocity = new THREE.Vector3();
let turnRate = 0;
const forward = new THREE.Vector3();
const right = new THREE.Vector3();
const headWorld = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

function stickAxes(source) {
  const axes = source.gamepad?.axes ?? [];
  // Quest exposes thumbsticks on axes 2/3; some runtimes use 0/1.
  return axes.length >= 4 ? [axes[2], axes[3]] : [axes[0] ?? 0, axes[1] ?? 0];
}

function applyDeadzone(v) {
  const a = Math.abs(v);
  return a < DEADZONE ? 0 : Math.sign(v) * ((a - DEADZONE) / (1 - DEADZONE));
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
  const r = Math.hypot(rig.position.x, rig.position.z);
  if (r > WORLD_RADIUS) {
    rig.position.x *= WORLD_RADIUS / r;
    rig.position.z *= WORLD_RADIUS / r;
  }

  if (Math.abs(turnRate) > 1e-4) {
    // Rotate around the head, not the rig origin, so the view doesn't swing sideways.
    const angle = turnRate * dt;
    renderer.xr.getCamera().getWorldPosition(headWorld);
    headWorld.y = rig.position.y;
    rig.position.sub(headWorld).applyAxisAngle(UP, angle).add(headWorld);
    rig.rotateY(angle);
  }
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
  const m = months[current];
  const size = 0.6 + (m.total / maxTotal) * 1.8;
  const flicker = 1 + Math.sin(t * 17) * 0.06 + Math.sin(t * 7.3) * 0.05;
  flameGroup.scale.set(size * flicker, size * (1.2 + Math.sin(t * 11) * 0.1), size * flicker);
  flameGroup.position.y = 10 + size;
  flameLight.intensity = 20 + size * 25 * flicker;
  renderer.render(scene, camera);
});
