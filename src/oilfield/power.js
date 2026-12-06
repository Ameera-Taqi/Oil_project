import * as THREE from 'three';
import { box, cylinder, placement } from './geometry.js';

const POLE_H = 11;
const ARM_Y = 10.3;
const MAX_SPAN = 46;
const PHASES = [-1.05, 0, 1.05];
const POWER = { chunk: 'power' }; // one bucket per material for the whole network

/** Catenary-like sag between two attachment points (parabola, `sag` metres at mid-span). */
function sagged(a, b, sag, steps, out) {
  for (let i = 0; i < steps; i++) {
    const t0 = i / steps;
    const t1 = (i + 1) / steps;
    for (const t of [t0, t1]) {
      out.push(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t - sag * 4 * t * (1 - t), a.z + (b.z - a.z) * t);
    }
  }
}

/**
 * 11 kV overhead distribution on spun-concrete poles. Routes branch from poles of
 * earlier routes and end in a service drop to an equipment `power_in` anchor.
 */
export function buildPower(lines, { batcher, kit, heightAt, roadDistance, anchor }) {
  const concrete = kit.materials.get('M_Concrete');
  const galv = kit.materials.get('M_Galvanized');
  const porcelain = kit.materials.get('M_PaintWhite');
  const poles = new Map();
  const wire = [];
  const blockers = [];

  function pole(x, z, dirX, dirZ) {
    const key = `${x.toFixed(2)},${z.toFixed(2)}`;
    if (poles.has(key)) return poles.get(key);
    let px = x;
    let pz = z;
    if (roadDistance(px, pz) < 1.5) {
      px += -dirZ * 4;
      pz += dirX * 4;
    }
    const y = heightAt(px, pz);
    const yaw = Math.atan2(-dirZ, dirX) + Math.PI / 2; // crossarm across the line
    const m = placement(px, y, pz, yaw);
    batcher.addGeometry(cylinder(px, y - 1.5, pz, 0.16, POLE_H + 1.5, 10, { tile: 1.5, rTop: 0.1 }), concrete, POWER);
    batcher.addGeometry(box(0, ARM_Y, 0, 2.6, 0.1, 0.1, m, { tile: 1 }), galv, POWER);
    for (const s of [-1, 1]) {
      const brace = new THREE.Matrix4().makeRotationZ(s * 0.7);
      const bm = m.clone().multiply(new THREE.Matrix4().makeTranslation(s * 0.42, ARM_Y - 0.42, 0)).multiply(brace);
      batcher.addGeometry(box(0, 0, 0, 0.04, 1.15, 0.04, bm, { tile: 1 }), galv, POWER);
    }
    const tips = PHASES.map((ox) => {
      const p = new THREE.Vector3(ox, ARM_Y + 0.05, 0).applyMatrix4(m);
      batcher.addGeometry(cylinder(p.x, p.y, p.z, 0.05, 0.22, 8, { tile: 0.5, rTop: 0.035 }), porcelain, POWER);
      return p.setY(p.y + 0.22);
    });
    const entry = { x: px, z: pz, tips };
    poles.set(key, entry);
    blockers.push({ circle: [px, pz, 0.45] });
    return entry;
  }

  for (const line of lines) {
    const pts = (line.from ? [line.from] : []).concat(line.points);
    const route = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az] = pts[i];
      const [bx, bz] = pts[i + 1];
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / MAX_SPAN));
      for (let k = i === 0 ? 0 : 1; k <= n; k++) route.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
    }
    const chain = route.map(([x, z], i) => {
      const a = route[Math.max(0, i - 1)];
      const b = route[Math.min(route.length - 1, i + 1)];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return pole(x, z, (b[0] - a[0]) / l, (b[1] - a[1]) / l);
    });
    for (let i = 0; i < chain.length - 1; i++) {
      const span = Math.hypot(chain[i + 1].x - chain[i].x, chain[i + 1].z - chain[i].z);
      // match phases by side so conductors never cross between differently-oriented poles
      const a = chain[i].tips;
      const b = chain[i + 1].tips;
      const flip = a[0].distanceTo(b[0]) > a[0].distanceTo(b[2]);
      for (let p = 0; p < 3; p++) sagged(a[p], b[flip ? 2 - p : p], span * 0.022, 10, wire);
    }
    if (line.drop) {
      const end = chain[chain.length - 1];
      const target = anchor(line.drop, 'power_in');
      const mid = end.tips[1];
      const span = Math.hypot(target.x - mid.x, target.z - mid.z);
      // service cable down the pole, then a short sagging drop to the equipment
      const down = new THREE.Vector3(end.x, heightAt(end.x, end.z) + 4.2, end.z);
      wire.push(mid.x, mid.y - 0.2, mid.z, down.x, down.y, down.z);
      sagged(down, target, Math.min(0.6, span * 0.03), 8, wire);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(wire, 3));
  const wireMat = new THREE.LineBasicMaterial({ color: 0x2b2a28, transparent: true, opacity: 0.85 });
  // 1 px lines keep full weight at any range; fade them so far spans read as thin wire, not ink
  wireMat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vDepth;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvDepth = -mvPosition.z;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vDepth;')
      .replace('#include <opaque_fragment>', 'diffuseColor.a *= clamp(1.3 - vDepth / 140.0, 0.28, 1.0);\n#include <opaque_fragment>');
  };
  const wires = new THREE.LineSegments(geometry, wireMat);
  wires.name = 'PowerConductors';
  wires.matrixAutoUpdate = false;
  return { wires, blockers, stats: { poles: poles.size } };
}
