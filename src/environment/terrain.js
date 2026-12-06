import * as THREE from 'three';
import { fbm, smoothstep } from './noise.js';
import { PADS, ROADS, SITE, TRACKS } from '../oilfield/sitePlan.js';

const TILE_M = 4;
const INNER = 330; // uniform 3.5 m grid inside this half-size
const OUTER = 1500;

// ------------------------------------------------------------------ road network (smoothed centrelines)

function centreline(points, step) {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal');
  const n = Math.max(2, Math.ceil(curve.getLength() / step));
  return { curve, pts: curve.getSpacedPoints(n) };
}

export const ROAD_NET = ROADS.map((r) => ({ ...r, ...centreline(r.points, 4) }));

// Spatial hash of road segments so heightAt() stays cheap at runtime.
const CELL = 40;
const REACH = 22;
const grid = new Map();
for (const road of ROAD_NET) {
  const hw = road.width / 2;
  for (let i = 0; i < road.pts.length - 1; i++) {
    const a = road.pts[i];
    const b = road.pts[i + 1];
    const seg = { ax: a.x, az: a.z, bx: b.x, bz: b.z, hw };
    const x0 = Math.floor((Math.min(a.x, b.x) - REACH) / CELL);
    const x1 = Math.floor((Math.max(a.x, b.x) + REACH) / CELL);
    const z0 = Math.floor((Math.min(a.z, b.z) - REACH) / CELL);
    const z1 = Math.floor((Math.max(a.z, b.z) + REACH) / CELL);
    for (let gx = x0; gx <= x1; gx++) {
      for (let gz = z0; gz <= z1; gz++) {
        const key = gx * 100003 + gz;
        if (!grid.has(key)) grid.set(key, []);
        grid.get(key).push(seg);
      }
    }
  }
}

/** Distance from (x, z) to the nearest road edge (negative = on the road). Infinity if > REACH away. */
export function roadDistance(x, z) {
  const segs = grid.get(Math.floor(x / CELL) * 100003 + Math.floor(z / CELL));
  if (!segs) return Infinity;
  let best = Infinity;
  for (const s of segs) {
    const abx = s.bx - s.ax;
    const abz = s.bz - s.az;
    const t = Math.max(0, Math.min(1, ((x - s.ax) * abx + (z - s.az) * abz) / (abx * abx + abz * abz)));
    const dx = x - (s.ax + abx * t);
    const dz = z - (s.az + abz * t);
    best = Math.min(best, Math.sqrt(dx * dx + dz * dz) - s.hw);
  }
  return best;
}

// ------------------------------------------------------------------ height field

function macroHeight(x, z, road = Infinity) {
  const r = Math.hypot(x - SITE.center.x, z - SITE.center.z);
  const gentle = fbm(x / 160, z / 160, 3) * 1.4;
  const ridges = 1 - Math.abs(fbm(x / 230 + 3.1, z / 170 - 1.7, 3));
  const roadCut = 0.25 + 0.75 * smoothstep(12, 90, road);
  const dunes = ridges * ridges * 26 * smoothstep(340, 820, r) * roadCut;
  return gentle + dunes + smoothstep(700, 1500, r) * 8;
}

function detailHeight(x, z) {
  return fbm(x / 34, z / 34, 3) * 0.32 + fbm(x / 9 + 7, z / 9, 2) * 0.05;
}

for (const p of PADS) p.level = macroHeight(p.cx, p.cz);

/** Signed distance outside the pad rectangle (0 inside). */
function padDistance(p, x, z) {
  const dx = Math.max(Math.abs(x - p.cx) - p.hx, 0);
  const dz = Math.max(Math.abs(z - p.cz) - p.hz, 0);
  return Math.hypot(dx, dz);
}

/** Pad weight 1 on the pad, fading out over the graded shoulder. */
function padInfluence(x, z) {
  let best = 0;
  let pad = null;
  for (const p of PADS) {
    if (Math.abs(x - p.cx) > p.hx + 12 || Math.abs(z - p.cz) > p.hz + 12) continue;
    const w = 1 - smoothstep(1.5, 11, padDistance(p, x, z));
    if (w > best) {
      best = w;
      pad = p;
    }
  }
  return { w: best, pad };
}

