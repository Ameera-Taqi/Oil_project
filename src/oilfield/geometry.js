import * as THREE from 'three';

/**
 * Geometry helpers shared by the oilfield builders. Everything is reduced to one
 * attribute layout (position, normal, uv, color — all Float32, indexed) so
 * geometry from the Blender kit and procedural pieces can be merged per material.
 */

const LAYOUT = { position: 3, normal: 3, uv: 2, color: 3 };

function toFloat(attr, size, fill) {
  const n = attr ? attr.count : 0;
  const out = new Float32Array(n * size);
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < size; c++) out[i * size + c] = c < attr.itemSize ? attr.getComponent(i, c) : fill;
  }
  return out;
}

/** Clone `geometry` into the shared layout, transformed by `matrix`. `shade` multiplies vertex colour. */
export function normalized(geometry, matrix, shade = 1) {
  const src = geometry;
  const count = src.attributes.position.count;
  const g = new THREE.BufferGeometry();
  for (const [name, size] of Object.entries(LAYOUT)) {
    const attr = src.attributes[name];
    let arr;
    if (attr) arr = toFloat(attr, size, 1);
    else arr = new Float32Array(count * size).fill(name === 'color' ? 1 : 0);
    if (name === 'color' && shade !== 1) for (let i = 0; i < arr.length; i++) arr[i] *= shade;
    g.setAttribute(name, new THREE.BufferAttribute(arr, size));
  }
  if (src.index) g.setIndex(new THREE.BufferAttribute(Uint32Array.from(src.index.array), 1));
  else g.setIndex(new THREE.BufferAttribute(Uint32Array.from({ length: count }, (_, i) => i), 1));
  if (!src.attributes.normal) g.computeVertexNormals();
  if (matrix) g.applyMatrix4(matrix);
  return g;
}

/** Concatenate geometries that already share the layout. */
export function concat(list) {
  let v = 0;
  let k = 0;
  for (const g of list) {
    v += g.attributes.position.count;
    k += g.index.count;
  }
  const out = new THREE.BufferGeometry();
  const arrays = {};
  for (const [name, size] of Object.entries(LAYOUT)) arrays[name] = new Float32Array(v * size);
  const idx = new Uint32Array(k);
  let vo = 0;
  let ko = 0;
  for (const g of list) {
    for (const [name, size] of Object.entries(LAYOUT)) arrays[name].set(g.attributes[name].array, vo * size);
    const src = g.index.array;
    for (let i = 0; i < src.length; i++) idx[ko + i] = src[i] + vo;
    vo += g.attributes.position.count;
    ko += src.length;
  }
  for (const [name, size] of Object.entries(LAYOUT)) out.setAttribute(name, new THREE.BufferAttribute(arrays[name], size));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  out.computeBoundingSphere();
  out.computeBoundingBox();
  return out;
}

/** World-space box projection UVs (like Blender's box mapping), `tile` metres per UV unit. */
export function boxUV(g, tile = 1) {
  const p = g.attributes.position;
  const n = g.attributes.normal;
  const uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i));
    const ay = Math.abs(n.getY(i));
    const az = Math.abs(n.getZ(i));
    const x = p.getX(i) / tile;
    const y = p.getY(i) / tile;
    const z = p.getZ(i) / tile;
    if (ay >= ax && ay >= az) uv.setXY(i, x, z);
    else if (ax >= az) uv.setXY(i, z, y);
    else uv.setXY(i, x, y);
  }
  uv.needsUpdate = true;
  return g;
}

/** Axis-aligned box in the shared layout (centre, size), then transformed by `matrix`. */
export function box(cx, cy, cz, sx, sy, sz, matrix = null, { tile = 1, shade = 1 } = {}) {
  const g = normalized(new THREE.BoxGeometry(sx, sy, sz).translate(cx, cy, cz), matrix, shade);
  return boxUV(g, tile);
}

/** Vertical cylinder (base at y0) in the shared layout. */
export function cylinder(x, y0, z, r, h, segs = 8, { tile = 1, shade = 1, rTop = r } = {}) {
  const g = normalized(new THREE.CylinderGeometry(rTop, r, h, segs, 1, false).translate(x, y0 + h / 2, z), null, shade);
  return boxUV(g, tile);
}

