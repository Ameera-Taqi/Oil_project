import * as THREE from 'three';
import { box, placement, roundCorners, tube } from './geometry.js';

const SLEEPER_TOP = 0.24;
const RACK_ARM_TOP = 3.59; // Kit_RackT arm top above its base (blender/assets/oilfield_kit.py)
const KIND_MATERIAL = { flowline: 'M_SteelDark', process: 'M_PaintGrey', gas: 'M_PaintYellow', export: 'M_PaintGrey' };

/**
 * Build pipelines from the site plan. Waypoints follow the terrain at a fixed
 * height above grade; lines at grade drop below roads (buried crossings) and are
 * carried on sleepers, low lines on post stands, high lines on T-racks. Valves
 * and supports are kit props merged by the batcher.
 */
export function buildPipelines(defs, { batcher, kit, anchor, heightAt, roadDistance }) {
  const stats = { lines: 0, metres: 0, supports: 0, valves: 0 };
  const galv = kit.materials.get('M_Galvanized');
  const concrete = kit.materials.get('M_Concrete');

  for (const def of defs) {
    const rest = SLEEPER_TOP + def.r + 0.005;
    const nodes = def.points.map((p) => {
      if (!Array.isArray(p)) {
        const w = anchor(p.eq, p.a);
        return { x: w.x, z: w.z, off: w.y - heightAt(w.x, w.z) };
      }
      const [x, z, h] = p;
      return { x, z, off: h ?? rest };
    });

    // densify: ground-relative height blended between waypoint offsets
    const raw = [];
    for (let i = 0; i < nodes.length - 1; i++) {
      const a = nodes[i];
      const b = nodes[i + 1];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      const steps = Math.max(1, Math.ceil(len / 3));
      for (let k = i === 0 ? 0 : 1; k <= steps; k++) {
        const t = k / steps;
        const x = a.x + (b.x - a.x) * t;
        const z = a.z + (b.z - a.z) * t;
        const off = a.off + (b.off - a.off) * t;
        let y = heightAt(x, z) + off;
        const grade = off < 0.6;
        if (grade && !def.rack) {
          const dive = 1 - THREE.MathUtils.smoothstep(roadDistance(x, z), 1.0, 5.0);
          y -= dive * (off + 0.9);
        }
        raw.push(new THREE.Vector3(x, y, z));
      }
    }
    if (def.bury) {
      const n = raw.length;
      const dir = raw[n - 1].clone().sub(raw[n - 2]).setY(0).normalize();
      const end = raw[n - 1];
      for (const [d, depth] of [[1.5, 0.35], [3.5, 1.2], [6, 1.8]]) {
        const x = end.x + dir.x * d;
        const z = end.z + dir.z * d;
        raw.push(new THREE.Vector3(x, heightAt(x, z) - depth, z));
      }
    }

    const path = roundCorners(raw, Math.max(0.3, def.r * 4));
    const caps = def.caps === true ? { capStart: true, capEnd: true } : def.caps === 'start' ? { capStart: true } : {};
    const material = kit.materials.get(KIND_MATERIAL[def.kind]);
    batcher.addGeometry(tube(path, def.r, { radial: def.r > 0.1 ? 12 : 10, tile: 1, ...caps }), material);
    stats.lines++;

    // walk the path for supports and valves
    const cum = [0];
    for (let i = 1; i < path.length; i++) cum.push(cum[i - 1] + path[i].distanceTo(path[i - 1]));
    const total = cum[cum.length - 1];
    stats.metres += total;
    const sample = (s) => {
      let i = 1;
      while (i < cum.length - 1 && cum[i] < s) i++;
      const t = (s - cum[i - 1]) / Math.max(1e-6, cum[i] - cum[i - 1]);
      const p = path[i - 1].clone().lerp(path[i], THREE.MathUtils.clamp(t, 0, 1));
      const d = path[i].clone().sub(path[i - 1]).normalize();
      return { p, d };
    };
    const straight = (s) => {
      const a = sample(Math.max(0, s - 1.2)).d;
      const b = sample(Math.min(total, s + 1.2)).d;
      return a.dot(b) > 0.985 && Math.abs(a.y) < 0.08;
    };

    const spacing = def.rack ? 7 : 5.5;
    for (let s = 1.6 + (def.id.length % 3); s < total - 1.4; s += spacing) {
      const { p, d } = sample(s);
      if (!straight(s)) continue;
      const ground = heightAt(p.x, p.z);
      const bottom = p.y - def.r;
      const clear = bottom - ground;
      if (clear < -0.05 || roadDistance(p.x, p.z) < 1.2) continue;
      const yaw = Math.atan2(-d.z, d.x);
      if (Math.abs(clear - (RACK_ARM_TOP + 0.01)) < 0.35) {
        batcher.addProp(kit.props.get('RackT'), placement(p.x, bottom - RACK_ARM_TOP, p.z, yaw));
      } else if (clear < 0.45) {
        batcher.addProp(kit.props.get('Sleeper'), placement(p.x, bottom - SLEEPER_TOP, p.z, yaw), { layer: 'detail' });
      } else {
        const m = placement(p.x, ground, p.z, yaw);
        batcher.addGeometry(box(0, clear / 2, 0, 0.1, clear, 0.1, m, { tile: 1 }), galv, { layer: 'detail' });
        batcher.addGeometry(box(0, clear - 0.04, 0, 0.12, 0.08, 0.5, m, { tile: 1 }), galv, { layer: 'detail' });
        batcher.addGeometry(box(0, 0.04, 0, 0.36, 0.12, 0.36, m, { tile: 1, shade: 0.85 }), concrete, { layer: 'detail' });
      }
      stats.supports++;
    }

    for (const f of def.valves ?? []) {
      const s = THREE.MathUtils.clamp(f * total, 1, total - 1);
      const { p, d } = sample(s);
      if (p.y - def.r < heightAt(p.x, p.z) - 0.05) continue;
      const m = placement(p.x, p.y, p.z, Math.atan2(-d.z, d.x), def.r / 0.11);
      batcher.addProp(kit.props.get('GateValve'), m, { layer: 'detail' });
      stats.valves++;
    }
  }
  return stats;
}