/** Ground height (m). Pads are graded flat, roads follow the smooth macro surface. */
export function heightAt(x, z) {
  const road = roadDistance(x, z);
  const macro = macroHeight(x, z, road);
  let h = macro + detailHeight(x, z) * smoothstep(0.5, 9, road);
  const { w, pad } = padInfluence(x, z);
  if (pad) h += (pad.level - h) * w;
  return h;
}

/** The pad containing (x, z), if any. */
export function padAt(x, z, margin = 0) {
  return PADS.find((p) => Math.abs(x - p.cx) <= p.hx + margin && Math.abs(z - p.cz) <= p.hz + margin) ?? null;
}

/** True where scatter (rocks, shrubs) may go: off pads and clear of roads. */
export function isOpenGround(x, z, margin = 2) {
  return !padAt(x, z, margin + 4) && roadDistance(x, z) > margin + 1.5;
}

// ------------------------------------------------------------------ meshes

function loadTex(loader, url, { srgb = false, anisotropy = 8 } = {}) {
  const t = loader.load(url);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = anisotropy;
  return t;
}

function gridCoord(k, half) {
  const a = Math.abs(k);
  const step = (INNER * 2) / 190;
  if (a <= 95) return k * step;
  const d = (a - 95) / (half - 95);
  const lin = step * (half - 95);
  return Math.sign(k) * (INNER + lin * d + (OUTER - INNER - lin) * Math.pow(d, 2.2));
}

