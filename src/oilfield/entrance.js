import * as THREE from 'three';
import { box, cylinder, placement } from './geometry.js';
import { mulberry32 } from '../environment/noise.js';
import { BRAND } from '../config/branding.js';

const SIGN_FONT = '"Helvetica Neue", Arial, sans-serif';
const SIGN_FONT_AR = '"Geeza Pro", "Noto Sans Arabic", "Helvetica Neue", Arial, sans-serif';

function fit(g, text, size, maxW, font) {
  let s = size;
  do {
    g.font = `bold ${s}px ${font}`;
    s -= 4;
  } while (g.measureText(text).width > maxW && s > 12);
}

/** Facility name panel: brand mark, English left, Arabic right, notice band. */
function brandFace(aspect) {
  const W = 2048;
  const H = Math.round(W / aspect);
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  const col = BRAND.colors;
  g.fillStyle = col.panel;
  g.fillRect(0, 0, W, H);
  const band = H * 0.2;

  // mark: deep green roundel with a white drop and a sand-coloured horizon line
  const mr = H * 0.27;
  const mx = H * 0.16 + mr;
  const my = (H - band) * 0.5;
  g.fillStyle = col.primary;
  g.beginPath();
  g.arc(mx, my, mr, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#ffffff';
  g.beginPath();
  g.moveTo(mx, my - mr * 0.62);
  g.bezierCurveTo(mx + mr * 0.5, my - mr * 0.05, mx + mr * 0.44, my + mr * 0.48, mx, my + mr * 0.5);
  g.bezierCurveTo(mx - mr * 0.44, my + mr * 0.48, mx - mr * 0.5, my - mr * 0.05, mx, my - mr * 0.62);
  g.fill();
  g.fillStyle = col.accent;
  g.fillRect(mx - mr * 0.7, my + mr * 0.66, mr * 1.4, mr * 0.1);

  const left = mx + mr + H * 0.12;
  g.fillStyle = col.ink;
  g.textBaseline = 'alphabetic';
  g.textAlign = 'left';
  fit(g, BRAND.name, H * 0.34, W * 0.42, SIGN_FONT);
  g.fillText(BRAND.name, left, H * 0.4);
  g.fillStyle = col.primaryDark;
  fit(g, BRAND.product, H * 0.12, W * 0.42, SIGN_FONT);
  g.fillText(BRAND.product, left, H * 0.56);
  g.fillStyle = '#4a5157';
  fit(g, BRAND.facility, H * 0.09, W * 0.42, SIGN_FONT);
  g.fillText(BRAND.facility, left, H * 0.7);

  g.textAlign = 'right';
  g.direction = 'rtl';
  const right = W - H * 0.14;
  g.fillStyle = col.ink;
  fit(g, BRAND.nameAr, H * 0.24, W * 0.3, SIGN_FONT_AR);
  g.fillText(BRAND.nameAr, right, H * 0.38);
  g.fillStyle = col.primaryDark;
  fit(g, BRAND.productAr, H * 0.1, W * 0.3, SIGN_FONT_AR);
  g.fillText(BRAND.productAr, right, H * 0.55);
  g.fillStyle = '#4a5157';
  fit(g, BRAND.facilityAr, H * 0.085, W * 0.3, SIGN_FONT_AR);
  g.fillText(BRAND.facilityAr, right, H * 0.69);
  g.direction = 'ltr';

  // divider between the language blocks
  g.fillStyle = 'rgba(21,24,27,0.18)';
  g.fillRect(W * 0.645, H * 0.14, 3, H * 0.6);

  g.fillStyle = col.primary;
  g.fillRect(0, H - band, W, band);
  g.fillStyle = col.accent;
  g.fillRect(0, H - band - H * 0.018, W, H * 0.018);
  g.fillStyle = '#ffffff';
  g.textBaseline = 'middle';
  g.textAlign = 'left';
  fit(g, BRAND.entranceNotice, band * 0.42, W * 0.5, SIGN_FONT);
  g.fillText(BRAND.entranceNotice, H * 0.16, H - band / 2);
  g.textAlign = 'right';
  g.globalAlpha = 0.85;
  fit(g, BRAND.disclaimer, band * 0.3, W * 0.33, SIGN_FONT);
  g.fillText(BRAND.disclaimer, W - H * 0.14, H - band / 2);
  g.globalAlpha = 1;

  // light weathering so the panel sits in the desert rather than looking printed yesterday
  const rnd = mulberry32(17);
  for (let i = 0; i < 900; i++) {
    g.fillStyle = `rgba(150,120,80,${0.02 + rnd() * 0.05})`;
    const s = 2 + rnd() * 10;
    g.fillRect(rnd() * W, H * 0.55 + rnd() * H * 0.45, s, s * 0.6);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/**
 * GC-1 main entrance details: guard booth, bollards and painted road markings.
 * Booth and bollards go through the static batcher (kit materials); markings
 * are one small decal mesh with a canvas atlas (worn paint + legend).
 */

function markingAtlas() {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 256;
  const g = c.getContext('2d');
  // left cell: solid paint; right: "STOP  قف" legend. Worn by speckled erasure.
  g.fillStyle = '#ffffff';
  g.fillRect(8, 8, 240, 240);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = 'bold 150px "Helvetica Neue", Arial, sans-serif';
  g.fillText('STOP', 520, 132);
  g.font = 'bold 130px "Geeza Pro", "Noto Sans Arabic", Arial, sans-serif';
  g.fillText('قف', 880, 140);
  g.globalCompositeOperation = 'destination-out';
  const rnd = mulberry32(5);
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = `rgba(0,0,0,${0.25 + rnd() * 0.6})`;
    const s = 1 + rnd() * 4;
    g.fillRect(rnd() * 1024, rnd() * 256, s, s * (0.5 + rnd()));
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

const SOLID = [0.02, 0.02, 0.23, 0.95];
const LEGEND = [0.27, 0.05, 0.99, 0.95];

export function buildEntrance(entrance, { batcher, kit, heightAt, roadNet }) {
  const mat = (n) => kit.materials.get(n);
  const blockers = [];

  // ---- guard booth: plinth, clad walls, glazing band, roof slab with overhang, AC unit, door
  const b = entrance.booth;
  const y = heightAt(b.x, b.z);
  batcher.addGeometry(box(b.x, y + 0.05, b.z, b.sx + 0.5, 0.3, b.sz + 0.5, null, { tile: 1.5 }), mat('M_Concrete'));
  batcher.addGeometry(box(b.x, y + 0.2 + 0.45, b.z, b.sx, 0.9, b.sz, null, { tile: 1 }), mat('M_Cladding'));
  batcher.addGeometry(box(b.x, y + 1.1 + 0.48, b.z, b.sx - 0.04, 0.96, b.sz - 0.04, null, { tile: 1 }), mat('M_Glass'));
  for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    batcher.addGeometry(box(b.x + dx * (b.sx / 2 - 0.05), y + 1.58, b.z + dz * (b.sz / 2 - 0.05), 0.1, 0.96, 0.1, null), mat('M_PaintWhite'));
  }
  batcher.addGeometry(box(b.x, y + 2.06 + 0.17, b.z, b.sx, 0.34, b.sz, null, { tile: 1 }), mat('M_Cladding'));
  batcher.addGeometry(box(b.x, y + b.h - 0.05, b.z, b.sx + 0.7, 0.16, b.sz + 0.7, null, { tile: 1 }), mat('M_PaintWhite'));
  batcher.addGeometry(box(b.x, y + 1.1, b.z - b.sz / 2 - 0.01, 0.9, 1.9, 0.04, null), mat('M_PaintGrey'));
  batcher.addGeometry(box(b.x - b.sx / 2 - 0.2, y + 1.9, b.z + 0.5, 0.4, 0.45, 0.7, null), mat('M_PaintWhite'));
  batcher.addGeometry(box(b.x - b.sx / 2 - 0.02, y + 1.92, b.z + 0.5, 0.02, 0.3, 0.5, null), mat('M_SteelDark'));
  blockers.push({ cx: b.x, cz: b.z, c: 1, s: 0, x0: -b.sx / 2 - 0.3, z0: -b.sz / 2 - 0.3, x1: b.sx / 2 + 0.3, z1: b.sz / 2 + 0.3 });

  // ---- bollards: concrete footing, yellow steel post, reflective band, dark cap
  for (const [x, z] of entrance.bollards) {
    const gy = heightAt(x, z);
    batcher.addGeometry(cylinder(x, gy - 0.1, z, 0.2, 0.16, 12, { tile: 1 }), mat('M_Concrete'));
    batcher.addGeometry(cylinder(x, gy, z, 0.085, 1.05, 12, { tile: 0.6 }), mat('M_PaintYellow'));
    batcher.addGeometry(cylinder(x, gy + 0.78, z, 0.088, 0.09, 12, { tile: 0.6 }), mat('M_PaintWhite'));
    batcher.addGeometry(cylinder(x, gy + 1.05, z, 0.085, 0.05, 12, { tile: 0.6, rTop: 0.05 }), mat('M_SteelDark'));
    blockers.push({ x, z, r: 0.12 });
  }

  // ---- facility name wall: concrete plinth, clad wall, coping, printed face panel
  const mo = entrance.monument;
  const my = heightAt(mo.x, mo.z);
  const mm = placement(mo.x, my, mo.z, mo.face);
  const wallH = mo.h + 0.3;
  batcher.addGeometry(box(0, 0.05 + mo.base / 2 - 0.15, 0, mo.w + 0.9, mo.base + 0.3, 0.95, mm, { tile: 1.5 }), mat('M_Concrete'));
  batcher.addGeometry(box(0, mo.base + wallH / 2, -0.02, mo.w + 0.3, wallH, 0.34, mm, { tile: 1 }), mat('M_Cladding'));
  batcher.addGeometry(box(0, mo.base + wallH + 0.06, -0.02, mo.w + 0.5, 0.12, 0.46, mm, { tile: 1 }), mat('M_PaintGrey'));
  // two ground floodlights aimed at the face
  for (const lx of [-mo.w * 0.3, mo.w * 0.3]) {
    batcher.addGeometry(box(lx, 0.22, 0.95, 0.3, 0.18, 0.22, mm), mat('M_SteelDark'), { layer: 'detail' });
    batcher.addGeometry(box(lx, 0.22, 0.83, 0.24, 0.12, 0.02, mm), mat('M_Lens'), { layer: 'detail' });
  }
  const face = new THREE.Mesh(
    new THREE.PlaneGeometry(mo.w, mo.h).applyMatrix4(placement(0, mo.base + 0.15 + mo.h / 2, 0.165)).applyMatrix4(mm),
    new THREE.MeshStandardMaterial({ name: 'M_BrandSign', map: brandFace(mo.w / mo.h), roughness: 0.45, metalness: 0 })
  );
  face.name = 'EntranceSign';
  face.receiveShadow = true;
  face.matrixAutoUpdate = false;
  {
    const c = Math.cos(mo.face);
    const s = Math.sin(mo.face);
    blockers.push({ cx: mo.x, cz: mo.z, c, s, x0: -mo.w / 2 - 0.55, z0: -0.55, x1: mo.w / 2 + 0.55, z1: 1.15 });
  }

  // ---- vehicle barrier: cabinet, red/white arm, rest post (thin walk blocker; walk-through gap to the east)
  const bm = entrance.boom;
  const by = heightAt(bm.x, bm.z);
  batcher.addGeometry(box(bm.x, by + 0.05, bm.z, 0.6, 0.1, 0.6, null, { tile: 1 }), mat('M_Concrete'));
  batcher.addGeometry(box(bm.x, by + 0.1 + 0.48, bm.z, 0.36, 0.96, 0.4, null), mat('M_PaintYellow'));
  batcher.addGeometry(box(bm.x, by + 1.09, bm.z, 0.4, 0.06, 0.44, null), mat('M_SteelDark'));
  const segs = Math.round(bm.length / 0.5);
  for (let k = 0; k < segs; k++) {
    const x0 = bm.x + 0.2 + (k * (bm.length - 0.2)) / segs;
    const len = (bm.length - 0.2) / segs;
    batcher.addGeometry(box(x0 + len / 2, by + bm.height, bm.z, len, 0.1, 0.07, null), mat(k % 2 ? 'M_PaintWhite' : 'M_PaintRed'));
  }
  const tipX = bm.x + bm.length + 0.12;
  batcher.addGeometry(cylinder(tipX, by - 0.1, bm.z, 0.04, bm.height + 0.02, 8), mat('M_Galvanized'));
  batcher.addGeometry(box(tipX, by + bm.height - 0.02, bm.z, 0.14, 0.04, 0.1, null), mat('M_SteelDark'));
  blockers.push({ cx: bm.x + bm.length / 2, cz: bm.z, c: 1, s: 0, x0: -bm.length / 2 - 0.25, z0: -0.22, x1: bm.length / 2 + 0.2, z1: 0.22 });

  // ---- road markings on the approach road
  const road = roadNet.find((r) => r.id === entrance.road);
  const pos = [];
  const uv = [];
  const idx = [];
  const lift = 0.055;
  const quad = (cx, cz, dirX, dirZ, len, wid, [u0, v0, u1, v1]) => {
    const nx = -dirZ;
    const nz = dirX;
    const base = pos.length / 3;
    for (const [a, s, u, v] of [[-0.5, -0.5, u0, v0], [0.5, -0.5, u1, v0], [0.5, 0.5, u1, v1], [-0.5, 0.5, u0, v1]]) {
      const x = cx + dirX * a * len + nx * s * wid;
      const z = cz + dirZ * a * len + nz * s * wid;
      pos.push(x, heightAt(x, z) + lift, z);
      uv.push(u, v);
    }
    idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
  };
  // direction of travel into the facility (toward the gate, -Z) at a given z along the road
  const pts = road.curve.getSpacedPoints(400);
  const at = (z) => {
    let best = 0;
    for (let i = 0; i < pts.length; i++) if (Math.abs(pts[i].z - z) < Math.abs(pts[best].z - z)) best = i;
    const a = pts[Math.max(0, best - 1)];
    const c = pts[Math.min(pts.length - 1, best + 1)];
    const d = new THREE.Vector2(c.x - a.x, c.z - a.z).normalize();
    if (d.y > 0) d.negate();
    return { x: pts[best].x, z: pts[best].z, dx: d.x, dz: d.y };
  };
  // centre dashes, 3 m paint / 4.5 m gap
  const curveLen = road.curve.getLength();
  for (let s = 0; s < curveLen; s += 7.5) {
    const p = road.curve.getPointAt(Math.min(1, (s + 1.5) / curveLen));
    if (p.z > entrance.dashes.from || p.z < entrance.dashes.to) continue;
    const r = at(p.z);
    quad(r.x, r.z, r.dx, r.dz, 3, 0.12, SOLID);
  }
  // stop line across the inbound (right-hand) lane, and the legend before it
  const hw = road.width / 2;
  {
    const r = at(entrance.stopLine.z);
    const rx = -r.dz;
    const rz = r.dx;
    quad(r.x + rx * hw * 0.5, r.z + rz * hw * 0.5, rx, rz, hw - 0.3, 0.4, SOLID);
  }
  {
    const r = at(entrance.legend.z);
    const rx = -r.dz;
    const rz = r.dx;
    // legend reads from the approaching driver: its "up" is the travel direction
    const cx = r.x + rx * hw * 0.5;
    const cz = r.z + rz * hw * 0.5;
    const base = pos.length / 3;
    const L = 2.6;
    const W = 1.1;
    for (const [a, s, u, v] of [[-0.5, -0.5, LEGEND[0], LEGEND[1]], [0.5, -0.5, LEGEND[2], LEGEND[1]], [0.5, 0.5, LEGEND[2], LEGEND[3]], [-0.5, 0.5, LEGEND[0], LEGEND[3]]]) {
      const x = cx + rx * a * L + r.dx * s * W;
      const z = cz + rz * a * L + r.dz * s * W;
      pos.push(x, heightAt(x, z) + lift, z);
      uv.push(u, v);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(idx);
  geometry.computeVertexNormals();
  // keep all normals up (quads were wound for an upward face; guard against flips)
  const n = geometry.attributes.normal;
  for (let i = 0; i < n.count; i++) if (n.getY(i) < 0) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i));
  const markings = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
    name: 'M_RoadPaint', map: markingAtlas(), color: 0xe9e4d6, roughness: 0.8, metalness: 0,
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
  }));
  markings.name = 'RoadMarkings';
  markings.receiveShadow = true;
  markings.renderOrder = 3;
  markings.matrixAutoUpdate = false;

  return { markings, sign: face, blockers };
}
