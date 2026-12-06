import * as THREE from 'three';
import { box, cylinder, placement } from './geometry.js';

const ATLAS_W = 2048;
const ATLAS_H = 2560;
const COLS = 4;
const ROWS = 10;
const FONT = '"Helvetica Neue", Arial, "Noto Sans Arabic", "Geeza Pro", sans-serif';

function fitText(g, text, size, maxW, weight = '') {
  let s = size;
  do {
    g.font = `${weight} ${s}px ${FONT}`;
    s -= 2;
  } while (g.measureText(text).width > maxW && s > 10);
}

/** Road-sign arrow centred at (cx, cy), `size` tall, pointing 'up' | 'left' | 'right'. */
function arrow(g, cx, cy, size, dir) {
  g.save();
  g.translate(cx, cy);
  g.rotate({ up: 0, right: Math.PI / 2, left: -Math.PI / 2 }[dir] ?? 0);
  const s = size / 2;
  g.beginPath();
  g.moveTo(0, -s);
  g.lineTo(s * 0.78, -s * 0.12);
  g.lineTo(s * 0.26, -s * 0.12);
  g.lineTo(s * 0.26, s);
  g.lineTo(-s * 0.26, s);
  g.lineTo(-s * 0.26, -s * 0.12);
  g.lineTo(-s * 0.78, -s * 0.12);
  g.closePath();
  g.fill();
  g.restore();
}

function ringSign(g, w, h, draw) {
  g.fillStyle = '#f4f3ef';
  g.fillRect(0, 0, w, h);
  const r = Math.min(w, h) * 0.36;
  const cx = w / 2;
  const cy = h * 0.42;
  g.lineWidth = r * 0.2;
  g.strokeStyle = '#c62828';
  g.beginPath();
  g.arc(cx, cy, r, 0, Math.PI * 2);
  g.stroke();
  draw(cx, cy, r);
}

