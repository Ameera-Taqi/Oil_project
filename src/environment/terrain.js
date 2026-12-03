import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fbm, mulberry32, smoothstep } from './noise.js';
import { PAD, ROAD_POINTS } from './layout.js';

const TERRAIN_HALF = 1300;
const TILE_M = 4;

function distToRoad(x, z) {
  let best = Infinity;
  for (let i = 0; i < ROAD_POINTS.length - 1; i++) {
    const a = ROAD_POINTS[i];
    const b = ROAD_POINTS[i + 1];
    const abx = b.x - a.x;
    const abz = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((x - a.x) * abx + (z - a.y) * abz) / (abx * abx + abz * abz)));
    const dx = x - (a.x + abx * t);
    const dz = z - (a.y + abz * t);
    best = Math.min(best, dx * dx + dz * dz);
  }
  return Math.sqrt(best);
}

/** Ground height in metres. Flat on the well pad, graded along the road, dunes on the horizon. */
export function heightAt(x, z) {
  const r = Math.hypot(x - PAD.cx, z - PAD.cz);
  const road = distToRoad(x, z);
  const undulation = fbm(x / 140, z / 140, 4) * 2.4 + fbm(x / 32, z / 32, 3) * 0.35;
  const ridges = 1 - Math.abs(fbm(x / 230 + 3.1, z / 170 - 1.7, 3));
  const dunes = ridges * ridges * 22 * smoothstep(200, 650, r);
  return undulation * smoothstep(24, 95, r) * smoothstep(5, 18, road) + dunes * smoothstep(10, 70, road);
}

function loadTex(loader, url, { srgb = false, anisotropy = 8 } = {}) {
  const t = loader.load(url);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = anisotropy;
  return t;
}

/** Breaks visible tiling by blending a second, larger-scale sample of the same texture. */
function antiTile(material) {
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      `#ifdef USE_MAP
        vec4 sampledDiffuseColor = texture2D( map, vMapUv );
        vec4 macroSample = texture2D( map, vMapUv * 0.131 + vec2( 0.37, 0.71 ) );
        sampledDiffuseColor.rgb = mix( sampledDiffuseColor.rgb, macroSample.rgb, 0.38 );
        diffuseColor *= sampledDiffuseColor;
      #endif`
    );
  };
  material.customProgramCacheKey = () => 'antiTile';
}

