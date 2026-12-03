import * as THREE from 'three';
import { concat, normalized } from './geometry.js';

/**
 * Static batcher: every placed prop part and procedural piece is baked into
 * world space and merged per (spatial chunk, layer, material). One draw call per
 * bucket; chunking keeps camera and shadow frustum culling effective.
 *
 * Layers:
 *   main    large structures, cast + receive shadows, always visible
 *   detail  small hardware, receive shadows, hidden beyond the quality profile's detail distance
 */
const CHUNK = { main: 110, detail: 220 };

export class StaticBatcher {
  constructor() {
    this.buckets = new Map();
    this.stats = { pieces: 0, triangles: 0 };
  }

  key(x, z, layer, material, chunk) {
    const size = CHUNK[layer];
    const cell = chunk ?? `${Math.floor(x / size)},${Math.floor(z / size)}`;
    return `${cell}|${layer}|${material.uuid}`;
  }

  push(x, z, layer, material, geometry, chunk) {
    const k = this.key(x, z, layer, material, chunk);
    if (!this.buckets.has(k)) this.buckets.set(k, { layer, material, list: [] });
    this.buckets.get(k).list.push(geometry);
    this.stats.pieces++;
  }

  /** Add every part of a kit prop. `matrix` places the prop in world space. */
  addProp(prop, matrix, { layer = 'main', shade = 1 } = {}) {
    const m = new THREE.Matrix4();
    const x = matrix.elements[12];
    const z = matrix.elements[14];
    for (const part of prop.parts) {
      m.multiplyMatrices(matrix, part.matrix);
      this.push(x, z, layer, part.material, normalized(part.geometry, m, shade));
    }
  }

  /**
   * Add a world-space geometry already in the shared layout (see geometry.js).
   * `chunk` forces a named bucket (e.g. long power lines that would otherwise
   * scatter into many tiny far-away batches).
   */
  addGeometry(geometry, material, { layer = 'main', chunk } = {}) {
    geometry.computeBoundingBox();
    const c = geometry.boundingBox.getCenter(new THREE.Vector3());
    this.push(c.x, c.z, layer, material, geometry, chunk);
  }

  build(name = 'Batched') {
    const group = new THREE.Group();
    group.name = name;
    const detail = [];
    for (const [k, b] of this.buckets) {
      const geometry = concat(b.list);
      for (const g of b.list) g.dispose();
      const mesh = new THREE.Mesh(geometry, b.material);
      mesh.name = `${name}:${k.split('|')[0]}:${b.layer}:${b.material.name}`;
      mesh.matrixAutoUpdate = false;
      mesh.receiveShadow = true;
      mesh.castShadow = b.layer === 'main';
      mesh.userData.layer = b.layer;
      if (b.layer === 'detail') detail.push(mesh);
      this.stats.triangles += geometry.index.count / 3;
      group.add(mesh);
    }
    this.buckets.clear();
    return { group, detail };
  }
}