/** Paint one sign into a cell. Text sizes are relative to the cell so plates of any aspect read well. */
function paint(g, s, w, h) {
  g.save();
  const pad = h * 0.07;
  if (s.style === 'speed') {
    ringSign(g, w, h, (cx, cy, r) => {
      g.fillStyle = '#111';
      fitText(g, s.title, r * 1.1, r * 1.5, 'bold');
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(s.title, cx, cy + r * 0.05);
      g.font = `bold ${h * 0.09}px ${FONT}`;
      g.fillText('km/h', cx, h * 0.9);
    });
  } else if (s.style === 'nosmoke') {
    ringSign(g, w, h, (cx, cy, r) => {
      g.fillStyle = '#222';
      g.fillRect(cx - r * 0.62, cy - r * 0.1, r * 1.0, r * 0.2);
      g.fillStyle = '#e07b20';
      g.fillRect(cx + r * 0.4, cy - r * 0.1, r * 0.22, r * 0.2);
      g.strokeStyle = '#c62828';
      g.lineWidth = r * 0.17;
      g.beginPath();
      g.moveTo(cx - r * 0.7, cy - r * 0.7);
      g.lineTo(cx + r * 0.7, cy + r * 0.7);
      g.stroke();
      g.fillStyle = '#111';
      g.textAlign = 'center';
      fitText(g, `${s.title} · ${s.ar}`, h * 0.085, w * 0.92, 'bold');
      g.fillText(`${s.title} · ${s.ar}`, cx, h * 0.93);
    });
  } else if (s.style === 'stop') {
    g.fillStyle = '#f4f3ef';
    g.fillRect(0, 0, w, h);
    const r = Math.min(w, h) * 0.48;
    const octagon = (rad) => {
      g.beginPath();
      for (let k = 0; k < 8; k++) {
        const a = Math.PI / 8 + (k * Math.PI) / 4;
        g.lineTo(w / 2 + Math.cos(a) * rad, h / 2 + Math.sin(a) * rad);
      }
      g.closePath();
    };
    octagon(r);
    g.fillStyle = '#ffffff';
    g.fill();
    octagon(r * 0.92);
    g.fillStyle = '#b71c1c';
    g.fill();
    g.fillStyle = '#ffffff';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    fitText(g, s.title, r * 0.62, r * 1.5, 'bold');
    g.fillText(s.title, w / 2, h / 2 - r * 0.2);
    fitText(g, s.ar, r * 0.42, r * 1.2, 'bold');
    g.fillText(s.ar, w / 2, h / 2 + r * 0.38);
  } else if (s.style === 'tag') {
    // equipment identification plate: engraved-style black on white with a yellow/black hazard edge
    g.fillStyle = '#f2f0ea';
    g.fillRect(0, 0, w, h);
    const band = h * 0.12;
    for (let x = -h; x < w + h; x += band * 2) {
      g.fillStyle = '#e2b11f';
      g.fillRect(x, h - band, band, band);
      g.fillStyle = '#1b1b1b';
      g.fillRect(x + band, h - band, band, band);
    }
    g.fillStyle = '#15181b';
    g.textAlign = 'left';
    g.textBaseline = 'top';
    fitText(g, s.title, h * 0.42, w - pad * 2, 'bold');
    g.fillText(s.title, pad, pad * 0.6);
    for (const line of s.lines ?? []) {
      fitText(g, line, h * 0.17, w - pad * 2);
      g.fillText(line, pad, h * 0.56);
    }
  } else if (s.style === 'mandatory') {
    g.fillStyle = '#f4f3ef';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#1565c0';
    g.fillRect(0, 0, w, h * 0.28);
    g.fillStyle = '#fff';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    fitText(g, 'MANDATORY  ·  إلزامي', h * 0.15, w * 0.9, 'bold');
    g.fillText('MANDATORY  ·  إلزامي', w / 2, h * 0.14);
    // hard-hat pictogram
    const cx = h * 0.24;
    const cy = h * 0.62;
    g.fillStyle = '#1565c0';
    g.beginPath();
    g.arc(cx, cy, h * 0.17, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#fff';
    g.beginPath();
    g.arc(cx, cy + h * 0.03, h * 0.1, Math.PI, 0);
    g.fill();
    g.fillRect(cx - h * 0.13, cy + h * 0.03, h * 0.26, h * 0.03);
    g.fillStyle = '#15181b';
    g.textAlign = 'left';
    g.textBaseline = 'top';
    const left = h * 0.47;
    fitText(g, s.title, h * 0.13, w - left - pad, 'bold');
    g.fillText(s.title, left, h * 0.33);
    g.textAlign = 'right';
    g.direction = 'rtl';
    fitText(g, s.ar, h * 0.1, w - left - pad, 'bold');
    g.fillText(s.ar, w - pad, h * 0.49);
    g.direction = 'ltr';
    g.textAlign = 'left';
    (s.lines ?? []).forEach((line, k) => {
      fitText(g, line, h * 0.085, w - left - pad);
      g.fillText(line, left, h * 0.65 + k * h * 0.12);
    });
  } else if (s.style === 'direction') {
    // junction sign: one row per destination, arrow + English left, Arabic right
    g.fillStyle = '#1d4f91';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#ffffff';
    g.lineWidth = h * 0.02;
    g.strokeRect(pad * 0.5, pad * 0.5, w - pad, h - pad);
    const rows = s.lines.length;
    const rh = (h - pad * 2) / rows;
    s.lines.forEach(([dir, en, ar], k) => {
      const cy = pad + rh * (k + 0.5);
      g.fillStyle = '#ffffff';
      arrow(g, pad + rh * 0.42, cy, rh * 0.62, dir);
      g.textBaseline = 'middle';
      g.textAlign = 'left';
      const left = pad + rh * 0.95;
      fitText(g, en, rh * 0.34, w * 0.56 - left, 'bold');
      g.fillText(en, left, cy);
      g.textAlign = 'right';
      g.direction = 'rtl';
      fitText(g, ar, rh * 0.32, w * 0.36, 'bold');
      g.fillText(ar, w - pad * 1.2, cy);
      g.direction = 'ltr';
      if (k < rows - 1) {
        g.fillStyle = 'rgba(255,255,255,0.45)';
        g.fillRect(pad * 1.2, pad + rh * (k + 1) - h * 0.004, w - pad * 2.4, h * 0.008);
      }
    });
  } else if (s.style === 'muster') {
    g.fillStyle = '#16794a';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#ffffff';
    g.lineWidth = h * 0.03;
    g.strokeRect(pad, pad, w - pad * 2, h - pad * 2);
    g.fillStyle = '#ffffff';
    const cx = w / 2;
    const cy = h * 0.38;
    for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      g.beginPath();
      g.moveTo(cx + dx * h * 0.24, cy + dy * h * 0.15);
      g.lineTo(cx + dx * h * 0.1, cy + dy * h * 0.06);
      g.lineTo(cx + dx * h * 0.17, cy + dy * h * 0.02);
      g.closePath();
      g.fill();
    }
    for (const dx of [-0.07, 0, 0.07]) {
      g.beginPath();
      g.arc(cx + dx * h, cy - h * 0.03, h * 0.026, 0, Math.PI * 2);
      g.fill();
      g.fillRect(cx + dx * h - h * 0.022, cy, h * 0.044, h * 0.09);
    }
    g.textAlign = 'center';
    fitText(g, s.title.toUpperCase(), h * 0.11, w * 0.84, 'bold');
    g.fillText(s.title.toUpperCase(), cx, h * 0.72);
    fitText(g, s.ar, h * 0.1, w * 0.84, 'bold');
    g.fillText(s.ar, cx, h * 0.86);
  } else {
    const head = { blue: '#1d4f91', danger: '#c62828', well: '#1f3a5f', tank: '#2f3439' }[s.style];
    const body = s.style === 'blue' ? '#1d4f91' : '#f4f3ef';
    const ink = s.style === 'blue' ? '#ffffff' : '#15181b';
    g.fillStyle = body;
    g.fillRect(0, 0, w, h);
    let y = pad;
    if (s.style === 'danger') {
      g.fillStyle = head;
      g.fillRect(0, 0, w, h * 0.3);
      g.fillStyle = '#fff';
      g.textBaseline = 'middle';
      fitText(g, 'DANGER  ·  خطر', h * 0.17, w * 0.9, 'bold');
      g.textAlign = 'center';
      g.fillText('DANGER  ·  خطر', w / 2, h * 0.155);
      y = h * 0.36;
    } else if (s.style !== 'blue') {
      g.fillStyle = head;
      g.fillRect(0, 0, h * 0.06, h);
    }
    g.textBaseline = 'top';
    g.fillStyle = ink;
    const left = s.style === 'blue' ? pad * 1.4 : h * 0.12;
    const width = w - left - pad;
    g.textAlign = 'left';
    const titleSize = s.style === 'well' || s.style === 'tank' ? h * 0.3 : h * 0.17;
    fitText(g, s.title, titleSize, width, 'bold');
    g.fillText(s.title, left, y);
    y += titleSize * 1.08;
    if (s.ar) {
      g.textAlign = 'right';
      g.direction = 'rtl';
      fitText(g, s.ar, h * 0.12, width, 'bold');
      g.fillText(s.ar, w - pad, y);
      g.direction = 'ltr';
      g.textAlign = 'left';
      y += h * 0.15;
    }
    for (const line of s.lines ?? []) {
      fitText(g, line, h * 0.095, width);
      g.fillText(line, left, y);
      y += h * 0.12;
    }
    if (s.style === 'blue') {
      g.strokeStyle = '#ffffff';
      g.lineWidth = h * 0.025;
      g.strokeRect(pad * 0.5, pad * 0.5, w - pad, h - pad);
    }
  }
  g.restore();
}