function buildTerrainGeometry(segments) {
  const n = segments + 1;
  const pos = new Float32Array(n * n * 3);
  const uv = new Float32Array(n * n * 2);
  const col = new Float32Array(n * n * 3);
  // Non-uniform grid: ~1.5 m spacing near the pad, coarse at the horizon.
  const coord = (i) => {
    const s = (i / segments) * 2 - 1;
    return Math.sign(s) * Math.pow(Math.abs(s), 1.9) * TERRAIN_HALF;
  };
  let p = 0;
  for (let j = 0; j < n; j++) {
    const z = coord(j) + PAD.cz;
    for (let i = 0; i < n; i++) {
      const x = coord(i) + PAD.cx;
      const h = heightAt(x, z);
      pos[p * 3] = x;
      pos[p * 3 + 1] = h;
      pos[p * 3 + 2] = z;
      uv[p * 2] = x / TILE_M;
      uv[p * 2 + 1] = -z / TILE_M;
      const tint = 0.9 + 0.14 * fbm(x / 55, z / 55, 3);
      const crest = smoothstep(2, 18, h) * 0.06;
      col[p * 3] = Math.min(1, tint + crest);
      col[p * 3 + 1] = Math.min(1, tint * 0.985 + crest);
      col[p * 3 + 2] = Math.min(1, tint * 0.955 + crest * 0.8);
      p++;
    }
  }
  const idx = new Uint32Array(segments * segments * 6);
  let k = 0;
  for (let j = 0; j < segments; j++) {
    for (let i = 0; i < segments; i++) {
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
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeVertexNormals();
  return g;
}

/** Soft-edged gravel overlay (pad or road) using RGBA vertex colours for the fade. */
function gravelMaterial(tex) {
  return new THREE.MeshStandardMaterial({
    map: tex.color,
    normalMap: tex.normal,
    roughnessMap: tex.rough,
    roughness: 1,
    metalness: 0,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
}

function buildPad(material) {
  const step = 1.0;
  const border = 3.5;
  const hx = PAD.halfX + border;
  const hz = PAD.halfZ + border;
  const nx = Math.round((hx * 2) / step);
  const nz = Math.round((hz * 2) / step);
  const g = new THREE.PlaneGeometry(hx * 2, hz * 2, nx, nz);
  g.rotateX(-Math.PI / 2);
  g.translate(PAD.cx, 0.02, PAD.cz);
  const pos = g.attributes.position;
  const uv = g.attributes.uv;
  const colors = new Float32Array(pos.count * 4);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    uv.setXY(i, x / 3.5, -z / 3.5);
    const edge = Math.min(hx - Math.abs(x - PAD.cx), hz - Math.abs(z - PAD.cz));
    const jitter = fbm(x / 6, z / 6, 3) * 2.2;
    const a = smoothstep(0, border, edge + jitter);
    const shade = 0.92 + 0.1 * fbm(x / 9 + 5, z / 9, 2);
    colors.set([shade, shade, shade, a], i * 4);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 4));
  const mesh = new THREE.Mesh(g, material);
  mesh.receiveShadow = true;
  mesh.renderOrder = 1;
  return mesh;
}

function buildRoad(material) {
  const curve = new THREE.CatmullRomCurve3(ROAD_POINTS.map((p) => new THREE.Vector3(p.x, 0, p.y)));
  const length = curve.getLength();
  const segs = Math.ceil(length / 2.5);
  // Cross-section offsets (m) and colour: soft shoulders and two darker wheel ruts.
  const profile = [
    [-5.2, 1, 0], [-3.6, 1, 1], [-1.45, 1, 1], [-1.0, 0.8, 1], [-0.55, 1, 1],
    [0.55, 1, 1], [1.0, 0.8, 1], [1.45, 1, 1], [3.6, 1, 1], [5.2, 1, 0],
  ];
  const w = profile.length;
  const pos = new Float32Array((segs + 1) * w * 3);
  const uv = new Float32Array((segs + 1) * w * 2);
  const col = new Float32Array((segs + 1) * w * 4);
  const p = new THREE.Vector3();
  const t = new THREE.Vector3();
  for (let s = 0; s <= segs; s++) {
    const u = s / segs;
    curve.getPointAt(u, p);
    curve.getTangentAt(u, t);
    const nx = -t.z;
    const nz = t.x;
    const along = u * length;
    const fadeEnds = smoothstep(0, 6, along);
    for (let c = 0; c < w; c++) {
      const [off, shade, alpha] = profile[c];
      const jitter = c === 0 || c === w - 1 ? fbm(along / 7, c, 2) * 1.2 : 0;
      const x = p.x + nx * (off + Math.sign(off) * jitter);
      const z = p.z + nz * (off + Math.sign(off) * jitter);
      const i = s * w + c;
      pos.set([x, heightAt(x, z) + 0.03, z], i * 3);
      uv.set([off / 3.5, along / 3.5], i * 2);
      const v = shade * (0.94 + 0.08 * fbm(along / 12, c * 0.3, 2));
      col.set([v, v, v, alpha * fadeEnds], i * 4);
    }
  }
  const idx = [];
  for (let s = 0; s < segs; s++) {
    for (let c = 0; c < w - 1; c++) {
      const a = s * w + c;
      const b = a + 1;
      const cc = a + w;
      const d = cc + 1;
      idx.push(a, b, cc, b, d, cc);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.BufferAttribute(col, 4));
  g.setIndex(idx);
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, material);
  mesh.receiveShadow = true;
  mesh.renderOrder = 2;
  return { mesh, curve };
}

function buildStones() {
  const rnd = mulberry32(7);
  // Weathered, rounded pebble: subdivided and noise-displaced, smooth-shaded.
  const ico = new THREE.IcosahedronGeometry(1, 1);
  ico.deleteAttribute('normal');
  ico.deleteAttribute('uv');
  const base = mergeVertices(ico);
  const pos = base.attributes.position;
  const v0 = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v0.fromBufferAttribute(pos, i);
    const bump = 0.82 + 0.3 * (fbm(v0.x * 1.7 + 3, v0.z * 1.7 + v0.y * 2.1, 2) * 0.5 + 0.5);
    v0.multiplyScalar(bump);
    pos.setXYZ(i, v0.x * 1.1, v0.y * 0.55, v0.z * 0.9);
  }
  base.computeVertexNormals();
  const count = 900;
  const mesh = new THREE.InstancedMesh(
    base,
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0, envMapIntensity: 0.6 }),
    count
  );
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const s = new THREE.Vector3();
  const v = new THREE.Vector3();
  const c = new THREE.Color();
  let placed = 0;
  while (placed < count) {
    const ang = rnd() * Math.PI * 2;
    const rad = 6 + Math.pow(rnd(), 0.7) * 110;
    const x = PAD.cx + Math.cos(ang) * rad;
    const z = PAD.cz + Math.sin(ang) * rad;
    const onPad = Math.abs(x - PAD.cx) < PAD.halfX + 1 && Math.abs(z - PAD.cz) < PAD.halfZ + 1;
    if (onPad || distToRoad(x, z) < 6) continue;
    const size = 0.03 + Math.pow(rnd(), 3.5) * 0.22;
    s.set(size, size, size);
    e.set(rnd() * 0.5, rnd() * Math.PI * 2, rnd() * 0.5);
    q.setFromEuler(e);
    v.set(x, heightAt(x, z) - size * 0.3, z); // partly buried in the sand
    m.compose(v, q, s);
    mesh.setMatrixAt(placed, m);
    // Dark desert flint and weathered limestone, sitting a bit darker than the sand.
    const tone = rnd() < 0.6 ? 0.2 + rnd() * 0.12 : 0.38 + rnd() * 0.14;
    c.setRGB(tone * 1.08, tone * 0.95, tone * 0.8, THREE.SRGBColorSpace);
    mesh.setColorAt(placed, c);
    placed++;
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** Timber distribution poles following the road, ending at the pumpjack's control panel. */
function buildPowerLine(curve) {
  const wood = new THREE.MeshStandardMaterial({ color: 0x6b5a45, roughness: 0.9 });
  const pole = new THREE.CylinderGeometry(0.12, 0.17, 10, 8, 1);
  pole.translate(0, 5, 0);
  const arm = new THREE.BoxGeometry(2.2, 0.12, 0.12);
  arm.translate(0, 9.4, 0);
  const insulators = [-0.9, 0, 0.9].map((x) => {
    const ins = new THREE.CylinderGeometry(0.05, 0.06, 0.22, 6);
    ins.translate(x, 9.57, 0);
    return ins;
  });
  const poleGeo = mergeGeometries([pole, arm, ...insulators]);

  const spots = [];
  const lateral = 12;
  const p = new THREE.Vector3();
  const t = new THREE.Vector3();
  const length = curve.getLength();
  for (let d = 30; d < Math.min(length, 520); d += 48) {
    curve.getPointAt(d / length, p);
    curve.getTangentAt(d / length, t);
    const x = p.x - t.z * lateral;
    const z = p.z + t.x * lateral;
    spots.push({ x, z, yaw: Math.atan2(t.x, t.z) });
  }
  spots.reverse();
  spots.push({ x: 22.5, z: -23.5, yaw: 0.9 });

  const mesh = new THREE.InstancedMesh(poleGeo, wood, spots.length);
  const m = new THREE.Matrix4();
  const tips = [];
  spots.forEach((sp, i) => {
    const y = heightAt(sp.x, sp.z) - 0.4;
    m.makeRotationY(sp.yaw);
    m.setPosition(sp.x, y, sp.z);
    mesh.setMatrixAt(i, m);
    tips.push([-0.9, 0, 0.9].map((o) => new THREE.Vector3(o, 9.68, 0).applyMatrix4(m)));
  });
  mesh.castShadow = true;

  const wirePts = [];
  const sag = (a, b, k) => {
    const pt = a.clone().lerp(b, k);
    pt.y -= Math.sin(Math.PI * k) * a.distanceTo(b) * 0.018;
    return pt;
  };
  for (let i = 0; i < tips.length - 1; i++) {
    for (let w = 0; w < 3; w++) {
      const a = tips[i][w];
      const b = tips[i + 1][w];
      for (let k = 0; k < 12; k++) wirePts.push(sag(a, b, k / 12), sag(a, b, (k + 1) / 12));
    }
  }
  const wires = new THREE.LineSegments(
    new THREE.BufferGeometry().setFromPoints(wirePts),
    new THREE.LineBasicMaterial({ color: 0x2a2826 })
  );

  // Control cabinet (VFD) at the pad corner, fed by a drop from the last pole (buried cable to the motor).
  const cabinet = new THREE.Group();
  const panelMat = new THREE.MeshStandardMaterial({ color: 0x9aa0a3, roughness: 0.55, metalness: 0.3 });
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.5, 0.45), panelMat);
  box.position.y = 1.05;
  const stand = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.6, 0.12), panelMat);
  stand.position.y = 0.3;
  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.05, 0.65), panelMat);
  roof.position.y = 1.83;
  cabinet.add(box, stand, roof);
  const cabinetPos = new THREE.Vector3(19.5, 0, -21.5);
  cabinet.position.copy(cabinetPos);
  cabinet.rotation.y = -0.6;
  cabinet.traverse((o) => {
    if (o.isMesh) o.castShadow = o.receiveShadow = true;
  });
  const last = tips[tips.length - 1][1];
  const drop = new THREE.BufferGeometry().setFromPoints([last, cabinetPos.clone().setY(1.85)]);
  const dropLine = new THREE.Line(drop, wires.material);

  const group = new THREE.Group();
  group.add(mesh, wires, cabinet, dropLine);
  return group;
}