function buildTerrainGeometry() {
  const half = 95 + 26;
  const n = half * 2 + 1;
  const pos = new Float32Array(n * n * 3);
  const uv = new Float32Array(n * n * 2);
  const col = new Float32Array(n * n * 3);
  const grav = new Float32Array(n * n);
  let p = 0;
  for (let j = 0; j < n; j++) {
    const z = gridCoord(j - half, half) + SITE.center.z;
    for (let i = 0; i < n; i++) {
      const x = gridCoord(i - half, half) + SITE.center.x;
      const h = heightAt(x, z);
      pos.set([x, h, z], p * 3);
      uv.set([x / TILE_M, -z / TILE_M], p * 2);

      const road = roadDistance(x, z);
      const { w: padW } = padInfluence(x, z);
      const pavement = smoothstep(0.2, 0.62, fbm(x / 70 + 11, z / 70 - 4, 3));
      const wear = 1 - smoothstep(0, 16, road + 2);
      let tint = 0.9 + 0.12 * fbm(x / 55, z / 55, 3) - 0.1 * pavement;
      const crest = smoothstep(3, 20, h - macroHeight(x, z) * 0.6) * 0.05;
      tint += crest + 0.04 * (1 - smoothstep(2, 14, road));
      col[p * 3] = Math.min(1, tint * 1.0);
      col[p * 3 + 1] = Math.min(1, tint * 0.985);
      col[p * 3 + 2] = Math.min(1, tint * 0.95);
      grav[p] = Math.min(1, Math.max(padW, pavement * 0.32, wear * 0.4 * (1 - padW)));
      p++;
    }
  }
  const idx = new Uint32Array((n - 1) * (n - 1) * 6);
  let k = 0;
  for (let j = 0; j < n - 1; j++) {
    for (let i = 0; i < n - 1; i++) {
      const a = j * n + i;
      const b = a + 1;
      const c = a + n;
      const d = c + 1;
      idx.set([a, c, b, b, c, d], k);
      k += 6;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aGravel', new THREE.BufferAttribute(grav, 1));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeVertexNormals();
  return g;
}

/**
 * Sand terrain with gravel blended in per vertex (pads, desert pavement, wear near
 * roads). A second, larger-scale sample of the sand breaks visible tiling.
 */
function terrainMaterial(sand, gravel) {
  const mat = new THREE.MeshStandardMaterial({
    map: sand.color, normalMap: sand.normal, normalScale: new THREE.Vector2(0.9, 0.9),
    roughnessMap: sand.rough, roughness: 1, metalness: 0, vertexColors: true,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.gravelMap = { value: gravel.color };
    shader.uniforms.gravelNormal = { value: gravel.normal };
    shader.uniforms.gravelRough = { value: gravel.rough };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aGravel;\nvarying float vGravel;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGravel = aGravel;');
    const gUv = '(vMapUv * 1.143 + vec2(0.31, 0.17))';
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D gravelMap;\nuniform sampler2D gravelNormal;\nuniform sampler2D gravelRough;\nvarying float vGravel;')
      .replace('#include <map_fragment>', `
        vec4 sampledDiffuseColor = texture2D( map, vMapUv );
        vec4 macroSample = texture2D( map, vMapUv * 0.131 + vec2( 0.37, 0.71 ) );
        sampledDiffuseColor.rgb = mix( sampledDiffuseColor.rgb, macroSample.rgb, 0.38 );
        vec3 gravelCol = texture2D( gravelMap, ${gUv} ).rgb;
        gravelCol = mix( gravelCol, texture2D( gravelMap, ${gUv} * 0.17 ).rgb, 0.3 );
        sampledDiffuseColor.rgb = mix( sampledDiffuseColor.rgb, gravelCol, vGravel );
        diffuseColor *= sampledDiffuseColor;`)
      .replace('texture2D( roughnessMap, vRoughnessMapUv )',
        `mix( texture2D( roughnessMap, vRoughnessMapUv ), texture2D( gravelRough, ${gUv} ), vGravel )`)
      .replace('texture2D( normalMap, vNormalMapUv )',
        `mix( texture2D( normalMap, vNormalMapUv ), texture2D( gravelNormal, ${gUv} ), vGravel )`);
  };
  mat.customProgramCacheKey = () => 'terrain-v2';
  return mat;
}

function overlayMaterial(tex, opts = {}) {
  return new THREE.MeshStandardMaterial({
    map: tex.color, normalMap: tex.normal, roughnessMap: tex.rough, roughness: 1, metalness: 0,
    vertexColors: true, transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, ...opts,
  });
}

/** Ribbon following a centreline; `profile` = [[offset, shade, alpha], ...] across the width. */
function ribbon(pts, profile, { lift = 0.04, uvScale = 3.5, fadeLen = 6, jitter = 1.2, seed = 0 } = {}) {
  const w = profile.length;
  const n = pts.length;
  const pos = new Float32Array(n * w * 3);
  const uv = new Float32Array(n * w * 2);
  const col = new Float32Array(n * w * 4);
  const idx = [];
  let along = 0;
  const total = pts.reduce((s, p, i) => (i ? s + p.distanceTo(pts[i - 1]) : 0), 0);
  for (let s = 0; s < n; s++) {
    if (s) along += pts[s].distanceTo(pts[s - 1]);
    const a = pts[Math.max(s - 1, 0)];
    const b = pts[Math.min(s + 1, n - 1)];
    const tx = b.x - a.x;
    const tz = b.z - a.z;
    const tl = Math.hypot(tx, tz) || 1;
    const nx = -tz / tl;
    const nz = tx / tl;
    const fade = smoothstep(0, fadeLen, along) * smoothstep(0, fadeLen, total - along);
    for (let c = 0; c < w; c++) {
      const [off, shade, alpha] = profile[c];
      const edge = c === 0 || c === w - 1;
      const j = edge ? fbm(along / 7 + seed, c + seed, 2) * jitter : 0;
      const x = pts[s].x + nx * (off + Math.sign(off) * j);
      const z = pts[s].z + nz * (off + Math.sign(off) * j);
      const i = s * w + c;
      pos.set([x, heightAt(x, z) + lift, z], i * 3);
      uv.set([off / uvScale, along / uvScale], i * 2);
      const v = shade * (0.94 + 0.08 * fbm(along / 12 + seed, c * 0.3, 2));
      col.set([v, v, v, alpha * fade], i * 4);
      if (s < n - 1 && c < w - 1) {
        const q = s * w + c;
        idx.push(q, q + 1, q + w, q + 1, q + w + 1, q + w);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.BufferAttribute(col, 4));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function roadProfile(width) {
  const h = width / 2;
  const rut = Math.min(0.95, h * 0.3);
  // graded edge: slightly darker compacted margin, then a pale windrow of loose gravel
  return [
    [-(h + 1.9), 1.12, 0], [-(h + 0.7), 1.14, 0.75], [-h, 0.9, 1], [-(rut + 0.45), 1, 1], [-rut, 0.82, 1], [-(rut - 0.45), 1, 1],
    [rut - 0.45, 1, 1], [rut, 0.82, 1], [rut + 0.45, 1, 1], [h, 0.9, 1], [h + 0.7, 1.14, 0.75], [h + 1.9, 1.12, 0],
  ];
}

const TRACK_PROFILE = [
  [-1.25, 1, 0], [-1.0, 0.9, 0.55], [-0.7, 0.9, 0.55], [-0.45, 1, 0],
  [0.45, 1, 0], [0.7, 0.9, 0.55], [1.0, 0.9, 0.55], [1.25, 1, 0],
];

function mergeRibbons(list) {
  let vCount = 0;
  let iCount = 0;
  for (const g of list) {
    vCount += g.attributes.position.count;
    iCount += g.index.count;
  }
  const pos = new Float32Array(vCount * 3);
  const uv = new Float32Array(vCount * 2);
  const col = new Float32Array(vCount * 4);
  const nor = new Float32Array(vCount * 3);
  const idx = new Uint32Array(iCount);
  let v = 0;
  let k = 0;
  for (const g of list) {
    pos.set(g.attributes.position.array, v * 3);
    nor.set(g.attributes.normal.array, v * 3);
    uv.set(g.attributes.uv.array, v * 2);
    col.set(g.attributes.color.array, v * 4);
    const src = g.index.array;
    for (let i = 0; i < src.length; i++) idx[k + i] = src[i] + v;
    v += g.attributes.position.count;
    k += src.length;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.setAttribute('color', new THREE.BufferAttribute(col, 4));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}

export function createTerrain(renderer) {
  const loader = new THREE.TextureLoader();
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const load = (name) => ({
    color: loadTex(loader, `/assets/textures/${name}_color.jpg`, { srgb: true, anisotropy: aniso }),
    normal: loadTex(loader, `/assets/textures/${name}_normal.jpg`, { anisotropy: aniso }),
    rough: loadTex(loader, `/assets/textures/${name}_rough.jpg`, { anisotropy: aniso }),
  });
  const sand = load('sand');
  const gravel = load('gravel');

  const terrain = new THREE.Mesh(buildTerrainGeometry(), terrainMaterial(sand, gravel));
  terrain.name = 'Terrain';
  terrain.receiveShadow = true;
  terrain.matrixAutoUpdate = false;

  const roads = new THREE.Mesh(
    mergeRibbons(ROAD_NET.map((r, i) => ribbon(centreline(r.points, 2.5).pts, roadProfile(r.width), { seed: i * 3.7 }))),
    // compacted caliche: a touch darker and greyer than loose sand so the road network reads at eye level
    overlayMaterial(gravel, { color: new THREE.Color(0.8, 0.765, 0.715) })
  );
  roads.name = 'Roads';
  roads.receiveShadow = true;
  roads.renderOrder = 2;
  roads.matrixAutoUpdate = false;

  const tracks = new THREE.Mesh(
    mergeRibbons(TRACKS.map((t, i) => ribbon(centreline(t, 2.5).pts, TRACK_PROFILE,
      { lift: 0.025, uvScale: TILE_M, fadeLen: 25, jitter: 0, seed: i * 5.1 }))),
    overlayMaterial(sand, { color: new THREE.Color(0.8, 0.76, 0.7) })
  );
  tracks.name = 'TyreTracks';
  tracks.receiveShadow = true;
  tracks.renderOrder = 1;
  tracks.matrixAutoUpdate = false;

  const group = new THREE.Group();
  group.name = 'DesertTerrain';
  group.add(terrain, roads, tracks);
  return { group, textures: { sand, gravel } };
}