/**
 * All signs share one canvas atlas texture and one merged plate mesh. Posts and
 * backing plates go through the batcher (galvanised steel).
 */
export function buildSigns(signs, { batcher, kit, heightAt, renderer }) {
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_W;
  canvas.height = ATLAS_H;
  const g = canvas.getContext('2d');
  const cw = ATLAS_W / COLS;
  const ch = ATLAS_H / ROWS;
  const galv = kit.materials.get('M_Galvanized');

  const pos = [];
  const nor = [];
  const uv = [];
  const idx = [];
  // signs with the same `art` key (identical plates) share one atlas cell
  const cells = new Map();
  let placed = 0;
  for (const s of signs) {
    let cell = s.art && cells.get(s.art);
    if (!cell) {
      if (placed >= COLS * ROWS) continue;
      const col = placed % COLS;
      const row = Math.floor(placed / COLS);
      placed++;
      // cell area used matches the plate aspect so text is not stretched
      const aspect = s.w / s.h;
      const pw = Math.min(cw, ch * aspect) - 8;
      cell = { pw, ph: pw / aspect, ox: col * cw + 4, oy: row * ch + 4 };
      if (s.art) cells.set(s.art, cell);
      g.save();
      g.translate(cell.ox, cell.oy);
      g.beginPath();
      g.rect(0, 0, cell.pw, cell.ph);
      g.clip();
      paint(g, s, cell.pw, cell.ph);
      g.restore();
    }
    const { pw, ph, ox, oy } = cell;

    const ground = s.ground ?? heightAt(s.x, s.z);
    const cy = ground + (s.y ?? 1.25 + s.h / 2);
    const m = placement(s.x, cy, s.z, s.face);
    const u0 = ox / ATLAS_W;
    const u1 = (ox + pw) / ATLAS_W;
    const v0 = 1 - (oy + ph) / ATLAS_H;
    const v1 = 1 - oy / ATLAS_H;
    const hw = s.w / 2;
    const hh = s.h / 2;
    const corners = [[-hw, -hh, u0, v0], [hw, -hh, u1, v0], [hw, hh, u1, v1], [-hw, hh, u0, v1]];
    const base = pos.length / 3;
    const n = new THREE.Vector3(0, 0, 1).applyMatrix4(new THREE.Matrix4().extractRotation(m));
    for (const [x, y, u, v] of corners) {
      const p = new THREE.Vector3(x, y, 0.026).applyMatrix4(m);
      pos.push(p.x, p.y, p.z);
      nor.push(n.x, n.y, n.z);
      uv.push(u, v);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);

    batcher.addGeometry(box(0, 0, 0, s.w + 0.04, s.h + 0.04, 0.04, m, { tile: 1 }), galv, { layer: 'detail' });
    if (!s.wall) {
      const legs = s.w > 1.3 ? [-s.w * 0.32, s.w * 0.32] : [0];
      for (const lx of legs) {
        const p = new THREE.Vector3(lx, 0, -0.05).applyMatrix4(placement(s.x, 0, s.z, s.face));
        batcher.addGeometry(cylinder(p.x, ground - 0.3, p.z, 0.035, cy - ground + hh + 0.25, 8, { tile: 1 }), galv, { layer: 'detail' });
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(idx);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ name: 'M_SignAtlas', map: tex, roughness: 0.55, metalness: 0 }));
  mesh.name = 'Signs';
  mesh.matrixAutoUpdate = false;
  mesh.receiveShadow = true;
  return { mesh, count: idx.length / 6, cells: placed };
}