/** Round sharp corners of a polyline with short circular-ish arcs. */
export function roundCorners(points, radius, steps = 5) {
  if (points.length < 3) return points.map((p) => p.clone());
  const out = [points[0].clone()];
  const u1 = new THREE.Vector3();
  const u2 = new THREE.Vector3();
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i - 1];
    const b = points[i];
    const c = points[i + 1];
    const l1 = u1.subVectors(b, a).length();
    const l2 = u2.subVectors(c, b).length();
    if (l1 < 1e-4 || l2 < 1e-4) continue;
    u1.divideScalar(l1);
    u2.divideScalar(l2);
    const theta = Math.acos(THREE.MathUtils.clamp(u1.dot(u2), -1, 1));
    if (theta < 0.03) {
      out.push(b.clone());
      continue;
    }
    const d = Math.min(radius * Math.tan(theta / 2), l1 * 0.45, l2 * 0.45);
    const s = b.clone().addScaledVector(u1, -d);
    const e = b.clone().addScaledVector(u2, d);
    const n = Math.max(2, Math.ceil(steps * theta / (Math.PI / 2)));
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      const q = new THREE.Vector3()
        .copy(s).multiplyScalar((1 - t) * (1 - t))
        .addScaledVector(b, 2 * (1 - t) * t)
        .addScaledVector(e, t * t);
      out.push(q);
    }
  }
  out.push(points[points.length - 1].clone());
  return out;
}

/**
 * Tube along a polyline using parallel-transport frames. Vertex colour darkens
 * the underside (baked-AO look matching the kit). Returns shared-layout geometry.
 */
export function tube(path, r, { radial = 10, tile = 1, aoBottom = 0.7, capStart = false, capEnd = false } = {}) {
  const n = path.length;
  const pos = [];
  const nor = [];
  const uv = [];
  const col = [];
  const idx = [];
  const t = new THREE.Vector3();
  const nrm = new THREE.Vector3();
  const bin = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const tangents = path.map((p, i) => {
    const a = path[Math.max(0, i - 1)];
    const b = path[Math.min(n - 1, i + 1)];
    return new THREE.Vector3().subVectors(b, a).normalize();
  });
  // initial normal: perpendicular to the first tangent, as close to "up" as possible
  nrm.set(0, 1, 0);
  if (Math.abs(tangents[0].y) > 0.9) nrm.set(1, 0, 0);
  nrm.addScaledVector(tangents[0], -nrm.dot(tangents[0])).normalize();
  let along = 0;
  for (let i = 0; i < n; i++) {
    if (i) along += path[i].distanceTo(path[i - 1]);
    t.copy(tangents[i]);
    nrm.addScaledVector(t, -nrm.dot(t)).normalize();
    bin.crossVectors(t, nrm).normalize();
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      dir.copy(nrm).multiplyScalar(Math.cos(a)).addScaledVector(bin, Math.sin(a));
      pos.push(path[i].x + dir.x * r, path[i].y + dir.y * r, path[i].z + dir.z * r);
      nor.push(dir.x, dir.y, dir.z);
      uv.push((j / radial) * (Math.PI * 2 * r) / tile, along / tile);
      const s = aoBottom + (1 - aoBottom) * THREE.MathUtils.smoothstep(dir.y, -1, 0.6);
      col.push(s, s, s);
    }
  }
  const ring = radial + 1;
  for (let i = 0; i < n - 1; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * ring + j;
      const b = a + ring;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const caps = [];
  if (capStart) caps.push([0, -1]);
  if (capEnd) caps.push([n - 1, 1]);
  for (const [i, sign] of caps) {
    const tg = tangents[i].clone().multiplyScalar(sign);
    const centre = pos.length / 3;
    pos.push(path[i].x, path[i].y, path[i].z);
    nor.push(tg.x, tg.y, tg.z);
    uv.push(0, 0);
    col.push(0.9, 0.9, 0.9);
    for (let j = 0; j <= radial; j++) {
      const k = (i * ring + j) * 3;
      pos.push(pos[k], pos[k + 1], pos[k + 2]);
      nor.push(tg.x, tg.y, tg.z);
      uv.push(Math.cos((j / radial) * Math.PI * 2) * r, Math.sin((j / radial) * Math.PI * 2) * r);
      col.push(0.9, 0.9, 0.9);
    }
    for (let j = 0; j < radial; j++) {
      if (sign > 0) idx.push(centre, centre + 1 + j, centre + 2 + j);
      else idx.push(centre, centre + 2 + j, centre + 1 + j);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(new THREE.BufferAttribute(Uint32Array.from(idx), 1));
  return g;
}

/** Matrix for a prop placed at (x, y, z) with yaw about +Y. */
export function placement(x, y, z, yaw = 0, scale = 1) {
  return new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw),
    new THREE.Vector3(scale, scale, scale)
  );
}
