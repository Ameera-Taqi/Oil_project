import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fbm, mulberry32 } from './noise.js';
import { heightAt, isOpenGround } from './terrain.js';
import { SITE } from '../oilfield/sitePlan.js';
import { applySway } from './wind.js';

/** Noise-displaced, squashed icosahedron: weathered flint pebble or limestone boulder. */
function rockGeometry(detail, seed, squash) {
  const ico = new THREE.IcosahedronGeometry(1, detail);
  ico.deleteAttribute('normal');
  ico.deleteAttribute('uv');
  const g = mergeVertices(ico);
  const pos = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const n = fbm(v.x * 1.6 + seed, v.z * 1.6 + v.y * 2.1 - seed, 3) * 0.5 + 0.5;
    const facet = Math.abs(fbm(v.x * 3.1 - seed, v.y * 3.1 + v.z, 2));
    v.multiplyScalar(0.78 + 0.36 * n - 0.08 * facet);
    pos.setXYZ(i, v.x * 1.1, v.y * squash, v.z * 0.92);
  }
  g.computeVertexNormals();
  return g;
}

/** Scatter `count` points in the walkable site area, denser toward facilities. */
function scatter(rnd, count, test, { inner = 8, outer = SITE.walkRadius + 60, bias = 0.75 } = {}) {
  const out = [];
  let guard = 0;
  while (out.length < count && guard++ < count * 40) {
    const a = rnd() * Math.PI * 2;
    const r = inner + Math.pow(rnd(), bias) * (outer - inner);
    const x = SITE.center.x + Math.cos(a) * r;
    const z = SITE.center.z + Math.sin(a) * r;
    if (test(x, z)) out.push([x, z]);
  }
  return out;
}

function shrubTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d');
  const rnd = mulberry32(41);
  // woody stems from the base, then small grey-green leaf clusters (Rhanterium / Haloxylon-like)
  for (let i = 0; i < 46; i++) {
    const a = -Math.PI / 2 + (rnd() - 0.5) * 2.3;
    const len = 70 + rnd() * 120;
    let x = 128 + (rnd() - 0.5) * 30;
    let y = 254;
    g.strokeStyle = `rgba(${78 + rnd() * 30},${62 + rnd() * 20},${44 + rnd() * 14},1)`;
    g.lineWidth = 1.2 + rnd() * 2.2;
    g.beginPath();
    g.moveTo(x, y);
    let ang = a;
    for (let s = 0; s < 6; s++) {
      ang += (rnd() - 0.5) * 0.5;
      x += Math.cos(ang) * len / 6;
      y += Math.sin(ang) * len / 6;
      g.lineTo(x, y);
      if (s > 1) {
        for (let k = 0; k < 5; k++) {
          const lx = x + (rnd() - 0.5) * 22;
          const ly = y + (rnd() - 0.5) * 18;
          const t = rnd();
          g.fillStyle = t < 0.55
            ? `rgba(${112 + rnd() * 30},${118 + rnd() * 24},${74 + rnd() * 18},1)`
            : `rgba(${150 + rnd() * 30},${132 + rnd() * 20},${92 + rnd() * 16},1)`;
          g.beginPath();
          g.ellipse(lx, ly, 2 + rnd() * 3.5, 1.5 + rnd() * 2.2, rnd() * 3, 0, Math.PI * 2);
          g.fill();
        }
      }
    }
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Three crossed vertical quads, 1 m tall, pivot at the base. Darker toward the ground. */
function shrubGeometry() {
  const parts = [];
  for (let i = 0; i < 3; i++) {
    const p = new THREE.PlaneGeometry(1.3, 1, 1, 2);
    p.translate(0, 0.5, 0);
    p.rotateY((i * Math.PI) / 3);
    parts.push(p);
  }
  const pos = [];
  const nor = [];
  const uv = [];
  const col = [];
  const idx = [];
  let base = 0;
  for (const p of parts) {
    const pa = p.attributes.position;
    for (let i = 0; i < pa.count; i++) {
      const y = pa.getY(i);
      pos.push(pa.getX(i), y, pa.getZ(i));
      // bushy normals (up and outward) light the shrub like a volume rather than flat cards
      const n = new THREE.Vector3(pa.getX(i), 0.9, pa.getZ(i)).normalize();
      nor.push(n.x, n.y, n.z);
      uv.push(p.attributes.uv.getX(i), p.attributes.uv.getY(i));
      const s = 0.55 + 0.45 * y;
      col.push(s, s, s);
    }
    for (let i = 0; i < p.index.count; i++) idx.push(p.index.array[i] + base);
    base += pa.count;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}

/**
 * Desert ground cover: small flint/limestone pebbles, a few boulder outcrops and
 * low dwarf shrubs that sway in the wind. All instanced (3 draw calls).
 */
export function createVegetation(profile) {
  const group = new THREE.Group();
  group.name = 'GroundCover';
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const s = new THREE.Vector3();
  const v = new THREE.Vector3();
  const c = new THREE.Color();

  // pebbles
  {
    const rnd = mulberry32(7);
    const spots = scatter(rnd, profile.pebbles, (x, z) => isOpenGround(x, z, 3), { bias: 0.65 });
    // 20-triangle pebbles: they are centimetres across, extra facets are not visible
    const mesh = new THREE.InstancedMesh(rockGeometry(0, 3, 0.55),
      new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0, envMapIntensity: 0.6 }), spots.length);
    spots.forEach(([x, z], i) => {
      const size = 0.03 + Math.pow(rnd(), 3.5) * 0.24;
      s.set(size, size, size);
      q.setFromEuler(e.set(rnd() * 0.5, rnd() * Math.PI * 2, rnd() * 0.5));
      m.compose(v.set(x, heightAt(x, z) - size * 0.3, z), q, s);
      mesh.setMatrixAt(i, m);
      const tone = rnd() < 0.6 ? 0.2 + rnd() * 0.12 : 0.38 + rnd() * 0.14;
      mesh.setColorAt(i, c.setRGB(tone * 1.08, tone * 0.95, tone * 0.8, THREE.SRGBColorSpace));
    });
    mesh.name = 'Pebbles';
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
  }

  // boulder outcrops: clusters of weathered limestone (caprock) breaking through the sand
  {
    const rnd = mulberry32(19);
    const centres = scatter(rnd, profile.outcrops, (x, z) => isOpenGround(x, z, 14), { inner: 40, bias: 0.9 });
    const items = [];
    for (const [cx, cz] of centres) {
      const n = 3 + Math.floor(rnd() * 6);
      for (let k = 0; k < n; k++) {
        const x = cx + (rnd() - 0.5) * 9;
        const z = cz + (rnd() - 0.5) * 9;
        if (isOpenGround(x, z, 4)) items.push([x, z, k === 0 ? 0.9 + rnd() * 0.9 : 0.25 + Math.pow(rnd(), 2) * 0.7]);
      }
    }
    const mesh = new THREE.InstancedMesh(rockGeometry(profile.rockDetail, 11, 0.62),
      new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0, envMapIntensity: 0.55 }), items.length);
    items.forEach(([x, z, size], i) => {
      s.set(size * (0.8 + rnd() * 0.5), size * (0.6 + rnd() * 0.4), size * (0.8 + rnd() * 0.5));
      q.setFromEuler(e.set((rnd() - 0.5) * 0.4, rnd() * Math.PI * 2, (rnd() - 0.5) * 0.4));
      m.compose(v.set(x, heightAt(x, z) - s.y * 0.35, z), q, s);
      mesh.setMatrixAt(i, m);
      const tone = 0.46 + rnd() * 0.16;
      mesh.setColorAt(i, c.setRGB(tone * 1.06, tone * 0.96, tone * 0.82, THREE.SRGBColorSpace));
    });
    mesh.name = 'Outcrops';
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
  }

  // dwarf shrubs, sparse and clumped (fbm density), never on pads or roads
  let shrubs = null;
  {
    const rnd = mulberry32(73);
    const spots = scatter(rnd, profile.shrubs, (x, z) => {
      if (!isOpenGround(x, z, 3)) return false;
      return fbm(x / 45 + 5, z / 45 - 2, 3) > -0.05 + rnd() * 0.25;
    }, { inner: 15, bias: 0.8 });
    const mat = applySway(new THREE.MeshStandardMaterial({
      map: shrubTexture(), vertexColors: true, roughness: 0.95, metalness: 0, alphaTest: 0.45, alphaToCoverage: true,
      side: THREE.DoubleSide, envMapIntensity: 0.5,
    }), { amplitude: 0.07, height: 1 });
    shrubs = new THREE.InstancedMesh(shrubGeometry(), mat, spots.length);
    spots.forEach(([x, z], i) => {
      const size = 0.35 + Math.pow(rnd(), 1.6) * 0.75;
      s.set(size * (1 + rnd() * 0.4), size, size * (1 + rnd() * 0.4));
      q.setFromEuler(e.set(0, rnd() * Math.PI * 2, 0));
      m.compose(v.set(x, heightAt(x, z) - 0.04, z), q, s);
      shrubs.setMatrixAt(i, m);
      const dry = rnd();
      shrubs.setColorAt(i, c.setRGB(0.9 + dry * 0.15, 0.88 + dry * 0.05, 0.8, THREE.SRGBColorSpace));
    });
    shrubs.name = 'Shrubs';
    shrubs.castShadow = profile.shrubShadows;
    shrubs.receiveShadow = true;
    shrubs.computeBoundingSphere();
    group.add(shrubs);
  }

  return { group, stats: { instances: group.children.reduce((n, o) => n + o.count, 0) } };
}