export function createTerrain(renderer) {
  const loader = new THREE.TextureLoader();
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const sand = {
    color: loadTex(loader, '/assets/textures/sand_color.jpg', { srgb: true, anisotropy: aniso }),
    normal: loadTex(loader, '/assets/textures/sand_normal.jpg', { anisotropy: aniso }),
    rough: loadTex(loader, '/assets/textures/sand_rough.jpg', { anisotropy: aniso }),
  };
  const gravel = {
    color: loadTex(loader, '/assets/textures/gravel_color.jpg', { srgb: true, anisotropy: aniso }),
    normal: loadTex(loader, '/assets/textures/gravel_normal.jpg', { anisotropy: aniso }),
    rough: loadTex(loader, '/assets/textures/gravel_rough.jpg', { anisotropy: aniso }),
  };

  const terrainMat = new THREE.MeshStandardMaterial({
    map: sand.color,
    normalMap: sand.normal,
    normalScale: new THREE.Vector2(0.9, 0.9),
    roughnessMap: sand.rough,
    roughness: 1,
    metalness: 0,
    vertexColors: true,
  });
  antiTile(terrainMat);
  const terrain = new THREE.Mesh(buildTerrainGeometry(170), terrainMat);
  terrain.receiveShadow = true;
  terrain.matrixAutoUpdate = false;

  const gravelMat = gravelMaterial(gravel);
  const pad = buildPad(gravelMat);
  const { mesh: road, curve } = buildRoad(gravelMat);

  const group = new THREE.Group();
  group.name = 'DesertEnvironment';
  group.add(terrain, pad, road, buildStones(), buildPowerLine(curve));
  return group;
}
