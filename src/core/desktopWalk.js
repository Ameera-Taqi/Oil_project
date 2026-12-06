import * as THREE from 'three';

const EYE = 1.65; // m, standing eye height
const SPEED = 2.5; // m/s, same pace as VR locomotion
const RUN = 5;
const LOOK = 0.0032; // rad per pixel dragged
const SMOOTHING = 8;

/**
 * Optional first-person exploration for desktop: drag to look, W A S D or
 * up/down arrows to move (left/right arrows stay on the month controls).
 * Shares walk blockers, the walkable disc and ground following with VR, so it
 * cannot pass through equipment either. Orbit controls are paused while active.
 */
export function createDesktopWalk({ camera, dom, orbit, groundAt, resolve, clamp }) {
  let active = false;
  let yaw = 0;
  let pitch = 0;
  let dragging = false;
  let lastX = 0;
  let lastY = 0;
  const keys = new Set();
  const velocity = new THREE.Vector3();
  const target = new THREE.Vector3();
  const fwd = new THREE.Vector3();
  const side = new THREE.Vector3();
  const euler = new THREE.Euler(0, 0, 0, 'YXZ');

  function face(dir) {
    yaw = Math.atan2(-dir.x, -dir.z);
    pitch = THREE.MathUtils.clamp(Math.asin(THREE.MathUtils.clamp(dir.y, -1, 1)), -0.35, 0.35);
  }

  function place(x, z) {
    const p = clamp(x, z);
    camera.position.set(p.x, groundAt(p.x, p.z) + EYE, p.z);
  }

  dom.addEventListener('pointerdown', (e) => {
    if (!active || e.button !== 0) return;
    dragging = true;
    lastX = e.clientX;
    lastY = e.clientY;
    dom.setPointerCapture?.(e.pointerId);
  });
  dom.addEventListener('pointermove', (e) => {
    if (!active || !dragging) return;
    yaw -= (e.clientX - lastX) * LOOK;
    pitch = THREE.MathUtils.clamp(pitch - (e.clientY - lastY) * LOOK, -1.2, 1.2);
    lastX = e.clientX;
    lastY = e.clientY;
  });
  const stop = () => {
    dragging = false;
  };
  dom.addEventListener('pointerup', stop);
  dom.addEventListener('pointercancel', stop);
  window.addEventListener('keydown', (e) => {
    if (active && !(e.target instanceof HTMLInputElement)) keys.add(e.code);
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));
  window.addEventListener('blur', () => keys.clear());

  return {
    get active() {
      return active;
    },
    /** Start walking at (x, z) looking at `lookAt`, or from the current camera position and direction. */
    enable({ x, z, lookAt } = {}) {
      active = true;
      orbit.enabled = false;
      velocity.set(0, 0, 0);
      if (x !== undefined) {
        place(x, z);
        fwd.set(lookAt.x - x, 0, lookAt.z - z).normalize();
      } else {
        place(camera.position.x, camera.position.z);
        camera.getWorldDirection(fwd);
        fwd.y = Math.min(fwd.y, 0) * 0.3;
      }
      face(fwd);
    },
    disable() {
      active = false;
      keys.clear();
      orbit.enabled = true;
      camera.getWorldDirection(fwd);
      fwd.y = 0;
      fwd.normalize();
      orbit.target.copy(camera.position).addScaledVector(fwd, 12);
      orbit.target.y = groundAt(orbit.target.x, orbit.target.z) + 1.5;
      orbit.update();
    },
    update(dt) {
      if (!active) return;
      const k = (c) => (keys.has(c) ? 1 : 0);
      const ahead = k('KeyW') + k('ArrowUp') - k('KeyS') - k('ArrowDown');
      const strafe = k('KeyD') - k('KeyA');
      const speed = keys.has('ShiftLeft') || keys.has('ShiftRight') ? RUN : SPEED;
      fwd.set(-Math.sin(yaw), 0, -Math.cos(yaw));
      side.set(-fwd.z, 0, fwd.x);
      target.set(0, 0, 0).addScaledVector(fwd, ahead).addScaledVector(side, strafe);
      if (target.lengthSq() > 1) target.normalize();
      target.multiplyScalar(speed);
      velocity.lerp(target, 1 - Math.exp(-SMOOTHING * dt));

      let x = camera.position.x + velocity.x * dt;
      let z = camera.position.z + velocity.z * dt;
      const push = resolve(x, z);
      if (push) {
        x += push.x;
        z += push.z;
      }
      const p = clamp(x, z);
      const ground = groundAt(p.x, p.z) + EYE;
      camera.position.set(p.x, camera.position.y + (ground - camera.position.y) * (1 - Math.exp(-10 * dt)), p.z);
      euler.set(pitch, yaw, 0);
      camera.quaternion.setFromEuler(euler);
    },
  };
}
