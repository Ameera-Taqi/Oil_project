import * as THREE from 'three';
import { box, cylinder, tube } from './geometry.js';

const POST_SPACING = 3;
const HEIGHT = 2.1;

function chainLinkTexture(renderer) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.strokeStyle = 'rgba(200,204,206,1)';
  g.lineWidth = 2.4;
  const n = 5; // diamonds per tile (tile = 0.5 m -> 100 mm mesh)
  const s = 128 / n;
  for (let i = -n; i <= 2 * n; i++) {
    g.beginPath();
    g.moveTo(i * s, 0);
    g.lineTo(i * s + 128, 128);
    g.moveTo(i * s, 128);
    g.lineTo(i * s + 128, 0);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  return t;
}

/** Open runs of a rectangular fence after removing gate gaps. Returns [[x0,z0,x1,z1], ...]. */
function runs(f) {
  const sides = {
    n: { fixed: f.z0, from: f.x0, to: f.x1, axis: 'x' },
    s: { fixed: f.z1, from: f.x0, to: f.x1, axis: 'x' },
    w: { fixed: f.x0, from: f.z0, to: f.z1, axis: 'z' },
    e: { fixed: f.x1, from: f.z0, to: f.z1, axis: 'z' },
  };
  const out = [];
  const gates = [];
  for (const [key, side] of Object.entries(sides)) {
    const gaps = f.gates.filter((g) => g[0] === key).map((g) => [Math.min(g[1], g[2]), Math.max(g[1], g[2])]).sort((a, b) => a[0] - b[0]);
    let start = side.from;
    const emit = (a, b) => {
      if (b - a < 0.5) return;
      out.push(side.axis === 'x' ? [a, side.fixed, b, side.fixed] : [side.fixed, a, side.fixed, b]);
    };
    for (const [a, b] of gaps) {
      emit(start, a);
      gates.push(side.axis === 'x' ? [[a, side.fixed], [b, side.fixed]] : [[side.fixed, a], [side.fixed, b]]);
      start = b;
    }
    emit(start, side.to);
  }
  return { runs: out, gates };
}

/** Chain-link security fences (posts, top rail, barbed strand, mesh panels) and the tank bund wall. */
export function buildFences(fences, bund, { batcher, kit, heightAt, renderer }) {
  const galv = kit.materials.get('M_Galvanized');
  const concrete = kit.materials.get('M_Concrete');
  const panelPos = [];
  const panelUv = [];
  const panelNor = [];
  const blockers = [];
  let metres = 0;
  // thin walk blocker along a straight wall segment (axis-aligned runs only)
  const wall = (x0, z0, x1, z1, half) => {
    const alongX = Math.abs(x1 - x0) >= Math.abs(z1 - z0);
    const len = Math.hypot(x1 - x0, z1 - z0);
    blockers.push({
      cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, c: alongX ? 1 : 0, s: alongX ? 0 : 1,
      x0: -len / 2, x1: len / 2, z0: -half, z1: half,
    });
  };

  for (const f of fences) {
    const { runs: list, gates } = runs(f);
    for (const [x0, z0, x1, z1] of list) {
      const len = Math.hypot(x1 - x0, z1 - z0);
      metres += len;
      wall(x0, z0, x1, z1, 0.08);
      const n = Math.max(1, Math.round(len / POST_SPACING));
      const tops = [];
      const strand = [];
      const nx = (z1 - z0) / len;
      const nz = -(x1 - x0) / len;
      let prev = null;
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const x = x0 + (x1 - x0) * t;
        const z = z0 + (z1 - z0) * t;
        const y = heightAt(x, z);
        const end = i === 0 || i === n;
        batcher.addGeometry(cylinder(x, y - 0.3, z, end ? 0.045 : 0.03, HEIGHT + 0.65, 6, { tile: 1 }), galv, { layer: 'detail' });
        tops.push(new THREE.Vector3(x, y + HEIGHT, z));
        strand.push(new THREE.Vector3(x + nx * 0.18, y + HEIGHT + 0.32, z + nz * 0.18));
        const along = t * len;
        if (prev) {
          const [px, py, pz, pa] = prev;
          panelPos.push(px, py + 0.05, pz, x, y + 0.05, z, x, y + HEIGHT, z, px, py + HEIGHT, pz);
          panelUv.push(pa / 0.5, 0.1, along / 0.5, 0.1, along / 0.5, (HEIGHT + 0.05) / 0.5, pa / 0.5, (HEIGHT + 0.05) / 0.5);
          for (let k = 0; k < 4; k++) panelNor.push(nx, 0, nz);
        }
        prev = [x, y, z, along];
      }
      batcher.addGeometry(tube(tops, 0.021, { radial: 6 }), galv, { layer: 'detail' });
      batcher.addGeometry(tube(strand, 0.007, { radial: 4 }), galv, { layer: 'detail' });
    }
    for (const gate of gates) {
      for (const [x, z] of gate) batcher.addGeometry(cylinder(x, heightAt(x, z) - 0.3, z, 0.06, HEIGHT + 0.75, 8, { tile: 1 }), galv);
    }
  }

  const idx = [];
  for (let q = 0; q < panelPos.length / 12; q++) idx.push(q * 4, q * 4 + 1, q * 4 + 2, q * 4, q * 4 + 2, q * 4 + 3);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(panelPos, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(panelNor, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(panelUv, 2));
  geometry.setIndex(idx);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
    name: 'M_ChainLink', map: chainLinkTexture(renderer), color: 0xc8cbcd, metalness: 0.55, roughness: 0.5,
    alphaTest: 0.3, alphaToCoverage: true, side: THREE.DoubleSide,
  }));
  mesh.name = 'FenceMesh';
  mesh.matrixAutoUpdate = false;
  mesh.receiveShadow = true;

  // bund: concrete containment wall, ground-following segments
  if (bund) {
    const { x0, z0, x1, z1, height, thickness } = bund;
    const edges = [[x0, z0, x1, z0], [x1, z0, x1, z1], [x1, z1, x0, z1], [x0, z1, x0, z0]];
    for (const [ax, az, bx, bz] of edges) {
      wall(ax, az, bx, bz, thickness / 2);
      const len = Math.hypot(bx - ax, bz - az);
      const n = Math.ceil(len / 6);
      for (let i = 0; i < n; i++) {
        const t0 = i / n;
        const t1 = (i + 1) / n;
        const cx = ax + (bx - ax) * (t0 + t1) / 2;
        const cz = az + (bz - az) * (t0 + t1) / 2;
        const seg = len / n + thickness;
        const y = heightAt(cx, cz);
        const alongX = Math.abs(bx - ax) > Math.abs(bz - az);
        batcher.addGeometry(box(cx, y + height / 2 - 0.15, cz, alongX ? seg : thickness, height + 0.3, alongX ? thickness : seg, null,
          { tile: 1.6 }), concrete);
      }
    }
  }
  return { mesh, blockers, stats: { metres } };
}
